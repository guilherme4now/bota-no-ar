import { netMinutes, weekDates, employeeEffectiveLimits, publicationPauseInsufficient, type PlanAssignment, type PlanningContext, type StoredPlan } from './scale-planning';
import { vacationWorkdays } from './scale-vacations';
import { assignmentsBeforePlanningStart, isPartialLaunchWeek, SCALE_CUTOFF_PUBLICATION_MESSAGE } from './scale-planning-period';

/** Mirror the unchanged database contract; never bypass transactional protections. */
export function publicationCompatibilityIssues(assignments: PlanAssignment[], monday: string, context: PlanningContext): string[] {
  const dates = weekDates(monday);
  const issues: string[] = [];
  const partial = isPartialLaunchWeek(dates, context.planningStart);
  if(context.planningStart && assignmentsBeforePlanningStart(assignments, context.timezone, context.planningStart)) return ['Não é permitido publicar turnos anteriores a 16/12/2026.'];
  if(partial && !context.launchCutoffPublicationReady) return [SCALE_CUTOFF_PUBLICATION_MESSAGE];
  for (const employee of context.employees.filter(e => e.active && context.answers.employee_ids.includes(e.id))) {
    const rows = assignments.filter(a => a.employee_id === employee.id);
    const required = partial ? employeeEffectiveLimits(employee.id, dates, context).requiredWorkdays : vacationWorkdays(context.vacations ?? [], employee.id, dates, context.answers.operating_days);
    if (rows.length !== required || new Set(rows.map(row => row.date)).size !== required) {
      issues.push(`${employee.display_name}: a publicação atual aceita ${required} dia(s) nesta semana. O regime ou a exceção desta prévia exige atualização das proteções de publicação.`);
    }
    const pauseDates=rows.filter(row=>publicationPauseInsufficient(row,context.rules)).map(row=>row.date);
    if (pauseDates.length) {
      issues.push(`${employee.display_name}: a pausa desta prévia não é compatível com a proteção atual de publicação (${pauseDates.map(date=>date.split('-').reverse().join('/')).join(', ')}). O banco exige intervalo de ${context.rules.pause} min para duração bruta superior a 6h. Revise a jornada ou a regra com RH.`);
    }
    if (rows.some(row => netMinutes(row) > context.answers.daily_minutes) || rows.reduce((sum, row) => sum + netMinutes(row), 0) > context.answers.weekly_minutes) {
      issues.push(`${employee.display_name}: a jornada individual ultrapassa o limite da unidade aceito pela publicação atual.`);
    }
  }
  return issues;
}

export function fingerprint(rows: PlanAssignment[]): string {
  return JSON.stringify(rows.map(row => [row.employee_id, row.shift_id, row.date, row.starts_at, row.ends_at, row.break_minutes]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

export type MonthlyPlanBaseline = Record<string, {id:string;version:number}|null>;

export interface MonthlyCommitStep {
  monday: string;
  weekIndex: number;
  assignments: PlanAssignment[];
  planId: string | null;
  version: number;
  skip: boolean;
}

/** Preflight the whole batch before any write; identical published weeks are safe to skip on retry. */
export function monthlyCommitSteps(mondays: string[], assignments: PlanAssignment[], plans: StoredPlan[], baseline?: MonthlyPlanBaseline): MonthlyCommitStep[] {
  return mondays.map((monday, weekIndex) => {
    const dates = new Set(weekDates(monday));
    const rows = assignments.filter(row => dates.has(row.date));
    const matches = plans.filter(plan => plan.period_start === monday);
    if (matches.length > 1) throw new Error(`A semana de ${monday} possui mais de uma escala ativa. Resolva a duplicidade antes de confirmar o mês.`);
    const stored = matches[0];
    if (stored?.status === 'published' && fingerprint(stored.assignments) !== fingerprint(rows)) {
      throw new Error(`A semana de ${monday} já está publicada com outros turnos. Revise-a antes de confirmar o mês.`);
    }
    // Do not adopt an intervening draft version unless the content is identical.
    if (baseline && stored?.status !== 'published') {
      const before=baseline[monday] ?? null;
      const changed=(before?.id ?? null)!==(stored?.id ?? null)||(before?.version ?? 0)!==(stored?.version ?? 0);
      if(changed && (!stored || fingerprint(stored.assignments)!==fingerprint(rows))) {
        throw new Error(`A proposta da semana de ${monday} mudou desde a geração. Reabra a escala antes de confirmar para não sobrescrever outra edição.`);
      }
    }
    return { monday, weekIndex, assignments: rows, planId: stored?.id ?? null, version: stored?.version ?? 0, skip: stored?.status === 'published' };
  });
}

