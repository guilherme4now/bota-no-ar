import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { isArchivedCrmRecord, normalizeEmployeePhone } from '../../../legacy/lib/scaleCrm';
import { setupAnswersSchema } from '../../../lib/scale-setup';
import type { PlanAssignment, PlanningContext } from '../../../lib/scale-planning';
import {
  findEligibleSubstitutes,
  findSmartDayOffSwaps,
  formatSmartSwapSummary,
} from '../../../lib/scale-substitutes';
import { encodeName, evolutionFetch, getEvolutionConfig } from '../evolution-api/common';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CONFIRMATION_RE = /^(?:confirmo|confirmado|confirmada|recebi|recebido|ciente)(?:\s+\d{2}\/\d{2}\/\d{4}\s+a\s+\d{2}\/\d{2}\/\d{4}\s+[a-f0-9]{12})?[!.?\s]*$/i;

export function isEmployeeScaleConfirmationMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 60) return false;
  return CONFIRMATION_RE.test(trimmed);
}

export function scaleLocalPeriod(start: string, end: string, timezone: string) {
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(parseISO(d).getTime()) && format(parseISO(d), 'yyyy-MM-dd') === d;
  if (!valid(start) || !valid(end) || end < start || end > format(addDays(parseISO(start), 30), 'yyyy-MM-dd')) return null;
  return { from: fromZonedTime(start + 'T00:00:00', timezone).toISOString(), to: fromZonedTime(format(addDays(parseISO(end), 1), 'yyyy-MM-dd') + 'T00:00:00', timezone).toISOString() };
}
type ConfirmationShift = { id: string; starts_at: string; ends_at: string; break_minutes?: number | null };
export async function scaleConfirmationCommand(companyId: string, unitId: string, employeeId: string, start: string, end: string, shifts: ConfirmationShift[]): Promise<string> {
  const canonical = shifts.map(s => [s.id, s.starts_at, s.ends_at, s.break_minutes ?? 0]).sort((a,b) => String(a[0]).localeCompare(String(b[0])));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([companyId, unitId, employeeId, start, end, canonical])));
  const code = Array.from(new Uint8Array(hash).slice(0, 6), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const br = (date: string) => date.split('-').reverse().join('/');
  return `CONFIRMO ${br(start)} A ${br(end)} ${code}`;
}
export function isEmployeePersonalSwapRequest(text: string): boolean {
  const q = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (/\b(hipotetico|exemplo|como funciona|como faco|cancelar|desistir|se|talvez)\b/.test(q)) return false;
  // Explicit first-person inability to attend is a request for review, never a confirmed absence.
  if (/^(?:oi[,! ]+|ola[,! ]+)?nao (?:vou conseguir|consigo|poderei) (?:ir (?:ao trabalho|trabalhar)|trabalhar|comparecer ao trabalho)(?:\s|[.!?]|$)/.test(q) && !q.includes('?')) return true;
  if (/\b(nao quero|nao preciso|nao vou|nao posso)\b/.test(q)) return false;
  return /\b(?:preciso|quero|gostaria de|posso|vou precisar|solicito)\s+(?:de\s+)?(?:trocar|folgar|faltar|pedir (?:uma )?folga|mudar (?:meu )?turno)\b/.test(q);
}

export function isDayOffSwapIntent(text: string): boolean {
  return /(?:troc\w*\s+(?:(?:de|a|o|minha|meu|suas?|seus?)\s+)*folga|substitu\w*\s+(?:(?:a|o|minha|meu|suas?|seus?)\s+)*folga|substitu\w*|cobrir|cobertura|faltar|falta|atestado|troc\w*\s+(?:(?:de|a|o|minha|meu)\s+)*(?:turno|dia)|quem\s+pode\s+cobrir|quem\s+cobre)/i.test(text);
}


/** Resolve one explicit day only. Relative dates use the unit's calendar, never the server's UTC date. */
export function requestedSwapDate(text: string, localToday: string): string | null {
  const q = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const matches = [...q.matchAll(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{4})?)\b/g)];
  const dates = new Set<string>();
  for (const m of matches) {
    const raw=m[1]!;
    const parts=raw.split('/');
    let iso=raw;
    if(parts.length>=2) iso=(parts[2]||localToday.slice(0,4))+'-'+parts[1]!.padStart(2,'0')+'-'+parts[0]!.padStart(2,'0');
    const parsed=parseISO(iso);
    if(Number.isNaN(parsed.getTime())||format(parsed,'yyyy-MM-dd')!==iso) return null;
    dates.add(iso);
  }
  if(/\bhoje\b/.test(q)) dates.add(localToday);
  if(/\bamanha\b/.test(q)) dates.add(format(addDays(parseISO(localToday),1),'yyyy-MM-dd'));
  const weekdayPatterns=[/\bdomingo\b/,/\bsegunda(?:-feira)?\b/,/\bterca(?:-feira)?\b/,/\bquarta(?:-feira)?\b/,/\bquinta(?:-feira)?\b/,/\bsexta(?:-feira)?\b/,/\bsabado\b/];
  weekdayPatterns.forEach((re,day)=>{if(re.test(q)){const base=parseISO(localToday);const delta=(day-base.getDay()+7)%7;dates.add(format(addDays(base,delta),'yyyy-MM-dd'));}});
  return dates.size===1 ? [...dates][0]! : null;
}

