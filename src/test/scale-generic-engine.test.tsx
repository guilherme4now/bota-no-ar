import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  computeOperatingScheduleStats,
  estimateMinimumTeamSize,
  formatCompactOperatingSummary,
  generateShiftsFromSchedule,
  rebalanceShiftsForWorkload,
  resolveOperatingSchedule,
  resolveSectorOperatingSchedule,
} from '../lib/scale-operating-engine';
import { diagnoseScaleFeasibility } from '../lib/scale-feasibility';
import { generatePlan } from '../lib/scale-generator';
import { analyzePlan, makeAssignment, weekDates, type PlanningContext } from '../lib/scale-planning';
import { setupAnswersSchema, type SetupAnswers } from '../lib/scale-setup';
import ScaleSetupFields, { type SetupEmployee } from '../legacy/ScaleSetupFields';
import ScaleSetupWizard from '../legacy/ScaleSetupWizard';

const mockApiFetch = vi.fn();
vi.mock('../legacy/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const companyId = '11111111-1111-4111-8111-111111111111';
const unitId = '22222222-2222-4222-8222-222222222222';
const emp1 = '33333333-3333-4333-8333-333333333331';
const emp2 = '33333333-3333-4333-8333-333333333332';
const emp3 = '33333333-3333-4333-8333-333333333333';
const shift1 = '44444444-4444-4444-8444-444444444441';
const shift2 = '44444444-4444-4444-8444-444444444442';

afterEach(() => {
  cleanup();
  mockApiFetch.mockReset();
});

function build49hWeekAndSatAnswers(): SetupAnswers {
  return setupAnswersSchema.parse({
    model: '5x2',
    operating_days: [0, 1, 2, 3, 4, 5],
    operating_schedule: [
      { day: 0, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      { day: 1, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      { day: 2, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      { day: 3, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      { day: 4, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      { day: 5, enabled: true, intervals: [{ start: '08:00', end: '12:00' }] },
      { day: 6, enabled: false, intervals: [{ start: '08:00', end: '12:00' }] },
    ],
    daily_minutes: 528,
    weekly_minutes: 2640,
    sectors: ['Operação'],
    jobs: ['Atendente'],
    shifts: [
      { id: shift1, name: 'Comercial', sector: 'Operação', start: '08:00', end: '17:00', pause: 60 },
      { id: shift2, name: 'Sábado Manhã', sector: 'Operação', start: '08:00', end: '12:00', pause: 0 },
    ],
    coverage: [
      ...[0, 1, 2, 3, 4].flatMap((day) => [
        { day, shift_id: shift1, minimum: 1, ideal: 2 },
        { day, shift_id: shift2, minimum: 0, ideal: 0 },
      ]),
      { day: 5, shift_id: shift1, minimum: 0, ideal: 0 },
      { day: 5, shift_id: shift2, minimum: 1, ideal: 1 },
    ],
    employee_ids: [emp1, emp2],
    employee_shifts: {
      [emp1]: [shift1, shift2],
      [emp2]: [shift1, shift2],
    },
    employees_config: {
      [emp1]: { sector: 'Operação', regime: '5x2_8h48', daily_hours: 8.8, weekly_hours: 44 },
      [emp2]: { sector: 'Operação', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
    },
  });
}

describe('Generic schedule engine — 49h, 60h split breaks & 24h operating schedules', () => {
  it('supports 49h/week operation (Mon-Fri 9h + Sat 4h) independently of 44h/40h 5x2 employee workloads', () => {
    const answers = build49hWeekAndSatAnswers();
    const stats = computeOperatingScheduleStats(resolveOperatingSchedule(answers));
    expect(stats.weeklyOperatingMinutes).toBe(2940);
    expect(stats.openDaysCount).toBe(6);

    const employees = [
      { id: emp1, display_name: 'Marina 44h', active: true },
      { id: emp2, display_name: 'Lucas 40h', active: true },
    ];
    const report = diagnoseScaleFeasibility(answers, employees);
    expect(report.weeklyOperatingMinutes).toBe(2940);
    expect(report.isLikelyFeasible).toBe(true);
    expect(report.findings.filter((f) => f.severity === 'error')).toEqual([]);

    const ctx: PlanningContext = {
      answers,
      employees,
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 528, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const plan = generatePlan('2026-11-23', ctx);
    expect(plan.issues).toEqual([]);
    expect(plan.coverage_percent).toBe(100);
    expect(plan.assignments).toHaveLength(10);

    for (const [id, limitMin] of [[emp1, 2640], [emp2, 2400]] as const) {
      const worked = plan.assignments
        .filter((a) => a.employee_id === id)
        .reduce((acc, a) => acc + ((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000 - a.break_minutes), 0);
      expect(worked).toBeLessThanOrEqual(limitMin);
    }

    const verified = analyzePlan(plan.assignments, '2026-11-23', ctx);
    expect(verified.issues).toEqual([]);
  });

  it('supports 49h/week across 7 days (08:00-15:00) with 2 employees on 5x2 40h contract', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '08:00', end: '15:00' }],
      })),
      daily_minutes: 480,
      weekly_minutes: 2400,
      sectors: ['Atendimento'],
      shifts: [{ id: shift1, name: 'Diário 7h', sector: 'Atendimento', start: '08:00', end: '15:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shift1], [emp2]: [shift1] },
      employees_config: {
        [emp1]: { sector: 'Atendimento', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
        [emp2]: { sector: 'Atendimento', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
      },
    });

    const stats = computeOperatingScheduleStats(resolveOperatingSchedule(answers));
    expect(stats.weeklyOperatingMinutes).toBe(2940);

    const employees = [
      { id: emp1, display_name: 'Ana', active: true },
      { id: emp2, display_name: 'Bruno', active: true },
    ];
    const report = diagnoseScaleFeasibility(answers, employees);
    expect(report.isLikelyFeasible).toBe(true);
    expect(report.weeklyOperatingMinutes).toBe(2940);

    const ctx: PlanningContext = {
      answers,
      employees,
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const plan = generatePlan('2026-11-23', ctx);
    expect(plan.issues).toEqual([]);
    expect(plan.coverage_percent).toBe(100);
  });

  it('calculates 60h/week with multiple daily intervals (lunch break) and schedules 24h/day (168h/week) under 6x1, 12x36 and 5x2', () => {
    const split60h = setupAnswersSchema.parse({
      operating_days: [0, 1, 2, 3, 4, 5],
      operating_schedule: [
        ...[0, 1, 2, 3, 4, 5].map((day) => ({
          day,
          enabled: true,
          intervals: [
            { start: '08:00', end: '12:00' },
            { start: '13:30', end: '19:30' },
          ],
        })),
        { day: 6, enabled: false, intervals: [{ start: '08:00', end: '12:00' }] },
      ],
    });
    const resolved60 = resolveOperatingSchedule(split60h);
    expect(computeOperatingScheduleStats(resolved60).weeklyOperatingMinutes).toBe(3600);
    const summary60 = formatCompactOperatingSummary(resolved60);
    expect(summary60).toContain('08:00–12:00, 13:30–19:30');
    expect(summary60).toContain('Total: 60h/sem');

    // 24h operation (168h/sem) with 6x1 + 12x36 + 5x2 staff
    const full24h = setupAnswersSchema.parse({
      model: '6x1',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '00:00', end: '24:00' }],
      })),
      daily_minutes: 480,
      weekly_minutes: 2640,
      sectors: ['Portaria'],
      shifts: [
        { id: shift1, name: 'Dia 7h', sector: 'Portaria', start: '08:00', end: '16:00', pause: 60 },
        { id: shift2, name: 'Noite 12h', sector: 'Portaria', start: '19:00', end: '07:00', pause: 60 },
      ],
      coverage: [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
        { day, shift_id: shift1, minimum: 1, ideal: 1 },
        { day, shift_id: shift2, minimum: 0, ideal: 0 },
      ]),
      employee_ids: [emp1, emp2],
      employee_shifts: { [emp1]: [shift1], [emp2]: [shift1] },
      employees_config: {
        [emp1]: { sector: 'Portaria', regime: 'scale_6x1', daily_hours: 8, weekly_hours: 44 },
        [emp2]: { sector: 'Portaria', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
      },
    });
    expect(computeOperatingScheduleStats(resolveOperatingSchedule(full24h)).weeklyOperatingMinutes).toBe(10080);
    const employees6x1 = [
      { id: emp1, display_name: 'Carlos 6x1', active: true },
      { id: emp2, display_name: 'Diana 5x2', active: true },
    ];
    expect(diagnoseScaleFeasibility(full24h, employees6x1).isLikelyFeasible).toBe(true);

    const ctx6x1: PlanningContext = {
      answers: full24h,
      employees: employees6x1,
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 720, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };
    const plan6x1 = generatePlan('2026-11-23', ctx6x1);
    expect(plan6x1.issues).toEqual([]);
    expect(plan6x1.assignments.filter((a) => a.employee_id === emp1)).toHaveLength(6);
    expect(plan6x1.assignments.filter((a) => a.employee_id === emp2)).toHaveLength(5);

    // 12x36 employee on 24h night shift (even week: Mon/Wed/Fri/Sun = 4x12h, odd week: Tue/Thu/Sat = 3x12h)
    const evenWeekCoverage = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      shift_id: shift2,
      minimum: day % 2 === 0 ? 1 : 0,
      ideal: day % 2 === 0 ? 1 : 0,
    }));
    const oddWeekCoverage = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      shift_id: shift2,
      minimum: day % 2 === 1 ? 1 : 0,
      ideal: day % 2 === 1 ? 1 : 0,
    }));
    const base12x36 = {
      model: '12x36' as const,
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '00:00', end: '24:00' }],
      })),
      daily_minutes: 720,
      weekly_minutes: 2640,
      sectors: ['Portaria'],
      shifts: [{ id: shift2, name: 'Plantão 12x36', sector: 'Portaria', start: '19:00', end: '07:00', pause: 60 }],
      employee_ids: [emp3],
      employee_shifts: { [emp3]: [shift2] },
      employees_config: {
        [emp3]: { sector: 'Portaria', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 36 },
      },
    };
    const emp12Team = [{ id: emp3, display_name: 'Plantão A', active: true }];
    const plan12Even = generatePlan(
      '2026-11-23',
      {
        answers: setupAnswersSchema.parse({ ...base12x36, coverage: evenWeekCoverage }),
        employees: emp12Team,
        existing: [],
        availability: [],
        absences: [],
        timezone: 'America/Sao_Paulo',
        setup_version: 1,
        rules: { daily: 720, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
      },
      0,
      0,
    );
    expect(plan12Even.issues).toEqual([]);
    expect(plan12Even.assignments).toHaveLength(4);
    expect(plan12Even.coverage_percent).toBe(100);

    const plan12Odd = generatePlan(
      '2026-11-30',
      {
        answers: setupAnswersSchema.parse({ ...base12x36, coverage: oddWeekCoverage }),
        employees: emp12Team,
        existing: [],
        availability: [],
        absences: [],
        timezone: 'America/Sao_Paulo',
        setup_version: 1,
        rules: { daily: 720, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
      },
      0,
      1,
    );
    expect(plan12Odd.issues).toEqual([]);
    expect(plan12Odd.assignments).toHaveLength(3);
    expect(plan12Odd.coverage_percent).toBe(100);
  });
});

