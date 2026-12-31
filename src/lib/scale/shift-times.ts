import { formatInTimeZone } from 'date-fns-tz';
import type { PlanAssignment } from '../scale-planning';

/** The planner stores interval duration, not clock timestamps. Display the same
 * centered interval used by the accounting engine, never imply actual punches. */
export function plannedShiftTimes(row: Pick<PlanAssignment, 'starts_at' | 'ends_at' | 'break_minutes'>, timezone: string) {
  const start = Date.parse(row.starts_at), end = Date.parse(row.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const fmt = (ms: number) => {
    const day = formatInTimeZone(start, timezone, 'yyyy-MM-dd');
    const next = formatInTimeZone(ms, timezone, 'yyyy-MM-dd');
    return formatInTimeZone(ms, timezone, 'HH:mm') + (next !== day ? ' (+1d)' : '');
  };
  const pause = row.break_minutes;
  const validPause = Number.isFinite(pause) && pause > 0 && pause * 60000 < end - start;
  const breakStart = start + (end - start - pause * 60000) / 2;
  return { entry: fmt(start), exit: fmt(end), mealOut: validPause ? fmt(breakStart) : '—', mealReturn: validPause ? fmt(breakStart + pause * 60000) : '—', estimated: validPause };
}