export function formatEmployeeScaleWhatsAppMessage(params: {
  employeeName: string;
  unitName: string;
  timezone: string;
  confirmationCommand?: string;
  reminder?: boolean;
  shifts: Array<{ starts_at: string; ends_at: string; break_minutes?: number | null }>;
}): string {
  const lines = [
    `Oi, ${params.employeeName}! Tudo bem?`,
    'Aqui é o assistente virtual da AtentAI, que ajuda a equipe da ' + params.unitName + '.',
    params.reminder ? 'Passando para lembrar da confirmação dos seus turnos publicados:' : 'Sua escala publicada já está disponível: ',
    '',
  ];
  for (const s of params.shifts) {
    const dayLabel = formatInTimeZone(parseISO(s.starts_at), params.timezone, 'dd/MM');
    const startTime = formatInTimeZone(parseISO(s.starts_at), params.timezone, 'HH:mm');
    const endTime = formatInTimeZone(parseISO(s.ends_at), params.timezone, 'HH:mm');
    const pause = s.break_minutes ? ` · intervalo ${s.break_minutes}min` : '';
    const endDay = formatInTimeZone(parseISO(s.ends_at), params.timezone, 'dd/MM');
    lines.push(`- ${dayLabel}: ${startTime} às ${endTime}${endDay !== dayLabel ? ' (' + endDay + ')' : ''}${pause}`);
  }
  lines.push('');
  lines.push(params.confirmationCommand ? 'Para confirmar esta escala, copie e responda: ' + params.confirmationCommand : 'Peça ao gestor para reenviar a escala com código de confirmação.');
  lines.push('Quer conferir um dia? Envie “Trabalho amanhã?” ou “Estou de folga hoje?”.');
  lines.push('Se não puder trabalhar, envie “Não vou conseguir trabalhar amanhã”. Vou ajudar com o pedido para o gestor revisar.');
  return lines.join('\n');
}

// Fail closed when the company-wide directory cannot establish a unique active owner.
function uniqueEmployeePhone(phone: string, employeeId: string, directory: Array<{id:string;phone:string|null;active?:boolean}>): boolean {
  const comparable = phone.slice(0,4) + phone.slice(-8);
  const matches = directory.filter(row => {
    if(row.active===false)return false;
    try { const n = row.phone ? normalizeEmployeePhone(row.phone) : null; return n && n.slice(0,4) + n.slice(-8) === comparable; } catch { return false; }
  });
  return matches.length===1 && matches[0]?.id===employeeId;
}

