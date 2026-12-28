import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { setupAnswersSchema } from '../lib/scale-setup';
import { analyzePlan, makeAssignment, netMinutes, type PlanningContext } from '../lib/scale-planning';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import {
  buildEmployeeScheduleSheets,
  explainPlanDistribution,
  buildStrategicContextBrief,
  generateBestEffortPlan,
  optimizeScaleStrategically,
} from '../lib/scale-strategy';
import ScalePlanPreview from '../legacy/ScalePlanPreview';

const EMP_1 = '11111111-1111-4111-8111-111111111111';
const EMP_2 = '22222222-2222-4222-8222-222222222222';
const EMP_3 = '33333333-3333-4333-8333-333333333333';
const SHIFT_A = 'aaaa1111-1111-4111-8111-111111111111';
const SHIFT_B = 'bbbb2222-2222-4222-8222-222222222222';
const SHIFT_C = 'cccc3333-3333-4333-8333-333333333333';

const MONDAY = '2026-12-21';

function baseRules() {
  return {
    daily: 504, // 8h24 (EC 141/2026 42h/sem)
    weekly: 2520,
    rest: 660, // 11h CLT Art. 66
    pause: 60, // 60min CLT Art. 71
    weeklyRest: 1440,
    restDay: 'flexible',
  };
}

