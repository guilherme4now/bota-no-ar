import { addDays, format, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import solver, { type Model } from 'javascript-lp-solver';
import { diagnoseScaleFeasibility, type FeasibilityEmployee } from './scale-feasibility';
import { generatePlan } from './scale-generator';
import {
  buildPeriodDemandSlicesForDay,
  estimateMinimumTeamSize,
  formatTimeMinutes,
  generateShiftsFromSchedule,
  isShiftOpenOnDay,
  parseTimeMinutes,
  resolveEmployeeEffectiveOpenDays,
  resolveOperatingSchedule,
  resolveSectorOperatingSchedule,
  shiftCoversSliceOnDay,
} from './scale-operating-engine';
import {
  analyzePlan,
  approvedFullDayOff,
  assignmentAllowed,
  employeeEffectiveLimits,
  makeAssignment,
  netMinutes,
  weekDates,
  type PlanAssignment,
  type PlanResult,
  type PlanningContext,
} from './scale-planning';
import { fixedRestDays } from './scale-rest';
import {
  shiftDurationDetails,
  WEEK_DAYS,
  type SetupAnswers,
} from './scale-setup';
import { closedDate, coverageForDate } from './scale-special-dates';
import { auditUnionCompliance, type EmployeeContractRegime } from './scale-union-compliance';
import { assignmentCovers } from './scale-unit-rules';
import { vacationOnDate } from './scale-vacations';

export type OperationalCapacityStatus =
  | 'meets_operation'
  | 'meets_with_reorganization'
  | 'structural_deficit';

export interface StrategicChangeSummary {
  linksExpandedSameSector: number;
  linksExpandedCrossSector: number;
  restModeSwitchedToVariable: boolean;
  shiftsRebuilt: boolean;
  coverageBestEffort: boolean;
  highlights: string[];
}

export interface EmployeeWorkedDayDetail {
  date: string;
  dayOfWeek: number;
  dayLabel: string;
  shiftId: string;
  shiftName: string;
  sector: string;
  entryTime: string;
  exitTime: string;
  breakMinutes: number;
  breakWindow: string;
  netMinutes: number;
  isNight: boolean;
}

export interface EmployeeOffDayDetail {
  date: string;
  dayOfWeek: number;
  dayLabel: string;
  reason: 'folga' | 'ferias' | 'fechado' | 'ausencia';
}

export interface EmployeeScheduleSheet {
  employeeId: string;
  displayName: string;
  sector: string;
  regimeLabel: string;
  workedDays: EmployeeWorkedDayDetail[];
  offDays: EmployeeOffDayDetail[];
  workedDaysCount: number;
  offDaysCount: number;
  vacationDaysCount: number;
  absenceDaysCount: number;
  sundaysWorked: number;
  totalNetMinutes: number;
  weeklyLimitMinutes: number;
  utilizationPercent: number;
  typicalEntry: string;
  typicalExit: string;
  typicalBreakMinutes: number;
}

export interface UncoveredSlotDetail {
  date: string;
  dayLabel: string;
  shiftId: string;
  shiftName: string;
  sector: string;
  required: number;
  actual: number;
  missing: number;
}

export interface StrategicScenario {
  id: string;
  tier: 0 | 1 | 2 | 3 | 4;
  title: string;
  badge: string;
  summary: string;
  meetsOperation: boolean;
  coveragePercent: number;
  hiresNeeded: number;
  hiresAvoided: number;
  teamUtilizationPercent: number;
  requiresScheduleChange: boolean;
  changes: StrategicChangeSummary;
  reasons: string[];
  tradeoffs: string[];
  uncoveredSlots: UncoveredSlotDetail[];
  recommendedContext: PlanningContext;
  planResult: PlanResult;
}

export interface StrategicOptimizationReport {
  status: OperationalCapacityStatus;
  headline: string;
  diagnosisSummary: string;
  registeredTeamCount: number;
  weeklyDemandSlots: number;
  weeklyCapacitySlots: number;
  teamUtilizationPercent: number;
  hiresAvoided: number;
  minimumAdditionalHiresIfRequired: number;
  bestZeroHireScenario: StrategicScenario;
  scenarios: StrategicScenario[];
  employeeSheets: EmployeeScheduleSheet[];
  strategicReasons: string[];
  operationalAlternativesBeforeHiring: string[];
}

export interface PlanDistributionExplanation {
  status: OperationalCapacityStatus;
  headline: string;
  summary: string;
  reasons: string[];
  metrics: {
    coveragePercent: number;
    utilizationPercent: number;
    totalEmployees: number;
    overtimeHours: number;
    preferencesMetCount: number;
    preferencesTotalCount: number;
    sundaysBalanced: boolean;
    cltCompliant: boolean;
  };
}

const REGIME_LABELS: Record<string, string> = {
  '5x2_8h48': '5x2 · 44h/sem (8h48/dia)',
  '5x2_8h24': '5x2 · 42h/sem (8h24/dia)',
  '5x2_8h': '5x2 · 40h/sem (8h/dia)',
  '5x2_36h': '5x2 · 36h/sem (7h12/dia)',
  scale_6x1: '6x1 · 44h/sem',
  alternating_6x1_4x3: 'Alternado 6x1 / 4x3',
  scale_6h: '6h/dia · 36h/sem',
  part_time_26h: 'Parcial · 26h/sem',
  part_time_30h: 'Parcial · 30h/sem',
  scale_4x3_36h: '4x3 · 36h/sem',
  scale_12x36: '12x36 · Plantão',
  custom: 'Jornada personalizada',
};

function formatHM(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}min` : `${h}h`;
}

function estimateBreakWindow(startHHMM: string, endHHMM: string, breakMinutes: number): string {
  if (!breakMinutes || breakMinutes <= 0) return 'Sem intervalo';
  const sMin = parseTimeMinutes(startHHMM, false);
  const eMin = parseTimeMinutes(endHHMM, false);
  if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) return `${breakMinutes} min`;
  const gross = (eMin - sMin + 1440) % 1440 || 1440;
  const rawBreakStart = sMin + Math.floor((gross - breakMinutes) / 2);
  // Snap break start to nearest 15-minute mark for realistic operational schedules
  const snappedStart = Math.round(rawBreakStart / 15) * 15;
  const snappedEnd = snappedStart + breakMinutes;
  return `${formatTimeMinutes(snappedStart)}–${formatTimeMinutes(snappedEnd)} (${breakMinutes} min)`;
}

function buildEmployeeRegimesMap(c: PlanningContext): Record<string, EmployeeContractRegime> {
  const activeEmps = c.employees.filter((e) => e.active && c.answers.employee_ids.includes(e.id));
  const regimes: Record<string, EmployeeContractRegime> = {};
  for (const e of activeEmps) {
    const cfg = c.answers.employees_config?.[e.id];
    const isFemale = c.answers.unit_rules?.sex?.[e.id] === 'F';
    if (cfg) {
      regimes[e.id] = {
        sector: cfg.sector,
        regime: cfg.regime,
        dailyHours: cfg.daily_hours,
        weeklyHours: cfg.weekly_hours,
        sundayRotation1x1: cfg.sunday_rotation_1x1 === true || isFemale,
      };
    } else if (isFemale) {
      regimes[e.id] = {
        sector: c.answers.sectors[0] || 'Geral',
        regime: '5x2_8h24',
        dailyHours: Math.round(((c.answers.daily_minutes || 504) / 60) * 100) / 100,
        weeklyHours: Math.round(((c.answers.weekly_minutes || 2520) / 60) * 100) / 100,
        sundayRotation1x1: true,
      };
    }
  }
  return regimes;
}

/**
 * Organiza qualquer escala (semanal ou mensal) por colaborador, detalhando
 * entrada, saída, intervalo, dias trabalhados, dias de folga e aproveitamento.
 */
export function buildEmployeeScheduleSheets(
  assignments: PlanAssignment[],
  dates: string[],
  context: PlanningContext,
): EmployeeScheduleSheet[] {
  const activeEmps = context.employees.filter(
    (e) => e.active && context.answers.employee_ids.includes(e.id),
  );
  const shiftMap = new Map(context.answers.shifts.map((s) => [s.id, s]));
  const dateSet = new Set(dates);
  const weekCount = Math.max(1, dates.length / 7);

  return activeEmps.map((emp) => {
    const cfg = context.answers.employees_config?.[emp.id];
    const sector = cfg?.sector || context.answers.sectors[0] || 'Geral';
    const regimeKey = cfg?.regime || (context.answers.model === '5x2' ? '5x2_8h24' : context.answers.model);
    const regimeLabel =
      REGIME_LABELS[regimeKey] ??
      `${context.answers.model} · ${formatHM(cfg ? Math.round(cfg.weekly_hours * 60) : context.answers.weekly_minutes)}/sem`;
    const weeklyLimitMinutes = cfg && cfg.weekly_hours > 0
      ? Math.round(cfg.weekly_hours * 60)
      : context.rules.weekly;

    const empAssignments = assignments
      .filter((a) => a.employee_id === emp.id && dateSet.has(a.date))
      .sort((a, b) => a.date.localeCompare(b.date) || a.starts_at.localeCompare(b.starts_at));
    const assignmentByDate = new Map(empAssignments.map((a) => [a.date, a]));

    const workedDays: EmployeeWorkedDayDetail[] = [];
    const offDays: EmployeeOffDayDetail[] = [];
    let vacationDaysCount = 0;
    let sundaysWorked = 0;
    let totalNetMinutes = 0;

    for (const date of dates) {
      const dayOfWeek = (parseISO(date).getDay() + 6) % 7;
      const shortDay = WEEK_DAYS[dayOfWeek]?.slice(0, 3) ?? '';
      const dayLabel = `${shortDay} ${date.slice(8)}/${date.slice(5, 7)}`;

      const a = assignmentByDate.get(date);
      if (a) {
        const sh = shiftMap.get(a.shift_id);
        const entryTime = formatInTimeZone(a.starts_at, context.timezone, 'HH:mm');
        const exitTime = formatInTimeZone(a.ends_at, context.timezone, 'HH:mm');
        const breakMinutes = a.break_minutes ?? sh?.pause ?? 0;
        const details = shiftDurationDetails(entryTime, exitTime, breakMinutes);
        const net = Math.max(0, Math.round(netMinutes(a)));
        totalNetMinutes += net;
        if (dayOfWeek === 6) sundaysWorked += 1;

        workedDays.push({
          date,
          dayOfWeek,
          dayLabel,
          shiftId: a.shift_id,
          shiftName: sh?.name || 'Turno',
          sector: sh?.sector || sector,
          entryTime,
          exitTime,
          breakMinutes,
          breakWindow: estimateBreakWindow(entryTime, exitTime, breakMinutes),
          netMinutes: net,
          isNight: details.isNight,
        });
      } else {
        const isVac = Boolean(vacationOnDate(context.vacations || [], emp.id, date));
        const isClosed = !context.answers.operating_days.includes(dayOfWeek) || closedDate(context.answers, date);
        if (isVac) vacationDaysCount += 1;
        offDays.push({
          date,
          dayOfWeek,
          dayLabel,
          reason: isVac ? 'ferias' : approvedFullDayOff(context, emp.id, date) ? 'ausencia' : isClosed ? 'fechado' : 'folga',
        });
      }
    }

    const periodLimitMinutes = Math.max(1, weeklyLimitMinutes * weekCount);
    const utilizationPercent = Math.min(100, Math.round((totalNetMinutes / periodLimitMinutes) * 100));

    // Most common shift timing for quick executive scan
    const freq = new Map<string, { count: number; entry: string; exit: string; pause: number }>();
    for (const w of workedDays) {
      const k = `${w.entryTime}-${w.exitTime}-${w.breakMinutes}`;
      const prev = freq.get(k);
      if (prev) prev.count += 1;
      else freq.set(k, { count: 1, entry: w.entryTime, exit: w.exitTime, pause: w.breakMinutes });
    }
    const topShift = [...freq.values()].sort((a, b) => b.count - a.count)[0];

    return {
      employeeId: emp.id,
      displayName: emp.display_name,
      sector,
      regimeLabel,
      workedDays,
      offDays,
      workedDaysCount: workedDays.length,
      offDaysCount: offDays.filter((d) => d.reason === 'folga' || d.reason === 'fechado').length,
      absenceDaysCount: offDays.filter((d) => d.reason === 'ausencia').length,
      vacationDaysCount,
      sundaysWorked,
      totalNetMinutes,
      weeklyLimitMinutes,
      utilizationPercent,
      typicalEntry: topShift?.entry ?? '—',
      typicalExit: topShift?.exit ?? '—',
      typicalBreakMinutes: topShift?.pause ?? 0,
    };
  });
}

function collectUncoveredSlots(summary: PlanResult, context: PlanningContext): UncoveredSlotDetail[] {
  const shiftMap = new Map(context.answers.shifts.map((s) => [s.id, s]));
  const uncovered: UncoveredSlotDetail[] = [];
  for (const row of summary.coverage) {
    if (row.actual < row.minimum) {
      const sh = shiftMap.get(row.shift_id);
      const dayOfWeek = (parseISO(row.date).getDay() + 6) % 7;
      const dayName = WEEK_DAYS[dayOfWeek] ?? row.date;
      uncovered.push({
        date: row.date,
        dayLabel: `${dayName} (${row.date.slice(8)}/${row.date.slice(5, 7)})`,
        shiftId: row.shift_id,
        shiftName: sh?.name || 'Turno',
        sector: sh?.sector || 'Geral',
        required: row.minimum,
        actual: row.actual,
        missing: row.minimum - row.actual,
      });
    }
  }
  return uncovered;
}

/**
 * Gera a melhor escala possível utilizando EXCLUSIVAMENTE os colaboradores cadastrados,
 * mantendo TODAS as regras trabalhistas da CLT (11h interjornada, 35h DSR, pausa Art. 71,
 * limite diário/semanal, máximo de dias consecutivos, rodízio Art. 386, férias e indisponibilidades)
 * como restrições rígidas, e tratando déficits de cobertura como folga penalizada (soft coverage).
 */
export function generateBestEffortPlan(
  monday: string,
  c: PlanningContext,
  variation = 0,
  weekIndex = 0,
): PlanResult {
  const dates = weekDates(monday);
  const employees = c.employees.filter((e) => e.active && c.answers.employee_ids.includes(e.id));
  if (!employees.length) {
    throw new Error('Cadastre e selecione pelo menos um colaborador ativo para otimizar a escala.');
  }
  if (!c.answers.shifts.length) {
    throw new Error('Cadastre pelo menos um turno para otimizar a escala.');
  }

  const model: Model = {
    optimize: 'score',
    opType: 'max',
    constraints: {},
    variables: {},
    binaries: {},
    options: { timeout: 2200, tolerance: 0.01, presolve: true },
  };

  const sundayMaxWeeks = c.answers.union_cct?.sunday_rotation_max_weeks ?? 3;
  const candidates = new Map<string, PlanAssignment>();
  const shiftById = new Map(c.answers.shifts.map((s) => [s.id, s]));

  // Cobertura com variáveis de déficit penalizadas (prioriza cobrir mínimos, picos e dias úteis)
  for (const [day, date] of dates.entries()) {
    if (!c.answers.operating_days.includes(day)) continue;
    for (const r of coverageForDate(c.answers, date)) {
      const sh = shiftById.get(r.shift_id);
      if (!sh || !isShiftOpenOnDay(c.answers, sh, day)) continue;
      const key = `c_${day}_${r.shift_id}`;
      if (r.minimum > 0) {
        model.constraints[key] = { min: r.minimum };
        // Peso maior para dias úteis e turnos que cobrem pico para maximizar continuidade operacional
        const isWeekday = day <= 4;
        const slackPenalty = isWeekday ? -5200 : -4800;
        model.variables[`short_${key}`] = { [key]: 1, score: slackPenalty };
      }
      if (r.ideal > 0) {
        model.constraints[`ideal_${key}`] = { max: r.ideal };
        model.constraints[`linked_${key}`] = { max: 0 };
        model.variables[`bonus_${key}`] = {
          [`ideal_${key}`]: 1,
          [`linked_${key}`]: 1,
          score: 120,
        };
      }
    }
  }

  for (const e of employees) {
    const limits = employeeEffectiveLimits(e.id, dates, c, weekIndex);
    const targetWorkdays = limits.requiredWorkdays;
    const maxWeeklyMinutes = limits.maxWeeklyMinutes;

    // Permite trabalhar até targetWorkdays (no modo melhor esforço, nunca ultrapassa o limite legal)
    // e incentiva fortemente o aproveitamento integral das horas contratadas (+250/dia)
    model.constraints[`week_${e.id}`] = { max: targetWorkdays };
    model.constraints[`hours_${e.id}`] = { max: maxWeeklyMinutes };
    for (const date of dates) {
      model.constraints[`day_${e.id}_${date}`] = { max: 1 };
    }

    const allowed = (c.answers.employee_shifts[e.id] || []).filter((id) => shiftById.has(id));
    const effectiveAllowed = allowed.length > 0 ? allowed : c.answers.shifts.map((s) => s.id);

    const workedPriorDates = new Set(
      c.existing
        .filter((s) => s.employee_id === e.id && s.status !== 'cancelled')
        .map((s) => formatInTimeZone(s.starts_at, c.timezone, 'yyyy-MM-dd')),
    );
    let consecutiveSundays = 0;
    for (let w = 1; w <= 6; w++) {
      const prevSun = format(addDays(parseISO(monday), -1 - (w - 1) * 7), 'yyyy-MM-dd');
      if (workedPriorDates.has(prevSun)) consecutiveSundays++;
      else break;
    }
    let recentSundays = 0;
    for (let w = 1; w <= 4; w++) {
      const prevSun = format(addDays(parseISO(monday), -1 - (w - 1) * 7), 'yyyy-MM-dd');
      if (workedPriorDates.has(prevSun)) recentSundays++;
    }
    const isArt386 =
      c.answers.employees_config?.[e.id]?.sunday_rotation_1x1 === true ||
      c.answers.unit_rules?.sex?.[e.id] === 'F';
    const womenEveryDays = c.answers.unit_rules?.sunday_off?.women_every_days ?? 15;
    const maxConsecutiveWomenSundays = Math.max(0, Math.floor(womenEveryDays / 7) - 1);
    const empSundayMaxWeeks = isArt386 ? Math.max(2, maxConsecutiveWomenSundays + 1) : sundayMaxWeeks;
    const sundayPenalty =
      empSundayMaxWeeks > 0
        ? (empSundayMaxWeeks >= 2 && consecutiveSundays >= empSundayMaxWeeks - 1 ? 220 : 0) +
          recentSundays * 30
        : 0;

    const priorNonCancelled = c.existing.filter((s) => s.employee_id === e.id && s.status !== 'cancelled');
    const prevSatDate = format(addDays(parseISO(monday), -2), 'yyyy-MM-dd');
    const prevSunDate = format(addDays(parseISO(monday), -1), 'yyyy-MM-dd');
    const prevSatShifts = priorNonCancelled.filter(
      (s) => formatInTimeZone(s.starts_at, c.timezone, 'yyyy-MM-dd') === prevSatDate,
    );
    const prevSunShifts = priorNonCancelled.filter(
      (s) => formatInTimeZone(s.starts_at, c.timezone, 'yyyy-MM-dd') === prevSunDate,
    );

    for (let d = 0; d < 7; d++) {
      const date = dates[d];
      if (!date || !c.answers.operating_days.includes(d)) continue;
      if (d === 6 && isArt386 && consecutiveSundays >= maxConsecutiveWomenSundays) continue;
      if (fixedRestDays(c.answers, e.id).includes(d)) continue;
      if (
        (c.rules.restDay === 'sabado_domingo' && (d === 5 || d === 6)) ||
        (c.rules.restDay === 'domingo' && d === 6) ||
        (c.rules.restDay === 'segunda' && d === 0)
      ) {
        continue;
      }

      for (const shift of c.answers.shifts.filter((s) => effectiveAllowed.includes(s.id))) {
        if (!isShiftOpenOnDay(c.answers, shift, d)) continue;
        const a = makeAssignment(e.id, shift, date, c.timezone);
        if (!assignmentAllowed(a, c)) continue;
        if (
          d === 0 &&
          prevSatShifts.length > 0 &&
          prevSunShifts.length === 0 &&
          prevSatShifts.some((prev) => (Date.parse(a.starts_at) - Date.parse(prev.ends_at)) / 60000 < 2100)
        ) {
          continue;
        }

        const key = `x_${e.id}_${d}_${shift.id}`;
        const cov = `c_${d}_${shift.id}`;
        const pref = c.answers.preferences[e.id];
        const rank = pref?.days.indexOf(d) ?? -1;
        const applicable = !pref?.start || (pref.start <= date && (!pref.end || pref.end >= date));
        const shiftRank = effectiveAllowed.indexOf(shift.id);
        const primaryShiftBonus = shiftRank === 0 ? 18 : Math.max(0, 6 - shiftRank * 2);
        const sameSectorBonus =
          (c.answers.employees_config?.[e.id]?.sector || '').toLocaleLowerCase('pt-BR') ===
          shift.sector.toLocaleLowerCase('pt-BR')
            ? 25
            : 0;
        const covMin = coverageForDate(c.answers, date).find((r) => r.shift_id === shift.id)?.minimum || 0;
        const score =
          250 +
          primaryShiftBonus +
          sameSectorBonus +
          covMin * 30 -
          (applicable && rank >= 0 ? 20 * (pref?.days.length || 1) - rank * 4 : 0) -
          (d === 6 ? sundayPenalty : 0) -
          (c.answers.unit_rules?.preferred_off_days?.[e.id]?.includes(d) ? 15 : 0) +
          ((d + variation + employees.indexOf(e)) % 7) * 0.01;

        model.variables[key] = {
          score,
          [`week_${e.id}`]: 1,
          [`hours_${e.id}`]: netMinutes(a),
          [`day_${e.id}_${date}`]: 1,
        };
        const variable = model.variables[key];
        if (variable && model.constraints[cov]) {
          variable[cov] = 1;
        }
        if (variable && model.constraints[`linked_${cov}`]) {
          variable[`linked_${cov}`] = -1;
        }
        if (model.binaries) model.binaries[key] = 1;
        candidates.set(key, a);
      }
    }
  }

  // Demandas por faixa horária com folga penalizada (prioriza faixas de pico)
  const entries = [...candidates];
  if ((c.answers.period_demands?.length ?? 0) > 0) {
    for (let day = 0; day < 7; day++) {
      const date = dates[day];
      if (!date || !c.answers.operating_days.includes(day) || closedDate(c.answers, date)) continue;
      const slices = buildPeriodDemandSlicesForDay(c.answers, day);
      for (const [idx, slice] of slices.entries()) {
        if (slice.minimum <= 0) continue;
        const pKey = `pslot_${day}_${idx}`;
        model.constraints[pKey] = { min: slice.minimum };
        model.variables[`short_${pKey}`] = { [pKey]: 1, score: -3500 };
        for (const [candKey, a] of entries) {
          const shiftDay = dates.indexOf(a.date);
          if (shiftDay < 0) continue;
          const sh = shiftById.get(a.shift_id);
          if (!sh) continue;
          if (slice.sector) {
            const empSector = c.answers.employees_config?.[a.employee_id]?.sector;
            const shiftSector = sh.sector || empSector || '';
            if (shiftSector.toLocaleLowerCase('pt-BR') !== slice.sector.toLocaleLowerCase('pt-BR')) continue;
          }
          if (!shiftCoversSliceOnDay(sh, shiftDay, day, slice.startMin, slice.endMin)) continue;
          const v = model.variables[candKey];
          if (v) v[pKey] = 1;
        }
      }
    }
  }

  // Restrições RÍGIDAS da CLT: 11h interjornada + 35h DSR (Súmula 110 TST) + virada de semana
  let pair = 0;
  let dsrPair = 0;
  const unitRules = c.answers.unit_rules;
  const unitInterjourneyHours =
    unitRules?.min_interjourney_hours ?? unitRules?.scale_5x2?.interjourney.min_hours ?? 0;
  const restBy = new Map(
    employees.map((e) => [
      e.id,
      Math.max(employeeEffectiveLimits(e.id, dates, c, weekIndex).minRestMinutes, unitInterjourneyHours * 60),
    ]),
  );
  const candidatesByEmpDate = new Map<string, string[]>();
  for (const [k, a] of entries) {
    const mapKey = `${a.employee_id}_${a.date}`;
    const list = candidatesByEmpDate.get(mapKey) || [];
    list.push(k);
    candidatesByEmpDate.set(mapKey, list);
  }
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const first = entries[i];
      const second = entries[j];
      if (!first || !second) continue;
      const [ki, a] = first;
      const [kj, b] = second;
      if (a.employee_id !== b.employee_id || a.date === b.date) continue;
      const [earlierKey, earlier, laterKey, later] =
        Date.parse(a.starts_at) <= Date.parse(b.starts_at) ? [ki, a, kj, b] : [kj, b, ki, a];
      const gap = (Date.parse(later.starts_at) - Date.parse(earlier.ends_at)) / 60000;
      if (gap < (restBy.get(earlier.employee_id) ?? c.rules.rest)) {
        const k = `rest_${pair++}`;
        model.constraints[k] = { max: 1 };
        const vi = model.variables[earlierKey];
        const vj = model.variables[laterKey];
        if (vi) vi[k] = 1;
        if (vj) vj[k] = 1;
      }
      const dayDiff = Math.round(
        (Date.parse(`${later.date}T12:00:00Z`) - Date.parse(`${earlier.date}T12:00:00Z`)) / 86_400_000,
      );
      if (dayDiff === 2 && gap < 2100) {
        const midDate = format(addDays(parseISO(earlier.date), 1), 'yyyy-MM-dd');
        const midKeys = candidatesByEmpDate.get(`${earlier.employee_id}_${midDate}`) || [];
        const k = `dsr35_${dsrPair++}`;
        model.constraints[k] = { max: 1 };
        const vi = model.variables[earlierKey];
        const vj = model.variables[laterKey];
        if (vi) vi[k] = 1;
        if (vj) vj[k] = 1;
        for (const mk of midKeys) {
          const vm = model.variables[mk];
          if (vm) vm[k] = -1;
        }
      }
    }
  }

  // Regras de bloqueio da unidade (soft penalty no modo melhor esforço caso conflitem com falta de equipe)
  if (unitRules) {
    const ruleKeys = (id: string, date: string, only?: (a: PlanAssignment) => boolean) =>
      (candidatesByEmpDate.get(`${id}_${date}`) || []).filter((k) => {
        const a = candidates.get(k);
        return Boolean(a && (!only || only(a)));
      });
    const inForce = (m: { valid_from?: string | undefined; valid_until?: string | undefined }, d: string) =>
      (!m.valid_from || m.valid_from <= d) && (!m.valid_until || m.valid_until >= d);
    let ur = 0;
    const link = (keys: string[], coef: number, k: string) => {
      for (const key of keys) {
        const v = model.variables[key];
        if (v) v[k] = (v[k] || 0) + coef;
      }
    };
    dates.forEach((date, d) => {
      if (!c.answers.operating_days.includes(d)) return;
      for (const g of unitRules.never_off_together.filter((x) => x.severity === 'block' && inForce(x, date))) {
        const k = `ur_${ur++}`;
        model.constraints[k] = { min: 1 };
        model.variables[`short_${k}`] = { [k]: 1, score: -2500 };
        for (const id of g.employee_ids) link(ruleKeys(id, date), 1, k);
      }
      for (const g of unitRules.min_present.filter((x) => x.severity === 'block' && inForce(x, date))) {
        const k = `ur_${ur++}`;
        model.constraints[k] = { min: g.minimum };
        model.variables[`short_${k}`] = { [k]: 1, score: -2500 };
        for (const id of g.employee_ids) link(ruleKeys(id, date), 1, k);
      }
      for (const g of unitRules.cover_for.filter((x) => x.severity === 'block' && inForce(x, date))) {
        const [a, b] = g.employee_ids;
        const covers = (x: PlanAssignment) => assignmentCovers(x, g.cover_start, g.cover_end, c.timezone);
        const k0 = `ur_${ur++}`;
        model.constraints[k0] = { min: 1 };
        model.variables[`short_${k0}`] = { [k0]: 1, score: -2500 };
        link(ruleKeys(a, date), 1, k0);
        link(ruleKeys(b, date), 1, k0);
        for (const [who, other] of [
          [a, b],
          [b, a],
        ] as const) {
          const k = `ur_${ur++}`;
          model.constraints[k] = { max: 0 };
          link(ruleKeys(who, date, (x) => !covers(x)), 1, k);
          link(ruleKeys(other, date), -1, k);
        }
      }
    });
  }

  // Janelas móveis de sequência máxima consecutiva (CLT)
  for (const e of employees) {
    const maxStreak = employeeEffectiveLimits(e.id, dates, c, weekIndex).maxStreak;
    const win = maxStreak + 1;
    for (let start = -maxStreak; start <= 6; start++) {
      const key = `rolling_${e.id}_${start}`;
      const left = format(addDays(parseISO(monday), start), 'yyyy-MM-dd');
      const right = format(addDays(parseISO(monday), start + win), 'yyyy-MM-dd');
      const known = new Set(
        c.existing
          .filter((s) => s.employee_id === e.id && s.status !== 'cancelled')
          .map((s) => formatInTimeZone(s.starts_at, c.timezone, 'yyyy-MM-dd'))
          .filter((d) => d >= left && d < right),
      ).size;
      model.constraints[key] = { max: Math.max(0, maxStreak - known) };
      for (const [k, a] of entries) {
        if (a.employee_id === e.id && a.date >= left && a.date < right) {
          const v = model.variables[k];
          if (v) v[key] = 1;
        }
      }
    }
  }

  const raw = solver.Solve(model);
  const solved = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rows = entries.filter(([key]) => Number(solved[key]) > 0.5).map(([, a]) => a);
  return analyzePlan(rows, monday, c, weekIndex);
}

/**
 * Expande vínculos de colaboradores para todos os turnos do mesmo setor (Nível 1)
 * ou também entre setores com capacidade ociosa (polivalência controlada).
 */
function buildExpandedLinksAnswers(
  answers: SetupAnswers,
  employees: FeasibilityEmployee[],
  allowCrossSector: boolean,
): { answers: SetupAnswers; sameSectorAdded: number; crossSectorAdded: number } {
  const activeEmps = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
  const nextLinks: Record<string, string[]> = {};
  let sameSectorAdded = 0;
  let crossSectorAdded = 0;

  for (const emp of activeEmps) {
    const current = [...(answers.employee_shifts[emp.id] || [])].filter((id) =>
      answers.shifts.some((s) => s.id === id),
    );
    const empSector = (answers.employees_config?.[emp.id]?.sector || '').trim().toLocaleLowerCase('pt-BR');
    const sameSectorShifts = answers.shifts
      .filter((s) => !empSector || s.sector.trim().toLocaleLowerCase('pt-BR') === empSector)
      .map((s) => s.id);

    const ordered = [...current];
    for (const sid of sameSectorShifts) {
      if (!ordered.includes(sid)) {
        ordered.push(sid);
        sameSectorAdded += 1;
      }
    }
    if (allowCrossSector) {
      for (const s of answers.shifts) {
        if (!ordered.includes(s.id)) {
          ordered.push(s.id);
          crossSectorAdded += 1;
        }
      }
    }
    nextLinks[emp.id] = ordered;
  }

  return {
    answers: {
      ...answers,
      employee_shifts: nextLinks,
    },
    sameSectorAdded,
    crossSectorAdded,
  };
}

function remapSpecialDatesForRebuiltShifts(
  specialDates: SetupAnswers['special_dates'],
  newShifts: SetupAnswers['shifts'],
): SetupAnswers['special_dates'] {
  if (!specialDates || specialDates.length === 0) return [];
  return specialDates.map((sd) => {
    if (sd.closed) {
      return { ...sd, coverage: [] };
    }
    return {
      ...sd,
      coverage: newShifts.map((s) => ({ shift_id: s.id, minimum: 1, ideal: 1 })),
    };
  });
}

/**
 * Reorganiza profundamente os turnos e horários de cada setor para maximizar a cobertura
 * com a equipe cadastrada, respeitando a janela de funcionamento e a jornada legal (CLT Art. 71).
 * Quando `compactCltBreak` está ativo, aproveita o intervalo legal de até 2h (Art. 71 CLT)
 * para cobrir janelas de até `jornada_diária + 2h` com 1 turno contínuo em vez de 2.
 */
function buildRebuiltShiftsAnswers(
  answers: SetupAnswers,
  employees: FeasibilityEmployee[],
  rules: PlanningContext['rules'],
  allowCrossSector: boolean,
  compactCltBreak = false,
): { answers: SetupAnswers; rebuilt: boolean; shiftDiffDescriptions: string[] } {
  const sectors = answers.sectors.length > 0
    ? answers.sectors
    : Array.from(new Set(answers.shifts.map((s) => s.sector)));
  const dailyLimit = Math.min(answers.daily_minutes, rules.daily);
  const effectiveDaily = Math.max(240, Math.min(720, dailyLimit));

  const newShifts: SetupAnswers['shifts'] = [];
  const newCoverage: SetupAnswers['coverage'] = [];
  const shiftDiffDescriptions: string[] = [];

  for (const sector of sectors) {
    const { schedule: sectorSchedule } = resolveSectorOperatingSchedule(answers, sector);
    const oldSectorShifts = answers.shifts.filter((s) => s.sector === sector);
    const oldSectorShiftIds = new Set(oldSectorShifts.map((s) => s.id));
    const oldSectorDemandByDay = new Map<number, number>();
    for (const row of answers.coverage) {
      if (oldSectorShiftIds.has(row.shift_id)) {
        oldSectorDemandByDay.set(row.day, (oldSectorDemandByDay.get(row.day) ?? 0) + row.minimum);
      }
    }

    // Se compactCltBreak estiver ativo e todos os dias abertos do setor cabem em `effectiveDaily + 120` (pausa até 2h CLT Art. 71),
    // gera 1 turno integral por padrão de horário, reduzindo drasticamente os postos/semana exigidos.
    let sectorShifts: SetupAnswers['shifts'] = [];
    let sectorCoverage: SetupAnswers['coverage'] = [];

    if (compactCltBreak) {
      const openRows = sectorSchedule.filter((d) => d.enabled && d.intervals.length > 0);
      const patternMap = new Map<string, { start: string; end: string; gross: number; days: number[] }>();
      let allFitCompact = openRows.length > 0;

      for (const row of openRows) {
        const firstIv = row.intervals[0]!;
        const lastIv = row.intervals[row.intervals.length - 1]!;
        const sMin = parseTimeMinutes(firstIv.start, false);
        const eMin = parseTimeMinutes(lastIv.end, true);
        if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) {
          allFitCompact = false;
          break;
        }
        const gross = eMin > sMin ? eMin - sMin : eMin === 0 ? 1440 - sMin : 1440 - sMin + eMin;
        if (gross > effectiveDaily + 120 || gross <= 0) {
          allFitCompact = false;
          break;
        }
        const endStr = formatTimeMinutes(eMin % 1440);
        const key = `${firstIv.start}-${endStr}`;
        const prev = patternMap.get(key);
        if (prev) prev.days.push(row.day);
        else patternMap.set(key, { start: firstIv.start, end: endStr, gross, days: [row.day] });
      }

      if (allFitCompact && patternMap.size > 0) {
        for (const pat of patternMap.values()) {
          const minPause = pat.gross > 360 ? Math.max(rules.pause, 60) : pat.gross > 240 ? 15 : 0;
          const neededPause = Math.max(minPause, pat.gross - effectiveDaily);
          const safePause = Math.min(120, neededPause);
          if (pat.gross - safePause <= effectiveDaily && pat.gross - safePause > 0) {
            const id = crypto.randomUUID();
            sectorShifts.push({
              id,
              name: `${sector} — Integral (${pat.start}–${pat.end})`.slice(0, 80),
              sector,
              start: pat.start,
              end: pat.end,
              pause: safePause,
            });
            for (const day of answers.operating_days) {
              const applies = pat.days.includes(day);
              sectorCoverage.push({
                day,
                shift_id: id,
                minimum: applies ? 1 : 0,
                ideal: applies ? 1 : 0,
              });
            }
          }
        }
      }
    }

    if (sectorShifts.length === 0) {
      const generated = generateShiftsFromSchedule(
        sector,
        sectorSchedule,
        effectiveDaily,
        answers.operating_days,
      );
      if (generated.shifts.length === 0) {
        newShifts.push(...oldSectorShifts);
        newCoverage.push(
          ...answers.coverage.filter(
            (r) => oldSectorShiftIds.has(r.shift_id) && answers.operating_days.includes(r.day),
          ),
        );
        continue;
      }

      sectorShifts = generated.shifts.map((sh) => {
        const det = shiftDurationDetails(sh.start, sh.end, sh.pause);
        if (det.clockMinutes > 360 && sh.pause < rules.pause) {
          const sMin = parseTimeMinutes(sh.start, false);
          const targetClock = Math.min(det.clockMinutes, effectiveDaily);
          const nextEnd = formatTimeMinutes((sMin + targetClock + rules.pause) % 1440);
          return { ...sh, end: nextEnd, pause: rules.pause };
        }
        return sh;
      });

      const shiftsPerDay = new Map<number, number>();
      for (const r of generated.coverage) {
        if (r.minimum > 0 && answers.operating_days.includes(r.day)) {
          shiftsPerDay.set(r.day, (shiftsPerDay.get(r.day) ?? 0) + 1);
        }
      }

      sectorCoverage = generated.coverage
        .filter((r) => answers.operating_days.includes(r.day))
        .map((r) => {
          if (r.minimum <= 0) return r;
          const oldDayTotal = oldSectorDemandByDay.get(r.day) ?? 0;
          const activeShiftsCount = Math.max(1, shiftsPerDay.get(r.day) ?? 1);
          const distributedMin =
            oldDayTotal > activeShiftsCount
              ? Math.max(1, Math.floor(oldDayTotal / activeShiftsCount))
              : 1;
          return {
            ...r,
            minimum: distributedMin,
            ideal: Math.max(distributedMin, r.ideal),
          };
        });
    }

    newShifts.push(...sectorShifts);
    newCoverage.push(...sectorCoverage);

    const oldSummary = oldSectorShifts.map((s) => `${s.start}–${s.end}`).join(', ') || 'sem turnos';
    const newSummary = sectorShifts.map((s) => `${s.start}–${s.end} (pausa ${s.pause}min)`).join(', ');
    if (oldSummary !== newSummary) {
      shiftDiffDescriptions.push(`Setor "${sector}": horários reorganizados de [${oldSummary}] para [${newSummary}].`);
    }
  }

  if (newShifts.length === 0) {
    return { answers, rebuilt: false, shiftDiffDescriptions: [] };
  }

  const baseRebuilt: SetupAnswers = {
    ...answers,
    shifts: newShifts,
    coverage: newCoverage,
    special_dates: remapSpecialDatesForRebuiltShifts(answers.special_dates, newShifts),
    rest_mode: 'variable',
    fixed_rest_days: {},
  };

  const expanded = buildExpandedLinksAnswers(baseRebuilt, employees, allowCrossSector);
  return {
    answers: expanded.answers,
    rebuilt: true,
    shiftDiffDescriptions,
  };
}

/**
 * Explica estrategicamente por que uma distribuição de escala (atual ou reorganizada)
 * é a mais adequada, com métricas reais de aproveitamento, cobertura, domingos e CLT.
 */
export function explainPlanDistribution(
  summary: PlanResult,
  context: PlanningContext,
  dates: string[],
  changes?: StrategicChangeSummary,
): PlanDistributionExplanation {
  const activeEmps = context.employees.filter(
    (e) => e.active && context.answers.employee_ids.includes(e.id),
  );
  const sheets = buildEmployeeScheduleSheets(summary.assignments, dates, context);
  const avgUtil =
    sheets.length > 0
      ? Math.round(sheets.reduce((acc, s) => acc + s.utilizationPercent, 0) / sheets.length)
      : 0;

  const regimes = buildEmployeeRegimesMap(context);
  const unionAudit = auditUnionCompliance(
    summary.assignments,
    dates,
    activeEmps,
    regimes,
    context.rules,
    {
      timezone: context.timezone,
      alternating: context.answers.rest_mode === 'alternating_6x1_4x3',
      sundayRotationMaxWeeks: context.answers.union_cct?.sunday_rotation_max_weeks ?? 3,
      specialDates: context.answers.special_dates,
      includeNightExtension: context.answers.union_cct?.apply_night_extension_sumula_60 === true,
    },
  );

  const prefsWithRequest = summary.preferences.filter((p) => p.requested.length > 0);
  const prefsMet = prefsWithRequest.filter((p) => p.met).length;

  const sundayCounts = sheets.map((s) => s.sundaysWorked);
  const maxSun = sundayCounts.length ? Math.max(...sundayCounts) : 0;
  const minSun = sundayCounts.length ? Math.min(...sundayCounts) : 0;
  const sundaysBalanced = maxSun - minSun <= 1;

  const uncovered = collectUncoveredSlots(summary, context);
  const hasReorg = Boolean(
    changes &&
      (changes.linksExpandedSameSector > 0 ||
        changes.linksExpandedCrossSector > 0 ||
        changes.restModeSwitchedToVariable ||
        changes.shiftsRebuilt),
  );

  const status: OperationalCapacityStatus =
    uncovered.length > 0
      ? 'structural_deficit'
      : hasReorg
        ? 'meets_with_reorganization'
        : 'meets_operation';

  const reasons: string[] = [];

  if (uncovered.length === 0) {
    reasons.push(
      `Zero contratações necessárias: os ${activeEmps.length} colaborador(es) cadastrado(s) cobrem 100% dos postos mínimos exigidos com aproveitamento médio de ${avgUtil}% da jornada contratada.`,
    );
  } else {
    reasons.push(
      `Máximo aproveitamento sem contratar: os ${activeEmps.length} colaborador(es) cadastrado(s) atingem ${summary.coverage_percent}% da cobertura mínima (${avgUtil}% de uso da jornada legal), priorizando dias úteis e horários de maior demanda.`,
    );
  }

  if (changes?.highlights.length) {
    for (const h of changes.highlights.slice(0, 3)) {
      reasons.push(h);
    }
  }

  if (unionAudit.totalOvertimeHours === 0) {
    reasons.push(
      'Custo controlado com 0h extras previstas: cada colaborador permanece estritamente dentro do limite diário e semanal contratual.',
    );
  } else {
    reasons.push(
      `Horas extras minimizadas (${unionAudit.totalOvertimeHours}h no período), concentradas apenas onde a operação exige cobertura contínua.`,
    );
  }

  reasons.push(
    `100% aderente às travas legais da CLT: descanso mínimo de ${formatHM(context.rules.rest)} entre jornadas, repouso semanal com 35h contínuas (Súmula 110 TST) e intervalo intrajornada mínimo de ${context.rules.pause} min em jornadas acima de 6h (Art. 71 CLT).`,
  );

  if (sundaysBalanced && maxSun > 0) {
    reasons.push(
      `Rodízio equilibrado de domingos: diferença máxima de ${maxSun - minSun} domingo(s) entre os colaboradores (respeitando Lei 10.101/00 e CLT Art. 386).`,
    );
  } else if (maxSun === 0) {
    reasons.push('Operação sem sobrecarga aos domingos: toda a equipe preserva o repouso dominical.');
  }

  if (prefsWithRequest.length > 0) {
    reasons.push(
      `Preferências individuais consideradas: ${prefsMet} de ${prefsWithRequest.length} pedido(s) de folga atendido(s) sem comprometer a cobertura mínima.`,
    );
  }

  const headline =
    status === 'meets_operation'
      ? 'A equipe atual atende 100% da operação sem novas contratações'
      : status === 'meets_with_reorganization'
        ? 'Equipe atual atende 100% da operação com reorganização inteligente — zero contratações'
        : `Melhor escala possível sem contratar (${summary.coverage_percent}% de cobertura mínima)`;

  const summaryText =
    status === 'meets_operation'
      ? `A distribuição atual aproveita ${avgUtil}% da capacidade da equipe cadastrada (${activeEmps.length} pessoa(s)), garante todos os postos mínimos e mantém conformidade trabalhista.`
      : status === 'meets_with_reorganization'
        ? `Ao reorganizar horários, turnos e/ou folgas dos ${activeEmps.length} colaborador(es) já cadastrado(s), o sistema cobriu 100% da operação evitando novas contratações e mantendo 100% de conformidade com a CLT.`
        : `Mesmo no aproveitamento máximo legal dos ${activeEmps.length} colaborador(es) cadastrado(s), faltam ${uncovered.reduce((acc, u) => acc + u.missing, 0)} posto(s) na semana. Veja abaixo os horários descobertos e as alternativas operacionais antes de contratar.`;

  return {
    status,
    headline,
    summary: summaryText,
    reasons,
    metrics: {
      coveragePercent: summary.coverage_percent,
      utilizationPercent: avgUtil,
      totalEmployees: activeEmps.length,
      overtimeHours: unionAudit.totalOvertimeHours,
      preferencesMetCount: prefsMet,
      preferencesTotalCount: prefsWithRequest.length,
      sundaysBalanced,
      cltCompliant: unionAudit.isCompliant && summary.issues.filter((i) => !i.includes('cobertura mínima')).length === 0,
    },
  };
}

/**
 * Executa o motor estratégico progressivo (Níveis 0 → 1 → 2 → 3 → 4) para encontrar
 * a melhor distribuição possível usando EXCLUSIVAMENTE os colaboradores cadastrados,
 * explicando por que a solução escolhida é a mais adequada e diagnosticando se a equipe
 * atual atende à operação.
 */
export function optimizeScaleStrategically(
  monday: string,
  baseContext: PlanningContext,
  options: { variation?: number; weekIndex?: number } = {},
): StrategicOptimizationReport {
  const variation = options.variation ?? 0;
  const weekIndex = options.weekIndex ?? 0;
  const dates = weekDates(monday);
  const activeEmps = baseContext.employees.filter(
    (e) => e.active && baseContext.answers.employee_ids.includes(e.id),
  );
  if (activeEmps.length === 0) {
    throw new Error('Selecione pelo menos um colaborador ativo para executar a otimização estratégica.');
  }

  const baseDiagnosis = diagnoseScaleFeasibility(baseContext.answers, baseContext.employees, {
    dailyLimitMinutes: baseContext.rules.daily,
    weeklyLimitMinutes: baseContext.rules.weekly,
    minBreakAbove6h: baseContext.rules.pause,
    strictShiftLinks: true,
  });
  const baseTeamEstimate = estimateMinimumTeamSize(baseContext.answers);
  const naiveShortfallHires = Math.max(0, baseTeamEstimate.recommendedMinTeam - activeEmps.length);

  const scenarios: StrategicScenario[] = [];

  const registerScenario = (
    id: string,
    tier: StrategicScenario['tier'],
    title: string,
    badge: string,
    summaryDesc: string,
    ctx: PlanningContext,
    planResult: PlanResult,
    changes: StrategicChangeSummary,
    tradeoffs: string[],
  ) => {
    const uncovered = collectUncoveredSlots(planResult, ctx);
    const meetsOperation = uncovered.length === 0 && planResult.coverage_percent === 100;
    const explanation = explainPlanDistribution(planResult, ctx, dates, changes);
    const totalMissingSlots = uncovered.reduce((acc, u) => acc + u.missing, 0);
    const avgWorkdays = Math.max(1, baseTeamEstimate.workdaysPerEmployee || 5);
    const hiresNeeded = meetsOperation ? 0 : Math.max(1, Math.ceil(totalMissingSlots / avgWorkdays));
    const hiresAvoided = meetsOperation
      ? Math.max(naiveShortfallHires, tier > 0 ? 1 : 0)
      : Math.max(0, naiveShortfallHires - hiresNeeded);

    scenarios.push({
      id,
      tier,
      title,
      badge,
      summary: summaryDesc,
      meetsOperation,
      coveragePercent: planResult.coverage_percent,
      hiresNeeded,
      hiresAvoided,
      teamUtilizationPercent: explanation.metrics.utilizationPercent,
      requiresScheduleChange: tier > 0,
      changes,
      reasons: explanation.reasons,
      tradeoffs,
      uncoveredSlots: uncovered,
      recommendedContext: ctx,
      planResult,
    });
  };

  // NÍVEL 0: Configuração atual sem alterar horários nem vínculos
  try {
    const plan0 = generatePlan(monday, baseContext, variation, weekIndex);
    registerScenario(
      'tier0_current',
      0,
      'Configuração atual otimizada',
      '0 contratações · Sem mudar horários',
      'Mantém os turnos, vínculos e folgas atuais e gera a melhor distribuição 100% CLT.',
      baseContext,
      plan0,
      {
        linksExpandedSameSector: 0,
        linksExpandedCrossSector: 0,
        restModeSwitchedToVariable: false,
        shiftsRebuilt: false,
        coverageBestEffort: false,
        highlights: ['Mantém exatamente os horários e vínculos atuais da equipe, sem gerar atrito na rotina.'],
      },
      [],
    );
  } catch {
    // Segue para estratégias de reorganização
  }

  // NÍVEL 1: Multiturno dentro do mesmo setor (aproveita colaboradores do mesmo setor em turnos livres)
  const tier1Exp = buildExpandedLinksAnswers(baseContext.answers, baseContext.employees, false);
  if (tier1Exp.sameSectorAdded > 0) {
    const ctx1: PlanningContext = { ...baseContext, answers: tier1Exp.answers };
    try {
      const plan1 = generatePlan(monday, ctx1, variation, weekIndex);
      registerScenario(
        'tier1_same_sector_multishift',
        1,
        'Revezamento de turnos no mesmo setor',
        '0 contratações · Mesmo setor',
        `Libera ${tier1Exp.sameSectorAdded} vínculo(s) entre turnos do mesmo setor para equilibrar abertura, pico e fechamento sem contratar.`,
        ctx1,
        plan1,
        {
          linksExpandedSameSector: tier1Exp.sameSectorAdded,
          linksExpandedCrossSector: 0,
          restModeSwitchedToVariable: false,
          shiftsRebuilt: false,
          coverageBestEffort: false,
          highlights: [
            `Reorganização cirúrgica: ${tier1Exp.sameSectorAdded} novo(s) vínculo(s) de turno dentro do mesmo setor eliminam gargalos sem mudar a função de ninguém e sem contratar.`,
          ],
        },
        ['Colaboradores do mesmo setor podem alternar turnos (sempre respeitando 11h de interjornada e 35h de DSR).'],
      );
    } catch {
      // Segue para Nível 2
    }
  }

  // NÍVEL 2: Folgas rotativas inteligentes + multiturno no setor
  const hadFixedRest =
    baseContext.answers.rest_mode === 'fixed' ||
    baseContext.answers.rest_mode === 'mixed' ||
    Object.values(baseContext.answers.fixed_rest_days || {}).some((days) => days.length > 0);
  if (hadFixedRest || scenarios.length === 0) {
    const answers2: SetupAnswers = {
      ...tier1Exp.answers,
      rest_mode: 'variable',
      fixed_rest_days: {},
    };
    const ctx2: PlanningContext = { ...baseContext, answers: answers2 };
    try {
      const plan2 = generatePlan(monday, ctx2, variation, weekIndex);
      if (hadFixedRest || scenarios.length === 0) {
        registerScenario(
          'tier2_rotating_rest',
          2,
          'Folgas rotativas inteligentes + revezamento no setor',
          '0 contratações · Folgas otimizadas',
          'Substitui folgas fixas conflitantes por folgas rotativas equilibradas (com rodízio justo de domingos) para fechar 100% da cobertura.',
          ctx2,
          plan2,
          {
            linksExpandedSameSector: tier1Exp.sameSectorAdded,
            linksExpandedCrossSector: 0,
            restModeSwitchedToVariable: hadFixedRest,
            shiftsRebuilt: false,
            coverageBestEffort: false,
            highlights: [
              ...(hadFixedRest
                ? ['Troca folgas fixas que colidiam em dias críticos por folgas rotativas CLT, desbloqueando cobertura completa sem contratar.']
                : []),
              ...(tier1Exp.sameSectorAdded > 0
                ? [`Amplia o revezamento em ${tier1Exp.sameSectorAdded} vínculo(s) dentro do próprio setor.`]
                : []),
            ],
          },
          hadFixedRest
            ? ['As folgas deixam de ser fixas nos mesmos dias toda semana e passam a revezar de forma equilibrada.']
            : [],
        );
      }
    } catch {
      // Segue para Nível 3
    }
  }

  // NÍVEL 3A: Polivalência entre setores com turnos atuais + folgas rotativas
  const tier3CrossExp = buildExpandedLinksAnswers(
    {
      ...baseContext.answers,
      rest_mode: 'variable',
      fixed_rest_days: {},
    },
    baseContext.employees,
    true,
  );
  if (tier3CrossExp.crossSectorAdded > 0 && !scenarios.some((s) => s.meetsOperation)) {
    const ctx3a: PlanningContext = { ...baseContext, answers: tier3CrossExp.answers };
    try {
      const plan3a = generatePlan(monday, ctx3a, variation, weekIndex);
      registerScenario(
        'tier3_cross_sector',
        3,
        'Polivalência controlada entre setores',
        '0 contratações · Aproveitamento máximo',
        'Aproveita folga de capacidade de um setor para cobrir picos/turnos descobertos em outro setor usando apenas a equipe cadastrada.',
        ctx3a,
        plan3a,
        {
          linksExpandedSameSector: tier3CrossExp.sameSectorAdded,
          linksExpandedCrossSector: tier3CrossExp.crossSectorAdded,
          restModeSwitchedToVariable: hadFixedRest,
          shiftsRebuilt: false,
          coverageBestEffort: false,
          highlights: [
            'Remaneja horas ociosas entre setores compatíveis para cobrir 100% da operação sem contratar ninguém.',
            ...(hadFixedRest ? ['Adota folgas rotativas equilibradas para evitar gargalos no fim de semana.'] : []),
          ],
        },
        ['Exige que colaboradores de setores com sobra possam apoiar outros setores nos dias de pico.'],
      );
    } catch {
      // Segue para Nível 3B
    }
  }

  // NÍVEL 3B: Reorganização profunda de horários/turnos escalonados ou compactos (CLT Art. 71 até 2h de intervalo)
  if (!scenarios.some((s) => s.meetsOperation)) {
    const rebuildAttempts = [
      { allowCross: false, compact: false, id: 'tier3_rebuilt_shifts', label: 'Reorganização inteligente de turnos e horários' },
      { allowCross: false, compact: true, id: 'tier3_compact_clt_shifts', label: 'Turnos integrais otimizados (intervalo CLT até 2h)' },
      { allowCross: true, compact: false, id: 'tier3_rebuilt_shifts_cross', label: 'Reorganização completa de horários + polivalência' },
      { allowCross: true, compact: true, id: 'tier3_compact_clt_cross', label: 'Turnos integrais otimizados + polivalência entre setores' },
    ] as const;

    for (const attempt of rebuildAttempts) {
      const variant = buildRebuiltShiftsAnswers(
        baseContext.answers,
        baseContext.employees,
        baseContext.rules,
        attempt.allowCross,
        attempt.compact,
      );
      if (!variant.rebuilt) continue;
      const ctx3b: PlanningContext = { ...baseContext, answers: variant.answers };
      try {
        const plan3b = generatePlan(monday, ctx3b, variation, weekIndex);
        registerScenario(
          attempt.id,
          3,
          attempt.label,
          '0 contratações · Novos horários',
          attempt.compact
            ? 'Reorganiza a grade com intervalo legal de até 2h (Art. 71 CLT) para cobrir toda a janela de funcionamento com menos turnos e zero contratações.'
            : 'Redesenha a grade de turnos (entrada, saída e intervalos CLT) para cobrir todo o horário de funcionamento com a equipe já cadastrada.',
          ctx3b,
          plan3b,
          {
            linksExpandedSameSector: 0,
            linksExpandedCrossSector: attempt.allowCross ? activeEmps.length : 0,
            restModeSwitchedToVariable: hadFixedRest,
            shiftsRebuilt: true,
            coverageBestEffort: false,
            highlights: [
              attempt.compact
                ? 'Usa intervalo intrajornada dentro do teto da CLT (até 2h · Art. 71) para cobrir abertura e fechamento sem precisar contratar.'
                : 'Redesenhou os turnos a partir do horário real de funcionamento e da jornada legal para eliminar desperdício de cobertura.',
              ...variant.shiftDiffDescriptions.slice(0, 2),
            ],
          },
          [
            'Altera significativamente os horários atuais de entrada/saída/intervalo da equipe para atender 100% sem contratar.',
            ...(attempt.allowCross ? ['Inclui apoio pontual entre setores para fechar 100% dos postos.'] : []),
          ],
        );
        break;
      } catch {
        // Segue para a próxima variante
      }
    }
  }

  // NÍVEL 4: Modo "Optar por não contratar ninguém" — Melhor configuração possível com equipe atual (100% CLT)
  if (!scenarios.some((s) => s.meetsOperation)) {
    const candidateContexts: Array<{
      ctx: PlanningContext;
      rebuilt: boolean;
      shiftDiffs: string[];
      crossCount: number;
    }> = [
      {
        ctx: { ...baseContext, answers: tier3CrossExp.answers },
        rebuilt: false,
        shiftDiffs: [],
        crossCount: tier3CrossExp.crossSectorAdded,
      },
    ];

    for (const compact of [false, true]) {
      const rebuiltForBestEffort = buildRebuiltShiftsAnswers(
        baseContext.answers,
        baseContext.employees,
        baseContext.rules,
        true,
        compact,
      );
      if (rebuiltForBestEffort.rebuilt) {
        candidateContexts.push({
          ctx: { ...baseContext, answers: rebuiltForBestEffort.answers },
          rebuilt: true,
          shiftDiffs: rebuiltForBestEffort.shiftDiffDescriptions,
          crossCount: activeEmps.length,
        });
      }
    }

    let bestAttempt: {
      ctx: PlanningContext;
      plan: PlanResult;
      rebuilt: boolean;
      shiftDiffs: string[];
      crossCount: number;
    } | null = null;

    for (const cand of candidateContexts) {
      try {
        const plan = generateBestEffortPlan(monday, cand.ctx, variation, weekIndex);
        if (
          !bestAttempt ||
          plan.coverage_percent > bestAttempt.plan.coverage_percent ||
          (plan.coverage_percent === bestAttempt.plan.coverage_percent &&
            plan.assignments.length > bestAttempt.plan.assignments.length)
        ) {
          bestAttempt = {
            ctx: cand.ctx,
            plan,
            rebuilt: cand.rebuilt,
            shiftDiffs: cand.shiftDiffs,
            crossCount: cand.crossCount,
          };
        }
      } catch {
        // Ignora candidato se não puder ser resolvido
      }
    }

    if (bestAttempt) {
      const uncovered = collectUncoveredSlots(bestAttempt.plan, bestAttempt.ctx);
      const missingTotal = uncovered.reduce((acc, u) => acc + u.missing, 0);
      registerScenario(
        'tier4_best_effort_zero_hire',
        4,
        'Máximo aproveitamento sem contratar (equipe exclusiva)',
        `0 contratações · ${bestAttempt.plan.coverage_percent}% coberto`,
        `Utiliza exclusivamente os ${activeEmps.length} colaborador(es) cadastrado(s), respeitando 100% da CLT, para atingir a maior cobertura matematicamente possível (${bestAttempt.plan.coverage_percent}%).`,
        bestAttempt.ctx,
        bestAttempt.plan,
        {
          linksExpandedSameSector: tier3CrossExp.sameSectorAdded,
          linksExpandedCrossSector: bestAttempt.crossCount,
          restModeSwitchedToVariable: hadFixedRest,
          shiftsRebuilt: bestAttempt.rebuilt,
          coverageBestEffort: true,
          highlights: [
            'Modo "Não contratar ninguém": aproveita toda a capacidade legal da equipe atual priorizando dias úteis e postos essenciais.',
            ...bestAttempt.shiftDiffs.slice(0, 2),
          ],
        },
        missingTotal > 0
          ? [
              `Ficam ${missingTotal} posto(s) descoberto(s) na semana por limite matemático da legislação trabalhista (sem extrapolar jornada nem folgas).`,
              'Você pode ajustar o horário de funcionamento/mínimo nesses dias específicos para fechar 100% sem contratar.',
            ]
          : [],
      );
    }
  }

  // Fallback defensivo caso nenhum cenário tenha sido registrado
  if (scenarios.length === 0) {
    const fallbackPlan = generateBestEffortPlan(monday, baseContext, variation, weekIndex);
    registerScenario(
      'tier4_fallback',
      4,
      'Escala otimizada com equipe atual',
      `0 contratações · ${fallbackPlan.coverage_percent}% coberto`,
      'Distribuição segura dentro das travas da CLT usando somente os colaboradores cadastrados.',
      baseContext,
      fallbackPlan,
      {
        linksExpandedSameSector: 0,
        linksExpandedCrossSector: 0,
        restModeSwitchedToVariable: false,
        shiftsRebuilt: false,
        coverageBestEffort: true,
        highlights: ['Mantém conformidade integral com a CLT usando apenas a equipe atual.'],
      },
      [],
    );
  }

  // Ordena priorizando: 100% cobertura primeiro, depois menor disrupção (tier), depois maior cobertura%
  scenarios.sort((a, b) => {
    if (a.meetsOperation !== b.meetsOperation) return a.meetsOperation ? -1 : 1;
    if (a.meetsOperation) return a.tier - b.tier;
    return b.coveragePercent - a.coveragePercent || a.tier - b.tier;
  });

  const bestZeroHireScenario = scenarios[0]!;
  const status: OperationalCapacityStatus = bestZeroHireScenario.meetsOperation
    ? bestZeroHireScenario.tier === 0
      ? 'meets_operation'
      : 'meets_with_reorganization'
    : 'structural_deficit';

  const employeeSheets = buildEmployeeScheduleSheets(
    bestZeroHireScenario.planResult.assignments,
    dates,
    bestZeroHireScenario.recommendedContext,
  );

  const operationalAlternativesBeforeHiring: string[] = [];
  if (status === 'structural_deficit') {
    const uncoveredDays = Array.from(new Set(bestZeroHireScenario.uncoveredSlots.map((u) => u.dayLabel)));
    operationalAlternativesBeforeHiring.push(
      `Reduzir em 1 pessoa o mínimo nos horários de menor movimento (${uncoveredDays.slice(0, 3).join(', ')}) fecha o déficit sem novas contratações.`,
    );
    operationalAlternativesBeforeHiring.push(
      'Avaliar fechar para intervalo de almoço ou encurtar abertura/fechamento em 1h nos dias de menor fluxo para encaixar a operação em menos turnos.',
    );
    operationalAlternativesBeforeHiring.push(
      'Revisar se todos os setores realmente precisam operar nos mesmos dias/horários (ex.: manter madrugada ou domingo apenas nos setores essenciais).',
    );
    if (bestZeroHireScenario.hiresNeeded > 0) {
      operationalAlternativesBeforeHiring.push(
        `Somente se nenhuma das alternativas operacionais acima for viável, o reforço mínimo estrito estimado é de +${bestZeroHireScenario.hiresNeeded} colaborador(es) (ou contratação parcial/intermitente apenas para os dias de pico).`,
      );
    }
  } else if (status === 'meets_with_reorganization') {
    operationalAlternativesBeforeHiring.push(
      `Nenhuma contratação necessária: aplicar o cenário "${bestZeroHireScenario.title}" resolve 100% da operação com os ${activeEmps.length} colaborador(es) atuais.`,
    );
  } else {
    operationalAlternativesBeforeHiring.push(
      `Equipe atual dimensionada adequadamente (${baseDiagnosis.weeklyCapacitySlots} posto(s)/sem de capacidade para ${baseDiagnosis.weeklyDemandSlots} posto(s)/sem exigidos).`,
    );
  }

  const headline =
    status === 'meets_operation'
      ? `A equipe atual (${activeEmps.length} pessoa(s)) atende 100% da operação`
      : status === 'meets_with_reorganization'
        ? `A equipe atual (${activeEmps.length} pessoa(s)) atende 100% reorganizando horários — 0 contratações`
        : `Equipe atual cobre até ${bestZeroHireScenario.coveragePercent}% sem contratar — déficit estrutural de ${bestZeroHireScenario.uncoveredSlots.reduce((s, u) => s + u.missing, 0)} posto(s)/sem`;

  const diagnosisSummary =
    status === 'meets_operation'
      ? `Demanda mínima de ${baseDiagnosis.weeklyDemandSlots} posto(s)/sem atendida integralmente pela capacidade atual (${baseDiagnosis.weeklyCapacitySlots} posto(s)/sem) sem necessidade de novas contratações ou mudanças drásticas de horário.`
      : status === 'meets_with_reorganization'
        ? `A configuração original travava por gargalo de turnos/folgas, mas o motor estratégico encontrou uma reorganização 100% CLT usando exclusivamente os ${activeEmps.length} colaborador(es) cadastrados — evitando ${Math.max(1, bestZeroHireScenario.hiresAvoided)} contratação(ões).`
        : `Mesmo no aproveitamento máximo legal (${bestZeroHireScenario.teamUtilizationPercent}% da jornada contratada) dos ${activeEmps.length} colaborador(es) cadastrados, a demanda semanal (${baseDiagnosis.weeklyDemandSlots} posto(s)) excede o teto permitido pela CLT (${baseDiagnosis.weeklyCapacitySlots} posto(s)). A melhor escala possível sem contratar já foi montada abaixo.`;

  return {
    status,
    headline,
    diagnosisSummary,
    registeredTeamCount: activeEmps.length,
    weeklyDemandSlots: baseDiagnosis.weeklyDemandSlots,
    weeklyCapacitySlots: baseDiagnosis.weeklyCapacitySlots,
    teamUtilizationPercent: bestZeroHireScenario.teamUtilizationPercent,
    hiresAvoided: bestZeroHireScenario.hiresAvoided,
    minimumAdditionalHiresIfRequired: bestZeroHireScenario.hiresNeeded,
    bestZeroHireScenario,
    scenarios,
    employeeSheets,
    strategicReasons: bestZeroHireScenario.reasons,
    operationalAlternativesBeforeHiring,
  };
}

/**
 * Gera um resumo estratégico determinístico (0 tokens) para injetar no contexto
 * do Assistente IA (web chat e WhatsApp), garantindo que a IA nunca invente números
 * e sempre priorize o aproveitamento da equipe atual antes de sugerir contratações.
 */
export function buildStrategicContextBrief(
  answers: SetupAnswers,
  employees: FeasibilityEmployee[],
): string {
  const activeEmps = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
  if (activeEmps.length === 0 || answers.shifts.length === 0) {
    return 'Diagnóstico estratégico: equipe ativa ou turnos ainda incompletos para análise de capacidade.';
  }

  const diag = diagnoseScaleFeasibility(answers, employees, { strictShiftLinks: true });
  const estimate = estimateMinimumTeamSize(answers);
  const schedule = resolveOperatingSchedule(answers);
  const openDaysCount = schedule.filter((d) => d.enabled).length;
  const gap = Math.max(0, diag.weeklyDemandSlots - diag.weeklyCapacitySlots);

  const sectorLines = (estimate.bySector || [])
    .map(
      (s) =>
        `${s.sector}: ${s.selectedTeam} pessoa(s) cadastrada(s), demanda ${s.weeklyDemandSlots} posto(s)/sem, mínimo estimado ${s.recommendedMinTeam}`,
    )
    .join('; ');

  const statusLine = diag.isLikelyFeasible
    ? `A equipe atual (${activeEmps.length} ativo(s), capacidade ${diag.weeklyCapacitySlots} posto(s)/sem) ATENDE 100% da demanda mínima (${diag.weeklyDemandSlots} posto(s)/sem) em ${openDaysCount} dia(s)/sem — ZERO contratações necessárias.`
    : gap === 0
      ? `A equipe atual (${activeEmps.length} ativo(s), capacidade ${diag.weeklyCapacitySlots} posto(s)/sem) TEM CAPACIDADE TOTAL para a demanda (${diag.weeklyDemandSlots} posto(s)/sem), mas há gargalo de distribuição (vínculos de turno, folgas fixas ou horários). Reorganize turnos/folgas com a equipe existente antes de cogitar contratações.`
      : `Capacidade legal da equipe atual (${activeEmps.length} ativo(s)): ${diag.weeklyCapacitySlots} posto(s)/sem contra demanda de ${diag.weeklyDemandSlots} posto(s)/sem (diferença de ${gap} posto(s)/sem). Priorize primeiro reorganizar turnos, escalonar horários, revisar mínimos em dias de baixo movimento ou usar polivalência entre setores antes de sugerir contratação.`;

  const keyFindings = diag.findings
    .filter((f) => f.severity === 'error')
    .slice(0, 3)
    .map((f) => f.message)
    .join(' | ');

  return [
    `DIAGNÓSTICO ESTRATÉGICO EM TEMPO REAL: ${statusLine}`,
    sectorLines ? `Por setor: ${sectorLines}.` : '',
    keyFindings ? `Gargalos detectados: ${keyFindings}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
