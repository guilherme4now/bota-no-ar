import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import {
  assignmentAllowed,
  analyzePlan,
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
function checkProposal(rows:PlanAssignment[],monday:string,context:PlanningContext):string|null {
  const dates=new Set(weekDates(monday));
  const weekRows=rows.filter(a=>dates.has(a.date));
  const adjacent=rows.filter(a=>!dates.has(a.date)).map(a=>({...a,status:'published'}));
  return analyzePlan(weekRows,monday,{...context,existing:[...context.existing,...adjacent]}).issues[0]??null;
}
export function findEligibleSubstitutes(
  target: PlanAssignment,
  allAssignments: PlanAssignment[],
  context: PlanningContext,
  strictPlanValidation = false,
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

    if (!sameShiftLinked) {
      candidates.push({employeeId: emp.id, displayName: emp.display_name, sector, eligible: false, generatesOvertime: false, sameShiftLinked, weeklyMinutesAfter, weeklyLimitMinutes: limits.maxWeeklyMinutes, reason: 'Não está habilitado para este turno/setor. Confirme a polivalência no cadastro.'});
      continue;
    }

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

    const weeklyDays = new Set(empWeek.map(a => a.date));
    if (!weeklyDays.has(targetDate) && weeklyDays.size >= limits.requiredWorkdays) {
      candidates.push({employeeId: emp.id, displayName: emp.display_name, sector, eligible: false, generatesOvertime: weeklyMinutesAfter > limits.maxWeeklyMinutes, sameShiftLinked, weeklyMinutesAfter, weeklyLimitMinutes: limits.maxWeeklyMinutes, reason: 'A cobertura direta retiraria uma folga prevista. Procure uma troca compensada de turno.'});
      continue;
    }

    const net = netMinutes(proposed);
    const generatesOvertime = weeklyMinutesAfter > limits.maxWeeklyMinutes || net > limits.maxDailyMinutes;

    const issue=strictPlanValidation?checkProposal([...allAssignments.filter(a=>!(a.employee_id===target.employee_id&&a.date===target.date)),proposed],monday,context):null;
    candidates.push({
      employeeId: emp.id,
      displayName: emp.display_name,
      sector,
      eligible: !issue,
      ...(issue?{reason:issue}:{}),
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

/** Move a day off within its own week, preserving the number of working days.
 * Reject newly introduced scheduling violations, but surface coverage changes
 * so the manager can choose whether to retain the draft and arrange coverage.
 */
export function moveEmployeeDayOff(
  rows: PlanAssignment[], employeeId: string, offDate: string, workDate: string,
  context: PlanningContext, lockedDates: readonly string[] = [],
): { assignments?: PlanAssignment[]; reason?: string; coverageWarnings: string[] } {
  const reject = (reason: string) => ({ reason, coverageWarnings: [] });
  const monday = format(startOfWeek(parseISO(offDate), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const dates = weekDates(monday);
  if (!dates.includes(workDate) || offDate === workDate || lockedDates.includes(offDate) || lockedDates.includes(workDate))
    return reject('Escolha um dia de trabalho editável da mesma semana.');
  if (rows.some(a => a.employee_id === employeeId && a.date === offDate))
    return reject('A data de origem não está mais de folga.');
  const workRows = rows.filter(a => a.employee_id === employeeId && a.date === workDate);
  if (workRows.length !== 1) return reject('Escolha um dia com exatamente um turno.');
  const shift = context.answers.shifts.find(s => s.id === workRows[0]?.shift_id);
  if (!shift || !context.answers.employee_shifts[employeeId]?.includes(shift.id))
    return reject('Colaborador sem vínculo com o turno.');
  const next = swapCellAssignments(rows, employeeId, offDate, employeeId, workDate, context);
  const weekSet = new Set(dates);
  // Adjacent weeks are treated as history for Sunday/streak/rest checks.
  const review = (all: PlanAssignment[]) => analyzePlan(all.filter(a => weekSet.has(a.date)), monday, {
    ...context, existing: [...context.existing, ...all.filter(a => !weekSet.has(a.date)).map(a => ({...a, status: 'published'}))],
  });
  const before = review(rows), after = review(next);
  const previousIssues = new Set(before.issues);
  const coverageIssues = new Set(after.coverage_issues || []);
  const newIssues = after.issues.filter(issue => !previousIssues.has(issue));
  const blocking = newIssues.find(issue => !coverageIssues.has(issue));
  if (blocking) return reject(blocking);
  const moved = next.find(a => a.employee_id === employeeId && a.date === offDate);
  if (!moved || !assignmentAllowed(moved, {...context, existing: [...context.existing, ...rows.filter(a => !weekSet.has(a.date)).map(a => ({...a, status: 'published'}))]}))
    return reject('O turno não respeita a disponibilidade ou as regras de descanso.');
  return { assignments: next, coverageWarnings: newIssues.filter(issue => coverageIssues.has(issue)) };
}

export interface SmartSwapProposal {
  id: string;
  kind: 'day_off_swap' | 'direct_no_overtime' | 'direct_overtime';
  substituteEmployeeId: string;
  substituteName: string;
  substituteSector: string;
  targetEmployeeId: string;
  targetDate: string;
  targetShiftId: string;
  compensationDate?: string;
  compensationShiftId?: string;
  sameSector: boolean;
  sameShiftLinked: boolean;
  generatesOvertime: boolean;
  summary: string;
}

function validateEmployeeSchedule(
  empId: string,
  empRows: PlanAssignment[],
  wkDateSet: Set<string>,
  limits: ReturnType<typeof employeeEffectiveLimits>,
  context: PlanningContext,
  includeExt: boolean,
): { ok: boolean; overtime: boolean; reason?: string } {
  const sorted = [...empRows].sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  // Interjornada 11h + DSR 35h (Súmula 110 TST)
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    const gapMin = (Date.parse(curr.starts_at) - Date.parse(prev.ends_at)) / 60_000;
    if (gapMin < limits.minRestMinutes) {
      return { ok: false, overtime: false, reason: 'Violaria descanso interjornada de 11h' };
    }
    const dayDiff = Math.round((Date.parse(`${curr.date}T12:00:00Z`) - Date.parse(`${prev.date}T12:00:00Z`)) / 86_400_000);
    if (dayDiff >= 2 && gapMin < 2100) {
      return { ok: false, overtime: false, reason: 'Violaria DSR + interjornada de 35h (Súmula 110 TST)' };
    }
  }

  // Sequência máxima de dias seguidos
  const workedDates = [...new Set(sorted.map((r) => r.date))].sort();
  let streak = 1;
  for (let i = 1; i < workedDates.length; i++) {
    const prevD = workedDates[i - 1];
    const currD = workedDates[i];
    if (!prevD || !currD) continue;
    const diff = Math.round((Date.parse(`${currD}T12:00:00Z`) - Date.parse(`${prevD}T12:00:00Z`)) / 86_400_000);
    if (diff === 1) {
      streak++;
      if (streak > limits.maxStreak) {
        return { ok: false, overtime: false, reason: `Ultrapassaria ${limits.maxStreak} dias seguidos sem folga` };
      }
    } else {
      streak = 1;
    }
  }

  const weekRows = sorted.filter((r) => wkDateSet.has(r.date));
  if (new Set(weekRows.map(r=>r.date)).size > limits.requiredWorkdays) return {ok:false,overtime:false,reason:'Excederia os dias trabalhados previstos na semana'};
  const weekCltMin = weekRows.reduce((acc, r) => acc + effectiveCltMinutes(r, context.timezone, includeExt), 0);
  const overtime = weekCltMin > limits.maxWeeklyMinutes;
  return { ok: true, overtime };
}

/**
 * Motor inteligente de substituição e troca de folga:
 * 1) Procura trocas justas de folga na mesma semana (0h extras, respeitando 11h, 35h Súmula 110, férias e sequência 5x2 para AMBOS os colaboradores).
 * 2) Inclui coberturas diretas sem hora extra e, como reserva, coberturas com hora extra.
 */
export function findSmartDayOffSwaps(
  target: PlanAssignment,
  allAssignments: PlanAssignment[],
  context: PlanningContext,
  strictPlanValidation = false,
): SmartSwapProposal[] {
  const targetShift = context.answers.shifts.find((s) => s.id === target.shift_id);
  if (!targetShift) return [];

  const targetDate = target.date;
  const monday = format(startOfWeek(parseISO(targetDate), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const wkDates = weekDates(monday);
  const wkDateSet = new Set(wkDates);
  const includeExt = context.answers.union_cct?.apply_night_extension_sumula_60 === true;

  const targetEmp = context.employees.find((e) => e.id === target.employee_id);
  const targetName = targetEmp?.display_name || 'Colaborador';
  const targetSector = context.answers.employees_config?.[target.employee_id]?.sector || targetShift.sector || 'Geral';
  const targetLimits = employeeEffectiveLimits(target.employee_id, wkDates, context, 0);
  const targetEmpRows = allAssignments.filter((a) => a.employee_id === target.employee_id);
  const targetWorkedDates = new Set(targetEmpRows.map((a) => a.date));

  const directCandidates = findEligibleSubstitutes(target, allAssignments, context, strictPlanValidation);
  const proposals: SmartSwapProposal[] = [];

  for (const cand of directCandidates) {
    if (!cand.sameShiftLinked) continue;
    const sameSector = cand.sector.toLowerCase() === targetSector.toLowerCase();

    // 1. Cobertura direta sem hora extra
    if (cand.eligible && !cand.generatesOvertime) {
      proposals.push({
        id: `direct_0he_${cand.employeeId}_${targetDate}`,
        kind: 'direct_no_overtime',
        substituteEmployeeId: cand.employeeId,
        substituteName: cand.displayName,
        substituteSector: cand.sector,
        targetEmployeeId: target.employee_id,
        targetDate,
        targetShiftId: target.shift_id,
        sameSector,
        sameShiftLinked: cand.sameShiftLinked,
        generatesOvertime: false,
        summary: `${cand.displayName} cobre ${targetName} em ${targetDate} sem hora extra (${Math.round(cand.weeklyMinutesAfter / 60)}h/${Math.round(cand.weeklyLimitMinutes / 60)}h na semana).`,
      });
    }

    // 2. Troca justa de folga na mesma semana (B cobre A em targetDate, A cobre B em swapDate -> 0h extras para ambos)
    const subRows = allAssignments.filter((a) => a.employee_id === cand.employeeId);
    const subWorksOnTarget = subRows.some((a) => a.date === targetDate);
    const subOnVacationTarget = Boolean(vacationOnDate(context.vacations || [], cand.employeeId, targetDate));
    if (!subWorksOnTarget && !subOnVacationTarget) {
      const subLimits = employeeEffectiveLimits(cand.employeeId, wkDates, context, 0);
      const subWeekShifts = subRows.filter((a) => wkDateSet.has(a.date) && a.date !== targetDate);

      for (const subShiftRow of subWeekShifts) {
        const swapDate = subShiftRow.date;
        if (targetWorkedDates.has(swapDate)) continue;
        if (vacationOnDate(context.vacations || [], target.employee_id, swapDate)) continue;

        const swapShiftDef = context.answers.shifts.find((s) => s.id === subShiftRow.shift_id);
        if (!swapShiftDef || !context.answers.employee_shifts[target.employee_id]?.includes(swapShiftDef.id)) continue;

        const bTakesTarget = makeAssignment(cand.employeeId, targetShift, targetDate, context.timezone);
        const aTakesSwap = makeAssignment(target.employee_id, swapShiftDef, swapDate, context.timezone);

        if (!assignmentAllowed(bTakesTarget, context) || !assignmentAllowed(aTakesSwap, context)) continue;

        const nextARows = [
          ...targetEmpRows.filter((a) => a.date !== targetDate),
          aTakesSwap,
        ];
        const nextBRows = [
          ...subRows.filter((a) => a.date !== swapDate),
          bTakesTarget,
        ];

        const checkA = validateEmployeeSchedule(target.employee_id, nextARows, wkDateSet, targetLimits, context, includeExt);
        const checkB = validateEmployeeSchedule(cand.employeeId, nextBRows, wkDateSet, subLimits, context, includeExt);

        const proposedRows=[...allAssignments.filter(a=>a.employee_id!==target.employee_id&&a.employee_id!==cand.employeeId),...nextARows,...nextBRows];
        if (checkA.ok && checkB.ok && !checkA.overtime && !checkB.overtime && (!strictPlanValidation||!checkProposal(proposedRows,monday,context))) {
          proposals.push({
            id: `swap_${cand.employeeId}_${targetDate}_${swapDate}`,
            kind: 'day_off_swap',
            substituteEmployeeId: cand.employeeId,
            substituteName: cand.displayName,
            substituteSector: cand.sector,
            targetEmployeeId: target.employee_id,
            targetDate,
            targetShiftId: target.shift_id,
            compensationDate: swapDate,
            compensationShiftId: subShiftRow.shift_id,
            sameSector,
            sameShiftLinked: cand.sameShiftLinked,
            generatesOvertime: false,
            summary: `Troca justa (0h extras): ${cand.displayName} cobre ${targetName} em ${targetDate} e ${targetName} cobre ${cand.displayName} em ${swapDate} (sujeita à revisão das regras da unidade).`,
          });
          break; // 1 melhor data de compensação por colega para manter lista limpa
        }
      }
    }

    // 3. Reserva: cobertura direta com hora extra
    if (cand.eligible && cand.generatesOvertime) {
      const extraMin = Math.max(0, cand.weeklyMinutesAfter - cand.weeklyLimitMinutes);
      const extraH = Math.round((extraMin / 60) * 10) / 10;
      proposals.push({
        id: `direct_he_${cand.employeeId}_${targetDate}`,
        kind: 'direct_overtime',
        substituteEmployeeId: cand.employeeId,
        substituteName: cand.displayName,
        substituteSector: cand.sector,
        targetEmployeeId: target.employee_id,
        targetDate,
        targetShiftId: target.shift_id,
        sameSector,
        sameShiftLinked: cand.sameShiftLinked,
        generatesOvertime: true,
        summary: `Reserva com hora extra: ${cand.displayName} pode cobrir ${targetDate} (+${extraH}h extras na semana, respeitando 11h/35h).`,
      });
    }
  }

  const kindRank = (k: SmartSwapProposal['kind']) =>
    k === 'day_off_swap' ? 0 : k === 'direct_no_overtime' ? 1 : 2;

  return proposals.sort((a, b) => {
    if (kindRank(a.kind) !== kindRank(b.kind)) return kindRank(a.kind) - kindRank(b.kind);
    if (a.sameSector !== b.sameSector) return a.sameSector ? -1 : 1;
    if (a.sameShiftLinked !== b.sameShiftLinked) return a.sameShiftLinked ? -1 : 1;
    return a.substituteName.localeCompare(b.substituteName, 'pt-BR');
  });
}

/**
 * Aplica uma proposta inteligente de substituição ou troca de folga (0h extras) no rascunho da escala.
 */
export function applySmartSwap(
  allAssignments: PlanAssignment[],
  proposal: SmartSwapProposal,
  context: PlanningContext,
): PlanAssignment[] {
  const targetShift = context.answers.shifts.find((s) => s.id === proposal.targetShiftId);
  if (!targetShift) return allAssignments;

  if (proposal.kind === 'day_off_swap' && proposal.compensationDate && proposal.compensationShiftId) {
    const compShift = context.answers.shifts.find((s) => s.id === proposal.compensationShiftId);
    if (!compShift) return allAssignments;

    const rest = allAssignments.filter(
      (a) =>
        !(a.employee_id === proposal.targetEmployeeId && a.date === proposal.targetDate) &&
        !(a.employee_id === proposal.substituteEmployeeId && a.date === proposal.compensationDate),
    );
    return [
      ...rest,
      makeAssignment(proposal.substituteEmployeeId, targetShift, proposal.targetDate, context.timezone),
      makeAssignment(proposal.targetEmployeeId, compShift, proposal.compensationDate, context.timezone),
    ];
  }

  const rest = allAssignments.filter(
    (a) => !(a.employee_id === proposal.targetEmployeeId && a.date === proposal.targetDate),
  );
  return [
    ...rest,
    makeAssignment(proposal.substituteEmployeeId, targetShift, proposal.targetDate, context.timezone),
  ];
}

export function formatSmartSwapSummary(
  proposals: SmartSwapProposal[],
  blockedCandidates: SubstituteCandidate[],
): string {
  const lines: string[] = [];
  if (proposals.length > 0) {
    lines.push('Melhores opções calculadas (confirme regras coletivas e disponibilidade):');
    proposals.slice(0, 4).forEach((p, idx) => {
      lines.push(`${idx + 1}. ${p.summary}`);
    });
  } else {
    lines.push('Nenhuma troca automática sem conflito encontrada na equipe ativa desta semana.');
  }
  const blocked = blockedCandidates.filter((c) => !c.eligible && c.reason).slice(0, 3);
  if (blocked.length > 0) {
    lines.push('Cobertura direta indisponível:');
    blocked.forEach((b) => lines.push(`- ${b.displayName}: ${b.reason}`));
  }
  return lines.join('\n');
}