describe('Strategic Zero-Hire Scale Optimization Engine', () => {
  it('distinguishes approved full-day absence from rest and uses persisted shift times rather than edited templates', () => {
    const shift={id:SHIFT_A,name:'Dia',sector:'Geral',start:'08:00',end:'17:00',pause:60};
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({ employee_ids:[EMP_1], shifts:[{...shift,start:'09:00',end:'18:00'}], operating_days:[0,1,2,3,4],sectors:['Geral'] }),
      employees:[{id:EMP_1,display_name:'Ana',active:true}], existing:[],availability:[],
      absences:[{requester_employee_id:EMP_1,request_type:'time_off',requested_starts_at:'2026-12-21T03:00:00Z',requested_ends_at:'2026-12-22T03:00:00Z'}],
      rules:baseRules(),timezone:'America/Sao_Paulo',setup_version:1,
    };
    const rows=[makeAssignment(EMP_1,shift,'2026-12-22',ctx.timezone)];
    const sheet=buildEmployeeScheduleSheets(rows,['2026-12-21','2026-12-22','2026-12-23'],ctx)[0]!;
    expect(sheet).toMatchObject({workedDaysCount:1,absenceDaysCount:1,offDaysCount:1,typicalEntry:'08:00',typicalExit:'17:00'});
    expect(sheet.offDays[0]?.reason).toBe('ausencia');
  });
  it('diagnoses meets_operation with 0 hires, clear rationale, and complete per-employee sheets when current setup works', () => {
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4],
        sectors: ['Atendimento'],
        shifts: [{ id: SHIFT_A, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 }],
        employee_ids: [EMP_1],
        employee_shifts: { [EMP_1]: [SHIFT_A] },
        employees_config: {
          [EMP_1]: { sector: 'Atendimento', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
      }),
      employees: [{ id: EMP_1, display_name: 'Ana Paula', active: true }],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const report = optimizeScaleStrategically(MONDAY, ctx);
    expect(report.status).toBe('meets_operation');
    expect(report.minimumAdditionalHiresIfRequired).toBe(0);
    expect(report.bestZeroHireScenario.coveragePercent).toBe(100);
    expect(report.strategicReasons.length).toBeGreaterThanOrEqual(3);
    expect(report.employeeSheets).toHaveLength(1);

    const sheet = report.employeeSheets[0]!;
    expect(sheet.displayName).toBe('Ana Paula');
    expect(sheet.workedDaysCount).toBe(5);
    expect(sheet.offDaysCount).toBe(2);
    expect(sheet.typicalEntry).toBe('08:00');
    expect(sheet.typicalExit).toBe('17:24');
    expect(sheet.typicalBreakMinutes).toBe(60);
    expect(sheet.workedDays[0]?.breakWindow).toContain('60 min');
  });

  it('Tier 1: solves same-sector shift bottleneck with ZERO hires by enabling shift rotation within the same sector', () => {
    // 2 employees in Loja, 2 shifts (Manhã e Tarde) Mon-Fri (10 slots/week = exact capacity of 2x5),
    // but BOTH employees are currently pinned ONLY to Manhã!
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4],
        sectors: ['Loja'],
        shifts: [
          { id: SHIFT_A, name: 'Manhã', sector: 'Loja', start: '07:00', end: '16:24', pause: 60 },
          { id: SHIFT_B, name: 'Tarde', sector: 'Loja', start: '12:00', end: '21:24', pause: 60 },
        ],
        employee_ids: [EMP_1, EMP_2],
        employee_shifts: {
          [EMP_1]: [SHIFT_A],
          [EMP_2]: [SHIFT_A],
        },
        employees_config: {
          [EMP_1]: { sector: 'Loja', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
          [EMP_2]: { sector: 'Loja', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        coverage: [0, 1, 2, 3, 4].flatMap((day) => [
          { day, shift_id: SHIFT_A, minimum: 1, ideal: 1 },
          { day, shift_id: SHIFT_B, minimum: 1, ideal: 1 },
        ]),
      }),
      employees: [
        { id: EMP_1, display_name: 'Carlos', active: true },
        { id: EMP_2, display_name: 'Beatriz', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const report = optimizeScaleStrategically(MONDAY, ctx);
    expect(report.status).toBe('meets_with_reorganization');
    expect(report.bestZeroHireScenario.tier).toBe(1);
    expect(report.bestZeroHireScenario.meetsOperation).toBe(true);
    expect(report.bestZeroHireScenario.hiresNeeded).toBe(0);
    expect(report.hiresAvoided).toBeGreaterThanOrEqual(1);
    expect(report.bestZeroHireScenario.planResult.issues).toEqual([]);
    expect(report.bestZeroHireScenario.planResult.assignments).toHaveLength(10);
  });

  it('Tier 2: resolves conflicting fixed rest days by switching to intelligent rotating rest with ZERO hires', () => {
    // 2 employees, Mon-Sat (6 days), 1 shift/day (6 slots <= 10 capacity),
    // but both employees have fixed rest on Monday (0) and Sunday (6) -> Monday has 0 people!
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4, 5],
        rest_mode: 'fixed',
        fixed_rest_days: {
          [EMP_1]: [0, 6],
          [EMP_2]: [0, 6],
        },
        sectors: ['Balcão'],
        shifts: [{ id: SHIFT_A, name: 'Integral', sector: 'Balcão', start: '08:00', end: '17:24', pause: 60 }],
        employee_ids: [EMP_1, EMP_2],
        employee_shifts: {
          [EMP_1]: [SHIFT_A],
          [EMP_2]: [SHIFT_A],
        },
        coverage: [0, 1, 2, 3, 4, 5].map((day) => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
      }),
      employees: [
        { id: EMP_1, display_name: 'Diego', active: true },
        { id: EMP_2, display_name: 'Elisa', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const report = optimizeScaleStrategically(MONDAY, ctx);
    expect(report.status).toBe('meets_with_reorganization');
    expect(report.bestZeroHireScenario.tier).toBe(2);
    expect(report.bestZeroHireScenario.meetsOperation).toBe(true);
    expect(report.bestZeroHireScenario.changes.restModeSwitchedToVariable).toBe(true);
    expect(report.bestZeroHireScenario.recommendedContext.answers.rest_mode).toBe('variable');
    expect(report.bestZeroHireScenario.planResult.issues).toEqual([]);
  });

  it('Tier 3: reorganizes fragmented shift hours significantly (CLT Art. 71 up to 2h break) to cover 08:00-18:00 Mon-Sat with 2 employees and ZERO hires', () => {
    // Store operates Mon-Sat 08:00-18:00 (10h gross).
    // Currently configured with 2 shifts/day (12 slots/week), impossible for 2 employees on 5x2 (max 10 slots/week).
    // Rebuilding into 1 compact CLT Art. 71 shift (08:00-18:00, pause 120min = 8h net <= 8h24 daily limit) reduces demand to 6 slots/week -> 100% feasible with 0 hires!
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4, 5],
        operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          enabled: day <= 5,
          intervals: [{ start: '08:00', end: '18:00' }],
        })),
        sectors: ['Vendas'],
        shifts: [
          { id: SHIFT_A, name: 'Abertura', sector: 'Vendas', start: '08:00', end: '16:24', pause: 60 },
          { id: SHIFT_B, name: 'Fechamento', sector: 'Vendas', start: '09:36', end: '18:00', pause: 60 },
        ],
        employee_ids: [EMP_1, EMP_2],
        employee_shifts: {
          [EMP_1]: [SHIFT_A],
          [EMP_2]: [SHIFT_B],
        },
        coverage: [0, 1, 2, 3, 4, 5].flatMap((day) => [
          { day, shift_id: SHIFT_A, minimum: 1, ideal: 1 },
          { day, shift_id: SHIFT_B, minimum: 1, ideal: 1 },
        ]),
      }),
      employees: [
        { id: EMP_1, display_name: 'Fernanda', active: true },
        { id: EMP_2, display_name: 'Gabriel', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const report = optimizeScaleStrategically(MONDAY, ctx);
    expect(report.status).toBe('meets_with_reorganization');
    expect(report.bestZeroHireScenario.tier).toBe(3);
    expect(report.bestZeroHireScenario.meetsOperation).toBe(true);
    expect(report.bestZeroHireScenario.changes.shiftsRebuilt).toBe(true);
    expect(report.bestZeroHireScenario.hiresNeeded).toBe(0);
    expect(report.bestZeroHireScenario.planResult.issues).toEqual([]);
    // Verify CLT Art. 71 break compliance (60..120min) and daily/weekly limits
    for (const a of report.bestZeroHireScenario.planResult.assignments) {
      expect(a.break_minutes).toBeGreaterThanOrEqual(60);
      expect(a.break_minutes).toBeLessThanOrEqual(120);
      expect(netMinutes(a)).toBeLessThanOrEqual(504);
    }
  });

  it('Tier 4 (opt not to hire): never crashes or breaks CLT when 100% coverage is mathematically impossible; maximizes coverage with existing team and diagnoses structural deficit', () => {
    // 24h operation (3 shifts x 7 days = 21 slots/week) with only 3 registered employees on 5x2 (max 15 slots/week).
    // Even with optimal reorganization, 15 < 21 -> structural deficit of 6 slots/week.
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 480,
        weekly_minutes: 2400,
        operating_days: [0, 1, 2, 3, 4, 5, 6],
        operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          enabled: true,
          intervals: [{ start: '00:00', end: '24:00' }],
        })),
        sectors: ['Portaria'],
        shifts: [
          { id: SHIFT_A, name: 'Manhã', sector: 'Portaria', start: '06:00', end: '14:00', pause: 60 },
          { id: SHIFT_B, name: 'Tarde', sector: 'Portaria', start: '14:00', end: '22:00', pause: 60 },
          { id: SHIFT_C, name: 'Noite', sector: 'Portaria', start: '22:00', end: '06:00', pause: 60 },
        ],
        employee_ids: [EMP_1, EMP_2, EMP_3],
        employee_shifts: {
          [EMP_1]: [SHIFT_A],
          [EMP_2]: [SHIFT_B],
          [EMP_3]: [SHIFT_C],
        },
        employees_config: {
          [EMP_1]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
          [EMP_2]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40, sunday_rotation_1x1: true },
          [EMP_3]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
        },
        coverage: [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
          { day, shift_id: SHIFT_A, minimum: 1, ideal: 1 },
          { day, shift_id: SHIFT_B, minimum: 1, ideal: 1 },
          { day, shift_id: SHIFT_C, minimum: 1, ideal: 1 },
        ]),
      }),
      employees: [
        { id: EMP_1, display_name: 'João', active: true },
        { id: EMP_2, display_name: 'Maria', active: true },
        { id: EMP_3, display_name: 'Pedro', active: true },
      ],
      existing: [
        // Maria worked previous Sunday -> Art. 386 MUST give her Sunday off!
        {
          employee_id: EMP_2,
          starts_at: '2026-12-20T17:00:00.000Z',
          ends_at: '2026-12-21T01:00:00.000Z',
          break_minutes: 60,
          status: 'published',
        },
      ],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { ...baseRules(), daily: 480, weekly: 2400 },
    };

    const report = optimizeScaleStrategically(MONDAY, ctx);
    expect(report.status).toBe('structural_deficit');
    expect(report.bestZeroHireScenario.tier).toBe(4);
    expect(report.bestZeroHireScenario.planResult.assignments.length).toBeGreaterThanOrEqual(12);
    expect(report.bestZeroHireScenario.planResult.assignments.length).toBeLessThanOrEqual(15);
    expect(report.bestZeroHireScenario.uncoveredSlots.length).toBeGreaterThan(0);
    expect(report.operationalAlternativesBeforeHiring.length).toBeGreaterThanOrEqual(2);

    // Every registered employee must strictly respect 5x2 (<= 5 workdays) and weekly limit (<= 40h)
    for (const sheet of report.employeeSheets) {
      expect(sheet.workedDaysCount).toBeLessThanOrEqual(5);
      expect(sheet.totalNetMinutes).toBeLessThanOrEqual(2400);
    }
    // Maria (Art. 386 worked last Sunday) MUST NOT work Sunday 2026-12-27
    const mariaSheet = report.employeeSheets.find((s) => s.employeeId === EMP_2)!;
    expect(mariaSheet.workedDays.some((d) => d.date === '2026-12-27')).toBe(false);
    // No CLT rest/hours violations in best-effort plan (only coverage deficit issues)
    const nonCoverageIssues = report.bestZeroHireScenario.planResult.issues.filter(
      (i) => !i.includes('cobertura mínima') && !i.includes('exige'),
    );
    expect(nonCoverageIssues).toEqual([]);
  });

  it('generates real-time strategic brief for AI agents', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      daily_minutes: 504,
      weekly_minutes: 2520,
      operating_days: [0, 1, 2, 3, 4],
      sectors: ['Caixa'],
      shifts: [{ id: SHIFT_A, name: 'Comercial', sector: 'Caixa', start: '08:00', end: '17:24', pause: 60 }],
      employee_ids: [EMP_1],
      employee_shifts: { [EMP_1]: [SHIFT_A] },
      coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
    });
    const brief = buildStrategicContextBrief(answers, [{ id: EMP_1, display_name: 'Lucas', active: true }]);
    expect(brief).toContain('DIAGNÓSTICO ESTRATÉGICO EM TEMPO REAL');
    expect(brief).toContain('ZERO contratações');
  });

  it('ScalePlanPreview renders strategic rationale and complete per-employee view with entry, exit, break, worked days, and rest days', () => {
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4],
        sectors: ['Atendimento'],
        shifts: [{ id: SHIFT_A, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 }],
        employee_ids: [EMP_1],
        employee_shifts: { [EMP_1]: [SHIFT_A] },
        employees_config: {
          [EMP_1]: { sector: 'Atendimento', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
      }),
      employees: [{ id: EMP_1, display_name: 'Mariana Souza', active: true }],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };
    const plan = generateBestEffortPlan(MONDAY, ctx);
    const sheets = buildEmployeeScheduleSheets(plan.assignments, [
      '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27',
    ], ctx);
    expect(sheets[0]?.workedDaysCount).toBe(5);

    render(
      <ScalePlanPreview
        summary={plan}
        context={ctx}
        monday={MONDAY}
        locked={false}
        published={false}
        defaultViewMode="employee"
        onChange={() => {}}
      />,
    );

    expect(screen.getByText(/Como esta proposta foi avaliada/i)).toBeInTheDocument();
    const sheetSection = screen.getByLabelText(/Escala organizada por colaborador/i);
    expect(sheetSection).toHaveTextContent(/Mariana Souza/i);
    expect(sheetSection).toHaveTextContent(/Entrada \/ Saída/i);
    expect(sheetSection).toHaveTextContent(/08:00–17:24/i);
    expect(sheetSection).toHaveTextContent(/60 min/i);
    expect(sheetSection).toHaveTextContent(/Dias trabalhados/i);
    expect(sheetSection).toHaveTextContent(/Dias de folga/i);

    // Switching to Grade por Dia works cleanly
    fireEvent.click(screen.getByRole('button', { name: /Grade por Dia/i }));
    expect(screen.getByText(/Colaborador \/ Resumo/i)).toBeInTheDocument();
  });

  it('generateMonthlyPlan falls back to best-effort CLT assignments instead of returning all Folga when minimum coverage exceeds team capacity', () => {
    // 2 employees (capacity 10 slots/week) vs minimum 2 people/day for 7 days (14 slots/week)
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4, 5, 6],
        sectors: ['Atendimento'],
        shifts: [{ id: SHIFT_A, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 }],
        employee_ids: [EMP_1, EMP_2],
        employee_shifts: { [EMP_1]: [SHIFT_A], [EMP_2]: [SHIFT_A] },
        employees_config: {
          [EMP_1]: { sector: 'Atendimento', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
          [EMP_2]: { sector: 'Atendimento', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: SHIFT_A, minimum: 2, ideal: 2 })),
      }),
      employees: [
        { id: EMP_1, display_name: 'Ana Silva', active: true },
        { id: EMP_2, display_name: 'Bruno Lima', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const month = generateMonthlyPlan('2026-12', ctx, 0);
    expect(month.usedBestEffortFallback).toBe(true);
    // Must populate real shifts across the month instead of leaving everyone as "Folga"
    expect(month.allAssignments.length).toBeGreaterThanOrEqual(30);
    expect(month.totalMinutes).toBeGreaterThan(0);
    // Coverage must reflect actual shortfall (< 100%, not falsely 100%)
    expect(month.overallCoveragePercent).toBeGreaterThan(0);
    expect(month.overallCoveragePercent).toBeLessThan(100);
  });

  it('ScalePlanPreview grid shows shift hours prominently and preserves assigned shifts outside employee_shifts', () => {
    const shiftA = { id: SHIFT_A, name: 'Manhã', sector: 'Loja', start: '08:00', end: '17:24', pause: 60 };
    const shiftB = { id: SHIFT_B, name: 'Tarde', sector: 'Loja', start: '12:00', end: '21:24', pause: 60 };
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2',
        daily_minutes: 504,
        weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4],
        sectors: ['Loja'],
        shifts: [shiftA, shiftB],
        employee_ids: [EMP_1],
        // Only SHIFT_A is in employee_shifts, but Monday assignment uses SHIFT_B
        employee_shifts: { [EMP_1]: [SHIFT_A] },
        employees_config: {
          [EMP_1]: { sector: 'Loja', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
      }),
      employees: [{ id: EMP_1, display_name: 'Carla Mendes', active: true }],
      existing: [],
      availability: [],
      absences: [],
      vacations: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: baseRules(),
    };

    const assignments = [makeAssignment(EMP_1, shiftB, MONDAY, ctx.timezone)];
    const summary = analyzePlan(assignments, MONDAY, ctx);

    render(
      <ScalePlanPreview
        summary={summary}
        context={ctx}
        monday={MONDAY}
        locked={false}
        published={false}
        defaultViewMode="grid"
        onChange={() => {}}
      />,
    );

    // Both mobile and desktop selects must keep SHIFT_B selected (not silently fall back to Folga) and show its hours
    const mondaySelects = screen.getAllByLabelText(`Carla Mendes em ${MONDAY}`) as HTMLSelectElement[];
    expect(mondaySelects.length).toBeGreaterThanOrEqual(1);
    for (const sel of mondaySelects) {
      expect(sel.value).toBe(SHIFT_B);
      expect(sel.selectedOptions[0]?.textContent).toContain('12:00–21:24');
    }

    // Coverage footer shows shift hours and headcount per day
    const tfoot = screen.getByLabelText('Cobertura por dia e turno');
    expect(tfoot).toHaveTextContent('08:00–17:24');
    expect(tfoot).toHaveTextContent('1 pessoa no dia');
  });

  it('uses one period for the diagnosis and overtime, and never claims legal certification', () => {
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2', daily_minutes: 504, weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4], sectors: ['Atendimento'],
        shifts: [{ id: SHIFT_A, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 }],
        employee_ids: [EMP_1], employee_shifts: { [EMP_1]: [SHIFT_A] },
        coverage: [0, 1, 2, 3, 4].map(day => ({ day, shift_id: SHIFT_A, minimum: 1, ideal: 1 })),
      }),
      employees: [{ id: EMP_1, display_name: 'Mariana', active: true }],
      existing: [], availability: [], absences: [], vacations: [],
      timezone: 'America/Sao_Paulo', setup_version: 1, rules: baseRules(),
    };
    const dates = ['2026-12-01', '2026-12-02'];
    const shift = ctx.answers.shifts[0]!;
    const outside = makeAssignment(EMP_1, shift, '2026-11-30', ctx.timezone);
    const summary = {
      ...analyzePlan([], '2026-11-30', ctx),
      assignments: [{ ...outside, ends_at: new Date(Date.parse(outside.ends_at) + 2 * 3600000).toISOString() }],
      coverage: [
        { date: '2026-11-30', shift_id: SHIFT_A, actual: 0, minimum: 9, ideal: 9 },
        { date: dates[0]!, shift_id: SHIFT_A, actual: 0, minimum: 1, ideal: 1 },
      ],
      coverage_percent: 0,
    };
    const diagnosis = explainPlanDistribution(summary, ctx, dates);
    expect(diagnosis.metrics.overtimeHours).toBe(0);
    expect(diagnosis.summary).toContain('Faltam 1 alocação(ões) mínima(s) no período');
    expect(diagnosis.reasons.join(' ')).not.toMatch(/100% aderente|horas extras minimizadas/i);
    render(<ScalePlanPreview summary={summary} context={ctx} monday="2026-11-30" datesOverride={dates} isMonthly locked published={false} onChange={() => {}} />);
    expect(screen.getByText('Horas extras estimadas no período: 0h.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grade por Dia' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('navigates a monthly result by week and applies the same shift filter to Kanban days and cards', () => {
    const ctx: PlanningContext = {
      answers: setupAnswersSchema.parse({
        model: '5x2', daily_minutes: 504, weekly_minutes: 2520,
        operating_days: [0, 1, 2, 3, 4], sectors: ['Atendimento'],
        shifts: [
          { id: SHIFT_A, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 },
          { id: SHIFT_B, name: 'Tarde', sector: 'Atendimento', start: '12:00', end: '21:24', pause: 60 },
        ],
        employee_ids: [EMP_1], employee_shifts: { [EMP_1]: [SHIFT_A, SHIFT_B] },
        coverage: [0, 1, 2, 3, 4].flatMap(day => [SHIFT_A, SHIFT_B].map(shift_id => ({ day, shift_id, minimum: 1, ideal: 1 }))),
      }),
      employees: [{ id: EMP_1, display_name: 'Mariana', active: true }],
      existing: [], availability: [], absences: [], vacations: [],
      timezone: 'America/Sao_Paulo', setup_version: 1, rules: baseRules(),
    };
    const dates = ['2026-12-01', '2026-12-07'];
    const summary = {
      ...analyzePlan([], '2026-11-30', ctx),
      coverage: dates.flatMap(date => [
        { date, shift_id: SHIFT_A, actual: 1, minimum: 1, ideal: 1 },
        { date, shift_id: SHIFT_B, actual: 0, minimum: 1, ideal: 1 },
      ]),
      coverage_percent: 50,
    };
    render(<ScalePlanPreview summary={summary} context={ctx} monday="2026-11-30" datesOverride={dates} isMonthly locked={false} published={false} onChange={() => {}} />);
    const weeks = screen.getByRole('group', { name: 'Selecionar semana do mês' });
    fireEvent.click(within(weeks).getByRole('button', { name: '07/12 – 07/12' }));
    expect(within(weeks).getByRole('button', { name: '07/12 – 07/12' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
    const board = screen.getByLabelText('Kanban de cobertura');
    expect(within(board).getByText('07/12/2026 · 2 turno(s)')).toBeInTheDocument();
    expect(within(board).getByText('Precisa de cobertura')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filtrar por turno'), { target: { value: SHIFT_A } });
    expect(within(board).getByText('07/12/2026 · 1 turno(s)')).toBeInTheDocument();
    expect(within(board).queryByText('Precisa de cobertura')).not.toBeInTheDocument();
    expect(within(board).getByText('Todos os turnos exibidos atendidos')).toBeInTheDocument();
    fireEvent.click(within(board).getByRole('button', { name: 'Editar na grade' }));
    expect(screen.getByRole('button', { name: 'Grade por Dia' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(weeks).getByRole('button', { name: '07/12 – 07/12' })).toHaveAttribute('aria-pressed', 'true');
  });
});
