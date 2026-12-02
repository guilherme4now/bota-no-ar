import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import {
  resolveEmployeeShiftIds,
  shiftDurationDetails,
  WEEK_DAYS,
  type SetupAnswers,
} from './scale-setup';

export interface FeasibilityEmployee {
  id: string;
  display_name: string;
  active: boolean;
}

export interface FeasibilityFinding {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface FeasibilityReport {
  isLikelyFeasible: boolean;
  weeklyDemandSlots: number;
  weeklyCapacitySlots: number;
  activeSelectedCount: number;
  findings: FeasibilityFinding[];
}

export interface FeasibilityOptions {
  dailyLimitMinutes?: number;
  minBreakAbove6h?: number;
  /** When true, reads answers.employee_shifts strictly without fallback to default primary shift. */
  strictShiftLinks?: boolean;
}

function formatHM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
}

function expectedWorkdaysForEmployee(a: SetupAnswers, employeeId: string): number {
  const openCount = a.operating_days.length;
  const cfg = a.employees_config?.[employeeId];
  const alternating = cfg ? cfg.regime === 'alternating_6x1_4x3' : a.rest_mode === 'alternating_6x1_4x3';
  if (alternating) return Math.min(openCount, 5);
  if (cfg?.regime === 'scale_4x3_36h') return Math.min(openCount, 4);
  if (cfg?.regime === 'scale_12x36') return Math.min(openCount, 4);
  return Math.min(openCount, 5);
}

function dailyLimitForEmployee(a: SetupAnswers, employeeId: string, unitDailyLimit: number): number {
  const cfg = a.employees_config?.[employeeId];
  if (cfg && Number.isFinite(cfg.daily_hours) && cfg.daily_hours > 0) {
    return Math.round(cfg.daily_hours * 60);
  }
  return unitDailyLimit;
}

/**
 * Diagnóstico matemático prévio de viabilidade da Escala 5x2.
 * Usado tanto na Etapa 5 (Revisar e Gerar) quanto para explicar causas reais quando o solver não encontra solução.
 */
