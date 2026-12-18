import type { SupabaseClient } from '@supabase/supabase-js';
import { format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { requestedSwapDate, scaleLocalPeriod } from './scale-notifications';

export function isEmployeeDailyScaleQuestion(text: string): boolean {
  const q = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  // A narrow read-only command: requests for change must go through the approval flow.
  return /^(?:(?:oi|ola|bom dia|boa tarde|boa noite)[,! ]+)?(?:trabalho|eu trabalho|vou trabalhar|estou de folga|to de folga|tenho folga|folgo|tenho turno|qual (?:e )?(?:o )?meu (?:turno|horario))\b[^!?]*\?\s*$/.test(q)
    && !/\b(trocar|mudar|alterar|pedir|substituir|faltar|cancelar|colega|funcionario|ou|e amanha|e hoje)\b/.test(q);
}

type DailyShift = { starts_at: string; ends_at: string; break_minutes?: number | null };
export function formatEmployeeDailyScale(date: string, timezone: string, shifts: DailyShift[], vacation: boolean, verifiedRest: boolean): string {
  const label = date.split('-').reverse().join('/');
  if (shifts.length) {
    const lines = shifts.map(shift => {
      const start = formatInTimeZone(shift.starts_at, timezone, 'dd/MM HH:mm');
      const end = formatInTimeZone(shift.ends_at, timezone, 'dd/MM HH:mm');
      return start + ' até ' + end + (shift.break_minutes ? ' (intervalo: ' + shift.break_minutes + ' min)' : '');
    });
    return 'Confira seus turnos publicados que passam pelo dia ' + label + ':\n' + lines.join('\n') +
      (vacation ? '\nEncontrei também férias aprovadas nesse dia. Confirme essa divergência com o gestor.' : '');
  }
  if (vacation) return 'Em ' + label + ', você tem férias aprovadas. Bom descanso!';
  if (verifiedRest) return 'Em ' + label + ', sua escala semanal publicada indica folga. Bom descanso! Se houver alguma mudança, confirme com o gestor.';
  return 'Não encontrei turno publicado para você em ' + label + ', mas não consegui confirmar uma folga. Confira com o gestor antes de mudar sua rotina.';
}

export async function replyToEmployeeDailyScaleQuestion(client: SupabaseClient, companyId: string, employeeId: string, message: string): Promise<string> {
  const unavailable = 'Não consegui conferir sua escala agora. Peça ao gestor para confirmar seu horário.';
  try {
    const emp = await client.from('scale_employees').select('unit_id').eq('company_id', companyId).eq('id', employeeId).eq('active', true).maybeSingle();
    if (emp.error || !emp.data?.unit_id) return unavailable;
    const unitId = emp.data.unit_id;
    const unit = await client.from('company_units').select('timezone').eq('company_id', companyId).eq('id', unitId).maybeSingle();
    const timezone = unit.data?.timezone;
    if (unit.error || !timezone) return unavailable;
    const today = formatInTimeZone(new Date(), timezone, 'yyyy-MM-dd');
    const date = requestedSwapDate(message, today);
    if (!date) return 'Qual dia você quer conferir? Envie “Trabalho hoje?”, “Estou de folga amanhã?” ou informe a data (DD/MM/AAAA).';
    const bounds = scaleLocalPeriod(date, date, timezone);
    if (!bounds) return unavailable;
    const monday = format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const [shiftResult, vacationResult, planResult] = await Promise.all([
      client.from('scale_shifts').select('starts_at,ends_at,break_minutes').eq('company_id', companyId).eq('unit_id', unitId).eq('employee_id', employeeId).eq('status', 'published').lt('starts_at', bounds.to).gt('ends_at', bounds.from).order('starts_at').limit(21),
      client.from('scale_vacations').select('id').eq('company_id', companyId).eq('unit_id', unitId).eq('employee_id', employeeId).eq('status', 'approved').lte('start_date', date).gte('end_date', date).limit(1),
      client.from('scale_weekly_plans').select('assignments,summary').eq('company_id', companyId).eq('unit_id', unitId).eq('period_start', monday).eq('status', 'published').is('deleted_at', null).limit(2),
    ]);
    if (shiftResult.error || !Array.isArray(shiftResult.data) || shiftResult.data.length >= 21) return unavailable;
    // A missing shift alone is not evidence of a day off. Require a unique
    // published weekly snapshot containing the employee and no assignment that day.
    const plans = planResult.error ? [] : planResult.data ?? [];
    const plan = plans.length === 1 ? plans[0] : null;
    const ids = plan?.summary?.context?.answers?.employee_ids;
    const assignments = plan?.assignments;
    const verifiedRest = !vacationResult.error && Array.isArray(ids) && ids.includes(employeeId) &&
      Array.isArray(assignments) && assignments.every((a: { employee_id?: string; date?: string }) => a && typeof a.employee_id === 'string' && typeof a.date === 'string' && !(a.employee_id === employeeId && a.date === date));
    return formatEmployeeDailyScale(date, timezone, shiftResult.data, !vacationResult.error && Boolean(vacationResult.data?.length), verifiedRest);
  } catch {
    return unavailable;
  }
}
