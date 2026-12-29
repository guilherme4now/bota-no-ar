import { describe, expect, it } from 'vitest';
import { diagnoseScaleFeasibility } from '../lib/scale-feasibility';
import { generatePlan } from '../lib/scale-generator';
import { buildScaleAssignmentsCsv } from '../lib/scale-holidays';
import { analyzeMonthlyPlan } from '../lib/scale-monthly';
import { makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { setupAnswersSchema } from '../lib/scale-setup';

const emp1 = '11111111-1111-4111-8111-111111111111';
const emp2 = '22222222-2222-4222-8222-222222222222';
const shiftMain = '33333333-3333-4333-8333-333333333333';
const shiftExtra = '44444444-4444-4444-8444-444444444444';

describe('Onda 1 — Feasibility diagnostics, primary shift priority, CSV export & cross-week analysis', () => {
  it('diagnoses global shortfall, per-shift shortfall, missing fixed rest with employee name, and CLT break issue', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      rest_mode: 'fixed',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Portaria'],
      shifts: [
        { id: shiftMain, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 },
        { id: shiftExtra, name: 'Dia Corrido', sector: 'Portaria', start: '08:00', end: '15:30', pause: 30 },
      ],
      coverage: [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
        { day, shift_id: shiftMain, minimum: 1, ideal: 1 },
        { day, shift_id: shiftExtra, minimum: 0, ideal: 1 },
      ]),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shiftMain] },
    });

    const report = diagnoseScaleFeasibility(answers, [
      { id: emp1, display_name: 'Carlos Porteiro', active: true },
    ]);

    expect(report.isLikelyFeasible).toBe(false);
    expect(report.weeklyDemandSlots).toBe(7);
    expect(report.weeklyCapacitySlots).toBe(5);
    expect(report.findings.some((f) => f.message.includes('Carlos Porteiro: confirme 2 dia(s) de folga fixa'))).toBe(true);
    expect(report.findings.some((f) => f.message.includes('Cobertura mínima exige 7 posto(s)/semana'))).toBe(true);
    expect(report.findings.some((f) => f.message.includes('Turno "Portaria Noite" exige 7 posto(s)/semana'))).toBe(true);
    expect(report.findings.some((f) => f.message.includes('Turno "Dia Corrido" tem 7h líquidas com 30 min'))).toBe(true);
  });

  it('prioritizes employee primary shift (index 0) over secondary shift when coverage allows either', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      daily_minutes: 480, weekly_minutes: 2400,
      operating_days: [0, 1, 2, 3, 4],
      sectors: ['Operação'],
      shifts: [
        { id: shiftMain, name: 'Manhã Principal', sector: 'Operação', start: '08:00', end: '17:00', pause: 60 },
        { id: shiftExtra, name: 'Tarde Extra', sector: 'Operação', start: '13:00', end: '22:00', pause: 60 },
      ],
      coverage: [0, 1, 2, 3, 4].flatMap((day) => [
        { day, shift_id: shiftMain, minimum: 0, ideal: 1 },
        { day, shift_id: shiftExtra, minimum: 0, ideal: 1 },
      ]),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shiftMain, shiftExtra] },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [{ id: emp1, display_name: 'Aline', active: true }],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const plan = generatePlan('2026-11-23', ctx);
    expect(plan.assignments).toHaveLength(5);
    expect(plan.assignments.every((a) => a.shift_id === shiftMain)).toBe(true);
  });

  it('surfaces specific capacity diagnosis when solver is infeasible', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      daily_minutes: 480, weekly_minutes: 2400,
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Portaria'],
      shifts: [{ id: shiftMain, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftMain, minimum: 1, ideal: 1 })),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shiftMain] },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [{ id: emp1, display_name: 'Carlos', active: true }],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    expect(() => generatePlan('2026-11-23', ctx)).toThrow(/Cobertura mínima exige 7 posto\(s\)\/semana/);
  });

  it('exports CSV with UTF-8 BOM, DD/MM/YYYY date, real shift name, local HH:mm times, and CLT night equivalent', () => {
    const portaria = { id: shiftMain, name: 'Portaria Noite', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 };
    const assignment = makeAssignment(emp1, portaria, '2026-11-23', 'America/Sao_Paulo');
    const csv = buildScaleAssignmentsCsv(
      [assignment],
      new Map([[emp1, 'João Porteiro']]),
      { shiftNames: new Map([[shiftMain, 'Portaria Noite']]), timezone: 'America/Sao_Paulo' },
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Data;Colaborador;Turno;Entrada;Saida;Intervalo_min;Duracao_Relogio;Equiv_CLT_Noturno');
    expect(csv).toContain('23/11/2026;João Porteiro;Portaria Noite;22:36;05:00;60;5h 24min;6h 10min');
    expect(csv).not.toContain(shiftMain);
  });

  it('detects cross-week >5 consecutive workdays violation in analyzeMonthlyPlan on manual edits', () => {
    const shift = { id: shiftMain, name: 'Manhã', sector: 'Operação', start: '08:00', end: '17:00', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      daily_minutes: 480, weekly_minutes: 2400,
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Operação'],
      shifts: [shift],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftMain, minimum: 0, ideal: 1 })),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shiftMain], [emp2]: [shiftMain] },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Maria', active: true },
        { id: emp2, display_name: 'Pedro', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    // Maria works Wed–Sun in Week 1 (5 days) AND Mon–Fri in Week 2 (5 days) => 10 consecutive days!
    const w1Dates = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
    const w2Dates = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const assignments = [
      ...w1Dates.map((d) => makeAssignment(emp1, shift, d, ctx.timezone)),
      ...w2Dates.map((d) => makeAssignment(emp1, shift, d, ctx.timezone)),
      ...w1Dates.map((d) => makeAssignment(emp2, shift, d, ctx.timezone)),
      ...['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'].map((d) => makeAssignment(emp2, shift, d, ctx.timezone)),
    ];

    const results = analyzeMonthlyPlan(['2026-11-23', '2026-11-30'], assignments, ctx);
    const allIssues = results.flatMap((r) => r.issues);
    expect(allIssues.some((i) => i.includes('Maria: sequência superior a 5 dias consecutivos'))).toBe(true);
    expect(allIssues.some((i) => i.includes('Pedro: sequência superior a 5 dias consecutivos'))).toBe(false);
  });
});
