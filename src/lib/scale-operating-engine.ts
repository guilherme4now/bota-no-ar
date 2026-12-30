import { addDays, format, parseISO } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import { fixedRestDays } from './scale-rest';
import {
  resolveEmployeeShiftIds,
  WEEK_DAYS,
  type DayOperatingSchedule,
  type PeriodDemand,
  type SetupAnswers,
  type TimeInterval,
} from './scale-setup';

export interface OperatingScheduleStats {
  perDayMinutes: Record<number, number>;
  weeklyOperatingMinutes: number;
  openDaysCount: number;
}

export interface ShiftFitResult {
  fits: boolean;
  reason: 'ok' | 'closed_day' | 'starts_outside' | 'ends_outside' | 'uncovered_middle';
}

export interface UncoveredWindow {
  day: number;
  start: string;
  end: string;
}

export interface PeriodDemandSlice {
  day: number;
  startMin: number;
  endMin: number;
  start: string;
  end: string;
  minimum: number;
  ideal: number;
  sector?: string | undefined;
  labels: string[];
}

export interface PeriodDemandDeficit {
  day: number;
  start: string;
  end: string;
  required: number;
  available: number;
  sector?: string | undefined;
  message: string;
}

export interface EngineEmployeeLike {
  id: string;
  display_name: string;
  active: boolean;
}

export interface EngineAssignmentLike {
  employee_id: string;
  shift_id: string;
  date: string;
  starts_at: string;
  ends_at: string;
}

export interface EvaluatePeriodDemandsOptions {
  assignments?: EngineAssignmentLike[] | undefined;
  dates?: string[] | undefined;
  timezone?: string | undefined;
  strictShiftLinks?: boolean | undefined;
  daysToCheck?: number[] | undefined;
  existing?: Array<{employee_id:string;starts_at:string;ends_at:string;sector_name?:string|null}> | undefined;
}