export async function handleNotifyPublishedScale(
  req: Request,
  client: SupabaseClient,
  adminClient: SupabaseClient,
  userId: string,
  sendTextFn?: (instanceName: string, phone: string, text: string) => Promise<unknown>,
): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
    const body = (await req.json()) as Record<string, unknown>;
    const companyId = typeof body['company_id'] === 'string' ? body['company_id'] : '';
    const unitId = typeof body['unit_id'] === 'string' ? body['unit_id'] : '';
    const periodStart = typeof body['period_start'] === 'string' ? body['period_start'].slice(0, 10) : '';
    const periodEnd =
      typeof body['period_end'] === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body['period_end'])
        ? body['period_end'].slice(0, 10)
        : periodStart
          ? format(addDays(parseISO(periodStart), 6), 'yyyy-MM-dd')
          : '';

    if (!UUID_RE.test(companyId) || !UUID_RE.test(unitId)) {
      return json({ error: 'Empresa ou unidade inválida.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
      return json({ error: 'Informe a data inicial da escala publicada.' }, 400);
    }
    if (body['confirmed'] !== true) {
      return json({ error: 'Confirme o envio antes de notificar a equipe no WhatsApp.' }, 400);
    }

    const { data: allowed } = await client.rpc('has_company_access', {
      p_company_id: companyId,
      p_unit_id: unitId,
      p_manager_only: true,
    });
    if (!allowed) {
      return json({ error: 'Apenas gestores autorizados podem notificar a equipe.' }, 403);
    }

    const unitRes = await client.from('company_units').select('name,timezone').eq('id', unitId).eq('company_id', companyId).maybeSingle();
    if (unitRes.error || !unitRes.data) return json({ error: 'Unidade não encontrada.' }, 404);
    const timezone = unitRes.data.timezone || 'America/Sao_Paulo';
    const bounds = scaleLocalPeriod(periodStart, periodEnd, timezone);
    if (!bounds) return json({ error: 'Informe um período válido de até 31 dias.' }, 400);
    const pendingOnly = body['pending_only'] === true;
    const [instanceRes, shiftsRes, employeesRes, phoneDirectory] = await Promise.all([
      adminClient
        .from('whatsapp_instances')
        .select('id,instance_name,connection_status')
        .eq('company_id', companyId)
        .eq('module_key', 'scale')
        .eq('connection_status', 'open')
        .limit(1)
        .maybeSingle(),
      client
        .from('scale_shifts')
        .select('id,employee_id,starts_at,ends_at,break_minutes,status',{count:'exact'})
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .eq('status', 'published')
        .gte('starts_at', bounds.from)
        .lt('starts_at', bounds.to)
        .order('starts_at'),
      client
        .from('scale_employees')
        .select('id,display_name,phone,active,scale_crm_records(notes,deleted_at)',{count:'exact'})
        .eq('company_id', companyId)
        .eq('unit_id', unitId),
      adminClient.from('scale_employees').select('id,phone,active').eq('company_id', companyId).eq('active', true).limit(1000),
    ]);

    if (!unitRes.data) return json({ error: 'Unidade não encontrada.' }, 404);
    if (!instanceRes.data) {
      return json(
        { error: 'Conecte o WhatsApp do módulo Escala antes de disparar notificações para a equipe.' },
        409,
      );
    }

    if (phoneDirectory.error || !Array.isArray(phoneDirectory.data) || phoneDirectory.data.length >= 1000) return json({ error: 'Não foi possível verificar telefones únicos da equipe. Nenhuma mensagem foi enviada.' }, 503);
    if (shiftsRes.error || employeesRes.error) return json({ error: 'Não foi possível consultar a escala ou equipe.' }, 503);
    const publishedShifts = shiftsRes.data || [];
    if ((shiftsRes.count!=null&&shiftsRes.count!==publishedShifts.length)||publishedShifts.length>=1000||(employeesRes.count!=null&&employeesRes.count!==(employeesRes.data||[]).length)||(employeesRes.data||[]).length>=1000) {
      return json({error:'A consulta retornou uma escala ou equipe incompleta. Divida o período e tente novamente. Nenhuma mensagem foi enviada.'},503);
    }
    if (publishedShifts.length === 0) {
      return json(
        { error: 'Nenhum turno publicado encontrado neste período. Publique a escala antes de notificar.' },
        400,
      );
    }

    const shiftsByEmp = new Map<string, typeof publishedShifts>();
    for (const s of publishedShifts) {
      if (!s.employee_id) continue;
      const list = shiftsByEmp.get(s.employee_id) || [];
      list.push(s);
      shiftsByEmp.set(s.employee_id, list);
    }

    const confirmedShifts = new Set<string>();
    if (pendingOnly) {
      const existing = await client.from('scale_shift_confirmations').select('shift_id,employee_id,response',{count:'exact'}).eq('company_id', companyId).eq('unit_id', unitId).eq('response', 'confirmed').in('shift_id', publishedShifts.map(s => s.id));
      if (existing.error || !Array.isArray(existing.data) || existing.data.length>=1000 || (existing.count!=null&&existing.count!==existing.data.length)) return json({ error: 'Não consegui conferir confirmações. Nenhum lembrete enviado.' }, 503);
      for (const row of existing.data) confirmedShifts.add(row.employee_id + ':' + row.shift_id);
    }
    const sender =
      sendTextFn ||
      (async (instanceName: string, phone: string, text: string) => {
        const config = await getEvolutionConfig();
        return evolutionFetch(config, 'POST', `/message/sendText/${encodeName(instanceName)}`, {
          number: phone,
          text,
        });
      });

    const unitName = unitRes.data.name || 'Unidade';
    const instanceName = instanceRes.data.instance_name;

    let sentCount = 0;
    const skippedNoPhone: string[] = [];
    const failed: string[] = [];
    const ambiguousPhone: string[] = [];
    let alreadyConfirmed = 0;

    for (const emp of employeesRes.data || []) {
      const empShifts = shiftsByEmp.get(emp.id);
      if (!empShifts || empShifts.length === 0) continue;
      const crm = Array.isArray(emp.scale_crm_records) ? emp.scale_crm_records[0] : emp.scale_crm_records;
      if (!emp.active || isArchivedCrmRecord(crm)) continue;
      if (pendingOnly && empShifts.every(shift => confirmedShifts.has(emp.id + ':' + shift.id))) { alreadyConfirmed++; continue; }

      let normalizedPhone: string | null = null;
      try {
        normalizedPhone = emp.phone ? normalizeEmployeePhone(emp.phone) : null;
      } catch {
        normalizedPhone = null;
      }
      if (!normalizedPhone) {
        skippedNoPhone.push(emp.display_name);
        continue;
      }

      if (!uniqueEmployeePhone(normalizedPhone,emp.id,phoneDirectory.data)) { ambiguousPhone.push(emp.display_name); continue; }
      const text = formatEmployeeScaleWhatsAppMessage({
        reminder: pendingOnly,
        employeeName: emp.display_name,
        unitName,
        timezone,
        shifts: empShifts,
        confirmationCommand: await scaleConfirmationCommand(companyId, unitId, emp.id, periodStart, periodEnd, empShifts),
      });

      try {
        await sender(instanceName, normalizedPhone, text);
        sentCount++;
      } catch {
        failed.push(emp.display_name);
      }
    }

    return json({
      data: {
        sent_count: sentCount,
        skipped_no_phone: skippedNoPhone,
        failed,
        skipped_ambiguous_phone: ambiguousPhone,
        skipped_confirmed: alreadyConfirmed,
        message:
          (sentCount > 0
            ? `${pendingOnly ? 'Lembrete' : 'Escala'} aceito para envio pelo WhatsApp para ${sentCount} colaborador(es). A entrega ainda depende do provedor e da confirmação do colaborador.`
            : 'Nenhuma mensagem enviada.') +
          (pendingOnly && alreadyConfirmed ? ` ${alreadyConfirmed} colaborador(es) já confirmaram todos os turnos.` : '') +
          (skippedNoPhone.length ? ` Sem WhatsApp válido no CRM: ${skippedNoPhone.join(', ')}.` : '') +
          (failed.length ? ` Envio não confirmado (confira antes de reenviar): ${failed.join(', ')}.` : '') +
          (ambiguousPhone.length ? ` Telefones duplicados ou não validados: ${ambiguousPhone.join(', ')}.` : ''),
      },
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Não foi possível notificar a equipe.' }, 400);
  }
}

export async function tryConfirmEmployeeShiftsViaWhatsApp(
  adminClient: SupabaseClient,
  companyId: string,
  employeeId: string,
  text: string,
): Promise<{ handled: boolean; reply?: string; confirmedCount?: number }> {
  if (!isEmployeeScaleConfirmationMessage(text)) {
    return { handled: false };
  }

  const match = text.trim().match(/^confirmo\s+(\d{2}\/\d{2}\/\d{4})\s+a\s+(\d{2}\/\d{2}\/\d{4})\s+([a-f0-9]{12})[!.?\s]*$/i);
  if (!match) return { handled: true, reply: 'Copie a linha CONFIRMO com datas e código da última escala enviada. Se não tiver essa mensagem, peça ao gestor para reenviar. Nenhum turno foi confirmado.' };
  const iso = (d: string) => d.split('/').reverse().join('-');
  const start = iso(match[1]!), end = iso(match[2]!);
  const { data: employee, error: empError } = await adminClient.from('scale_employees').select('unit_id').eq('company_id', companyId).eq('id', employeeId).eq('active', true).maybeSingle();
  if (empError || !employee?.unit_id) return { handled: true, reply: 'Não consegui identificar seu cadastro. Nenhum turno foi confirmado.' };
  const { data: unit, error: unitError } = await adminClient.from('company_units').select('timezone').eq('company_id', companyId).eq('id', employee.unit_id).maybeSingle();
  if (unitError || !unit?.timezone) return { handled: true, reply: 'Não consegui identificar o fuso da unidade. Nenhum turno foi confirmado.' };
  const bounds = scaleLocalPeriod(start, end, unit.timezone);
  if (!bounds) return { handled: true, reply: 'Período inválido. Peça ao gestor para reenviar a escala.' };
  const nowIso = new Date().toISOString();
  const { data: shifts, error } = await adminClient.from('scale_shifts').select('id,unit_id,starts_at,ends_at,break_minutes')
    .eq('company_id', companyId).eq('unit_id', employee.unit_id).eq('employee_id', employeeId).eq('status', 'published')
    .gte('starts_at', bounds.from).lt('starts_at', bounds.to).order('starts_at').limit(501);
  if (error || !shifts?.length || shifts.length > 500) return { handled: true, reply: 'Não consegui conferir os turnos deste período. Nenhum turno foi confirmado.' };
  const expected = await scaleConfirmationCommand(companyId, employee.unit_id, employeeId, start, end, shifts);
  if (expected.split(' ').at(-1) !== match[3]!.toUpperCase()) return { handled: true, reply: 'A escala mudou ou o código não corresponde. Peça ao gestor para reenviar a versão atual. Nenhum turno foi confirmado.' };

  const rows = shifts.map((s) => ({
    shift_id: s.id,
    employee_id: employeeId,
    company_id: companyId,
    unit_id: s.unit_id,
    response: 'confirmed',
    message: text.trim().slice(0, 500),
    responded_at: nowIso,
  }));

  const { error: upsertError } = await adminClient
    .from('scale_shift_confirmations')
    .upsert(rows, { onConflict: 'shift_id,employee_id' });

  if (upsertError) return { handled: true, reply: 'Não consegui registrar. Tente novamente com o mesmo código.' };

  return {
    handled: true,
    confirmedCount: rows.length,
    reply: `Recebido! Registramos sua confirmação em ${rows.length} turno(s) publicado(s) e o gestor já vê no painel. Se precisar pedir alguma troca de folga depois, é só avisar por aqui.`,
  };
}

/**
 * Calcula sugestões reais de substituição e troca de folga (0h extras, 100% CLT)
 * a partir dos turnos publicados próximos para enriquecer as respostas da IA (Web e WhatsApp).
 */
export async function buildSmartSwapAdviceForAgent(
  adminClient: SupabaseClient,
  companyId: string,
  unitId: string | null,
  focusEmployeeId: string | null,
  userText: string,
  reviewTarget?: { shiftId: string; date: string },
): Promise<string> {
  if (!reviewTarget && !isDayOffSwapIntent(userText)) return '';
  try {
    let setupQuery = adminClient
      .from('scale_setup_configs')
      .select('unit_id,answers,version,status')
      .eq('company_id', companyId)
      .is('deleted_at', null);
    if (unitId) setupQuery = setupQuery.eq('unit_id', unitId);
    const { data: setup,error: setupError } = await setupQuery.limit(2).maybeSingle();
    if(setupError || !setup?.answers || !setup.unit_id || setup.status !== 'completed') return '\nNão há unidade única identificada. Peça para o gestor escolher a unidade e revisar a configuração no painel antes de calcular uma troca.';

    const resolvedUnitId = setup.unit_id as string;
    const answers = setupAnswersSchema.parse(setup.answers);
    if (!answers.shifts.length) return '\nConfigure os turnos antes de analisar substituições.';

    const {data: unitData,error: unitError}=await adminClient.from('company_units').select('timezone').eq('id',resolvedUnitId).eq('company_id',companyId).maybeSingle();
    if(unitError||!unitData?.timezone) return '\nNão foi possível confirmar o fuso da unidade. Solicite revisão no painel.';
    const todayIso = formatInTimeZone(new Date(), unitData.timezone, 'yyyy-MM-dd');
    const requestedDate = reviewTarget?.date || requestedSwapDate(userText, todayIso);
    if (!requestedDate) return '\nAntes de calcular a troca, peça a data exata do turno a substituir (DD/MM/AAAA). Não invente uma data.';
    const fromIso = format(addDays(parseISO(requestedDate), -13), 'yyyy-MM-dd');
    const endIso = format(addDays(parseISO(requestedDate), 13), 'yyyy-MM-dd');

    const [empRes, shiftRes, vacRes] = await Promise.all([
      adminClient
        .from('scale_employees')
        .select('id,display_name,active,scale_crm_records(notes,deleted_at)')
        .eq('company_id', companyId)
        .eq('unit_id', resolvedUnitId),
      adminClient
        .from('scale_shifts')
        .select('id,employee_id,starts_at,ends_at,break_minutes,status')
        .eq('company_id', companyId)
        .eq('unit_id', resolvedUnitId)
        .neq('status', 'cancelled')
        .gt('ends_at', fromZonedTime(fromIso+'T00:00:00',unitData.timezone).toISOString())
        .lt('starts_at', fromZonedTime(format(addDays(parseISO(endIso),1),'yyyy-MM-dd')+'T00:00:00',unitData.timezone).toISOString())
        .order('starts_at')
        .limit(1000),
      adminClient
        .from('scale_vacations')
        .select('*')
        .eq('company_id', companyId)
        .eq('unit_id', resolvedUnitId)
        .eq('status', 'approved'),
    ]);

    if (empRes.error || shiftRes.error || vacRes.error || [empRes.data,shiftRes.data,vacRes.data].some(rows=>(rows?.length??0)>=1000)) return '\nNão foi possível verificar a escala inteira. Não proponha uma substituição até consultar o painel.';
    if ((shiftRes.data || []).some((s:any)=>s.status!=='published')) return '\nHá turnos ainda não publicados no período. Revise esses registros antes de recomendar uma troca.';
    const timezone = unitData.timezone;
    const employees = (empRes.data || []).map((e: any) => {
      const crm = Array.isArray(e.scale_crm_records) ? e.scale_crm_records[0] : e.scale_crm_records;
      return { id: e.id, display_name: e.display_name, active: Boolean(e.active) && !isArchivedCrmRecord(crm) };
    });


    const assignments: PlanAssignment[] = (shiftRes.data || [])
      .filter((r: any) => Boolean(r.employee_id))
      .map((r: any) => {
        const startHHMM = formatInTimeZone(parseISO(r.starts_at), timezone, 'HH:mm');
        const endHHMM = formatInTimeZone(parseISO(r.ends_at), timezone, 'HH:mm');
        const date = formatInTimeZone(parseISO(r.starts_at), timezone, 'yyyy-MM-dd');
        const linked = answers.employee_shifts[r.employee_id] || [];
        const matches=answers.shifts.filter(s=>linked.includes(s.id)&&s.start===startHHMM&&s.end===endHHMM&&s.pause===(r.break_minutes??60));
        const shiftId = matches.length===1 ? matches[0]!.id : '';
        return {
          employee_id: r.employee_id,
          shift_id: shiftId,
          date,
          starts_at: r.starts_at,
          ends_at: r.ends_at,
          break_minutes: r.break_minutes ?? 60,
        };
      })
      .filter((a) => Boolean(a.shift_id));

    if (assignments.length !== (shiftRes.data || []).filter((r:any)=>Boolean(r.employee_id)).length) return '\nHá turnos publicados que não correspondem unicamente aos turnos cadastrados. Revise a configuração antes de indicar substitutos.';
    if (assignments.length === 0) return '\nNão há turno publicado no período informado; não indique uma substituição sem escala publicada.';

    // Identify target employee from focusEmployeeId or name mentioned in userText
    const lowerText = userText.toLocaleLowerCase('pt-BR');
    const full = employees.filter(e=>lowerText.includes(e.display_name.toLocaleLowerCase('pt-BR')));
    const named = focusEmployeeId ? employees.filter(e=>e.id===focusEmployeeId) : full.length===1 ? full : employees.filter(e=>{
      const first=e.display_name.split(' ')[0]?.toLocaleLowerCase('pt-BR');
      if(!first) return false;
      return lowerText.split(/[^\p{L}\p{N}]+/u).includes(first);
    });
    if(named.length!==1) return '\nPeça o nome completo do funcionário (sem escolher arbitrariamente entre pessoas).';
    const exact = reviewTarget ? (shiftRes.data || []).find((row:any)=>row.id===reviewTarget.shiftId && row.employee_id===named[0]!.id) : null;
    const targets=assignments.filter(a=>a.employee_id===named[0]!.id&&a.date===requestedDate&&(!reviewTarget||(exact&&Date.parse(a.starts_at)===Date.parse(exact.starts_at)&&Date.parse(a.ends_at)===Date.parse(exact.ends_at))));
    if(targets.length!==1) return '\nNão foi encontrado um único turno publicado para esse funcionário na data pedida. Solicite a data ou turno correto.';
    const targetAssignment=targets[0]!;
    const [available,absences,ruleResult]=await Promise.all([
      adminClient.from('scale_employee_availability').select('employee_id,day_of_week,start_time,end_time,is_available').eq('company_id',companyId).eq('unit_id',resolvedUnitId),
      adminClient.from('scale_shift_requests').select('requester_employee_id,requested_starts_at,requested_ends_at,request_type').eq('company_id',companyId).eq('unit_id',resolvedUnitId).eq('status','approved').in('request_type',['time_off','unavailability']),
      adminClient.from('scale_rules').select('*').eq('company_id',companyId).eq('unit_id',resolvedUnitId).eq('is_current',true).maybeSingle()
    ]);
    if(available.error||absences.error||ruleResult.error||!ruleResult.data||[available.data,absences.data].some(rows=>(rows?.length??0)>=1000)) return '\nNão foi possível verificar ausências, disponibilidade ou regras. Não recomende cobertura até revisar o painel.';
    const rule=ruleResult.data;
    // The candidate engine proposes changes within one week; nearby shifts are only used for rest checks.
    const weekStart=startOfWeek(parseISO(requestedDate),{weekStartsOn:1});
    if(!rule.effective_from || rule.effective_from>format(weekStart,'yyyy-MM-dd') || (rule.effective_to && rule.effective_to<format(addDays(weekStart,6),'yyyy-MM-dd'))) return '\nA vigência das regras não cobre toda a semana analisada. Revise a jornada no painel.';
    const context: PlanningContext = {
      answers,
      employees,
      availability: available.data||[],
      absences: absences.data||[],
      vacations: vacRes.data || [],
      existing: [],
      timezone,
      setup_version: setup.version || 1,
      rules: {
        daily: Math.min(answers.daily_minutes,rule?.daily_max_minutes??answers.daily_minutes),
        weekly: Math.min(answers.weekly_minutes,rule?.weekly_max_minutes??answers.weekly_minutes),
        rest: rule?.min_rest_minutes??660,
        pause: rule?.min_intrajourney_break_minutes??60,
        weeklyRest: rule?.weekly_rest_minutes??1440,
        restDay: rule?.rest_day??'flexible',
      },
    };

    const proposals = findSmartDayOffSwaps(targetAssignment, assignments, context, true);
    const blocked = findEligibleSubstitutes(targetAssignment, assignments, context, true);
    const targetName = employees.find((e) => e.id === targetAssignment.employee_id)?.display_name || 'Colaborador';
    const summary = formatSmartSwapSummary(proposals, blocked);

    if (reviewTarget) return `Turno analisado: ${targetName} em ${targetAssignment.date}.\n${summary}`;
    return (
      `\nSIMULAÇÃO REAL DE SUBSTITUIÇÃO / TROCA DE FOLGA (use estes dados exatos para responder com inteligência; toda alteração depende de aprovação do gestor):\n` +
      `Turno analisado: ${targetName} em ${targetAssignment.date}.\n` +
      `${summary}\n`
    );
  } catch {
    return '\nNão foi possível validar a substituição. Não sugira nomes ou alteração até revisar a escala no painel.';
  }
}

/** Manager-only read-only review; the RPC still owns the mutation and all final checks. */
export async function handleReviewPublishedSwap(req: Request, client: SupabaseClient, adminClient: SupabaseClient): Promise<Response> {
  const json=(body:unknown,status=200)=>Response.json(body,{status});
  if(req.method!=='GET')return json({error:'Método não permitido.'},405);
  try {
    const params=new URL(req.url).searchParams;
    const companyId=params.get('company_id')||'',unitId=params.get('unit_id')||'',requestId=params.get('request_id')||'';
    if(![companyId,unitId,requestId].every(id=>UUID_RE.test(id)))return json({error:'Dados do pedido inválidos.'},400);
    const {data:allowed,error:accessError}=await client.rpc('has_company_access',{p_company_id:companyId,p_unit_id:unitId,p_manager_only:true});
    if(accessError||!allowed)return json({error:'Apenas gestores autorizados desta unidade.'},403);
    const {data:request,error:reqError}=await adminClient.from('scale_shift_requests').select('id,target_shift_id,requester_employee_id,status,request_type').eq('id',requestId).eq('company_id',companyId).eq('unit_id',unitId).maybeSingle();
    if(reqError||!request||request.status!=='pending'||request.request_type!=='swap'||!request.target_shift_id)return json({error:'Pedido de troca pendente com turno vinculado não encontrado.'},409);
    const [shiftRes,unitRes]=await Promise.all([
      adminClient.from('scale_shifts').select('id,employee_id,starts_at,ends_at,status').eq('id',request.target_shift_id).eq('company_id',companyId).eq('unit_id',unitId).maybeSingle(),
      adminClient.from('company_units').select('timezone').eq('id',unitId).eq('company_id',companyId).maybeSingle(),
    ]);
    if(shiftRes.error||unitRes.error||!unitRes.data?.timezone||shiftRes.data?.status!=='published'||shiftRes.data.employee_id!==request.requester_employee_id)return json({error:'O turno publicado ou a unidade mudou. Atualize o pedido.'},409);
    const day=formatInTimeZone(parseISO(shiftRes.data.starts_at),unitRes.data.timezone,'yyyy-MM-dd');
    const analysis=await buildSmartSwapAdviceForAgent(adminClient,companyId,unitId,request.requester_employee_id,'',{shiftId:shiftRes.data.id,date:day});
    return json({data:{analysis:analysis.trim()||'Não foi possível calcular alternativas.',read_only:true}});
  } catch {return json({error:'Não foi possível consultar as regras e os turnos.'},400);}
}
export async function handleScaleConfirmationsSummary(
  req: Request,
  client: SupabaseClient,
): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    if (req.method !== 'GET') return json({ error: 'Método não permitido.' }, 405);
    const url = new URL(req.url);
    const companyId = url.searchParams.get('company_id') || '';
    const unitId = url.searchParams.get('unit_id') || '';
    const periodStart = (url.searchParams.get('period_start') || '').slice(0, 10);
    const periodEnd = (url.searchParams.get('period_end') || '').slice(0, 10) ||
      (periodStart && /^\d{4}-\d{2}-\d{2}$/.test(periodStart) ? format(addDays(parseISO(periodStart), 6), 'yyyy-MM-dd') : '');

    if (!UUID_RE.test(companyId) || !UUID_RE.test(unitId)) {
      return json({ error: 'Empresa ou unidade inválida.' }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
      return json({ error: 'Informe period_start válido.' }, 400);
    }

    const { data: allowed } = await client.rpc('has_company_access', {
      p_company_id: companyId,
      p_unit_id: unitId,
      p_manager_only: true,
    });
    if (!allowed) return json({ error: 'Apenas gestores autorizados.' }, 403);

    const { data: unit, error: unitError } = await client.from('company_units').select('timezone').eq('company_id', companyId).eq('id', unitId).maybeSingle();
    if (unitError || !unit?.timezone) return json({ error: 'Não foi possível identificar o fuso da unidade.' }, 503);
    const bounds = scaleLocalPeriod(periodStart, periodEnd, unit.timezone);
    if (!bounds) return json({ error: 'Informe um período válido de até 31 dias.' }, 400);
    const [shiftsRes, empRes, confRes] = await Promise.all([
      client
        .from('scale_shifts')
        .select('id,employee_id,starts_at,status')
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .eq('status', 'published')
        .gte('starts_at', bounds.from)
        .lt('starts_at', bounds.to),
      client
        .from('scale_employees')
        .select('id,display_name,phone,active,scale_crm_records(notes,deleted_at)')
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .order('display_name'),
      client
        .from('scale_shift_confirmations')
        .select('shift_id,employee_id,response,message,responded_at')
        .eq('unit_id', unitId),
    ]);

    if (shiftsRes.error || empRes.error || confRes.error) return json({ error: 'Não foi possível consultar as confirmações.' }, 503);
    const publishedShifts = shiftsRes.data || [];
    const shiftIdsByEmp = new Map<string, Set<string>>();
    for (const s of publishedShifts) {
      if (!s.employee_id) continue;
      const set = shiftIdsByEmp.get(s.employee_id) || new Set<string>();
      set.add(s.id);
      shiftIdsByEmp.set(s.employee_id, set);
    }

    const confByShiftAndEmp = new Map<string, { response: string; message: string | null; responded_at: string | null }>();
    for (const c of confRes.data || []) {
      confByShiftAndEmp.set(`${c.shift_id}:${c.employee_id}`, {
        response: c.response,
        message: c.message ?? null,
        responded_at: c.responded_at ?? null,
      });
    }

    const employees: Array<{
      employee_id: string;
      display_name: string;
      has_phone: boolean;
      total_shifts: number;
      confirmed_shifts: number;
      issue_shifts: number;
      status: 'confirmed' | 'issue' | 'no_phone' | 'pending';
      last_responded_at: string | null;
      last_message: string | null;
    }> = [];

    for (const emp of empRes.data || []) {
      const shiftSet = shiftIdsByEmp.get(emp.id);
      if (!shiftSet || shiftSet.size === 0) continue;
      const crm = Array.isArray(emp.scale_crm_records) ? emp.scale_crm_records[0] : emp.scale_crm_records;
      if (isArchivedCrmRecord(crm)) continue;

      let hasPhone = false;
      try {
        hasPhone = Boolean(emp.phone && normalizeEmployeePhone(emp.phone));
      } catch {
        hasPhone = false;
      }

      let confirmedShifts = 0;
      let issueShifts = 0;
      let lastRespondedAt: string | null = null;
      let lastMessage: string | null = null;

      for (const sid of shiftSet) {
        const conf = confByShiftAndEmp.get(`${sid}:${emp.id}`);
        if (!conf) continue;
        if (conf.response === 'confirmed') confirmedShifts++;
        else issueShifts++;
        if (conf.responded_at && (!lastRespondedAt || conf.responded_at > lastRespondedAt)) {
          lastRespondedAt = conf.responded_at;
          lastMessage = conf.message;
        }
      }

      const status: 'confirmed' | 'issue' | 'no_phone' | 'pending' =
        issueShifts > 0
          ? 'issue'
          : confirmedShifts >= shiftSet.size
            ? 'confirmed'
            : !hasPhone
              ? 'no_phone'
              : 'pending';

      employees.push({
        employee_id: emp.id,
        display_name: emp.display_name,
        has_phone: hasPhone,
        total_shifts: shiftSet.size,
        confirmed_shifts: confirmedShifts,
        issue_shifts: issueShifts,
        status,
        last_responded_at: lastRespondedAt,
        last_message: lastMessage,
      });
    }

    return json({
      data: {
        summary: {
          total_employees: employees.length,
          confirmed_count: employees.filter((e) => e.status === 'confirmed').length,
          pending_count: employees.filter((e) => e.status === 'pending').length,
          issue_count: employees.filter((e) => e.status === 'issue').length,
          no_phone_count: employees.filter((e) => e.status === 'no_phone').length,
        },
        employees,
      },
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Não foi possível consultar confirmações.' }, 400);
  }
}

export async function createPendingSwapRequestFromWhatsApp(
  adminClient: SupabaseClient,
  companyId: string,
  employeeId: string,
  text: string,
): Promise<{ created: boolean; requestId?: string }> {
  try {
    const {data: employee,error: empError}=await adminClient.from('scale_employees').select('unit_id').eq('company_id',companyId).eq('id',employeeId).eq('active',true).maybeSingle();
    if(empError||!employee?.unit_id) return {created:false};
    const {data: unit,error: unitError}=await adminClient.from('company_units').select('timezone').eq('company_id',companyId).eq('id',employee.unit_id).maybeSingle();
    if(unitError||!unit?.timezone) return {created:false};
    const today=formatInTimeZone(new Date(),unit.timezone,'yyyy-MM-dd');
    const date=requestedSwapDate(text,today);
    if(!date||date<today) return {created:false};
    const from=fromZonedTime(date+'T00:00:00',unit.timezone).toISOString();
    const to=fromZonedTime(format(addDays(parseISO(date),1),'yyyy-MM-dd')+'T00:00:00',unit.timezone).toISOString();
    const {data: matches,error: matchError}=await adminClient.from('scale_shifts').select('id,unit_id,starts_at,ends_at')
      .eq('company_id',companyId).eq('unit_id',employee.unit_id).eq('employee_id',employeeId).eq('status','published')
      .gte('starts_at',from).lt('starts_at',to).limit(2);
    if(matchError||matches?.length!==1) return {created:false};
    const nextShift=matches[0]!;
    const { data: existing, error: existingError } = await adminClient
      .from('scale_shift_requests')
      .select('id')
      .eq('company_id', companyId)
      .eq('unit_id', employee.unit_id)
      .eq('requester_employee_id', employeeId)
      .eq('target_shift_id', nextShift.id)
      .eq('request_type', 'swap')
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle();

    if (existingError) return { created: false };
    if (existing?.id) return { created: false, requestId: existing.id };

    const { data: inserted, error } = await adminClient
      .from('scale_shift_requests')
      .insert({
        company_id: companyId,
        unit_id: nextShift.unit_id,
        requester_employee_id: employeeId,
        target_shift_id: nextShift.id,
        request_type: 'swap',
        requested_starts_at: nextShift.starts_at,
        requested_ends_at: nextShift.ends_at,
        reason: text.trim().slice(0, 500),
        status: 'pending',
      })
      .select('id')
      .maybeSingle();

    if (error || !inserted?.id) return { created: false };
    return { created: true, requestId: inserted.id };
  } catch {
    return { created: false };
  }
}

export async function handleExecutePublishedSwap(
  req: Request,
  client: SupabaseClient,
  adminClient: SupabaseClient,
  userId: string,
  sendTextFn?: (instanceName: string, phone: string, text: string) => Promise<unknown>,
): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
    const body = (await req.json()) as Record<string, unknown>;
    const companyId = typeof body['company_id'] === 'string' ? body['company_id'] : '';
    const unitId = typeof body['unit_id'] === 'string' ? body['unit_id'] : '';
    const targetShiftId = typeof body['target_shift_id'] === 'string' ? body['target_shift_id'] : '';
    const substituteEmployeeId = typeof body['substitute_employee_id'] === 'string' ? body['substitute_employee_id'] : '';
    const compensationShiftId = typeof body['compensation_shift_id'] === 'string' && UUID_RE.test(body['compensation_shift_id'])
      ? body['compensation_shift_id']
      : null;
    const requestId = typeof body['request_id'] === 'string' && UUID_RE.test(body['request_id'])
      ? body['request_id']
      : null;
    const notifyWhatsApp = body['notify_whatsapp'] !== false;
    if ((body['compensation_shift_id'] != null && !compensationShiftId) ||
        (body['request_id'] != null && !requestId) || compensationShiftId === targetShiftId) {
      return json({ error: 'Pedido ou turno de compensação inválido.' }, 400);
    }

    if (!UUID_RE.test(companyId) || !UUID_RE.test(unitId) || !UUID_RE.test(targetShiftId) || !UUID_RE.test(substituteEmployeeId)) {
      return json({ error: 'Dados da troca inválidos.' }, 400);
    }
    if (body['confirmed'] !== true) {
      return json({ error: 'Confirme a troca antes de alterar a escala publicada.' }, 400);
    }

    const { data: allowed, error: accessError } = await client.rpc('has_company_access', {
      p_company_id: companyId,
      p_unit_id: unitId,
      p_manager_only: true,
    });
    if (accessError || !allowed) return json({ error: 'Apenas gestores autorizados podem aprovar e executar trocas.' }, 403);

    const { data: targetShift, error: targetError } = await adminClient
      .from('scale_shifts')
      .select('id,employee_id,starts_at,ends_at,status')
      .eq('id', targetShiftId)
      .eq('company_id', companyId)
      .eq('unit_id', unitId)
      .maybeSingle();

    if (targetError || !targetShift || !targetShift.employee_id || targetShift.status !== 'published') {
      return json({ error: 'Turno alvo não encontrado nesta unidade.' }, 404);
    }
    if (targetShift.employee_id === substituteEmployeeId) {
      return json({ error: 'Selecione um colaborador diferente para a substituição.' }, 400);
    }

    const originalEmployeeId = targetShift.employee_id;
    let compShift: { id: string; employee_id: string | null; starts_at: string; ends_at: string } | null = null;

    if (compensationShiftId) {
      const { data: foundComp, error: compError } = await adminClient
        .from('scale_shifts')
        .select('id,employee_id,starts_at,ends_at,status')
        .eq('id', compensationShiftId)
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .maybeSingle();
      if (compError || !foundComp || foundComp.status !== 'published' || foundComp.employee_id !== substituteEmployeeId) {
        return json({ error: 'Turno de compensação não pertence ao substituto informado.' }, 400);
      }
      compShift = foundComp;
    }

    // Never fall back to separate writes. The database owns all validation,
    // locking, history and confirmation invalidation in a single transaction.
    const { data: committed, error: swapError } = await adminClient.rpc('execute_scale_published_swap', {
      p_company_id: companyId, p_unit_id: unitId, p_actor_id: userId,
      p_target_shift_id: targetShiftId, p_original_employee_id: originalEmployeeId,
      p_substitute_employee_id: substituteEmployeeId, p_compensation_shift_id: compensationShiftId,
      p_request_id: requestId, p_target_starts_at: targetShift.starts_at,
      p_target_ends_at: targetShift.ends_at, p_comp_starts_at: compShift?.starts_at ?? null,
      p_comp_ends_at: compShift?.ends_at ?? null,
    });
    if (swapError || committed !== true) {
      return json({ error: 'Troca não confirmada. A atualização segura da escala não foi concluída. Confira o pedido antes de tentar novamente.' }, 409);
    }

    let notifiedCount = 0;
    if (notifyWhatsApp) try {
      const [unitRes, instanceRes, empsRes, phoneDirectory] = await Promise.all([
        adminClient.from('company_units').select('name,timezone').eq('id', unitId).maybeSingle(),
        adminClient
          .from('whatsapp_instances')
          .select('instance_name,connection_status')
          .eq('company_id', companyId)
          .eq('module_key', 'scale')
          .eq('connection_status', 'open')
          .limit(1)
          .maybeSingle(),
        adminClient
          .from('scale_employees')
          .select('id,display_name,phone,active,scale_crm_records(notes,deleted_at)')
          .eq('company_id', companyId)
          .eq('unit_id', unitId)
          .in('id', [originalEmployeeId, substituteEmployeeId]),
        adminClient.from('scale_employees').select('id,phone,active').eq('company_id',companyId).eq('active',true).limit(1000),
      ]);

      if (!unitRes.error && !instanceRes.error && !empsRes.error && !phoneDirectory.error && Array.isArray(phoneDirectory.data) && phoneDirectory.data.length<1000 && instanceRes.data?.instance_name && empsRes.data?.length) {
        const tz = unitRes.data?.timezone || 'America/Sao_Paulo';
        const targetDay = formatInTimeZone(parseISO(targetShift.starts_at), tz, 'dd/MM (HH:mm)');
        const compDay = compShift ? formatInTimeZone(parseISO(compShift.starts_at), tz, 'dd/MM (HH:mm)') : null;
        const empA = empsRes.data.find((e) => e.id === originalEmployeeId);
        const empB = empsRes.data.find((e) => e.id === substituteEmployeeId);

        const sender =
          sendTextFn ||
          (async (instanceName: string, phone: string, text: string) => {
            const config = await getEvolutionConfig();
            return evolutionFetch(config, 'POST', `/message/sendText/${encodeName(instanceName)}`, { number: phone, text });
          });

        const notices: Array<{ employeeId:string; phone: string | null; text: string }> = [
          {
            employeeId:originalEmployeeId,
            phone: empA?.active && !isArchivedCrmRecord(Array.isArray(empA.scale_crm_records)?empA.scale_crm_records[0]:empA.scale_crm_records) ? empA.phone : null,
            text: compDay
              ? `Olá, ${empA?.display_name || 'colaborador'}! Sua troca de folga foi aprovada pelo gestor: ${empB?.display_name || 'um colega'} cobrirá seu turno de ${targetDay} e você assumirá o turno de ${compDay}. Peça ao gestor para reenviar sua escala atualizada para confirmar.`
              : `Olá, ${empA?.display_name || 'colaborador'}! Sua substituição no turno de ${targetDay} foi aprovada pelo gestor. Peça ao gestor para reenviar sua escala atualizada para confirmar.`,
          },
          {
            employeeId:substituteEmployeeId,
            phone: empB?.active && !isArchivedCrmRecord(Array.isArray(empB.scale_crm_records)?empB.scale_crm_records[0]:empB.scale_crm_records) ? empB.phone : null,
            text: compDay
              ? `Olá, ${empB?.display_name || 'colaborador'}! O gestor aprovou a troca de folga: você assumirá o turno de ${targetDay} e folgará no turno de ${compDay}. Peça ao gestor para reenviar sua escala atualizada para confirmar.`
              : `Olá, ${empB?.display_name || 'colaborador'}! O gestor escalou você para cobrir o turno de ${targetDay}. Peça ao gestor para reenviar sua escala atualizada para confirmar.`,
          },
        ];

        for (const n of notices) {
          if (!n.phone) continue;
          try {
            const norm = normalizeEmployeePhone(n.phone);
            if (!norm || !uniqueEmployeePhone(norm,n.employeeId,phoneDirectory.data)) continue;
            await sender(instanceRes.data.instance_name, norm, n.text);
            notifiedCount++;
          } catch {
            // Non-fatal if one WhatsApp send fails after DB swap succeeded
          }
        }
      }
    } catch {
      // The transaction committed; notification failures must not report a failed swap.
    }

    return json({
      data: {
        success: true,
        swapped: true,
        compensated: Boolean(compShift),
        notified_count: notifiedCount,
        notification_pending_count: notifyWhatsApp ? 2 - notifiedCount : 0,
        message: (compShift ? 'Troca de folga efetivada na escala publicada.' : 'Substituição efetivada na escala publicada.') +
          (notifyWhatsApp ? ` ${notifiedCount} de 2 avisos enviados; ${2-notifiedCount} sem envio confirmado.` : ' Nenhum aviso solicitado.'),
      },
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Não foi possível efetivar a troca.' }, 400);
  }
}
