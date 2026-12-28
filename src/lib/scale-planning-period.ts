import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';

/** Operational launch date, independent of historical reports and any existing records. */
export const SCALE_PLANNING_START = '2026-12-16';
export const SCALE_PLANNING_FIRST_MONTH = SCALE_PLANNING_START.slice(0, 7);
export const SCALE_PLANNING_FIRST_MONDAY = format(startOfWeek(parseISO(SCALE_PLANNING_START), {weekStartsOn:1}), 'yyyy-MM-dd');
export const SCALE_CUTOFF_DB_VERSION = 'scale-cutoff-2026-12-16-v1';
export const SCALE_CUTOFF_PUBLICATION_MESSAGE = 'A publicação de 16 a 20/12 exige a atualização da proteção de semana parcial no Supabase. A proposta pode ser salva; não serão criados turnos anteriores.';
export function isPlanningDate(date:string,start?:string):boolean { return !start || date>=start; }
export function isPartialLaunchWeek(dates:string[],start?:string):boolean {
 return Boolean(start && dates.some(date=>date<start) && dates.some(date=>date>=start));
}
export function planningDateForWeek(monday:string,start=SCALE_PLANNING_START):string {
 return monday<start ? start : monday;
}
export function assertPlanningWeek(monday:string,start=SCALE_PLANNING_START):void {
 if(format(addDays(parseISO(monday),6),'yyyy-MM-dd')<start)throw new Error('O planejamento começa em 16/12/2026. Escolha uma semana a partir dessa data.');
}
export function assignmentsBeforePlanningStart(rows: {date:string;starts_at:string}[],timezone:string,start=SCALE_PLANNING_START):boolean {
 return rows.some(row=>row.date<start || formatInTimeZone(row.starts_at,timezone,'yyyy-MM-dd')<start);
}