export function parseTimeMinutes(hhmm: string, allow24 = false): number {
  if (allow24 && hhmm === '24:00') return 1440;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return Number.NaN;
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

export function formatTimeMinutes(min: number): string {
  const rounded = Math.round(min);
  if (rounded === 1440) return '24:00';
  const safe = ((rounded % 1440) + 1440) % 1440;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export function formatEngineHoursMinutes(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}min` : `${h}h`;
}

export function intervalDurationMinutes(iv: TimeInterval): number {
  const s = parseTimeMinutes(iv.start, false);
  const e = parseTimeMinutes(iv.end, true);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  if (s === 0 && (e === 1440 || e === 0)) return 1440;
  if (e > s) return e - s;
  if (e < s) return 1440 - s + e;
  return 0;
}

export function defaultIntervalsFromLegacy(
  answers: Pick<
    SetupAnswers,
    'opening_time' | 'closing_time' | 'lunch_break_enabled' | 'lunch_break_start' | 'lunch_break_end'
  >,
): TimeInterval[] {
  const openStr = answers.opening_time || '08:00';
  const closeStr = answers.closing_time || '18:00';
  const openMin = parseTimeMinutes(openStr, false);
  const closeMin = parseTimeMinutes(closeStr, true);

  if (answers.lunch_break_enabled) {
    const lsStr = answers.lunch_break_start || '12:00';
    const leStr = answers.lunch_break_end || '13:30';
    const ls = parseTimeMinutes(lsStr, false);
    const le = parseTimeMinutes(leStr, false);
    if (
      Number.isFinite(openMin) &&
      Number.isFinite(closeMin) &&
      closeMin > openMin &&
      Number.isFinite(ls) &&
      Number.isFinite(le) &&
      openMin < ls &&
      ls < le &&
      le < closeMin
    ) {
      return [
        { start: openStr, end: lsStr },
        { start: leStr, end: closeStr },
      ];
    }
  }
  return [{ start: openStr, end: closeStr }];
}

export function resolveOperatingSchedule(
  answers: Pick<
    SetupAnswers,
    | 'operating_days'
    | 'operating_schedule'
    | 'opening_time'
    | 'closing_time'
    | 'lunch_break_enabled'
    | 'lunch_break_start'
    | 'lunch_break_end'
  >,
): DayOperatingSchedule[] {
  const byDay = new Map<number, DayOperatingSchedule>();
  for (const row of answers.operating_schedule || []) {
    byDay.set(row.day, row);
  }
  const fallback = defaultIntervalsFromLegacy(answers);
  const openSet = new Set(answers.operating_days);

  return [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const custom = byDay.get(day);
    const intervals =
      custom && custom.intervals.length > 0
        ? custom.intervals.map((iv) => ({ start: iv.start, end: iv.end }))
        : fallback.map((iv) => ({ start: iv.start, end: iv.end }));
    return {
      day,
      enabled: custom !== undefined ? custom.enabled : openSet.has(day),
      intervals,
    };
  });
}

export function buildScheduleFromDays(
  answers: SetupAnswers,
  updater?: (day: number, current: DayOperatingSchedule) => DayOperatingSchedule,
): {
  operating_schedule: DayOperatingSchedule[];
  operating_days: number[];
  opening_time: string;
  closing_time: string;
} {
  const current = resolveOperatingSchedule(answers);
  const nextSchedule = current.map((d) => (updater ? updater(d.day, d) : d));
  const operating_days = nextSchedule
    .filter((d) => d.enabled)
    .map((d) => d.day)
    .sort((a, b) => a - b);
  const firstOpen = nextSchedule.find((d) => d.enabled) ?? nextSchedule[0];
  const opening_time = firstOpen?.intervals[0]?.start || answers.opening_time || '08:00';
  const closing_time =
    firstOpen?.intervals[firstOpen.intervals.length - 1]?.end || answers.closing_time || '18:00';

  return {
    operating_schedule: nextSchedule,
    operating_days,
    opening_time,
    closing_time,
  };
}

function mergeSegments(segments: Array<[number, number]>): Array<[number, number]> {
  if (segments.length === 0) return [];
  const sorted = [...segments].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const merged: Array<[number, number]> = [];
  for (const [a, b] of sorted) {
    if (b <= a) continue;
    const prev = merged[merged.length - 1];
    if (!prev || a > prev[1]) {
      merged.push([a, b]);
    } else {
      prev[1] = Math.max(prev[1], b);
    }
  }
  return merged;
}

export function computeOperatingScheduleStats(schedule: DayOperatingSchedule[]): OperatingScheduleStats {
  const perDayMinutes: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  let weeklyOperatingMinutes = 0;
  let openDaysCount = 0;

  for (const row of schedule) {
    if (!row.enabled) {
      perDayMinutes[row.day] = 0;
      continue;
    }
    openDaysCount += 1;
    const segments: Array<[number, number]> = [];
    for (const iv of row.intervals) {
      const s = parseTimeMinutes(iv.start, false);
      const dur = intervalDurationMinutes(iv);
      if (!Number.isFinite(s) || dur <= 0) continue;
      segments.push([s, s + dur]);
    }
    const merged = mergeSegments(segments);
    const dayMin = Math.min(1440, merged.reduce((sum, [a, b]) => sum + (b - a), 0));
    perDayMinutes[row.day] = dayMin;
    weeklyOperatingMinutes += dayMin;
  }

  return {
    perDayMinutes,
    weeklyOperatingMinutes,
    openDaysCount,
  };
}

export function formatDayIntervals(day: DayOperatingSchedule): string {
  if (!day.enabled || day.intervals.length === 0) return 'Fechado';
  return day.intervals
    .map((iv) => {
      const endLabel = iv.start === '00:00' && iv.end === '00:00' ? '24:00' : iv.end;
      return `${iv.start}–${endLabel}`;
    })
    .join(', ');
}

export function formatCompactOperatingSummary(schedule: DayOperatingSchedule[]): string {
  const ordered = [...schedule].sort((a, b) => a.day - b.day);
  const openDays = ordered.filter((d) => d.enabled);
  if (openDays.length === 0) return 'Nenhum dia de funcionamento configurado';

  const runs: Array<{ startDay: number; endDay: number; text: string }> = [];
  for (const d of openDays) {
    const text = formatDayIntervals(d);
    const prev = runs[runs.length - 1];
    if (prev && prev.endDay + 1 === d.day && prev.text === text) {
      prev.endDay = d.day;
    } else {
      runs.push({ startDay: d.day, endDay: d.day, text });
    }
  }

  const parts = runs.map((r) => {
    const sLabel = WEEK_DAYS[r.startDay]?.slice(0, 3) ?? '';
    const eLabel = WEEK_DAYS[r.endDay]?.slice(0, 3) ?? '';
    const dayRange =
      r.startDay === r.endDay
        ? sLabel
        : r.startDay + 1 === r.endDay
          ? `${sLabel}, ${eLabel}`
          : `${sLabel}–${eLabel}`;
    return `${dayRange}: ${r.text}`;
  });

  const stats = computeOperatingScheduleStats(ordered);
  return `${parts.join(' · ')} · Total: ${formatEngineHoursMinutes(stats.weeklyOperatingMinutes)}/sem`;
}

function buildWeeklyOpenSegments(schedule: DayOperatingSchedule[]): Array<[number, number]> {
  const raw: Array<[number, number]> = [];
  for (const d of schedule) {
    if (!d.enabled) continue;
    for (const iv of d.intervals) {
      const s = parseTimeMinutes(iv.start, false);
      const dur = intervalDurationMinutes(iv);
      if (!Number.isFinite(s) || dur <= 0) continue;
      const baseStart = d.day * 1440 + s;
      const baseEnd = baseStart + dur;
      for (const weekOffset of [-10080, 0, 10080]) {
        const a = Math.max(-1440, baseStart + weekOffset);
        const b = Math.min(11520, baseEnd + weekOffset);
        if (b > a) raw.push([a, b]);
      }
    }
  }
  return mergeSegments(raw);
}

function pointInsideSegments(minute: number, segments: Array<[number, number]>): boolean {
  return segments.some(([a, b]) => a <= minute && minute < b);
}

function overlapTotal(start: number, end: number, segments: Array<[number, number]>): number {
  let sum = 0;
  for (const [a, b] of segments) {
    const ovStart = Math.max(start, a);
    const ovEnd = Math.min(end, b);
    if (ovEnd > ovStart) sum += ovEnd - ovStart;
  }
  return sum;
}

export function shiftFitsDayOperatingHours(
  shift: { start: string; end: string; pause: number },
  day: number,
  schedule: DayOperatingSchedule[],
): ShiftFitResult {
  const daySchedule = schedule.find((d) => d.day === day);
  if (!daySchedule?.enabled) {
    return { fits: false, reason: 'closed_day' };
  }

  const openSegments = buildWeeklyOpenSegments(schedule);
  const sMin = parseTimeMinutes(shift.start, false);
  const eMin = parseTimeMinutes(shift.end, false);
  if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) {
    return { fits: false, reason: 'starts_outside' };
  }

  const gross = (eMin - sMin + 1440) % 1440 || 1440;
  const tStart = day * 1440 + sMin;
  const tEnd = tStart + gross;

  if (!pointInsideSegments(tStart, openSegments)) {
    return { fits: false, reason: 'starts_outside' };
  }
  if (!pointInsideSegments(tEnd - 1, openSegments)) {
    return { fits: false, reason: 'ends_outside' };
  }

  const covered = overlapTotal(tStart, tEnd, openSegments);
  const uncovered = gross - covered;
  if (uncovered > Math.max(0, shift.pause)) {
    return { fits: false, reason: 'uncovered_middle' };
  }

  return { fits: true, reason: 'ok' };
}

function subtractSegments(
  targets: Array<[number, number]>,
  covered: Array<[number, number]>,
): Array<[number, number]> {
  const mergedCovered = mergeSegments(covered);
  const out: Array<[number, number]> = [];
  for (const [tA, tB] of targets) {
    let cursor = tA;
    for (const [cA, cB] of mergedCovered) {
      if (cB <= cursor) continue;
      if (cA >= tB) break;
      if (cA > cursor) out.push([cursor, Math.min(tB, cA)]);
      cursor = Math.max(cursor, cB);
      if (cursor >= tB) break;
    }
    if (cursor < tB) out.push([cursor, tB]);
  }
  return out;
}

export function findUncoveredOperatingWindows(
  answers: Pick<SetupAnswers, 'shifts' | 'coverage' | 'operating_days'>,
  schedule: DayOperatingSchedule[],
): UncoveredWindow[] {
  if (answers.shifts.length === 0) return [];
  const shiftMap = new Map(answers.shifts.map((s) => [s.id, s]));
  const hasAnyCoverage = answers.coverage.length > 0;

  // Build shift intervals across all days with wrap-around
  const coveredSegments: Array<[number, number]> = [];
  for (let d = 0; d < 7; d++) {
    const dayOpen = schedule.find((x) => x.day === d)?.enabled ?? answers.operating_days.includes(d);
    if (!dayOpen) continue;
    const activeShiftIds = hasAnyCoverage
      ? answers.coverage
          .filter((r) => r.day === d && (r.minimum > 0 || r.ideal > 0))
          .map((r) => r.shift_id)
      : answers.shifts.map((s) => s.id);
    for (const shiftId of new Set(activeShiftIds)) {
      const s = shiftMap.get(shiftId);
      if (!s) continue;
      const sMin = parseTimeMinutes(s.start, false);
      const eMin = parseTimeMinutes(s.end, false);
      if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) continue;
      const gross = (eMin - sMin + 1440) % 1440 || 1440;
      const baseStart = d * 1440 + sMin;
      const baseEnd = baseStart + gross;
      for (const weekOffset of [-10080, 0, 10080]) {
        const a = Math.max(-1440, baseStart + weekOffset);
        const b = Math.min(11520, baseEnd + weekOffset);
        if (b > a) coveredSegments.push([a, b]);
      }
    }
  }

  const uncovered: UncoveredWindow[] = [];
  for (const dayRow of schedule) {
    if (!dayRow.enabled) continue;
    const dayTargets: Array<[number, number]> = [];
    for (const iv of dayRow.intervals) {
      const s = parseTimeMinutes(iv.start, false);
      const dur = intervalDurationMinutes(iv);
      if (!Number.isFinite(s) || dur <= 0) continue;
      const baseStart = dayRow.day * 1440 + s;
      // Clip to this day's [0, 1440] plus overflow up to end of interval
      dayTargets.push([baseStart, baseStart + dur]);
    }
    const gaps = subtractSegments(mergeSegments(dayTargets), coveredSegments);
    for (const [gA, gB] of gaps) {
      const relA = gA - dayRow.day * 1440;
      const relB = gB - dayRow.day * 1440;
      uncovered.push({
        day: dayRow.day,
        start: formatTimeMinutes(relA),
        end: relB === 1440 ? '24:00' : formatTimeMinutes(relB),
      });
    }
  }
  return uncovered;
}

export function shiftCoversSliceOnDay(
  shift: { start: string; end: string },
  shiftDay: number,
  targetDay: number,
  sliceStartMin: number,
  sliceEndMin: number,
): boolean {
  const sMin = parseTimeMinutes(shift.start, false);
  const eMin = parseTimeMinutes(shift.end, false);
  if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) return false;
  const gross = (eMin - sMin + 1440) % 1440 || 1440;

  const tA = targetDay * 1440 + sliceStartMin;
  const tB = targetDay * 1440 + sliceEndMin;
  const sA = shiftDay * 1440 + sMin;
  const sB = sA + gross;

  for (const offset of [-10080, 0, 10080]) {
    if (sA + offset <= tA && tB <= sB + offset) return true;
  }
  return false;
}

const datedSliceCache=new Map<string,[number,number]>();
/** Actual dated intervals never wrap Sunday backwards into the same Monday. */
export function intervalCoversDatedSlice(row:{starts_at:string;ends_at:string},date:string,sliceStartMin:number,sliceEndMin:number,timezone:string):boolean {
 const key=JSON.stringify([date,sliceStartMin,sliceEndMin,timezone]);
 let bounds=datedSliceCache.get(key);
 if(!bounds){
  const at=(minute:number)=>fromZonedTime(`${minute===1440?format(addDays(parseISO(date),1),'yyyy-MM-dd'):date}T${formatTimeMinutes(minute%1440)}:00`,timezone).getTime();
  bounds=[at(sliceStartMin),at(sliceEndMin)];
  if(datedSliceCache.size>=4096)datedSliceCache.delete(datedSliceCache.keys().next().value!);
  datedSliceCache.set(key,bounds);
 }
 return Date.parse(row.starts_at)<=bounds[0]&&Date.parse(row.ends_at)>=bounds[1];
}

interface ExpandedPeriodEntry {
  day: number;
  startMin: number;
  endMin: number;
  minimum: number;
  ideal: number;
  sectorKey: string;
  sectorLabel: string | undefined;
  label: string | undefined;
}

function expandPeriodDemands(demands: PeriodDemand[]): ExpandedPeriodEntry[] {
  const out: ExpandedPeriodEntry[] = [];
  for (const pd of demands) {
    const sMin = parseTimeMinutes(pd.start, false);
    const eMin = parseTimeMinutes(pd.end, true);
    if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) continue;
    const sectorTrimmed = pd.sector?.trim() || undefined;
    const sectorKey = sectorTrimmed ? sectorTrimmed.toLocaleLowerCase('pt-BR') : '__all__';
    const ideal = Math.max(pd.minimum, pd.ideal ?? pd.minimum);
    const label = pd.label?.trim() || undefined;

    if (pd.start === '00:00' && (pd.end === '24:00' || pd.end === '00:00')) {
      out.push({
        day: pd.day,
        startMin: 0,
        endMin: 1440,
        minimum: pd.minimum,
        ideal,
        sectorKey,
        sectorLabel: sectorTrimmed,
        label,
      });
    } else if (eMin > sMin) {
      out.push({
        day: pd.day,
        startMin: sMin,
        endMin: eMin,
        minimum: pd.minimum,
        ideal,
        sectorKey,
        sectorLabel: sectorTrimmed,
        label,
      });
    } else if (eMin < sMin) {
      out.push({
        day: pd.day,
        startMin: sMin,
        endMin: 1440,
        minimum: pd.minimum,
        ideal,
        sectorKey,
        sectorLabel: sectorTrimmed,
        label,
      });
      if (eMin > 0) {
        out.push({
          day: (pd.day + 1) % 7,
          startMin: 0,
          endMin: eMin,
          minimum: pd.minimum,
          ideal,
          sectorKey,
          sectorLabel: sectorTrimmed,
          label,
        });
      }
    }
  }
  return out;
}

export function buildPeriodDemandSlicesForDay(
  answers: Pick<SetupAnswers, 'period_demands'> & { shifts?: SetupAnswers['shifts'] | undefined },
  day: number,
): PeriodDemandSlice[] {
  const expanded = expandPeriodDemands(answers.period_demands || []).filter((e) => e.day === day);
  if (expanded.length === 0) return [];

  const shiftBounds: number[] = [];
  for (const sh of answers.shifts || []) {
    const sMin = parseTimeMinutes(sh.start, false);
    const eMin = parseTimeMinutes(sh.end, true);
    if (Number.isFinite(sMin) && sMin > 0 && sMin < 1440) shiftBounds.push(sMin);
    if (Number.isFinite(eMin) && eMin > 0 && eMin < 1440) shiftBounds.push(eMin);
  }

  const groups = new Map<string, ExpandedPeriodEntry[]>();
  for (const e of expanded) {
    const list = groups.get(e.sectorKey) || [];
    list.push(e);
    groups.set(e.sectorKey, list);
  }

  const slices: PeriodDemandSlice[] = [];
  for (const entries of groups.values()) {
    const bounds = Array.from(
      new Set([
        ...entries.flatMap((e) => [e.startMin, e.endMin]),
        ...shiftBounds.filter((b) => entries.some((e) => e.startMin < b && b < e.endMin)),
      ]),
    ).sort((a, b) => a - b);
    for (let i = 0; i < bounds.length - 1; i++) {
      const a = bounds[i]!;
      const b = bounds[i + 1]!;
      if (b <= a) continue;
      const covering = entries.filter((e) => e.startMin <= a && b <= e.endMin);
      if (covering.length === 0) continue;
      const minimum = Math.max(...covering.map((c) => c.minimum));
      const ideal = Math.max(...covering.map((c) => c.ideal));
      if (minimum <= 0 && ideal <= 0) continue;
      const sector = covering.find((c) => c.sectorLabel)?.sectorLabel;
      const labels = Array.from(
        new Set(covering.map((c) => c.label).filter((v): v is string => Boolean(v))),
      );
      slices.push({
        day,
        startMin: a,
        endMin: b,
        start: formatTimeMinutes(a),
        end: b === 1440 ? '24:00' : formatTimeMinutes(b),
        minimum,
        ideal,
        sector,
        labels,
      });
    }
  }

  return slices.sort((a, b) =>
    a.startMin !== b.startMin ? a.startMin - b.startMin : (a.sector || '').localeCompare(b.sector || ''),
  );
}

function formatDeficitMessage(
  day: number,
  start: string,
  end: string,
  required: number,
  available: number,
  sector?: string,
): string {
  const prep = day === 5 || day === 6 ? 'no' : 'na';
  const dayName = (WEEK_DAYS[day] || '').toLowerCase();
  const reqLabel = required === 1 ? '1 pessoa' : `${required} pessoas`;
  const sectorPart = sector ? ` (${sector})` : '';
  if (available <= 0) {
    return `A unidade precisa de ${reqLabel}${sectorPart} ${prep} ${dayName} das ${start} às ${end}, mas não há nenhuma disponível.`;
  }
  return `A unidade precisa de ${reqLabel}${sectorPart} ${prep} ${dayName} das ${start} às ${end}, mas há apenas ${available}.`;
}

export function evaluatePeriodDemands(
  answers: SetupAnswers,
  employees: EngineEmployeeLike[],
  options: EvaluatePeriodDemandsOptions = {},
): PeriodDemandDeficit[] {
  const demands = answers.period_demands || [];
  if (demands.length === 0) return [];

  const activeEmployees = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
  const shiftMap = new Map(answers.shifts.map((s) => [s.id, s]));
  const timezone = options.timezone || 'America/Sao_Paulo';
  const hasAssignments = Array.isArray(options.assignments) && Array.isArray(options.dates) && options.dates.length === 7;
  const days = options.daysToCheck ?? [0, 1, 2, 3, 4, 5, 6];

  const rawDeficits: Array<{
    day: number;
    startMin: number;
    endMin: number;
    required: number;
    available: number;
    sector?: string | undefined;
  }> = [];

  for (const day of days) {
    if (!answers.operating_days.includes(day)) continue;
    const slices = buildPeriodDemandSlicesForDay(answers, day);
    if (slices.length === 0) continue;

    for (const slice of slices) {
      if (slice.minimum <= 0) continue;
      let available = 0;

      if (hasAssignments && options.dates && options.assignments) {
        const dayDate = options.dates[day];
        if (!dayDate) continue;
        const matchedEmployees = new Set<string>();

        for (const a of options.assignments) {
          if (!activeEmployees.some((e) => e.id === a.employee_id)) continue;
          const sh = shiftMap.get(a.shift_id);
          if (slice.sector) {
            const empSector = answers.employees_config?.[a.employee_id]?.sector;
            const shiftSector = sh?.sector ?? empSector ?? '';
            if (shiftSector.toLocaleLowerCase('pt-BR') !== slice.sector.toLocaleLowerCase('pt-BR')) {
              continue;
            }
          }
          if (intervalCoversDatedSlice(a,dayDate,slice.startMin,slice.endMin,timezone)) {
            matchedEmployees.add(a.employee_id);
          }
        }
        for(const a of options.existing??[]){
          if(!activeEmployees.some(e=>e.id===a.employee_id))continue;
          if(slice.sector&&a.sector_name?.toLocaleLowerCase('pt-BR')!==slice.sector.toLocaleLowerCase('pt-BR'))continue;
          if(intervalCoversDatedSlice(a,dayDate,slice.startMin,slice.endMin,timezone))matchedEmployees.add(a.employee_id);
        }
        available = matchedEmployees.size;
      } else {
        for (const emp of activeEmployees) {
          const linkedIds = options.strictShiftLinks
            ? (answers.employee_shifts[emp.id] || []).filter((id) => shiftMap.has(id))
            : resolveEmployeeShiftIds(answers, emp.id);
          const empFixed = fixedRestDays(answers, emp.id);
          const prevDay = (day + 6) % 7;

          const canCover = linkedIds.some((id) => {
            const sh = shiftMap.get(id);
            if (!sh) return false;
            if (slice.sector && sh.sector.toLocaleLowerCase('pt-BR') !== slice.sector.toLocaleLowerCase('pt-BR')) {
              return false;
            }
            const candidateShiftDays = [day, prevDay];
            return candidateShiftDays.some(
              (shiftDay) =>
                answers.operating_days.includes(shiftDay) &&
                !empFixed.includes(shiftDay) &&
                shiftCoversSliceOnDay(sh, shiftDay, day, slice.startMin, slice.endMin),
            );
          });
          if (canCover) available += 1;
        }
      }

      if (available < slice.minimum) {
        rawDeficits.push({
          day,
          startMin: slice.startMin,
          endMin: slice.endMin,
          required: slice.minimum,
          available,
          sector: slice.sector,
        });
      }
    }
  }

  // Merge adjacent slices on the same day with same sector, required, and available counts
  const sorted = [...rawDeficits].sort((a, b) =>
    a.day !== b.day
      ? a.day - b.day
      : (a.sector || '').localeCompare(b.sector || '') || a.startMin - b.startMin,
  );
  const merged: typeof rawDeficits = [];
  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.day === item.day &&
      (prev.sector || '') === (item.sector || '') &&
      prev.required === item.required &&
      prev.available === item.available &&
      prev.endMin === item.startMin
    ) {
      prev.endMin = item.endMin;
    } else {
      merged.push({ ...item });
    }
  }

  return merged.map((d) => {
    const start = formatTimeMinutes(d.startMin);
    const end = d.endMin === 1440 ? '24:00' : formatTimeMinutes(d.endMin);
    return {
      day: d.day,
      start,
      end,
      required: d.required,
      available: d.available,
      sector: d.sector,
      message: formatDeficitMessage(d.day, start, end, d.required, d.available, d.sector),
    };
  });
}

export interface RebalanceShiftsResult {
  shifts: SetupAnswers['shifts'];
  adjustedCount: number;
}

/**
 * Reajusta automaticamente o horário de fim de turnos que ficaram acima do novo limite diário
 * (ex.: empresário troca de 44h/8h48 para 40h/8h após escolher um segmento) sem mexer em
 * turnos mais curtos (ex.: meio período de sábado 08:00–12:00).
 */
export function rebalanceShiftsForWorkload(
  shifts: SetupAnswers['shifts'],
  prevDailyMinutes: number,
  nextDailyMinutes: number,
): RebalanceShiftsResult {
  if (!Number.isFinite(nextDailyMinutes) || nextDailyMinutes <= 0 || nextDailyMinutes === prevDailyMinutes) {
    return { shifts, adjustedCount: 0 };
  }
  const standardPresets = new Set([432, 480, 504, 528, 540]);
  let adjustedCount = 0;

  const updated = shifts.map((s) => {
    const startMin = parseTimeMinutes(s.start, false);
    const endMin = parseTimeMinutes(s.end, false);
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) return s;
    const gross = (endMin - startMin + 1440) % 1440;
    const clockNet = gross - s.pause;
    if (clockNet <= 0) return s;

    const exceedsNew = clockNet > nextDailyMinutes;
    const matchesPrevStandard =
      standardPresets.has(prevDailyMinutes) &&
      standardPresets.has(nextDailyMinutes) &&
      Math.abs(clockNet - prevDailyMinutes) <= 2;

    if (!exceedsNew && !matchesPrevStandard) return s;

    const targetNet = nextDailyMinutes;
    const nextPause = targetNet <= 360 ? Math.min(s.pause, 15) : Math.max(s.pause, 60);
    const nextEndMin = (startMin + targetNet + nextPause) % 1440;
    const nextEnd = formatTimeMinutes(nextEndMin);
    if (nextEnd === s.end && nextPause === s.pause) return s;
    adjustedCount += 1;
    return { ...s, end: nextEnd, pause: nextPause };
  });

  return { shifts: updated, adjustedCount };
}

/** Increasing a unit reference does not silently expand existing shifts.
 * Expansion requires an explicit suggestion and review. */
export function rebalanceShiftsForUnitWorkload(shifts:SetupAnswers['shifts'],previousDaily:number,nextDaily:number):RebalanceShiftsResult {
  return nextDaily>=previousDaily?{shifts,adjustedCount:0}:rebalanceShiftsForWorkload(shifts,previousDaily,nextDaily);
}

export interface TeamSizeEstimate {
  weeklyOperatingMinutes: number;
  openDaysCount: number;
  weeklyDemandSlots: number;
  maxSingleDayDemand: number;
  workdaysPerEmployee: number;
  recommendedMinTeam: number;
  selectedTeam: number;
  bySector?: Array<{
    sector: string;
    weeklyDemandSlots: number;
    maxSingleDayDemand: number;
    recommendedMinTeam: number;
    selectedTeam: number;
  }>;
}

/**
 * Retorna os dias da semana (0..6) em que um setor específico funciona,
 * respeitando `sector_schedules[sector]` quando configurado ou `operating_schedule` da unidade.
 */
export function resolveSectorOpenDays(
  answers: Pick<
    SetupAnswers,
    | 'operating_days'
    | 'operating_schedule'
    | 'sector_schedules'
    | 'opening_time'
    | 'closing_time'
    | 'lunch_break_enabled'
    | 'lunch_break_start'
    | 'lunch_break_end'
  >,
  sector: string,
): number[] {
  const { schedule, isCustom } = resolveSectorOperatingSchedule(answers, sector);
  const hasExplicitUnitSchedule = (answers.operating_schedule?.length ?? 0) > 0;
  if (isCustom || hasExplicitUnitSchedule) {
    return schedule
      .filter((d) => d.enabled && answers.operating_days.includes(d.day))
      .map((d) => d.day);
  }
  return [...answers.operating_days];
}

/**
 * Verifica se um turno está em um dia de funcionamento válido para o seu setor.
 */
export function isShiftOpenOnDay(
  answers: Pick<
    SetupAnswers,
    | 'operating_days'
    | 'operating_schedule'
    | 'sector_schedules'
    | 'opening_time'
    | 'closing_time'
    | 'lunch_break_enabled'
    | 'lunch_break_start'
    | 'lunch_break_end'
  >,
  shift: Pick<SetupAnswers['shifts'][number], 'sector'>,
  day: number,
): boolean {
  if (!answers.operating_days.includes(day)) return false;
  const { schedule, isCustom } = resolveSectorOperatingSchedule(answers, shift.sector);
  const hasExplicitUnitSchedule = (answers.operating_schedule?.length ?? 0) > 0;
  if (isCustom || hasExplicitUnitSchedule) {
    return Boolean(schedule.find((r) => r.day === day)?.enabled);
  }
  return true;
}

/**
 * Retorna os dias da semana (0..6) em que um colaborador pode efetivamente trabalhar,
 * considerando o funcionamento dos setores dos turnos vinculados (ou o setor configurado em `employees_config`).
 */
export function resolveEmployeeEffectiveOpenDays(
  answers: SetupAnswers,
  employeeId: string,
  strictShiftLinks = false,
): number[] {
  const shiftById = new Map(answers.shifts.map((s) => [s.id, s]));
  const explicitIds = (answers.employee_shifts?.[employeeId] || []).filter((id) => shiftById.has(id));
  const linkedShifts = explicitIds
    .map((id) => shiftById.get(id))
    .filter((s): s is SetupAnswers['shifts'][number] => Boolean(s));

  if (linkedShifts.length > 0) {
    const daySet = new Set<number>();
    for (const sh of linkedShifts) {
      for (const d of resolveSectorOpenDays(answers, sh.sector)) {
        daySet.add(d);
      }
    }
    return [...daySet].sort((a, b) => a - b);
  }

  if (!strictShiftLinks) {
    const empSector = answers.employees_config?.[employeeId]?.sector;
    if (empSector) {
      return resolveSectorOpenDays(answers, empSector);
    }
  }

  return [...answers.operating_days];
}

function workdaysCapacityForRegime(
  model: SetupAnswers['model'],
  regime?: SetupAnswers['employees_config'][string]['regime'],
  openDaysCount = 7,
): number {
  const cap =
    regime === 'scale_6x1'
      ? 6
      : regime === 'scale_4x3_36h'
        ? 4
        : regime === 'scale_12x36'
          ? 3.5
          : regime === 'alternating_6x1_4x3'
            ? 5
            : regime
              ? 5
              : model === '6x1'
                ? 6
                : model === '4x3'
                  ? 4
                  : model === '12x36'
                    ? 3.5
                    : 5;
  return openDaysCount > 0 ? Math.min(openDaysCount, cap) : cap;
}

/**
 * Estima em tempo real a equipe mínima necessária por setor (sem misturar setores 24h com setores
 * de funcionamento reduzido), respeitando `sector_schedules`, cobertura efetiva e regimes individuais.
 */
export function estimateMinimumTeamSize(answers: SetupAnswers): TeamSizeEstimate {
  const schedule = resolveOperatingSchedule(answers);
  const stats = computeOperatingScheduleStats(schedule);
  const shiftById = new Map(answers.shifts.map((s) => [s.id, s]));

  const workdaysPerEmployee = workdaysCapacityForRegime(answers.model, undefined, stats.openDaysCount || 7);

  // Cobertura efetiva: ignora dias em que o setor específico do turno está fechado.
  const activeCoverage = answers.coverage.filter((r) => {
    const sh = shiftById.get(r.shift_id);
    if (!sh) return false;
    return isShiftOpenOnDay(answers, sh, r.day);
  });

  const weeklyDemandSlots = activeCoverage.reduce((acc, r) => acc + r.minimum, 0);

  let maxSingleDayDemand = 0;
  for (const day of answers.operating_days) {
    const dayShiftMin = activeCoverage
      .filter((r) => r.day === day)
      .reduce((acc, r) => acc + r.minimum, 0);
    const dayPeriodMax = (answers.period_demands || [])
      .filter((p) => p.day === day)
      .reduce((max, p) => Math.max(max, p.minimum), 0);
    maxSingleDayDemand = Math.max(maxSingleDayDemand, dayShiftMin, dayPeriodMax);
  }

  // Dimensionamento isolado por setor quando há turnos cadastrados com cobertura
  const sectorsWithShifts = Array.from(new Set(answers.shifts.map((s) => s.sector)));
  const bySector: NonNullable<TeamSizeEstimate['bySector']> = [];

  if (sectorsWithShifts.length > 0 && weeklyDemandSlots > 0) {
    for (const sector of sectorsWithShifts) {
      const sectorShifts = answers.shifts.filter((s) => s.sector === sector);
      const sectorShiftIds = new Set(sectorShifts.map((s) => s.id));
      const sectorOpenDays = resolveSectorOpenDays(answers, sector);
      const sectorCov = activeCoverage.filter((r) => sectorShiftIds.has(r.shift_id));
      const sectorWeeklySlots = sectorCov.reduce((acc, r) => acc + r.minimum, 0);

      let sectorMaxDay = 0;
      for (const day of sectorOpenDays) {
        const dSum = sectorCov.filter((r) => r.day === day).reduce((acc, r) => acc + r.minimum, 0);
        if (dSum > sectorMaxDay) sectorMaxDay = dSum;
      }

      const sectorEmployees = answers.employee_ids.filter((empId) => {
        const linked = answers.employee_shifts[empId];
        if (linked && linked.length > 0) return linked.some((id) => sectorShiftIds.has(id));
        const cfgSector = answers.employees_config?.[empId]?.sector;
        return cfgSector === sector;
      });

      let avgWorkdays = workdaysCapacityForRegime(answers.model, undefined, sectorOpenDays.length || 5);
      if (sectorEmployees.length > 0) {
        const totalCap = sectorEmployees.reduce((sum, empId) => {
          const reg = answers.employees_config?.[empId]?.regime;
          return sum + workdaysCapacityForRegime(answers.model, reg, sectorOpenDays.length || 5);
        }, 0);
        avgWorkdays = Math.max(1, totalCap / sectorEmployees.length);
      }

      const sectorMin =
        sectorWeeklySlots > 0
          ? Math.max(sectorMaxDay, Math.ceil(sectorWeeklySlots / avgWorkdays))
          : 0;

      bySector.push({
        sector,
        weeklyDemandSlots: sectorWeeklySlots,
        maxSingleDayDemand: sectorMaxDay,
        recommendedMinTeam: sectorMin,
        selectedTeam: sectorEmployees.length,
      });
    }
  }

  const sectorSumMin = bySector.reduce((acc, s) => acc + s.recommendedMinTeam, 0);
  const bySlots = weeklyDemandSlots > 0 ? Math.ceil(weeklyDemandSlots / workdaysPerEmployee) : 0;
  const byDays = stats.openDaysCount > 0 ? Math.ceil(stats.openDaysCount / workdaysPerEmployee) : 0;
  const byHours =
    answers.weekly_minutes > 0 && stats.weeklyOperatingMinutes > 0
      ? Math.ceil(stats.weeklyOperatingMinutes / answers.weekly_minutes)
      : 0;

  const recommendedMinTeam =
    sectorSumMin > 0
      ? Math.max(1, maxSingleDayDemand, sectorSumMin)
      : Math.max(1, maxSingleDayDemand, bySlots || Math.max(byDays, byHours));

  return {
    weeklyOperatingMinutes: stats.weeklyOperatingMinutes,
    openDaysCount: stats.openDaysCount,
    weeklyDemandSlots,
    maxSingleDayDemand,
    workdaysPerEmployee,
    recommendedMinTeam,
    selectedTeam: answers.employee_ids.length,
    bySector,
  };
}

/**
 * Resolve o horário de funcionamento de um setor específico:
 * usa o horário personalizado em `answers.sector_schedules[sector]` se existir,
 * caso contrário herda automaticamente o horário geral da unidade.
 */
export function resolveSectorOperatingSchedule(
  answers: Pick<
    SetupAnswers,
    | 'operating_days'
    | 'operating_schedule'
    | 'sector_schedules'
    | 'opening_time'
    | 'closing_time'
    | 'lunch_break_enabled'
    | 'lunch_break_start'
    | 'lunch_break_end'
  >,
  sector: string,
): { schedule: DayOperatingSchedule[]; isCustom: boolean } {
  const unitSchedule = resolveOperatingSchedule(answers);
  const map = answers.sector_schedules || {};
  const trimmed = sector.trim();
  const direct = map[trimmed];
  const matched =
    direct ??
    Object.entries(map).find(([k]) => k.trim().toLocaleLowerCase('pt-BR') === trimmed.toLocaleLowerCase('pt-BR'))?.[1];

  if (!matched || matched.length === 0) {
    return { schedule: unitSchedule, isCustom: false };
  }

  const byDay = new Map<number, DayOperatingSchedule>();
  for (const row of matched) byDay.set(row.day, row);

  const normalized = [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const row = byDay.get(day);
    if (row && row.intervals.length > 0) {
      return {
        day,
        enabled: row.enabled,
        intervals: row.intervals.map((iv) => ({ start: iv.start, end: iv.end })),
      };
    }
    const fallback = unitSchedule[day]!;
    return {
      day,
      enabled: false,
      intervals: fallback.intervals.map((iv) => ({ start: iv.start, end: iv.end })),
    };
  });

  return { schedule: normalized, isCustom: true };
}

export interface GeneratedSectorShifts {
  shifts: SetupAnswers['shifts'];
  coverage: SetupAnswers['coverage'];
}

function buildShiftSpecsForIntervals(
  intervals: TimeInterval[],
  dailyMinutes: number,
): Array<{ suffix: string; start: string; end: string; pause: number }> {
  const valid = intervals
    .map((iv) => ({
      iv,
      startMin: parseTimeMinutes(iv.start, false),
      dur: intervalDurationMinutes(iv),
    }))
    .filter((x) => Number.isFinite(x.startMin) && x.dur > 0);
  if (valid.length === 0) return [];

  const targetDaily = Math.max(240, Math.min(720, Math.round(dailyMinutes || 504)));
  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const totalOpenMin = valid.reduce((acc, x) => acc + x.dur, 0);

  // Caso 1: múltiplos intervalos (ex.: fecha para almoço 08:00–12:00 e 13:30–17:30)
  if (valid.length >= 2) {
    const lastEndMin = (last.startMin + last.dur) % 1440;
    const span = (lastEndMin - first.startMin + 1440) % 1440 || 1440;
    const breakGap = span - totalOpenMin;
    if (totalOpenMin <= targetDaily && breakGap >= 0 && breakGap <= 240) {
      const pause = totalOpenMin > 360 ? Math.max(60, breakGap) : breakGap;
      if (span - pause > 0) {
        return [{ suffix: 'Integral', start: first.iv.start, end: formatTimeMinutes(lastEndMin), pause }];
      }
    }
    // Se aberto mais horas que a jornada diária, cria Abertura + Fechamento
    const pause = targetDaily > 360 ? 60 : 15;
    const shiftSpan = Math.min(span, targetDaily + pause);
    const openEnd = formatTimeMinutes((first.startMin + shiftSpan) % 1440);
    const closeStart = formatTimeMinutes((lastEndMin - shiftSpan + 1440) % 1440);
    return [
      { suffix: 'Abertura', start: first.iv.start, end: openEnd, pause },
      { suffix: 'Fechamento', start: closeStart, end: formatTimeMinutes(lastEndMin), pause },
    ];
  }

  // Caso 2: intervalo contínuo único
  const gross = first.dur;
  const startMin = first.startMin;
  const endMin = (startMin + gross) % 1440;

  // Cabe em 1 turno respeitando jornada diária e intervalo CLT Art. 71
  if (gross <= targetDaily + 60) {
    const pause = gross > 360 ? Math.min(120, Math.max(60, gross - targetDaily)) : gross > 240 ? 15 : 0;
    const safePause = pause < gross ? pause : 0;
    return [{ suffix: 'Integral', start: first.iv.start, end: formatTimeMinutes(endMin), pause: safePause }];
  }

  // Operação 24h ou > 2 turnos -> divide em 3 turnos (Manhã, Tarde, Noite)
  const pause = targetDaily > 360 ? 60 : 15;
  const singleSpan = targetDaily + pause;
  if (gross > singleSpan * 2) {
    const slice = Math.floor(gross / 3);
    const thirdPause = slice > 360 ? 60 : slice > 240 ? 15 : 0;
    const t1Start = startMin;
    const t2Start = (startMin + slice) % 1440;
    const t3Start = (startMin + slice * 2) % 1440;
    return [
      { suffix: 'Manhã', start: formatTimeMinutes(t1Start), end: formatTimeMinutes(t2Start), pause: thirdPause },
      { suffix: 'Tarde', start: formatTimeMinutes(t2Start), end: formatTimeMinutes(t3Start), pause: thirdPause },
      { suffix: 'Noite', start: formatTimeMinutes(t3Start), end: formatTimeMinutes(endMin), pause: thirdPause },
    ];
  }

  // Dia longo (ex.: 08:00–22:00) -> 2 turnos sobrepostos (Abertura + Fechamento)
  const openEnd = formatTimeMinutes((startMin + singleSpan) % 1440);
  const closeStart = formatTimeMinutes((endMin - singleSpan + 1440) % 1440);
  return [
    { suffix: 'Abertura', start: first.iv.start, end: openEnd, pause },
    { suffix: 'Fechamento', start: closeStart, end: formatTimeMinutes(endMin), pause },
  ];
}

/**
 * Gera automaticamente os turnos e a cobertura mínima (1 nos dias aplicáveis, 0 nos demais dias abertos)
 * de um setor a partir do seu horário de funcionamento e da jornada diária contratual.
 */
export function generateShiftsFromSchedule(
  sector: string,
  schedule: DayOperatingSchedule[],
  dailyMinutes: number,
  unitOperatingDays?: number[],
): GeneratedSectorShifts {
  const openRows = schedule.filter((d) => d.enabled && d.intervals.length > 0);
  if (openRows.length === 0) return { shifts: [], coverage: [] };

  // Agrupa dias com a mesma assinatura de intervalos
  const patternMap = new Map<string, { intervals: TimeInterval[]; days: number[] }>();
  for (const row of openRows) {
    const sig = row.intervals.map((iv) => `${iv.start}-${iv.end}`).join('|');
    const existing = patternMap.get(sig);
    if (existing) existing.days.push(row.day);
    else patternMap.set(sig, { intervals: row.intervals, days: [row.day] });
  }

  const patterns = Array.from(patternMap.values());
  const multiPattern = patterns.length > 1;
  const allCoverageDays = Array.from(
    new Set([...(unitOperatingDays ?? openRows.map((r) => r.day)), ...openRows.map((r) => r.day)]),
  ).sort((a, b) => a - b);

  const shifts: SetupAnswers['shifts'] = [];
  const shiftDaysById = new Map<string, Set<number>>();

  for (const pat of patterns) {
    const specs = buildShiftSpecsForIntervals(pat.intervals, dailyMinutes);
    const dayTag =
      !multiPattern
        ? ''
        : pat.days.length === 1
          ? ` (${WEEK_DAYS[pat.days[0]!]?.slice(0, 3) ?? ''})`
          : pat.days.length === 5 && pat.days[0] === 0 && pat.days[4] === 4
            ? ' (Seg–Sex)'
            : ` (${pat.days.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join('/')})`;

    for (const spec of specs) {
      const existingShift = shifts.find(
        (s) => s.start === spec.start && s.end === spec.end && s.pause === spec.pause,
      );
      if (existingShift) {
        const daySet = shiftDaysById.get(existingShift.id)!;
        for (const d of pat.days) daySet.add(d);
        continue;
      }
      const id = crypto.randomUUID();
      const name = `${sector} — ${spec.suffix}${dayTag}`.slice(0, 80);
      shifts.push({
        id,
        name,
        sector,
        start: spec.start,
        end: spec.end,
        pause: spec.pause,
      });
      shiftDaysById.set(id, new Set(pat.days));
    }
  }

  const coverage: SetupAnswers['coverage'] = [];
  for (const s of shifts) {
    const activeDays = shiftDaysById.get(s.id) ?? new Set<number>();
    for (const day of allCoverageDays) {
      const applies = activeDays.has(day);
      coverage.push({
        day,
        shift_id: s.id,
        minimum: applies ? 1 : 0,
        ideal: applies ? 1 : 0,
      });
    }
  }

  return { shifts, coverage };
}





