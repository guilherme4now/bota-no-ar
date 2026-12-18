import { addDays, format, parseISO } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export type OverviewData = {
  employees: Array<{ id: string; active?: boolean }>;
  shifts: Array<{ employee_id?: string | null; starts_at: string; ends_at: string; status: string }>;
  requests: Array<{ status: string }>;
  conflicts: Array<{ severity: string }>;
};

/** Counts scheduled people, not actual attendance or absence. A published shift
 * crossing midnight belongs to both affected local dates. Drafts are excluded. */
export function scaleOverviewMetrics(data: OverviewData, timezone: string, now = new Date()) {
  const today = formatInTimeZone(now, timezone, 'yyyy-MM-dd');
  const tomorrow = format(addDays(parseISO(today), 1), 'yyyy-MM-dd');
  const start = +fromZonedTime(today + 'T00:00:00', timezone);
  const end = +fromZonedTime(tomorrow + 'T00:00:00', timezone);
  const active = new Set(data.employees.filter(e => e.active).map(e => e.id));
  const published = data.shifts.filter(s => s.status === 'published' && Number.isFinite(+new Date(s.starts_at)) && +new Date(s.ends_at) > +new Date(s.starts_at));
  const todayShifts = published.filter(s => +new Date(s.starts_at) < end && +new Date(s.ends_at) > start);
  const scheduled = new Set(todayShifts.map(s => s.employee_id).filter(id => id && active.has(id)));
  return {
    today, activeEmployees: active.size, scheduledToday: scheduled.size, todayShifts: todayShifts.length,
    upcomingShifts: published.filter(s => +new Date(s.ends_at) > +now).length,
    pendingRequests: data.requests.filter(r => r.status === 'pending').length,
    criticalAlerts: data.conflicts.filter(c => c.severity === 'error').length,
  };
}

export async function readOverviewList(response: Response): Promise<unknown[]> {
  if (!response.ok) throw new Error('Não foi possível atualizar os dados da equipe.');
  const body = await response.json();
  if (!Array.isArray(body.data)) throw new Error('Resposta de dados inválida.');
  return body.data;
}
