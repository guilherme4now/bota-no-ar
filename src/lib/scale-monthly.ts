import type { MonthlyPlanBaseline } from './scale-publication';
import { sundayRuleFindings } from './scale-unit-rules';
/**
 * Módulo de Planejamento Mensal para Escala 5x2.
 * Permite selecionar o mês inteiro, gerar semanas encadeadas com o solver e apurar o mês todo.
 */

import { addDays, format, parseISO, startOfMonth, endOfMonth, startOfWeek, isSameMonth } from 'date-fns';
import { generatePlanWithCoverageFallback } from './scale-generator';
import { analyzePlan, minimumCoveragePercent, weekDates, type PlanAssignment, type PlanResult, type PlanningContext, type StoredPlan } from './scale-planning';
import { auditUnionCompliance, type EmployeeContractRegime, type UnionAuditReport } from './scale-union-compliance';

export interface MonthOption {
  value: string; // "2026-11"
  label: string; // "Novembro de 2026"
  year: number;
  month: number;
}

export interface MonthlyPlanResult {
  monthKey: string;
  monthLabel: string;
  dates: string[]; // Todas as datas do mês (01 a 30/31)
  mondays: string[]; // Segundas-feiras que cobrem o mês
  weeklySummaries: Record<string, PlanResult>;
  allAssignments: PlanAssignment[];
  totalMinutes: number;
  totalHours: number;
  overallCoveragePercent: number;
  issues: string[];
  /** Alertas legais e avisos operacionais das regras da unidade (não impedem publicar). */
  warnings: { severity: 'legal' | 'operational' | 'block'; source: string; message: string }[];
  unionAudit: UnionAuditReport;
  /** True quando ao menos uma semana tem déficit de cobertura após a tentativa com as mesmas restrições de jornada. */
  usedBestEffortFallback?: boolean;
  /** Published weekly snapshots reused unchanged, including the month boundary. */
  publishedMondays?: string[];
  baseline?: MonthlyPlanBaseline;
}

/** Calculate the selected period using real assignments, including fallback scenarios. */
export function auditMonthlyAssignments(monthOnlyAssignments: PlanAssignment[], monthDays: string[], baseContext: PlanningContext): UnionAuditReport {
  // Auditoria da Convenção Coletiva e Cálculo de Horas Extras apenas sobre os dias do mês selecionado
  const employees = baseContext.employees.filter(
    (e) => e.active && baseContext.answers.employee_ids.includes(e.id)
  );

  const employeeRegimes: Record<string, EmployeeContractRegime> = {};
  for (const e of employees) {
    const cfg = baseContext.answers.employees_config?.[e.id];
    const isFemale = baseContext.answers.unit_rules?.sex?.[e.id] === 'F';
    if (cfg) {
      employeeRegimes[e.id] = {
        sector: cfg.sector,
        regime: cfg.regime,
        dailyHours: cfg.daily_hours,
        weeklyHours: cfg.weekly_hours,
        sundayRotation1x1: cfg.sunday_rotation_1x1 === true || isFemale,
      };
    } else if (isFemale) {
      employeeRegimes[e.id] = {
        sector: baseContext.answers.sectors[0] || 'Geral',
        regime: '5x2_8h24',
        dailyHours: Math.round(((baseContext.answers.daily_minutes || 504) / 60) * 100) / 100,
        weeklyHours: Math.round(((baseContext.answers.weekly_minutes || 2520) / 60) * 100) / 100,
        sundayRotation1x1: true,
      };
    }
  }

  return auditUnionCompliance(
    monthOnlyAssignments,
    monthDays,
    employees,
    employeeRegimes,
    baseContext.rules,
    {
      timezone: baseContext.timezone,
      alternating: baseContext.answers.rest_mode === 'alternating_6x1_4x3',
      sundayRotationMaxWeeks: baseContext.answers.union_cct?.sunday_rotation_max_weeks ?? 3,
      specialDates: baseContext.answers.special_dates,
      includeNightExtension: baseContext.answers.union_cct?.apply_night_extension_sumula_60 === true,
    },
  );

}

/**
 * Retorna as opções de meses disponíveis para o empresário planejar (mês atual + próximos meses).
 */
export function getAvailableMonthOptions(count = 6): MonthOption[] {
  const options: MonthOption[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const value = format(d, 'yyyy-MM');
    const label = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
    options.push({
      value,
      label: capitalized,
      year: d.getFullYear(),
      month: d.getMonth() + 1,
    });
  }

  return options;
}

/**
 * Obtém todas as segundas-feiras que cobrem um determinado mês.
 */
export function getMonthMondays(monthKey: string, fromDate?: string): string[] {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  const firstDay = new Date(year, month - 1, 1);
  const lastDay = endOfMonth(firstDay);

  const mondays: string[] = [];
  let curr = startOfWeek(firstDay, { weekStartsOn: 1 });

  while (curr <= lastDay || isSameMonth(curr, firstDay)) {
    const mondayStr = format(curr, 'yyyy-MM-dd');
    if (!mondays.includes(mondayStr)) {
      mondays.push(mondayStr);
    }
    curr = addDays(curr, 7);
    if (curr > lastDay && !isSameMonth(curr, firstDay)) {
      break;
    }
  }

  return fromDate ? mondays.filter(monday => format(addDays(parseISO(monday), 6), 'yyyy-MM-dd') >= fromDate) : mondays;
}