export function diagnoseScaleFeasibility(
  answers: SetupAnswers,
  employees: FeasibilityEmployee[],
  options: FeasibilityOptions = {},
): FeasibilityReport {
  const findings: FeasibilityFinding[] = [];
  const activeSelected = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
  const empNames = new Map(activeSelected.map((e) => [e.id, e.display_name]));
  const openDays = answers.operating_days;
  const openDaySet = new Set(openDays);
  const unitDailyLimit = options.dailyLimitMinutes ?? answers.daily_minutes;
  const minBreakAbove6h = options.minBreakAbove6h ?? 60;

  const activeCoverage = answers.coverage.filter(
    (r) => openDaySet.has(r.day) && answers.shifts.some((s) => s.id === r.shift_id),
  );
  const weeklyDemandSlots = activeCoverage.reduce((acc, r) => acc + r.minimum, 0);

  if (answers.employee_ids.length === 0) {
    findings.push({
      code: 'no_employees_selected',
      severity: 'error',
      message: 'Nenhum colaborador selecionado. Volte à Etapa 4 e selecione sua equipe.',
    });
  } else if (employees.length > 0 && activeSelected.length === 0) {
    findings.push({
      code: 'no_active_employees',
      severity: 'error',
      message: 'Nenhum dos colaboradores selecionados está ativo nesta unidade.',
    });
  }

  if (activeSelected.length > 40) {
    findings.push({
      code: 'too_many_employees',
      severity: 'error',
      message: `A geração automática aceita até 40 colaboradores por unidade (você selecionou ${activeSelected.length}).`,
    });
  }
  if (answers.shifts.length > 8) {
    findings.push({
      code: 'too_many_shifts',
      severity: 'error',
      message: `A geração automática aceita até 8 turnos por unidade (você cadastrou ${answers.shifts.length}).`,
    });
  }

  // Folgas fixas pendentes (com nome real do colaborador)
  for (const msg of restConfigurationIssues(
    answers,
    activeSelected.map((e) => e.id),
    empNames,
  )) {
    findings.push({ code: 'fixed_rest_missing', severity: 'error', message: msg });
  }

  // Capacidade por colaborador (considerando folgas fixas em dias abertos)
  const capacityByEmployee = new Map<string, number>();
  let weeklyCapacitySlots = 0;

  for (const emp of activeSelected) {
    const target = expectedWorkdaysForEmployee(answers, emp.id);
    const fixed = fixedRestDays(answers, emp.id);
    const availableOpenDays = openDays.filter((d) => !fixed.includes(d)).length;
    const cap = Math.min(target, availableOpenDays);
    capacityByEmployee.set(emp.id, cap);
    weeklyCapacitySlots += cap;

    if (fixed.length > 0 && availableOpenDays < target) {
      findings.push({
        code: `fixed_rest_reduces_workdays_${emp.id}`,
        severity: 'error',
        message: `${emp.display_name}: as folgas fixas coincidem com dias de funcionamento e deixam apenas ${availableOpenDays} dia(s) disponível(is), abaixo dos ${target} dias do regime.`,
      });
    }

    const linkedShifts = options.strictShiftLinks
      ? (answers.employee_shifts[emp.id] || []).filter((id) => answers.shifts.some((s) => s.id === id))
      : resolveEmployeeShiftIds(answers, emp.id);
    if (answers.shifts.length > 0 && linkedShifts.length === 0) {
      findings.push({
        code: `no_shift_linked_${emp.id}`,
        severity: 'error',
        message: `${emp.display_name}: vincule pelo menos um turno na Etapa 4.`,
      });
    }
  }

  // Capacidade global vs demanda mínima semanal
  if (activeSelected.length > 0 && weeklyDemandSlots > weeklyCapacitySlots) {
    const deficit = weeklyDemandSlots - weeklyCapacitySlots;
    findings.push({
      code: 'global_capacity_shortfall',
      severity: 'error',
      message: `Cobertura mínima exige ${weeklyDemandSlots} posto(s)/semana, mas a equipe selecionada (${activeSelected.length} colaborador(es)) cobre no máximo ${weeklyCapacitySlots}. Faltam ${deficit} posto(s)/semana — adicione colaboradores ou reduza o mínimo.`,
    });
  }

  // Capacidade por turno + regras de intervalo/jornada
  for (const shift of answers.shifts) {
    const shiftDemand = activeCoverage
      .filter((r) => r.shift_id === shift.id)
      .reduce((acc, r) => acc + r.minimum, 0);

    const linkedEmployees = activeSelected.filter((emp) => {
      const list = options.strictShiftLinks
        ? answers.employee_shifts[emp.id] || []
        : resolveEmployeeShiftIds(answers, emp.id);
      return list.includes(shift.id);
    });
    const shiftCapacity = linkedEmployees.reduce(
      (acc, emp) => acc + (capacityByEmployee.get(emp.id) ?? 0),
      0,
    );

    if (shiftDemand > 0 && shiftDemand > shiftCapacity) {
      findings.push({
        code: `shift_capacity_${shift.id}`,
        severity: 'error',
        message: `Turno "${shift.name}" exige ${shiftDemand} posto(s)/semana, mas apenas ${linkedEmployees.length} colaborador(es) estão vinculados (máx. ${shiftCapacity} posto(s)/semana). Vincule mais pessoas na Etapa 4 ou ajuste a cobertura.`,
      });
    }

    const details = shiftDurationDetails(shift.start, shift.end, shift.pause);
    if (details.clockMinutes > 360 && shift.pause < minBreakAbove6h) {
      findings.push({
        code: `shift_break_clt_${shift.id}`,
        severity: 'error',
        message: `Turno "${shift.name}" tem ${formatHM(details.clockMinutes)} líquidas com ${shift.pause} min de intervalo (mínimo de ${minBreakAbove6h} min para jornadas acima de 6h · CLT Art. 71).`,
      });
    }

    if (shiftDemand > 0 && linkedEmployees.length > 0) {
      const compatibleCount = linkedEmployees.filter(
        (emp) => details.clockMinutes <= dailyLimitForEmployee(answers, emp.id, unitDailyLimit),
      ).length;
      if (compatibleCount === 0) {
        findings.push({
          code: `shift_exceeds_daily_${shift.id}`,
          severity: 'error',
          message: `Turno "${shift.name}" tem ${formatHM(details.clockMinutes)} de trabalho, acima do limite diário dos colaboradores vinculados (${formatHM(unitDailyLimit)}). Ajuste o turno ou a jornada diária.`,
        });
      }
    }
  }

  // Capacidade por dia da semana (considerando folgas fixas)
  if (activeSelected.length > 0) {
    for (const day of openDays) {
      const dayDemand = activeCoverage
        .filter((r) => r.day === day)
        .reduce((acc, r) => acc + r.minimum, 0);
      if (dayDemand <= 0) continue;
      const availableOnDay = activeSelected.filter(
        (emp) => !fixedRestDays(answers, emp.id).includes(day),
      ).length;
      if (dayDemand > availableOnDay) {
        findings.push({
          code: `day_capacity_${day}`,
          severity: 'error',
          message: `${WEEK_DAYS[day]} exige no mínimo ${dayDemand} pessoa(s), mas apenas ${availableOnDay} colaborador(es) estão disponíveis (considerando folgas fixas).`,
        });
      }
    }
  }

  return {
    isLikelyFeasible: !findings.some((f) => f.severity === 'error'),
    weeklyDemandSlots,
    weeklyCapacitySlots,
    activeSelectedCount: activeSelected.length,
    findings,
  };
}

export interface UnitRuleLimits {
  daily: number;
  weekly: number;
  restDay: string;
}

/**
 * Detecta divergências entre as regras legadas da unidade (aba Regras / scale_rules)
 * e a configuração feita no Wizard da Escala 5x2.
 */
export function detectRuleConflicts(answers: SetupAnswers, rules: UnitRuleLimits): string[] {
  const conflicts: string[] = [];
  if (rules.daily < answers.daily_minutes) {
    conflicts.push(
      `A aba Regras da unidade limita a jornada diária a ${formatHM(rules.daily)}, abaixo dos ${formatHM(answers.daily_minutes)} definidos no Wizard. Ajuste em Planejar → Regras se quiser liberar ${formatHM(answers.daily_minutes)}/dia.`,
    );
  }
  if (rules.weekly < answers.weekly_minutes) {
    conflicts.push(
      `A aba Regras da unidade limita a jornada semanal a ${formatHM(rules.weekly)}, abaixo dos ${formatHM(answers.weekly_minutes)} definidos no Wizard. Ajuste em Planejar → Regras.`,
    );
  }
  if (rules.restDay === 'domingo' && answers.operating_days.includes(6)) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho aos domingos (repouso fixo no domingo), mas o Wizard marcou Domingo como dia de funcionamento.',
    );
  } else if (
    rules.restDay === 'sabado_domingo' &&
    (answers.operating_days.includes(5) || answers.operating_days.includes(6))
  ) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho em Sábado e Domingo, mas o Wizard marcou fim de semana como dia de funcionamento.',
    );
  } else if (rules.restDay === 'segunda' && answers.operating_days.includes(0)) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho às segundas-feiras, mas o Wizard marcou Segunda-feira como dia de funcionamento.',
    );
  }
  return conflicts;
}
