import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import {
  assignmentAllowed,
  employeeEffectiveLimits,
  makeAssignment,
  netMinutes,
  weekDates,
  type PlanAssignment,
  type PlanningContext,
} from './scale-planning';
import { effectiveCltMinutes } from './scale-union-compliance';
import { vacationOnDate } from './scale-vacations';

export interface SubstituteCandidate {
  employeeId: string;
  displayName: string;
  sector: string;
  eligible: boolean;
  generatesOvertime: boolean;
  sameShiftLinked: boolean;
  weeklyMinutesAfter: number;
  weeklyLimitMinutes: number;
  reason?: string;
}

/**
 * Avalia todos os colaboradores ativos de folga na data do turno alvo e classifica quem pode cobrir
 * uma falta/atestado respeitando 11h interjornada, 35h DSR (Súmula 110 TST), férias e sequência 5x2.
 */
export function findEligibleSubstitutes(
  target: PlanAssignment,
  allAssignments: PlanAssignment[],
  context: PlanningContext,
): SubstituteCandidate[] {
  const shift = context.answers.shifts.find((s) => s.id === target.shift_id);
  if (!shift) return [];

  const targetDate = target.date;
  const monday = format(startOfWeek(parseISO(targetDate), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const wkDates = weekDates(monday);
  const wkDateSet = new Set(wkDates);
  const includeExt = context.answers.union_cct?.apply_night_extension_sumula_60 === true;

  const activeEmployees = context.employees.filter(
    (e) => e.active && context.answers.employee_ids.includes(e.id) && e.id !== target.employee_id,
  );

  const candidates: SubstituteCandidate[] = [];

  for (const emp of activeEmployees) {
    const cfg = context.answers.employees_config?.[emp.id];
    const sector = cfg?.sector || context.answers.sectors[0] || 'Geral';
    const sameShiftLinked = Boolean(context.answers.employee_shifts[emp.id]?.includes(shift.id));
    const limits = employeeEffectiveLimits(emp.id, wkDates, context, 0);

    const empAll = allAssignments.filter((a) => a.employee_id === emp.id);
    const empWeek = empAll.filter((a) => wkDateSet.has(a.date));
    const alreadyWorkingToday = empAll.some((a) => a.date === targetDate);
    const onVacation = Boolean(vacationOnDate(context.vacations || [], emp.id, targetDate));

    const proposed = makeAssignment(emp.id, shift, targetDate, context.timezone);
    const proposedCltMin = effectiveCltMinutes(proposed, context.timezone, includeExt);
    const currentWeekCltMin = empWeek.reduce((acc, a) => acc + effectiveCltMinutes(a, context.timezone, includeExt), 0);
    const weeklyMinutesAfter = currentWeekCltMin + proposedCltMin;

    if (onVacation) {
      candidates.push({
        employeeId: emp.id,
        displayName: emp.display_name,
        sector,
        eligible: false,
        generatesOvertime: false,
        sameShiftLinked,
        weeklyMinutesAfter,
        weeklyLimitMinutes: limits.maxWeeklyMinutes,
        reason: 'Em férias aprovadas nesta data',
      });
      continue;
    }

    if (alreadyWorkingToday) {
      candidates.push({
        employeeId: emp.id,
        displayName: emp.display_name,
        sector,
        eligible: false,
        generatesOvertime: false,
        sameShiftLinked,
        weeklyMinutesAfter,
        weeklyLimitMinutes: limits.maxWeeklyMinutes,
        reason: 'Já escalado neste dia',
      });
      continue;
    }

    if (!assignmentAllowed(proposed, context)) {
      candidates.push({
        employeeId: emp.id,
        displayName: emp.display_name,
        sector,
        eligible: false,
        generatesOvertime: false,
        sameShiftLinked,
        weeklyMinutesAfter,
        weeklyLimitMinutes: limits.maxWeeklyMinutes,
        reason: 'Indisponível ou conflito com turno/regra da unidade',
      });
      continue;
    }

    // Verifica interjornada (11h) e DSR+interjornada (35h · Súmula 110 TST) com os turnos vizinhos no plano atual.
    const sortedWithProposed = [...empAll, proposed].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    let restViolation: string | undefined;
    for (let i = 1; i < sortedWithProposed.length; i++) {
      const prev = sortedWithProposed[i - 1];
      const curr = sortedWithProposed[i];
      if (!prev || !curr) continue;
      if (prev.date !== targetDate && curr.date !== targetDate) continue;
      const gapMin = (Date.parse(curr.starts_at) - Date.parse(prev.ends_at)) / 60_000;
      if (gapMin < limits.minRestMinutes) {
        const gapH = Math.max(0, Math.round((gapMin / 60) * 10) / 10);
        restViolation = `Violaria descanso interjornada de 11h (${gapH}h)`;
        break;
      }
      const dayDiff = Math.round((Date.parse(`${curr.date}T12:00:00Z`) - Date.parse(`${prev.date}T12:00:00Z`)) / 86_400_000);
      if (dayDiff >= 2 && gapMin < 2100) {
        const gapH = Math.max(0, Math.round((gapMin / 60) * 10) / 10);
        restViolation = `Violaria DSR + interjornada de 35h (${gapH}h · Súm. 110 TST)`;
        break;
      }
    }

    if (restViolation) {
      candidates.push({
        employeeId: emp.id,
        displayName: emp.display_name,
        sector,
        eligible: false,
        generatesOvertime: weeklyMinutesAfter > limits.maxWeeklyMinutes,
        sameShiftLinked,
        weeklyMinutesAfter,
        weeklyLimitMinutes: limits.maxWeeklyMinutes,
        reason: restViolation,
      });
      continue;
    }

    // Verifica sequência máxima de dias trabalhados (máx. 5 no 5x2, 6 no alternado).
    const workedSet = new Set(sortedWithProposed.map((a) => a.date));
    let streak = 1;
    for (let back = 1; back <= limits.maxStreak + 1; back++) {
      if (workedSet.has(format(addDays(parseISO(targetDate), -back), 'yyyy-MM-dd'))) streak++;
      else break;
    }
    for (let fwd = 1; fwd <= limits.maxStreak + 1; fwd++) {
      if (workedSet.has(format(addDays(parseISO(targetDate), fwd), 'yyyy-MM-dd'))) streak++;
      else break;
    }
    if (streak > limits.maxStreak) {
      candidates.push({
        employeeId: emp.id,
        displayName: emp.display_name,
        sector,
        eligible: false,
        generatesOvertime: weeklyMinutesAfter > limits.maxWeeklyMinutes,
        sameShiftLinked,
        weeklyMinutesAfter,
        weeklyLimitMinutes: limits.maxWeeklyMinutes,
        reason: `Ultrapassaria ${limits.maxStreak} dias seguidos sem folga (${streak} dias)`,
      });
      continue;
    }

    const net = netMinutes(proposed);
    const generatesOvertime = weeklyMinutesAfter > limits.maxWeeklyMinutes || net > limits.maxDailyMinutes;

    candidates.push({
      employeeId: emp.id,
      displayName: emp.display_name,
      sector,
      eligible: true,
      generatesOvertime,
      sameShiftLinked,
      weeklyMinutesAfter,
      weeklyLimitMinutes: limits.maxWeeklyMinutes,
    });
  }

  return candidates.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.generatesOvertime !== b.generatesOvertime) return a.generatesOvertime ? 1 : -1;
    if (a.sameShiftLinked !== b.sameShiftLinked) return a.sameShiftLinked ? -1 : 1;
    return a.weeklyMinutesAfter - b.weeklyMinutesAfter;
  });
}