/**
 * Obtém todas as datas que pertencem a um determinado mês (ex: 2026-11-01 a 2026-11-30).
 */
export function getMonthDays(monthKey: string, fromDate?: string): string[] {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  const firstDay = new Date(year, month - 1, 1);
  const lastDay = endOfMonth(firstDay);

  const days: string[] = [];
  let curr = firstDay;
  while (curr <= lastDay) {
    days.push(format(curr, 'yyyy-MM-dd'));
    curr = addDays(curr, 1);
  }
  return fromDate ? days.filter(date => date >= fromDate) : days;
}

/**
 * Revalida edições manuais em um planejamento mensal encadeando cada semana com o histórico
 * das semanas anteriores, evitando esconder violações de descanso (11h) ou sequência (>5 dias) nas viradas de semana.
 */
export function analyzeMonthlyPlan(
  mondays: string[],
  assignments: PlanAssignment[],
  baseContext: PlanningContext,
  skipPublishedMondays: string[] = [],
): PlanResult[] {
  const accumulatedExisting = [...baseContext.existing];
  const remembered=new Set(accumulatedExisting.filter(a=>a.status!=='cancelled').map(a=>JSON.stringify([a.employee_id,Date.parse(a.starts_at),Date.parse(a.ends_at),a.break_minutes])));
  const remember=(a:PlanAssignment)=>{
    const key=JSON.stringify([a.employee_id,Date.parse(a.starts_at),Date.parse(a.ends_at),a.break_minutes]);
    if(remembered.has(key))return;
    remembered.add(key);
    accumulatedExisting.push({employee_id:a.employee_id,starts_at:a.starts_at,ends_at:a.ends_at,break_minutes:a.break_minutes,status:'confirmed',sector_name:baseContext.answers.shifts.find(sh=>sh.id===a.shift_id)?.sector??null});
  };
  const publishedDates=new Set(skipPublishedMondays.flatMap(weekDates));
  assignments.filter(a=>publishedDates.has(a.date)).forEach(remember);
  const results: PlanResult[] = [];
  for (let idx = 0; idx < mondays.length; idx++) {
    const weekMonday = mondays[idx];
    if (!weekMonday || skipPublishedMondays.includes(weekMonday)) continue;
    const weekDateSet = new Set(
      Array.from({ length: 7 }, (_, d) => format(addDays(parseISO(weekMonday), d), 'yyyy-MM-dd')),
    );
    const weekAssignments = assignments.filter((a) => weekDateSet.has(a.date));
    const summary = analyzePlan(
      weekAssignments,
      weekMonday,
      { ...baseContext, existing: accumulatedExisting },
      idx,
    );
    results.push(summary);
    weekAssignments.forEach(remember);
  }
  return results;
}

/**
 * Gera a escala para o mês todo de forma encadeada.
 * Cada semana é resolvida com o LP-Solver e alimenta a semana seguinte como histórico,
 * garantindo que a regra dos 5 dias consecutivos e descansos não sejam violados nas viradas de semana.
 */
