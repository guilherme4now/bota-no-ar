import { describe, expect, it } from 'vitest';
import { detectRuleConflicts } from '../lib/scale-feasibility';
import { generatePlan } from '../lib/scale-generator';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import { makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { setupAnswersSchema } from '../lib/scale-setup';
import {
  auditUnionCompliance,
  calculateOvertime,
  effectiveCltMinutes,
  hasNightExtensionAfter5am,
} from '../lib/scale-union-compliance';

const emp1 = '11111111-1111-4111-8111-111111111111';
const emp2 = '22222222-2222-4222-8222-222222222222';
const shiftId = '33333333-3333-4333-8333-333333333333';

describe('Onda 2 — Sunday rotation, CLT night overtime, Súmula 60 II TST & rule conflict warnings', () => {
  it('rotates Sundays across the month so no employee works back-to-back Sundays when sunday_rotation_max_weeks=2', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Atendimento'],
      shifts: [{ id: shiftId, name: 'Comercial', sector: 'Atendimento', start: '08:00', end: '17:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftId, minimum: 1, ideal: 1 })),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shiftId], [emp2]: [shiftId] },
      union_cct: { sunday_rotation_max_weeks: 2 },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Ana', active: true },
        { id: emp2, display_name: 'Bruno', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const month = generateMonthlyPlan('2026-11', ctx, 0);
    expect(month.issues).toEqual([]);
    const sundayCheck = month.unionAudit.checks.find((c) => c.id === 'sunday_rotation');
    expect(sundayCheck?.status).toBe('passed');

    const sundays = month.dates.filter((d) => new Date(`${d}T12:00:00`).getDay() === 0);
    expect(sundays.length).toBeGreaterThanOrEqual(4);
    for (const empId of [emp1, emp2]) {
      let streak = 0;
      for (const sun of sundays) {
        const worked = month.allAssignments.some((a) => a.employee_id === empId && a.date === sun);
        streak = worked ? streak + 1 : 0;
        expect(streak).toBeLessThanOrEqual(1);
      }
    }
  });

  it('flags consecutive Sunday streak violations in auditUnionCompliance', () => {
    const shift = { id: shiftId, name: 'Dia', sector: 'Loja', start: '08:00', end: '17:00', pause: 60 };
    const dates = ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22'];
    const assignments = dates.slice(0, 3).map((d) => makeAssignment(emp1, shift, d, 'America/Sao_Paulo'));

    const report = auditUnionCompliance(
      assignments,
      dates,
      [{ id: emp1, display_name: 'Carlos' }],
      {},
      undefined,
      { timezone: 'America/Sao_Paulo', sundayRotationMaxWeeks: 3 },
    );
    const sundayCheck = report.checks.find((c) => c.id === 'sunday_rotation');
    expect(sundayCheck?.status).toBe('warning');
    expect(sundayCheck?.description).toContain('Rodízio dominical excedido');
    expect(sundayCheck?.affectedEmployees).toContain('Carlos');
  });

  it('counts CLT Art. 73 §1º reduced night hours in effectiveCltMinutes and calculateOvertime', () => {
    const extendedNight = { id: shiftId, name: 'Noturno Longo', sector: 'Portaria', start: '22:00', end: '07:00', pause: 60 };
    const a = makeAssignment(emp1, extendedNight, '2026-11-23', 'America/Sao_Paulo');
    // Clock worked = 8h (480m), but 6h net night -> 411m + 120m day = 531m CLT (51m overtime over 8h contract)
    expect(effectiveCltMinutes(a, 'America/Sao_Paulo')).toBe(531);

    const ot = calculateOvertime(
      [a],
      [{ id: emp1, display_name: 'Carlos' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      'America/Sao_Paulo',
    );
    expect(ot[emp1]?.totalWorkedMinutes).toBe(531);
    expect(ot[emp1]?.overtimeWeekdayMinutes).toBe(51);
  });

  it('detects Súmula 60 II TST night extension past 05:00 without false positives on shifts ending at 05:00', () => {
    const shiftTo6 = makeAssignment(
      emp1,
      { id: shiftId, name: 'Noite 06h', sector: 'Portaria', start: '22:00', end: '06:00', pause: 60 },
      '2026-11-23',
      'America/Sao_Paulo',
    );
    const shiftTo5 = makeAssignment(
      emp1,
      { id: shiftId, name: 'Portaria 05h', sector: 'Portaria', start: '22:36', end: '05:00', pause: 60 },
      '2026-11-23',
      'America/Sao_Paulo',
    );

    expect(hasNightExtensionAfter5am(shiftTo6.starts_at, shiftTo6.ends_at, 'America/Sao_Paulo', shiftTo6.break_minutes)).toBe(true);
    expect(hasNightExtensionAfter5am(shiftTo5.starts_at, shiftTo5.ends_at, 'America/Sao_Paulo', shiftTo5.break_minutes)).toBe(false);

    const reportWithExt = auditUnionCompliance([shiftTo6], ['2026-11-23'], [{ id: emp1, display_name: 'Carlos' }]);
    expect(reportWithExt.checks.find((c) => c.id === 'night_extension_sumula_60')?.lawArticle).toBe('Súmula 60 II TST');

    const reportNoExt = auditUnionCompliance([shiftTo5], ['2026-11-23'], [{ id: emp1, display_name: 'Carlos' }]);
    expect(reportNoExt.checks.find((c) => c.id === 'night_extension_sumula_60')).toBeUndefined();
  });

  it('detects and reports conflicts between legacy scale_rules and Wizard settings', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      daily_minutes: 528,
      weekly_minutes: 2640,
      sectors: ['Loja'],
      shifts: [{ id: shiftId, name: 'Dia', sector: 'Loja', start: '08:00', end: '17:48', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shiftId, minimum: 1, ideal: 1 })),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shiftId], [emp2]: [shiftId] },
    });

    const conflicts = detectRuleConflicts(answers, { daily: 480, weekly: 2400, restDay: 'domingo' });
    expect(conflicts).toHaveLength(3);
    expect(conflicts[0]).toContain('limita a jornada diária a 8h');
    expect(conflicts[1]).toContain('limita a jornada semanal a 40h');
    expect(conflicts[2]).toContain('bloqueia trabalho aos domingos');

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Ana', active: true },
        { id: emp2, display_name: 'Bruno', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'domingo' },
    };

    expect(() => generatePlan('2026-11-23', ctx)).toThrow(/aba Regras da unidade/);
  });
});