describe('diagnoseScaleFeasibility — explicit 3-layer messages', () => {
  it('flags an employee scheduled for 45h when contracted weekly workload is 44h (pre-generation and with assignments)', () => {
    const shift9h = { id: shift1, name: 'Turno 9h', sector: 'Operação', start: '08:00', end: '18:00', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4],
      daily_minutes: 528,
      weekly_minutes: 2640,
      sectors: ['Operação'],
      shifts: [shift9h],
      coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1] },
      employees_config: { [emp1]: { sector: 'Operação', regime: '5x2_8h48', daily_hours: 8.8, weekly_hours: 44 } },
    });
    const team = [{ id: emp1, display_name: 'Mariana', active: true }];

    const preReport = diagnoseScaleFeasibility(answers, team);
    expect(preReport.isLikelyFeasible).toBe(false);
    expect(preReport.findings.some((f) => /Mariana.*45h.*mas sua jornada é de 44h/i.test(f.message))).toBe(true);

    const dates = weekDates('2026-11-23');
    const assignments = dates.slice(0, 5).map((d) => makeAssignment(emp1, shift9h, d, 'America/Sao_Paulo'));
    const postReport = diagnoseScaleFeasibility(answers, team, {
      assignments,
      dates,
      timezone: 'America/Sao_Paulo',
    });
    expect(postReport.isLikelyFeasible).toBe(false);
    expect(postReport.findings.some((f) => /Mariana está escalado\(a\) para 45h, mas sua jornada é de 44h/i.test(f.message))).toBe(true);
  });

  it('flags period demand deficit: Tuesday 14:00-18:00 requiring 2 people with only 1 available', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4],
      operating_schedule: [0, 1, 2, 3, 4].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '09:00', end: '18:00' }],
      })),
      sectors: ['Vendas'],
      shifts: [{ id: shift1, name: 'Comercial', sector: 'Vendas', start: '09:00', end: '18:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
      period_demands: [
        { day: 1, start: '14:00', end: '18:00', minimum: 2, ideal: 2 },
      ],
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1] },
    });

    const report = diagnoseScaleFeasibility(answers, [{ id: emp1, display_name: 'João', active: true }]);
    expect(report.isLikelyFeasible).toBe(false);
    expect(
      report.findings.some((f) => /A unidade precisa de 2 pessoas na terça-feira das 14:00 às 18:00, mas há apenas 1\./.test(f.message)),
    ).toBe(true);
  });

  it('warns when a shift starts outside unit operating hours unless allow_prep_outside_operating_hours is enabled', () => {
    const base = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4],
      operating_schedule: [0, 1, 2, 3, 4].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '08:00', end: '18:00' }],
      })),
      sectors: ['Cozinha'],
      shifts: [{ id: shift1, name: 'Abertura', sector: 'Cozinha', start: '07:00', end: '16:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1] },
    });

    const team = [{ id: emp1, display_name: 'Pedro', active: true }];
    const withWarning = diagnoseScaleFeasibility(base, team);
    expect(withWarning.findings.some((f) => /começa fora do horário de funcionamento da unidade/.test(f.message))).toBe(true);

    const allowed = diagnoseScaleFeasibility({ ...base, allow_prep_outside_operating_hours: true }, team);
    expect(allowed.findings.some((f) => /fora do horário de funcionamento da unidade/.test(f.message))).toBe(false);
  });

  it('distinguishes single-day coverage satisfied vs missing off-days compatible with 5x2 on 7-day operation', () => {
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '08:00', end: '15:00' }],
      })),
      sectors: ['Recepção'],
      shifts: [{ id: shift1, name: 'Único', sector: 'Recepção', start: '08:00', end: '15:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1] },
    });

    const report = diagnoseScaleFeasibility(answers, [{ id: emp1, display_name: 'Carla', active: true }]);
    expect(report.isLikelyFeasible).toBe(false);
    expect(
      report.findings.some((f) =>
        /O horário de funcionamento está coberto nos dias individuais, mas faltam folgas compatíveis com a escala 5x2/.test(
          f.message,
        ),
      ),
    ).toBe(true);
  });
});

