import { describe, expect, it } from 'vitest';
import { diagnoseScaleFeasibility, type FeasibilityEmployee } from '@/lib/scale-feasibility';
import { generatePlan } from '@/lib/scale-generator';
import {
  estimateMinimumTeamSize,
  isShiftOpenOnDay,
  resolveEmployeeEffectiveOpenDays,
  resolveSectorOpenDays,
} from '@/lib/scale-operating-engine';
import { employeeEffectiveLimits, type PlanningContext } from '@/lib/scale-planning';
import { defaultPrimaryShiftId, setupAnswersSchema, type SetupAnswers } from '@/lib/scale-setup';
import { syncCoverageWithDays } from '@/legacy/ScaleSetupFields';

const defaultSetupAnswers = (): SetupAnswers => setupAnswersSchema.parse({});

const ID = {
  sPortDia: '10000000-0000-4000-8000-000000000001',
  sPortNoite: '10000000-0000-4000-8000-000000000002',
  sSauna: '10000000-0000-4000-8000-000000000003',
  sLimpeza: '10000000-0000-4000-8000-000000000004',
  ePortDia1: '20000000-0000-4000-8000-000000000001',
  ePortDia2: '20000000-0000-4000-8000-000000000002',
  ePortNoite1: '20000000-0000-4000-8000-000000000003',
  ePortNoite2: '20000000-0000-4000-8000-000000000004',
  eSauna1: '20000000-0000-4000-8000-000000000005',
  eLimpeza1: '20000000-0000-4000-8000-000000000006',
};

function makeDaySchedule(openDays: number[], start: string, end: string) {
  return Array.from({ length: 7 }, (_, day) => ({
    day,
    enabled: openDays.includes(day),
    intervals: openDays.includes(day) ? [{ start, end }] : [],
  }));
}

function buildMultiSectorUnit(saunaOpenDays: number[] = [2, 3, 4, 5, 6]): {
  answers: SetupAnswers;
  employees: FeasibilityEmployee[];
  context: PlanningContext;
} {
  const base = defaultSetupAnswers();
  const portariaSchedule = makeDaySchedule([0, 1, 2, 3, 4, 5, 6], '00:00', '00:00');
  const saunaSchedule = makeDaySchedule(saunaOpenDays, '10:00', '19:00');
  const unitSchedule = makeDaySchedule([0, 1, 2, 3, 4], '08:00', '17:00');

  const shifts: SetupAnswers['shifts'] = [
    { id: ID.sPortDia, name: 'Portaria — Dia', sector: 'Portaria', start: '07:00', end: '19:00', pause: 60 },
    { id: ID.sPortNoite, name: 'Portaria — Noite', sector: 'Portaria', start: '19:00', end: '07:00', pause: 60 },
    { id: ID.sSauna, name: 'Sauna — Integral', sector: 'Sauna', start: '10:00', end: '19:00', pause: 60 },
    { id: ID.sLimpeza, name: 'Limpeza — Diurno', sector: 'Limpeza', start: '08:00', end: '17:00', pause: 60 },
  ];

  const allDays = [0, 1, 2, 3, 4, 5, 6];
  const coverage = allDays.flatMap((day) => [
    { day, shift_id: ID.sPortDia, minimum: 1, ideal: 1 },
    { day, shift_id: ID.sPortNoite, minimum: 1, ideal: 1 },
    {
      day,
      shift_id: ID.sSauna,
      minimum: saunaOpenDays.includes(day) ? 1 : 0,
      ideal: saunaOpenDays.includes(day) ? 1 : 0,
    },
    {
      day,
      shift_id: ID.sLimpeza,
      minimum: [0, 1, 2, 3, 4].includes(day) ? 1 : 0,
      ideal: [0, 1, 2, 3, 4].includes(day) ? 1 : 0,
    },
  ]);

  const answers: SetupAnswers = {
    ...base,
    model: '5x2',
    operating_days: allDays,
    operating_schedule: unitSchedule,
    sector_schedules: {
      Portaria: portariaSchedule,
      Sauna: saunaSchedule,
    },
    sectors: ['Portaria', 'Sauna', 'Limpeza'],
    shifts,
    coverage,
    daily_minutes: 480,
    weekly_minutes: 2400,
    employee_ids: [ID.ePortDia1, ID.ePortDia2, ID.ePortNoite1, ID.ePortNoite2, ID.eSauna1, ID.eLimpeza1],
    employee_shifts: {
      [ID.ePortDia1]: [ID.sPortDia],
      [ID.ePortDia2]: [ID.sPortDia],
      [ID.ePortNoite1]: [ID.sPortNoite],
      [ID.ePortNoite2]: [ID.sPortNoite],
      [ID.eSauna1]: [ID.sSauna],
      [ID.eLimpeza1]: [ID.sLimpeza],
    },
    fixed_rest_days: {
      [ID.eSauna1]: [0, 1],
      [ID.eLimpeza1]: [5, 6],
    },
    employees_config: {
      [ID.ePortDia1]: { sector: 'Portaria', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 44, sunday_rotation_1x1: false },
      [ID.ePortDia2]: { sector: 'Portaria', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 44, sunday_rotation_1x1: false },
      [ID.ePortNoite1]: { sector: 'Portaria', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 44, sunday_rotation_1x1: false },
      [ID.ePortNoite2]: { sector: 'Portaria', regime: 'scale_12x36', daily_hours: 12, weekly_hours: 44, sunday_rotation_1x1: false },
      [ID.eSauna1]: { sector: 'Sauna', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40, sunday_rotation_1x1: false },
      [ID.eLimpeza1]: { sector: 'Limpeza', regime: '5x2_8h', daily_hours: 8, weekly_hours: 40, sunday_rotation_1x1: false },
    },
  };

  const employees: FeasibilityEmployee[] = [
    { id: ID.ePortDia1, display_name: 'Carlos (Portaria Dia)', active: true },
    { id: ID.ePortDia2, display_name: 'Bruno (Portaria Dia)', active: true },
    { id: ID.ePortNoite1, display_name: 'Douglas (Portaria Noite)', active: true },
    { id: ID.ePortNoite2, display_name: 'Thiago (Portaria Noite)', active: true },
    { id: ID.eSauna1, display_name: 'Mariana (Sauna)', active: true },
    { id: ID.eLimpeza1, display_name: 'Paula (Limpeza)', active: true },
  ];

  const context: PlanningContext = {
    answers,
    employees,
    existing: [],
    availability: [],
    absences: [],
    rules: { daily: 720, weekly: 2640, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'livre' },
    timezone: 'America/Sao_Paulo',
    setup_version: 1,
  };

  return { answers, employees, context };
}