/**
 * Substitui o colaborador de um turno específico (ex.: falta ou atestado) por outro colaborador.
 */
export function applySubstitute(
  allAssignments: PlanAssignment[],
  target: PlanAssignment,
  substituteEmployeeId: string,
  context: PlanningContext,
): PlanAssignment[] {
  const shift = context.answers.shifts.find((s) => s.id === target.shift_id);
  if (!shift) return allAssignments;
  const remaining = allAssignments.filter(
    (a) => !(a.employee_id === target.employee_id && a.date === target.date),
  );
  const replacement = makeAssignment(substituteEmployeeId, shift, target.date, context.timezone);
  return [...remaining, replacement];
}

/**
 * Troca os turnos (ou turno × folga) entre duas células (Colaborador A na Data A ↔ Colaborador B na Data B).
 */
export function swapCellAssignments(
  allAssignments: PlanAssignment[],
  empAId: string,
  dateA: string,
  empBId: string,
  dateB: string,
  context: PlanningContext,
): PlanAssignment[] {
  if (empAId === empBId && dateA === dateB) return allAssignments;
  const rowA = allAssignments.find((a) => a.employee_id === empAId && a.date === dateA);
  const rowB = allAssignments.find((a) => a.employee_id === empBId && a.date === dateB);
  const rest = allAssignments.filter(
    (a) =>
      !(a.employee_id === empAId && a.date === dateA) &&
      !(a.employee_id === empBId && a.date === dateB),
  );
  const next = [...rest];
  if (rowB) {
    const shiftB = context.answers.shifts.find((s) => s.id === rowB.shift_id);
    if (shiftB) next.push(makeAssignment(empAId, shiftB, dateA, context.timezone));
  }
  if (rowA) {
    const shiftA = context.answers.shifts.find((s) => s.id === rowA.shift_id);
    if (shiftA) next.push(makeAssignment(empBId, shiftA, dateB, context.timezone));
  }
  return next;
}