describe('LP solver & validator with period_demands across overlapping shifts', () => {
  it('schedules overlapping Manhã (08-17) + Tarde (13-22) to cover 08:00-22:00 daily and 2 people Tuesday 14:00-17:00', () => {
    const shiftManha = { id: shift1, name: 'Manhã', sector: 'Loja', start: '08:00', end: '17:00', pause: 60 };
    const shiftTarde = { id: shift2, name: 'Tarde', sector: 'Loja', start: '13:00', end: '22:00', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4],
      operating_schedule: [0, 1, 2, 3, 4].map((day) => ({
        day,
        enabled: true,
        intervals: [{ start: '08:00', end: '22:00' }],
      })),
      sectors: ['Loja'],
      shifts: [shiftManha, shiftTarde],
      coverage: [0, 1, 2, 3, 4].flatMap((day) => [
        { day, shift_id: shift1, minimum: 0, ideal: 1 },
        { day, shift_id: shift2, minimum: 0, ideal: 1 },
      ]),
      period_demands: [
        ...[0, 1, 2, 3, 4].map((day) => ({
          day,
          start: '08:00',
          end: '22:00',
          minimum: 1,
          ideal: 1,
        })),
        { day: 1, start: '14:00', end: '17:00', minimum: 2, ideal: 2 },
      ],
      employee_ids: [emp1, emp2],
      employee_shifts: {
        [emp1]: [shift1, shift2],
        [emp2]: [shift2, shift1],
      },
      employees_config: {
        [emp1]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
        [emp2]: { sector: 'Loja', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40 },
      },
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: emp1, display_name: 'Alice', active: true },
        { id: emp2, display_name: 'Beto', active: true },
      ],
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    const plan = generatePlan('2026-11-23', ctx);
    expect(plan.issues).toEqual([]);

    const tuesdayDate = weekDates('2026-11-23')[1]!;
    const tuesdayRows = plan.assignments.filter((a) => a.date === tuesdayDate);
    expect(tuesdayRows).toHaveLength(2);
    expect(new Set(tuesdayRows.map((a) => a.shift_id))).toEqual(new Set([shift1, shift2]));

    // Remove the Tarde shift on Tuesday -> analyzePlan reports the exact Tuesday 14:00-17:00 deficit
    const dropOneTuesday = plan.assignments.filter((a) => !(a.date === tuesdayDate && a.shift_id === shift2));
    const rechecked = analyzePlan(dropOneTuesday, '2026-11-23', ctx);
    expect(
      rechecked.issues.some((i) =>
        /A unidade precisa de 2 pessoas na terça-feira das 14:00 às 17:00, mas há apenas 1\./.test(i),
      ),
    ).toBe(true);
  });
});

