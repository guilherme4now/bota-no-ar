import { describe, expect, it } from 'vitest';
import { setupAnswersSchema } from '../lib/scale-setup';
import { analyzePlan, assignmentAllowed, employeeEffectiveLimits, makeAssignment, weekDates, type PlanningContext } from '../lib/scale-planning';
import { generatePlan } from '../lib/scale-generator';
import { auditUnionCompliance, calculateNightReducedMinutes, calculateOvertime } from '../lib/scale-union-compliance';

const employee = '11111111-1111-4111-8111-111111111111';
const shift = '22222222-2222-4222-8222-222222222222';
function context(): PlanningContext {
  return {
    answers: setupAnswersSchema.parse({
      sectors: ['Operação'], operating_days: [0, 1, 2, 3],
      shifts: [{ id: shift, name: 'Dia', sector: 'Operação', start: '08:00', end: '18:00', pause: 60 }],
      employee_ids: [employee], employee_shifts: { [employee]: [shift] },
      employees_config: { [employee]: { sector: 'Operação', regime: 'scale_4x3_36h', daily_hours: 9, weekly_hours: 36 } },
      coverage: [0, 1, 2, 3].map(day => ({ day, shift_id: shift, minimum: 1, ideal: 1 })),
    }),
    employees: [{ id: employee, display_name: 'Teste', active: true }],
    existing: [], availability: [], absences: [], timezone: 'America/Sao_Paulo', setup_version: 1,
    rules: { daily: 540, weekly: 2160, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
  };
}

describe('Scale audit regressions', () => {
  it('counts exactly ten night minutes when a shift crosses 22h in São Paulo', () => {
    expect(calculateNightReducedMinutes('2027-04-06T00:55:00Z', '2027-04-06T01:10:00Z').rawNightMinutes).toBe(10);
  });
  it('counts only five night minutes when a shift crosses 05h in São Paulo', () => {
    expect(calculateNightReducedMinutes('2027-04-06T07:55:00Z', '2027-04-06T08:10:00Z').rawNightMinutes).toBe(5);
  });
  it('does not apply global alternation to a worker with an explicit 5x2 contract', () => {
    const c = context(); const template = c.answers.shifts[0];
    if (!template) throw new Error('Missing fixture');
    const dates = weekDates('2026-11-23');
    const report = auditUnionCompliance(dates.slice(0, 6).map(date => makeAssignment(employee, template, date, c.timezone)), dates, c.employees,
      { [employee]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } }, c.rules, { alternating: true });
    expect(report.checks.find(check => check.id === 'max_consecutive_days')?.status).toBe('error');
  });
  it('generates four nine-hour days for a 4x3 unit open four days', () => {
    const result = generatePlan('2026-11-23', context());
    expect(result.assignments).toHaveLength(4);
    expect(result.total_minutes).toBe(2160);
    expect(result.issues).toEqual([]);
  });
  it('allows four twelve-hour shifts and enforces 36 hours of rest in a 12x36 long week', () => {
    const c = context();
    c.answers.operating_days = [0, 1, 2, 3, 4, 5, 6];
    c.answers.employees_config = setupAnswersSchema.parse({ employees_config: { [employee]: { sector: 'Operação', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 42 } } }).employees_config;
    const limits = employeeEffectiveLimits(employee, weekDates('2026-11-23'), c, 0);
    expect(limits.requiredWorkdays).toBe(4);
    expect(limits.maxWeeklyMinutes).toBe(2880);
    expect(limits.minRestMinutes).toBe(2160);
  });
  it('discounts a closed date and an individual off override from required days', () => {
    const c = context(); c.answers.operating_days = [0, 1, 2, 3, 4]; c.answers.employees_config = {};
    c.answers.special_dates = [
      { date: '2026-11-23', name: 'Fechamento', closed: true, coverage: [] },
      { date: '2026-11-24', name: 'Exceção', closed: false, coverage: [{ shift_id: shift, minimum: 0, ideal: 1 }], employee_overrides: [{ employee_id: employee, mode: 'off' }] },
    ];
    expect(employeeEffectiveLimits(employee, weekDates('2026-11-23'), c).requiredWorkdays).toBe(3);
  });
  it('accepts one of several alternative rest preferences rather than requiring all', () => {
    const c = context(); c.answers.preferences[employee] = { days: [0, 6], mode: 'alternatives', start: null, end: null };
    const generated = generatePlan('2026-11-23', c);
    expect(analyzePlan(generated.assignments, '2026-11-23', c).preferences[0]?.met).toBe(true);
  });
  it('requires the one-hour break only above six net hours', () => {
    const c = context();
    const sixHours = makeAssignment(employee, { id: shift, name: 'Seis horas', sector: 'Operação', start: '08:00', end: '14:15', pause: 15 }, '2026-11-23', c.timezone);
    expect(assignmentAllowed(sixHours, c)).toBe(true);
    expect(assignmentAllowed({ ...sixHours, ends_at: '2026-11-23T17:16:00.000Z' }, c)).toBe(false);
  });
  it('adds weekly excess without counting daily excess twice', () => {
    const c = context();
    const rows = weekDates('2026-11-23').slice(0, 6).map(date => makeAssignment(employee, { id: shift, name: 'Dia', sector: 'Operação', start: '08:00', end: '17:00', pause: 60 }, date, c.timezone));
    const result = calculateOvertime(rows, c.employees, { [employee]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } });
    expect(result[employee]?.totalOvertimeMinutes).toBe(480);
    expect(result[employee]?.regularMinutes).toBe(2400);
    expect(result[employee]?.totalWorkedMinutes).toBe(2880);
  });
  it('keeps four days in the short alternating week and six in the long week', () => {
    const c = context(); c.answers.operating_days = [0, 1, 2, 3, 4, 5, 6];
    c.answers.employees_config = {}; c.answers.rest_mode = 'alternating_6x1_4x3';
    expect(employeeEffectiveLimits(employee, weekDates('2026-11-23'), c, 0).requiredWorkdays).toBe(6);
    expect(employeeEffectiveLimits(employee, weekDates('2026-11-30'), c, 1).requiredWorkdays).toBe(4);
  });
  it('discounts break_minutes in calculateNightReducedMinutes and night compliance audit for Portaria 22:36–05:00', () => {
    const c = context();
    const portaria = { id: shift, name: 'Portaria', sector: 'Operação', start: '22:36', end: '05:00', pause: 60 };
    const assignment = makeAssignment(employee, portaria, '2026-11-23', c.timezone);
    const night = calculateNightReducedMinutes(assignment.starts_at, assignment.ends_at, c.timezone, assignment.break_minutes);
    expect(night.rawNightMinutes).toBe(324);
    expect(night.reducedNightMinutes).toBe(370);

    // Daytime shift ending 30 min after 22h keeps its 30 night minutes when break occurs in daytime
    const evening = makeAssignment(employee, { id: shift, name: 'Tarde', sector: 'Operação', start: '14:00', end: '22:30', pause: 60 }, '2026-11-23', c.timezone);
    expect(calculateNightReducedMinutes(evening.starts_at, evening.ends_at, c.timezone, evening.break_minutes).rawNightMinutes).toBe(30);

    const report = auditUnionCompliance([assignment], weekDates('2026-11-23'), c.employees, {}, c.rules, { timezone: c.timezone });
    const nightCheck = report.checks.find((chk) => chk.id === 'night_reduced_hour');
    expect(nightCheck).toBeDefined();
    expect(nightCheck?.description).toContain('5h 24min no relógio');
    expect(nightCheck?.description).toContain('6h 10min equiv. CLT');
  });

  it('alternates 4+3 and 3+4 shifts for a pair of 12x36 employees covering 7 days/week across even and odd weeks', () => {
    const douglas = '11111111-1111-4111-8111-111111111111';
    const thiago = '22222222-2222-4222-8222-222222222222';
    const c = context();
    c.employees = [
      { id: douglas, display_name: 'Douglas', active: true },
      { id: thiago, display_name: 'Thiago', active: true },
    ];
    c.rules = { ...c.rules, daily: 720, weekly: 2880 };
    c.answers = setupAnswersSchema.parse({
      model: '12x36',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      daily_minutes: 720,
      weekly_minutes: 2520,
      sectors: ['Operacional'],
      shifts: [{ id: shift, name: 'Operacional — Noite', sector: 'Operacional', start: '19:00', end: '07:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shift, minimum: 1, ideal: 1 })),
      employee_ids: [douglas, thiago],
      employee_shifts: { [douglas]: [shift], [thiago]: [shift] },
      employees_config: {
        [douglas]: { sector: 'Operacional', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 42 },
        [thiago]: { sector: 'Operacional', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 42 },
      },
    });

    const week0 = generatePlan('2026-11-23', c, 0, 0);
    expect(week0.issues).toEqual([]);
    expect(week0.coverage_percent).toBe(100);
    expect(week0.assignments.filter((a) => a.employee_id === douglas)).toHaveLength(4);
    expect(week0.assignments.filter((a) => a.employee_id === thiago)).toHaveLength(3);

    const week1 = generatePlan('2026-11-30', { ...c, existing: week0.assignments.map((a) => ({ ...a, status: 'published' })) }, 0, 1);
    expect(week1.issues).toEqual([]);
    expect(week1.coverage_percent).toBe(100);
    expect(week1.assignments.filter((a) => a.employee_id === douglas)).toHaveLength(3);
    expect(week1.assignments.filter((a) => a.employee_id === thiago)).toHaveLength(4);
  });
});