export function generateMonthlyPlan(
  monthKey: string,
  baseContext: PlanningContext,
  variation = 0,
  onProgress?: (week: number, total: number) => void,
  storedPlans: StoredPlan[] = [],
): MonthlyPlanResult {
  const mondays = getMonthMondays(monthKey, baseContext.planningStart);
  const monthDays = getMonthDays(monthKey, baseContext.planningStart);
  if (!monthDays.length) throw new Error('A escala começa em 16/12/2026. Escolha um mês a partir dessa data.');

  const weeklySummaries: Record<string, PlanResult> = {};
  const allAssignments: PlanAssignment[] = [];
  const accumulatedExisting = [...baseContext.existing];
  const publishedByMonday = new Map<string, StoredPlan>();
  const baseline:MonthlyPlanBaseline = {};
  for (const monday of mondays) {
    const matches = storedPlans.filter(plan => plan.period_start === monday);
    if (matches.length > 1) throw new Error(`A semana de ${monday} possui mais de uma escala ativa. Resolva a duplicidade antes de gerar o mês.`);
    const plan = matches[0];
    baseline[monday]=plan?{id:plan.id,version:plan.version}:null;
    if (plan?.status === 'published') publishedByMonday.set(monday, plan);
  }
  // Stored snapshots are immutable. Seed their shifts as real history once,
  // even if the live shifts query already returned the same assignments.
  const existingKey = (row: Pick<PlanAssignment, 'employee_id' | 'starts_at' | 'ends_at' | 'break_minutes'>) =>
    JSON.stringify([row.employee_id, Date.parse(row.starts_at), Date.parse(row.ends_at), row.break_minutes]);
  const existingKeys = new Set(accumulatedExisting.filter(row => row.status !== 'cancelled').map(existingKey));
  const remember = (row: PlanAssignment) => {
    const key = existingKey(row);
    if (existingKeys.has(key)) return;
    existingKeys.add(key);
    accumulatedExisting.push({employee_id:row.employee_id, starts_at:row.starts_at, ends_at:row.ends_at, break_minutes:row.break_minutes, status:'confirmed',sector_name:baseContext.answers.shifts.find(sh=>sh.id===row.shift_id)?.sector??null});
  };
  for (const [monday, plan] of publishedByMonday) {
    const dates = new Set(weekDates(monday));
    if (plan.assignments.some(row => !dates.has(row.date))) throw new Error(`A escala publicada de ${monday} possui datas inconsistentes. Revise o histórico.`);
    plan.assignments.forEach(remember);
  }

  let totalMinutes = 0;
  let usedBestEffortFallback = false;
  const issues: string[] = [];
  const warnings: MonthlyPlanResult['warnings'] = [];

  for (let i = 0; i < mondays.length; i++) {
    const monday = mondays[i];
    if (!monday) continue;

    onProgress?.(i + 1, mondays.length);

    // Contexto com histórico acumulado das semanas anteriores do mês
    const chainedContext: PlanningContext = {
      ...baseContext,
      existing: accumulatedExisting,
    };

    const published = publishedByMonday.get(monday);
    let summary: PlanResult | null = published ? {...published.summary, assignments:published.assignments, issues:[], coverage_issues:[], warnings:(published.summary.warnings ?? []).filter(w => w.severity !== 'block')} : null;
    let lastError: unknown = null;
    // Exactly the weekly server engine: one strict attempt, then at most one
    // coverage-only fallback. Changing the objective's tie-breaker three times
    // does not resolve impossible minimum coverage; no workday rule is relaxed.
    if (!published) try {
      summary = generatePlanWithCoverageFallback(monday, chainedContext, (variation + i) % 20, i);
      if ((summary.coverage_issues?.length ?? 0) > 0) usedBestEffortFallback = true;
    } catch (error) {
      lastError = error;
    }

    if (summary) {
      weeklySummaries[monday] = summary;

      for (const a of summary.assignments) {
        allAssignments.push(a);
        // Alimenta para a próxima semana respeitar descansos e sequências de 5 dias
        remember(a);
      }

      totalMinutes += summary.total_minutes;
      issues.push(...summary.issues);
      warnings.push(...(summary.warnings || []));
    } else {
      issues.push(`Semana de ${monday}: ${lastError instanceof Error ? lastError.message : 'Erro na solução da semana.'}`);
    }
  }

  const monthDaySet = new Set(monthDays);
  {
    const unitNames = new Map(baseContext.employees.map((e) => [e.id, e.display_name]));
    const worked: Record<string, string[]> = {};
    for (const a of allAssignments) (worked[a.employee_id] ||= []).push(a.date);
    const rotation1x1Ids = Object.entries(baseContext.answers.employees_config || {})
      .filter(([, cfg]) => cfg?.sunday_rotation_1x1 === true)
      .map(([empId]) => empId);
    warnings.push(
      ...sundayRuleFindings(
        worked,
        monthDays[0] ?? `${monthKey}-01`,
        monthDays[monthDays.length - 1] ?? `${monthKey}-28`,
        baseContext.answers.unit_rules,
        unitNames,
        rotation1x1Ids,
      ),
    );
  }
  const monthOnlyAssignments = allAssignments.filter((a) => monthDaySet.has(a.date));
  const monthOnlyMinutes = monthOnlyAssignments.reduce((acc, a) => {
    const dur = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000 - (a.break_minutes || 0);
    return acc + Math.max(0, Math.round(dur));
  }, 0);

  const unionAudit = auditMonthlyAssignments(monthOnlyAssignments, monthDays, baseContext);

  const allCoverage = Object.values(weeklySummaries).flatMap((s) => s.coverage).filter((c) => monthDaySet.has(c.date));
  const minTotal = allCoverage.reduce((n, r) => n + r.minimum, 0);
  const overallCoveragePercent = Object.keys(weeklySummaries).length !== mondays.length ? 0 : minTotal
    ? minimumCoveragePercent(allCoverage)
    : allAssignments.length > 0
      ? 100
      : 0;

  const monthDate = parseISO(`${monthKey}-01`);
  const monthLabel = monthDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const capitalizedLabel = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

  return {
    monthKey,
    monthLabel: capitalizedLabel,
    dates: monthDays,
    mondays,
    weeklySummaries,
    allAssignments,
    totalMinutes: monthOnlyMinutes,
    totalHours: Math.round((monthOnlyMinutes / 60) * 10) / 10,
    overallCoveragePercent,
    issues: [...new Set(issues)],
    warnings: [...new Map(warnings.map((w) => [w.message, w])).values()],
    unionAudit,
    usedBestEffortFallback,
    publishedMondays: [...publishedByMonday.keys()],
    baseline,
  };
}