describe('UI — ScaleSetupFields & ScaleSetupWizard per-day schedule and 49h summary', () => {
  it('displays 49h/sem in Step 2 and adds a second interval when clicking + Intervalo', () => {
    const answers = build49hWeekAndSatAnswers();
    const onChange = vi.fn();
    const employees: SetupEmployee[] = [
      { id: emp1, display_name: 'Marina 44h', job_title: 'Atendente', active: true, phone: null },
    ];

    render(
      <ScaleSetupFields
        step={1}
        answers={answers}
        employees={employees}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    expect(screen.getByText(/Funcionamento da unidade: 49h\/sem/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar intervalo em Segunda-feira' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0]?.[0] as SetupAnswers;
    const mondayRow = updated.operating_schedule.find((d) => d.day === 0);
    expect(mondayRow?.intervals).toHaveLength(2);
  });

  it('displays per-day operating intervals and Total: 49h/sem on Step 5 review', async () => {
    const answers = build49hWeekAndSatAnswers();
    const employees: SetupEmployee[] = [
      { id: emp1, display_name: 'Marina 44h', job_title: 'Atendente', active: true, phone: null },
      { id: emp2, display_name: 'Lucas 40h', job_title: 'Atendente', active: true, phone: null },
    ];

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/scale/setup')) {
        return new Response(
          JSON.stringify({
            data: {
              id: '99999999-9999-4999-8999-999999999999',
              company_id: companyId,
              unit_id: unitId,
              status: 'draft',
              step: 4,
              version: 1,
              answers,
            },
          }),
          { status: 200 },
        );
      }
      if (path.startsWith('/scale/crm')) {
        return new Response(JSON.stringify({ data: employees }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScaleSetupWizard
          companyId={companyId}
          unitId={unitId}
          companyName="Loja Teste"
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Etapa 5 de 5 — Revisar e Gerar')).toBeInTheDocument();
    expect(screen.getByText(/Seg–Sex: 08:00–17:00/)).toBeInTheDocument();
    expect(screen.getByText(/Sáb: 08:00–12:00/)).toBeInTheDocument();
    expect(screen.getByText(/Total: 49h\/sem/)).toBeInTheDocument();
  });

  it('auto-rebalances 8h48 shifts to 8h when clicking 40h/sem · 8h/dia without altering shorter half-day shifts', () => {
    const base44 = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5],
      daily_minutes: 528,
      weekly_minutes: 2640,
      sectors: ['Loja'],
      shifts: [
        { id: shift1, name: 'Comercial 44h', sector: 'Loja', start: '08:00', end: '17:48', pause: 60 },
        { id: shift2, name: 'Sábado Curto', sector: 'Loja', start: '08:00', end: '12:00', pause: 0 },
      ],
    });

    const direct = rebalanceShiftsForWorkload(base44.shifts, 528, 480);
    expect(direct.adjustedCount).toBe(1);
    expect(direct.shifts[0]?.end).toBe('17:00');
    expect(direct.shifts[1]?.end).toBe('12:00');

    const onChange = vi.fn();
    render(
      <ScaleSetupFields
        step={1}
        answers={base44}
        employees={[]}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /40h\/sem · 8h\/dia/ }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]?.[0] as SetupAnswers;
    expect(next.weekly_minutes).toBe(2400);
    expect(next.daily_minutes).toBe(480);
    expect(next.shifts[0]?.end).toBe('17:00');
    expect(next.shifts[1]?.end).toBe('12:00');
  });

  it('supports 44h compensated (9h Mon-Thu + 8h Fri), warns on single-staff lunch gap, and renders live 5x2 math bar', async () => {
    const shift9h = { id: shift1, name: 'Seg-Qui 9h', sector: 'Escritório', start: '08:00', end: '18:00', pause: 60 };
    const shift8h = { id: shift2, name: 'Sexta 8h', sector: 'Escritório', start: '08:00', end: '17:00', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4],
      operating_schedule: [
        ...[0, 1, 2, 3].map((day) => ({ day, enabled: true, intervals: [{ start: '08:00', end: '18:00' }] })),
        { day: 4, enabled: true, intervals: [{ start: '08:00', end: '17:00' }] },
      ],
      daily_minutes: 540,
      weekly_minutes: 2640,
      sectors: ['Escritório'],
      shifts: [shift9h, shift8h],
      coverage: [
        ...[0, 1, 2, 3].flatMap((day) => [
          { day, shift_id: shift1, minimum: 1, ideal: 1 },
          { day, shift_id: shift2, minimum: 0, ideal: 0 },
        ]),
        { day: 4, shift_id: shift1, minimum: 0, ideal: 0 },
        { day: 4, shift_id: shift2, minimum: 1, ideal: 1 },
      ],
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1, shift2] },
      employees_config: {
        [emp1]: { sector: 'Escritório', regime: '5x2_8h48', daily_hours: 9, weekly_hours: 44 },
      },
    });

    const team = [{ id: emp1, display_name: 'Renata', active: true }];
    const diag = diagnoseScaleFeasibility(answers, team);
    expect(diag.isLikelyFeasible).toBe(true);
    expect(diag.findings.some((f) => f.code === 'single_staff_lunch_gap')).toBe(true);

    const plan = generatePlan('2026-11-23', {
      answers,
      employees: team,
      existing: [],
      availability: [],
      absences: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 540, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    });
    expect(plan.issues).toEqual([]);
    expect(plan.total_minutes).toBe(2640);

    const est = estimateMinimumTeamSize(build49hWeekAndSatAnswers());
    expect(est.weeklyOperatingMinutes).toBe(2940);
    expect(est.recommendedMinTeam).toBe(2);

    mockApiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/scale/setup')) {
        return new Response(
          JSON.stringify({
            data: {
              id: '99999999-9999-4999-8999-999999999999',
              company_id: companyId,
              unit_id: unitId,
              status: 'draft',
              step: 1,
              version: 1,
              answers: build49hWeekAndSatAnswers(),
            },
          }),
          { status: 200 },
        );
      }
      if (path.startsWith('/scale/crm')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: emp1, display_name: 'Marina 44h', job_title: 'Atendente', active: true, phone: null },
              { id: emp2, display_name: 'Lucas 40h', job_title: 'Atendente', active: true, phone: null },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ScaleSetupWizard
          companyId={companyId}
          unitId={unitId}
          companyName="Loja Teste"
          onClose={vi.fn()}
          onComplete={vi.fn()}
        />
      </QueryClientProvider>,
    );

    const liveBar = await screen.findByLabelText('Resumo ao vivo da escala');
    expect(liveBar).toHaveTextContent(/49h\/sem/);
    expect(liveBar).toHaveTextContent(/2 pessoas/);
    expect(liveBar).toHaveTextContent(/2\/2 · OK/);
  });

  it('inherits unit schedule per sector, validates custom sector schedules without false warnings, and auto-generates shifts from schedule', () => {
    const bakery = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5],
      operating_schedule: [
        ...[0, 1, 2, 3, 4].map((day) => ({ day, enabled: true, intervals: [{ start: '06:00', end: '20:00' }] })),
        { day: 5, enabled: true, intervals: [{ start: '06:00', end: '12:00' }] },
      ],
      sector_schedules: {
        Cozinha: [0, 1, 2, 3, 4].map((day) => ({ day, enabled: true, intervals: [{ start: '05:00', end: '14:00' }] })),
      },
      daily_minutes: 480,
      weekly_minutes: 2400,
      sectors: ['Cozinha', 'Balcão'],
      shifts: [{ id: shift1, name: 'Padeiro', sector: 'Cozinha', start: '05:00', end: '14:00', pause: 60 }],
      coverage: [
        ...[0, 1, 2, 3, 4].map((day) => ({ day, shift_id: shift1, minimum: 1, ideal: 1 })),
        { day: 5, shift_id: shift1, minimum: 0, ideal: 0 },
      ],
      employee_ids: [emp1],
      employee_shifts: { [emp1]: [shift1] },
    });

    const cozinhaResolved = resolveSectorOperatingSchedule(bakery, 'Cozinha');
    expect(cozinhaResolved.isCustom).toBe(true);
    expect(cozinhaResolved.schedule[0]?.intervals[0]).toEqual({ start: '05:00', end: '14:00' });

    const balcaoResolved = resolveSectorOperatingSchedule(bakery, 'Balcão');
    expect(balcaoResolved.isCustom).toBe(false);
    expect(balcaoResolved.schedule[0]?.intervals[0]).toEqual({ start: '06:00', end: '20:00' });

    // Cozinha starts at 05:00 (before store 06:00) -> NO false warning because Cozinha's schedule starts at 05:00
    const diag = diagnoseScaleFeasibility(bakery, [{ id: emp1, display_name: 'José Padeiro', active: true }]);
    expect(diag.findings.some((f) => f.code.startsWith('shift_starts_outside_'))).toBe(false);

    // Auto-generate shifts for 49h schedule (Mon-Fri 08-17 + Sat 08-12) under 40h (8h/day)
    const sched49 = resolveOperatingSchedule(build49hWeekAndSatAnswers());
    const gen49 = generateShiftsFromSchedule('Loja', sched49, 480, [0, 1, 2, 3, 4, 5]);
    expect(gen49.shifts).toHaveLength(2);
    expect(gen49.shifts.some((s) => s.start === '08:00' && s.end === '17:00' && s.pause === 60)).toBe(true);
    expect(gen49.shifts.some((s) => s.start === '08:00' && s.end === '12:00' && s.pause === 0)).toBe(true);

    // Auto-generate shifts for 14h long day (08:00-22:00) under 40h -> 2 overlapping shifts (08-17 + 13-22)
    const longDayGen = generateShiftsFromSchedule(
      'Balcão',
      [0, 1, 2, 3, 4].map((day) => ({ day, enabled: true, intervals: [{ start: '08:00', end: '22:00' }] })),
      480,
      [0, 1, 2, 3, 4],
    );
    expect(longDayGen.shifts).toHaveLength(2);
    expect(longDayGen.shifts.map((s) => `${s.start}-${s.end}`)).toEqual(['08:00-17:00', '13:00-22:00']);

    // UI button on Step 3 generates shifts for Cozinha directly
    const onChange = vi.fn();
    render(
      <ScaleSetupFields
        step={2}
        answers={bakery}
        employees={[]}
        onChange={onChange}
        onCrm={vi.fn()}
        onPreference={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gerar turnos para Balcão' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0]?.[0] as SetupAnswers;
    expect(next.shifts.filter((s) => s.sector === 'Cozinha')).toHaveLength(1);
    expect(next.shifts.filter((s) => s.sector === 'Balcão').length).toBeGreaterThanOrEqual(2);
  });
});
