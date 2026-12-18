import type { SupabaseClient } from '@supabase/supabase-js';
import { formatInTimeZone } from 'date-fns-tz';
import { normalizeEmployeePhone } from '../../../legacy/lib/scaleCrm';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const REST_REMINDER_LIMIT = 3;
export function restRemindersEnabled(): boolean {
  return process.env['SCALE_REST_REMINDERS_ENABLED'] === 'true';
}
export function restConsentCommand(message: string): 'enable' | 'pause' | null {
  const text = message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/[.!]+$/, '');
  if (text === 'ATIVAR AVISOS DE FOLGA') return 'enable';
  if (['PAUSAR AVISOS DE FOLGA','PARAR AVISOS DE FOLGA','PARAR','STOP','PAUSAR'].includes(text)) return 'pause';
  return null;
}

export async function updateRestConsent(client: SupabaseClient, companyId: string, employeeId: string, instanceId: string, phone: string, action: 'enable' | 'pause'): Promise<string> {
  if (action === 'enable' && !restRemindersEnabled()) return 'Os lembretes automáticos de folga ainda não estão habilitados. Você pode consultar sua escala por aqui normalmente.';
  try {
    const normalized = normalizeEmployeePhone(phone);
    if (!normalized) return 'Não consegui validar seu telefone. Peça ao gestor para revisar seu cadastro.';
    const { data, error } = await client.rpc('set_scale_rest_reminder_consent', {
      p_company_id: companyId, p_employee_id: employeeId, p_instance_id: instanceId,
      p_phone: normalized, p_enabled: action === 'enable',
    });
    if (error || data !== true) return 'Não consegui salvar sua preferência agora. Consulte o gestor antes de considerar os avisos ativados ou pausados.';
    return action === 'enable'
      ? 'Pronto! Você autorizou os avisos automáticos de folga conforme sua escala publicada. Para pausar, envie PAUSAR AVISOS DE FOLGA.'
      : 'Pronto! Seus avisos automáticos de folga foram pausados. Você ainda pode consultar sua escala por aqui.';
  } catch {
    return 'Não consegui salvar sua preferência agora. Consulte o gestor.';
  }
}

type Claim = { id: string; claim_token: string };
type Permit = { status: 'authorized'; employee_id: string; company_id: string; unit_id: string; instance_id: string; instance_name: string; phone: string; local_date: string; timezone: string };
type Result = { claimed: number; accepted: number; ambiguous: number; skipped: number; errors: number };
function validClaim(value: unknown): value is Claim {
  const c = value as Claim | null;
  return !!c && typeof c.id === 'string' && UUID.test(c.id) && typeof c.claim_token === 'string' && UUID.test(c.claim_token);
}
export function validRestPermit(value: unknown, now: Date): value is Permit {
  const p = value as Permit | null;
  if (!p || p.status !== 'authorized' || ![p.employee_id,p.company_id,p.unit_id,p.instance_id].every(id=>typeof id==='string' && UUID.test(id))) return false;
  if (typeof p.instance_name !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(p.instance_name) || typeof p.phone !== 'string' || !/^55\d{10,11}$/.test(p.phone)) return false;
  try {
    // Extra local safeguard against late or stale claims. The database must also
    // enforce the user's permitted local window and all schedule/identity checks.
    return p.local_date === formatInTimeZone(now,p.timezone,'yyyy-MM-dd') &&
      Number(formatInTimeZone(now,p.timezone,'HH')) >= 8 && Number(formatInTimeZone(now,p.timezone,'HH')) < 10;
  } catch { return false; }
}
export function restReminderText(date: string): string {
  return 'Oi! Aqui é o assistente virtual da AtentAI. Sua escala publicada indica folga hoje (' + date.split('-').reverse().join('/') + '). Bom descanso! Se precisar conferir sua escala, envie “Trabalho amanhã?”. Para pausar estes avisos, envie PAUSAR AVISOS DE FOLGA.';
}

/**
 * Claims must be durable and single-use; authorization must atomically consume
 * a permit and revalidate consent, identity, published schedule and eligibility.
 * Never replay an ambiguous provider request (including a crash before finish).
 */
export async function runRestReminderBatch(client: SupabaseClient, send: (permit: Permit, text: string)=>Promise<unknown>, now: ()=>Date = ()=>new Date()): Promise<Result> {
  const result: Result = {claimed:0,accepted:0,ambiguous:0,skipped:0,errors:0};
  const claimed = await client.rpc('claim_scale_rest_reminders',{p_limit:REST_REMINDER_LIMIT});
  if (claimed.error || !Array.isArray(claimed.data) || claimed.data.length > REST_REMINDER_LIMIT || !claimed.data.every(validClaim)) throw new Error('Fila de avisos indisponível');
  const seen = new Set<string>();
  for (const claim of claimed.data) {
    if (seen.has(claim.id)) { result.errors++; continue; }
    seen.add(claim.id); result.claimed++;
    const permit = await client.rpc('authorize_scale_rest_reminder',{p_id:claim.id,p_claim_token:claim.claim_token});
    if (permit.error) { result.errors++; continue; }
    if (!validRestPermit(permit.data,now())) { result.skipped++; continue; }
    let providerId: string|null = null;
    try {
      const response = await send(permit.data,restReminderText(permit.data.local_date)) as {key?:{id?:unknown}}|null;
      if (typeof response?.key?.id==='string' && response.key.id.trim() && response.key.id.length<=255) providerId=response.key.id;
    } catch { /* Accepted provider request may have timed out. Never retry. */ }
    const status=providerId?'accepted':'ambiguous';
    result[status]++;
    try {
      const saved=await client.rpc('finish_scale_rest_reminder',{p_id:claim.id,p_claim_token:claim.claim_token,p_status:status,p_provider_message_id:providerId});
      if(saved.error||saved.data!==true) result.errors++;
    } catch { result.errors++; }
  }
  return result;
}