describe('Dimensionamento global isolado por setor (5x2 + setores 24h + serviços específicos)', () => {
  it('resolve corretamente os dias abertos de cada setor sem contaminar setores não-24h', () => {
    const { answers } = buildMultiSectorUnit([2, 3, 4, 5, 6]);

    expect(resolveSectorOpenDays(answers, 'Portaria')).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(resolveSectorOpenDays(answers, 'Sauna')).toEqual([2, 3, 4, 5, 6]);
    expect(resolveSectorOpenDays(answers, 'Limpeza')).toEqual([0, 1, 2, 3, 4]);

    expect(isShiftOpenOnDay(answers, { sector: 'Sauna' }, 0)).toBe(false);
    expect(isShiftOpenOnDay(answers, { sector: 'Sauna' }, 2)).toBe(true);
    expect(isShiftOpenOnDay(answers, { sector: 'Limpeza' }, 5)).toBe(false);
    expect(isShiftOpenOnDay(answers, { sector: 'Portaria' }, 6)).toBe(true);

    expect(resolveEmployeeEffectiveOpenDays(answers, ID.eSauna1, true)).toEqual([2, 3, 4, 5, 6]);
    expect(resolveEmployeeEffectiveOpenDays(answers, ID.eLimpeza1, true)).toEqual([0, 1, 2, 3, 4]);
    expect(resolveEmployeeEffectiveOpenDays(answers, ID.ePortNoite1, true)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('estima equipe mínima exata por setor sem inflar 5x2 por causa de Portaria 24h', () => {
    const { answers } = buildMultiSectorUnit([2, 3, 4, 5, 6]);
    const est = estimateMinimumTeamSize(answers);

    expect(est.weeklyDemandSlots).toBe(14 + 5 + 5); // 24 postos/semana reais
    expect(est.recommendedMinTeam).toBe(6); // 4 Portaria (12x36) + 1 Sauna (5x2) + 1 Limpeza (5x2)
    expect(est.selectedTeam).toBe(6);

    const bySector = new Map((est.bySector || []).map((s) => [s.sector, s]));
    expect(bySector.get('Portaria')?.recommendedMinTeam).toBe(4);
    expect(bySector.get('Sauna')?.recommendedMinTeam).toBe(1);
    expect(bySector.get('Limpeza')?.recommendedMinTeam).toBe(1);
  });

  it('syncCoverageWithDays zera dias fechados da Sauna e não cria demanda de fim de semana em setores Seg–Sex quando Portaria vira 24h', () => {
    const base = defaultSetupAnswers();
    const unitMonFri = makeDaySchedule([0, 1, 2, 3, 4], '08:00', '17:00');
    const portaria24h = makeDaySchedule([0, 1, 2, 3, 4, 5, 6], '00:00', '00:00');
    const saunaQuaDom = makeDaySchedule([2, 3, 4, 5, 6], '10:00', '19:00');

    const answers: SetupAnswers = {
      ...base,
      operating_days: [0, 1, 2, 3, 4],
      operating_schedule: unitMonFri,
      sector_schedules: {
        Portaria: portaria24h,
        Sauna: saunaQuaDom,
      },
      sectors: ['Portaria', 'Sauna', 'Limpeza'],
      shifts: [
        { id: ID.sPortDia, name: 'Portaria Dia', sector: 'Portaria', start: '07:00', end: '19:00', pause: 60 },
        { id: ID.sSauna, name: 'Sauna', sector: 'Sauna', start: '10:00', end: '19:00', pause: 60 },
        { id: ID.sLimpeza, name: 'Limpeza', sector: 'Limpeza', start: '08:00', end: '17:00', pause: 60 },
      ],
      // Simula estado anterior com segunda/terça ainda com minimum=1 para Sauna
      coverage: [0, 1, 2, 3, 4].flatMap((day) => [
        { day, shift_id: ID.sPortDia, minimum: 1, ideal: 1 },
        { day, shift_id: ID.sSauna, minimum: 1, ideal: 1 },
        { day, shift_id: ID.sLimpeza, minimum: 1, ideal: 1 },
      ]),
    };

    const synced = syncCoverageWithDays(
      { ...answers, operating_days: [0, 1, 2, 3, 4, 5, 6] },
      [0, 1, 2, 3, 4, 5, 6],
    );

    // Sauna fechada Seg (0) e Ter (1) => zerada
    expect(synced.find((r) => r.shift_id === ID.sSauna && r.day === 0)?.minimum).toBe(0);
    expect(synced.find((r) => r.shift_id === ID.sSauna && r.day === 1)?.minimum).toBe(0);
    // Sauna aberta Qua..Dom => minimum=1
    for (const d of [2, 3, 4, 5, 6]) {
      expect(synced.find((r) => r.shift_id === ID.sSauna && r.day === d)?.minimum).toBe(1);
    }
    // Limpeza herda Seg–Sex da unidade => Sáb (5) e Dom (6) devem ser 0!
    expect(synced.find((r) => r.shift_id === ID.sLimpeza && r.day === 5)?.minimum).toBe(0);
    expect(synced.find((r) => r.shift_id === ID.sLimpeza && r.day === 6)?.minimum).toBe(0);
    // Portaria 24h => todos os 7 dias com minimum=1
    for (const d of [0, 1, 2, 3, 4, 5, 6]) {
      expect(synced.find((r) => r.shift_id === ID.sPortDia && r.day === d)?.minimum).toBe(1);
    }
  });

  it('diagnoseScaleFeasibility valida unidade com Portaria 24h + Sauna (5 dias e 4 dias) + Limpeza sem pedir funcionários extras', () => {
    const unit5 = buildMultiSectorUnit([2, 3, 4, 5, 6]);
    const report5 = diagnoseScaleFeasibility(unit5.answers, unit5.employees, { strictShiftLinks: true });
    expect(report5.isLikelyFeasible).toBe(true);
    expect(report5.findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(report5.weeklyDemandSlots).toBe(24);

    // Sauna funcionando apenas 4 dias (Qui–Dom) com folga fixa Seg/Ter dentro de unidade 7 dias
    const unit4 = buildMultiSectorUnit([3, 4, 5, 6]);
    const report4 = diagnoseScaleFeasibility(unit4.answers, unit4.employees, { strictShiftLinks: true });
    expect(report4.isLikelyFeasible).toBe(true);
    expect(report4.findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(report4.weeklyDemandSlots).toBe(23);

    // Modo rest_mode='fixed' com folgas fixas explícitas (Seg/Ter para Sauna 4 dias, Sáb/Dom para Limpeza)
    const fixedSaunaAnswers: SetupAnswers = {
      ...unit4.answers,
      rest_mode: 'fixed',
      employee_ids: [ID.eSauna1, ID.eLimpeza1],
      shifts: unit4.answers.shifts.filter((s) => s.id === ID.sSauna || s.id === ID.sLimpeza),
      coverage: unit4.answers.coverage.filter((r) => r.shift_id === ID.sSauna || r.shift_id === ID.sLimpeza),
      fixed_rest_days: { [ID.eSauna1]: [0, 1], [ID.eLimpeza1]: [5, 6] },
    };
    const fixedEmps = unit4.employees.filter((e) => e.id === ID.eSauna1 || e.id === ID.eLimpeza1);
    const fixedReport = diagnoseScaleFeasibility(fixedSaunaAnswers, fixedEmps, { strictShiftLinks: true });
    expect(fixedReport.isLikelyFeasible).toBe(true);
    expect(fixedReport.findings.filter((f) => f.severity === 'error')).toEqual([]);

    const fixedPlan = generatePlan(
      '2026-05-04',
      { ...unit4.context, answers: fixedSaunaAnswers, employees: fixedEmps },
      0,
      0,
    );
    expect(fixedPlan.issues).toEqual([]);
    expect(fixedPlan.coverage_percent).toBe(100);
    expect(fixedPlan.assignments.filter((a) => a.employee_id === ID.eSauna1)).toHaveLength(4);
    expect(fixedPlan.assignments.filter((a) => a.employee_id === ID.eLimpeza1)).toHaveLength(5);
  });

  it('gera escala 100% válida de ponta a ponta (Portaria 24h 12x36 + Sauna Qua–Dom/Qui–Dom + Limpeza Seg–Sex)', () => {
    // Caso 1: Sauna 5 dias (Qua–Dom) com folga fixa Seg/Ter
    const unit5 = buildMultiSectorUnit([2, 3, 4, 5, 6]);
    const plan5 = generatePlan('2026-05-04', unit5.context, 0, 0);
    expect(plan5.issues).toEqual([]);
    expect(plan5.coverage_percent).toBe(100);

    const saunaDates5 = plan5.assignments
      .filter((a) => a.employee_id === ID.eSauna1)
      .map((a) => a.date);
    expect(saunaDates5).toHaveLength(5);
    expect(saunaDates5).not.toContain('2026-05-04'); // Seg (fechada/folga)
    expect(saunaDates5).not.toContain('2026-05-05'); // Ter (fechada/folga)

    const limpezaDates5 = plan5.assignments
      .filter((a) => a.employee_id === ID.eLimpeza1)
      .map((a) => a.date);
    expect(limpezaDates5).toHaveLength(5);
    expect(limpezaDates5).not.toContain('2026-05-09'); // Sáb
    expect(limpezaDates5).not.toContain('2026-05-10'); // Dom

    // Caso 2: Sauna 4 dias (Qui–Dom) dentro de unidade 7 dias (Portaria 24h)
    const unit4 = buildMultiSectorUnit([3, 4, 5, 6]);
    const limits4 = employeeEffectiveLimits(
      ID.eSauna1,
      ['2026-05-04', '2026-05-05', '2026-05-06', '2026-05-07', '2026-05-08', '2026-05-09', '2026-05-10'],
      unit4.context,
      0,
    );
    expect(limits4.requiredWorkdays).toBe(4);

    const plan4 = generatePlan('2026-05-04', unit4.context, 0, 0);
    expect(plan4.issues).toEqual([]);
    expect(plan4.coverage_percent).toBe(100);
    const saunaDates4 = plan4.assignments.filter((a) => a.employee_id === ID.eSauna1);
    expect(saunaDates4).toHaveLength(4);
  });

  it('defaultPrimaryShiftId não vincula automaticamente colaborador de Sauna a turno de Portaria 24h', () => {
    const base = defaultSetupAnswers();
    const answers: SetupAnswers = {
      ...base,
      sectors: ['Portaria', 'Sauna'],
      shifts: [{ id: ID.sPortDia, name: 'Portaria 24h', sector: 'Portaria', start: '07:00', end: '19:00', pause: 60 }],
      employees_config: {
        [ID.eSauna1]: {
          sector: 'Sauna',
          regime: '5x2_8h',
          daily_hours: 8,
          weekly_hours: 40,
          sunday_rotation_1x1: false,
        },
      },
    };
    expect(defaultPrimaryShiftId(answers, ID.eSauna1)).toBeNull();
  });

  it('preserva modalidades 6x1 e 4x3 sem regressão', () => {
    const base = defaultSetupAnswers();
    const s1 = '30000000-0000-4000-8000-000000000001';
    const e1 = '40000000-0000-4000-8000-000000000001';
    const e2 = '40000000-0000-4000-8000-000000000002';

    const answers6x1: SetupAnswers = {
      ...base,
      model: '6x1',
      operating_days: [0, 1, 2, 3, 4, 5],
      sectors: ['Loja'],
      shifts: [{ id: s1, name: 'Comercial', sector: 'Loja', start: '09:00', end: '17:20', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5].map((day) => ({ day, shift_id: s1, minimum: 1, ideal: 1 })),
      employee_ids: [e1],
      employee_shifts: { [e1]: [s1] },
      daily_minutes: 440,
      weekly_minutes: 2640,
    };
    expect(estimateMinimumTeamSize(answers6x1).recommendedMinTeam).toBe(1);
    expect(diagnoseScaleFeasibility(answers6x1, [{ id: e1, display_name: 'Ana', active: true }]).isLikelyFeasible).toBe(true);

    const answers4x3: SetupAnswers = {
      ...base,
      model: '4x3',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      sectors: ['Atendimento'],
      shifts: [{ id: s1, name: 'Turno 9h', sector: 'Atendimento', start: '08:00', end: '18:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: s1, minimum: 1, ideal: 1 })),
      employee_ids: [e1, e2],
      employee_shifts: { [e1]: [s1], [e2]: [s1] },
      daily_minutes: 540,
      weekly_minutes: 2160,
    };
    expect(estimateMinimumTeamSize(answers4x3).recommendedMinTeam).toBe(2);
    expect(
      diagnoseScaleFeasibility(answers4x3, [
        { id: e1, display_name: 'Ana', active: true },
        { id: e2, display_name: 'Bia', active: true },
      ]).isLikelyFeasible,
    ).toBe(true);
  });

  it('setor Seg–Dom das 08:00 às 17:00 NÃO é tratado como 24h e desconta corretamente 1h de almoço', () => {
    const base = defaultSetupAnswers();
    const sOp = '50000000-0000-4000-8000-000000000001';
    const e1 = '60000000-0000-4000-8000-000000000001';
    const e2 = '60000000-0000-4000-8000-000000000002';
    const opSchedule = makeDaySchedule([0, 1, 2, 3, 4, 5, 6], '08:00', '17:00');

    const answers: SetupAnswers = {
      ...base,
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: opSchedule,
      sector_schedules: { Operacional: opSchedule },
      sectors: ['Operacional'],
      shifts: [{ id: sOp, name: 'Operacional 08h–17h', sector: 'Operacional', start: '08:00', end: '17:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: sOp, minimum: 1, ideal: 1 })),
      daily_minutes: 480,
      weekly_minutes: 2400,
      employee_ids: [e1, e2],
      employee_shifts: { [e1]: [sOp], [e2]: [sOp] },
    };

    const est = estimateMinimumTeamSize(answers);
    // 7 dias x 1 pessoa / 5 dias = 2 pessoas (jamais 24h!)
    expect(est.recommendedMinTeam).toBe(2);
    expect(est.weeklyDemandSlots).toBe(7);

    const employees: FeasibilityEmployee[] = [
      { id: e1, display_name: 'Lucas', active: true },
      { id: e2, display_name: 'Mateus', active: true },
    ];
    const diag = diagnoseScaleFeasibility(answers, employees, { strictShiftLinks: true });
    expect(diag.isLikelyFeasible).toBe(true);
    // Intervalo de almoço de 60 min sem fechamento com apenas 1 pessoa gera aviso de cobertura no almoço
    expect(diag.findings.some((f) => f.code === 'single_staff_lunch_gap')).toBe(true);
    // Não deve disparar incompatibilidade 24h
    expect(diag.findings.some((f) => f.code.startsWith('sector_24h_mismatch_'))).toBe(false);

    const plan = generatePlan(
      '2026-05-04',
      {
        answers,
        employees,
        existing: [],
        availability: [],
        absences: [],
        rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'livre' },
        timezone: 'America/Sao_Paulo',
        setup_version: 1,
      },
      0,
      0,
    );
    expect(plan.issues).toEqual([]);
    expect(plan.coverage_percent).toBe(100);
    // 2 colaboradores x 5 dias x 8h líquidas (9h - 1h almoço) = 4800 min
    expect(plan.total_minutes).toBe(4800);
  });

  it('calcula corretamente cobertura mínima simultânea por turno (ex.: 2 pessoas simultâneas Seg–Dom 08h–17h => 3 pessoas)', () => {
    const base = defaultSetupAnswers();
    const sAtend = '50000000-0000-4000-8000-000000000002';
    const e1 = '60000000-0000-4000-8000-000000000011';
    const e2 = '60000000-0000-4000-8000-000000000012';
    const e3 = '60000000-0000-4000-8000-000000000013';
    const sched = makeDaySchedule([0, 1, 2, 3, 4, 5, 6], '08:00', '17:00');

    const answers: SetupAnswers = {
      ...base,
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: sched,
      sectors: ['Atendimento'],
      shifts: [{ id: sAtend, name: 'Atendimento Diurno', sector: 'Atendimento', start: '08:00', end: '17:00', pause: 60 }],
      coverage: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, shift_id: sAtend, minimum: 2, ideal: 2 })),
      daily_minutes: 480,
      weekly_minutes: 2400,
      employee_ids: [e1, e2, e3],
      employee_shifts: { [e1]: [sAtend], [e2]: [sAtend], [e3]: [sAtend] },
    };

    const est = estimateMinimumTeamSize(answers);
    expect(est.weeklyDemandSlots).toBe(14);
    expect(est.recommendedMinTeam).toBe(3); // ceil(14 / 5) = 3 pessoas

    const diag = diagnoseScaleFeasibility(
      answers,
      [
        { id: e1, display_name: 'A', active: true },
        { id: e2, display_name: 'B', active: true },
        { id: e3, display_name: 'C', active: true },
      ],
      { strictShiftLinks: true },
    );
    expect(diag.isLikelyFeasible).toBe(true);
    // Com 2 pessoas simultâneas há rendição no almoço => não dispara single_staff_lunch_gap
    expect(diag.findings.some((f) => f.code.startsWith('single_staff_lunch_gap'))).toBe(false);
  });

  it('alerta incompatibilidade quando setor configurado 08h–17h possui turnos exigindo cobertura de 24h', () => {
    const base = defaultSetupAnswers();
    const sDia = '50000000-0000-4000-8000-000000000021';
    const sNoite = '50000000-0000-4000-8000-000000000022';
    const e1 = '60000000-0000-4000-8000-000000000021';
    const opSched = makeDaySchedule([0, 1, 2, 3, 4, 5, 6], '08:00', '17:00');

    const answers: SetupAnswers = {
      ...base,
      model: '5x2',
      operating_days: [0, 1, 2, 3, 4, 5, 6],
      operating_schedule: opSched,
      sector_schedules: { Operacional: opSched },
      sectors: ['Operacional'],
      shifts: [
        { id: sDia, name: 'Turno Dia 12h', sector: 'Operacional', start: '07:00', end: '19:00', pause: 60 },
        { id: sNoite, name: 'Turno Noite 12h', sector: 'Operacional', start: '19:00', end: '07:00', pause: 60 },
      ],
      coverage: [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [
        { day, shift_id: sDia, minimum: 1, ideal: 1 },
        { day, shift_id: sNoite, minimum: 1, ideal: 1 },
      ]),
      employee_ids: [e1],
      employee_shifts: { [e1]: [sDia] },
    };

    const diag = diagnoseScaleFeasibility(answers, [{ id: e1, display_name: 'João', active: true }]);
    expect(diag.findings.some((f) => f.code === 'sector_24h_mismatch_Operacional')).toBe(true);
  });

  it('exclui funcionários inativados da geração de novas escalas sem apagar seus registros', () => {
    const { answers, employees, context } = buildMultiSectorUnit([2, 3, 4, 5, 6]);
    const inactiveId = '90000000-0000-4000-8000-000000000099';
    const withInactiveAnswers: SetupAnswers = {
      ...answers,
      employee_ids: [...answers.employee_ids, inactiveId],
      employee_shifts: { ...answers.employee_shifts, [inactiveId]: [ID.sSauna] },
    };
    const withInactiveEmployees: FeasibilityEmployee[] = [
      ...employees,
      { id: inactiveId, display_name: 'Ex-Colaborador Inativo', active: false },
    ];

    const plan = generatePlan(
      '2026-05-04',
      { ...context, answers: withInactiveAnswers, employees: withInactiveEmployees },
      0,
      0,
    );
    expect(plan.issues).toEqual([]);
    expect(plan.assignments.some((a) => a.employee_id === inactiveId)).toBe(false);
  });
});
