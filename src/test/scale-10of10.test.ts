import { describe, expect, it } from 'vitest';
import { generatePlan } from '../lib/scale-generator';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import { makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { setupAnswersSchema } from '../lib/scale-setup';
import { applySubstitute, findEligibleSubstitutes, swapCellAssignments } from '../lib/scale-substitutes';
import { auditUnionCompliance } from '../lib/scale-union-compliance';

const emp1 = '11111111-1111-4111-8111-111111111111';
const emp2 = '22222222-2222-4222-8222-222222222222';
const emp3 = '33333333-3333-4333-8333-333333333333';
const shiftEarlyId = '44444444-4444-4444-8444-444444444441';
const shiftLateId = '44444444-4444-4444-8444-444444444442';

describe('10/10 Escala 5x2 — 35h DSR in solver, per-employee CLT Art. 386, legal substitutes & shift swap', () => {
  it('blocks <35h DSR+interjourney combinations across an off day directly inside the LP solver (Súmula 110 TST)', () => {
    // Colaborador com dois turnos (Abertura 07:00-16:00 e Fechamento 13:00-22:00).
    // Se trabalhou sábado fechamento (terminando às 22:00) e folgou domingo, o solver NÃO pode escalá-lo segunda às 07:00 (33h < 35h).
    const shiftEarly = { id: shiftEarlyId, name: 'Abertura', sector: 'Loja', start: '07:00', end: '16:00', pause: 60 };
    const shiftLate = { id: shiftLateId, name: 'Fechamento', sector: 'Loja', start: '13:00', end: '22:00', pause: 60 };
    const prevSat = makeAssignment(emp1, shiftLate, '2026-11-21', 'America/Sao_Paulo');

    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Loja'],
      shifts: [shiftEarly, shiftLate],
      coverage: [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
        { day, shift_id: shiftEarlyId, minimum: 1, ideal: 1 },
        { day, shift_id: shiftLateId, minimum: 1, ideal: 1 },
      ]),
      employee_ids: [emp1, emp2, emp3],
      employee_shifts: {
        [emp1]: [shiftEarlyId, shiftLateId], // prefere Abertura, mas sábado fez Fechamento!
        [emp2]: [shiftEarlyId, shiftLateId],
        [emp3]: [shiftEarlyId, shiftLateId],
      },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Carlos', active: true },
        { id: emp2, display_name: 'Bruna', active: true },
        { id: emp3, display_name: 'Diego', active: true },
      ],
      existing: [
        {
          employee_id: emp1,
          starts_at: prevSat.starts_at,
          ends_at: prevSat.ends_at,
          break_minutes: prevSat.break_minutes,
          status: 'published',
        },
      ],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const plan = generatePlan('2026-11-23', ctx, 0, 0);
    // Na segunda-feira (2026-11-23), emp1 NÃO pode estar no turno Abertura (07:00), pois 22:00 sáb -> 07:00 seg = 33h < 35h!
    const emp1Mon = plan.assignments.find((a) => a.employee_id === emp1 && a.date === '2026-11-23');
    expect(emp1Mon?.shift_id).not.toBe(shiftEarlyId);

    // E toda a semana gerada deve passar 100% na auditoria de 35h DSR!
    const audit = auditUnionCompliance(
      [prevSat, ...plan.assignments],
      ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'],
      ctx.employees,
      {},
      ctx.rules,
      { timezone: 'America/Sao_Paulo' },
    );
    expect(audit.checks.find((c) => c.id === 'dsr_35h')?.status).toBe('passed');
  });

  it('enforces per-employee CLT Art. 386 1x1 Sunday rotation even when unit rule is 1 every 4 weeks', () => {
    const shift = { id: shiftEarlyId, name: 'Comercial', sector: 'Loja', start: '08:00', end: '17:00', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Loja'],
      shifts: [shift],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftEarlyId, minimum: 1, ideal: 1 })),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shiftEarlyId], [emp2]: [shiftEarlyId] },
      employees_config: {
        [emp1]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40, sunday_rotation_1x1: true },
        [emp2]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40, sunday_rotation_1x1: false },
      },
      union_cct: { sunday_rotation_max_weeks: 4 }, // unidade permite 3 seguidos, mas emp1 tem Art. 386 1x1!
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Ana (Art. 386)', active: true },
        { id: emp2, display_name: 'Marcos', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const month = generateMonthlyPlan('2026-11', ctx, 0);
    const sundays = month.dates.filter((d) => new Date(`${d}T12:00:00`).getDay() === 0);
    let anaStreak = 0;
    for (const sun of sundays) {
      const worked = month.allAssignments.some((a) => a.employee_id === emp1 && a.date === sun);
      anaStreak = worked ? anaStreak + 1 : 0;
      expect(anaStreak).toBeLessThanOrEqual(1);
    }
    expect(month.unionAudit.checks.find((c) => c.id === 'sunday_rotation')?.status).toBe('passed');
  });

  it('finds legal substitutes for an absent shift and swaps cells cleanly without breaking CLT rest', () => {
    const shiftEarly = { id: shiftEarlyId, name: 'Abertura', sector: 'Loja', start: '07:00', end: '16:00', pause: 60 };
    const shiftLate = { id: shiftLateId, name: 'Fechamento', sector: 'Loja', start: '13:00', end: '22:00', pause: 60 };

    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Loja'],
      shifts: [shiftEarly, shiftLate],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftEarlyId, minimum: 1, ideal: 1 })),
      employee_ids: [emp1, emp2, emp3],
      employee_shifts: { [emp1]: [shiftEarlyId], [emp2]: [shiftEarlyId], [emp3]: [shiftEarlyId] },
      employees_config: {
        [emp1]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
        [emp2]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
        [emp3]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
      },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Ana', active: true },
        { id: emp2, display_name: 'Bruno', active: true },
        { id: emp3, display_name: 'Carla', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      vacations: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          employee_id: emp3,
          start_date: '2026-11-23',
          end_date: '2026-11-30',
          status: 'approved',
          note: '',
          version: 1,
        },
      ],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const target = makeAssignment(emp1, shiftEarly, '2026-11-25', 'America/Sao_Paulo');
    const all = [
      target,
      // Bruno está livre na quarta (25/11), mas trabalhou terça (24/11) no turno normal (sem conflito 11h)
      makeAssignment(emp2, shiftEarly, '2026-11-24', 'America/Sao_Paulo'),
    ];

    const candidates = findEligibleSubstitutes(target, all, ctx);
    const bruno = candidates.find((x) => x.employeeId === emp2);
    const carla = candidates.find((x) => x.employeeId === emp3);
    expect(bruno?.eligible).toBe(true);
    expect(bruno?.generatesOvertime).toBe(false);
    expect(carla?.eligible).toBe(false);
    expect(carla?.reason).toContain('férias');

    const replaced = applySubstitute(all, target, emp2, ctx);
    expect(replaced.some((a) => a.employee_id === emp2 && a.date === '2026-11-25')).toBe(true);
    expect(replaced.some((a) => a.employee_id === emp1 && a.date === '2026-11-25')).toBe(false);

    const swapped = swapCellAssignments(all, emp1, '2026-11-25', emp2, '2026-11-25', ctx);
    expect(swapped.some((a) => a.employee_id === emp2 && a.date === '2026-11-25')).toBe(true);
    expect(swapped.some((a) => a.employee_id === emp1 && a.date === '2026-11-25')).toBe(false);
  });
});
