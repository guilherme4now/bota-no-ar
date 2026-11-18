import type { SupabaseClient } from '@supabase/supabase-js';
import { canManageScale, CRM_STAGES, normalizeEmployeePhone } from '../../../legacy/lib/scaleCrm';

export async function handleScaleCrm(req: Request, client: SupabaseClient, userId: string): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    const url = new URL(req.url);
    const body = req.method === 'POST' ? await req.json() as Record<string, unknown> : {};
    const companyId = req.method === 'GET' ? url.searchParams.get('company_id') : body['company_id'];
    const unitId = req.method === 'GET' ? url.searchParams.get('unit_id') : body['unit_id'];
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (typeof companyId !== 'string' || typeof unitId !== 'string' || !uuid.test(companyId) || !uuid.test(unitId)) return json({ error: 'Empresa ou unidade inválida.' }, 400);
    const { data: member, error: memberError } = await client.from('company_members').select('role').eq('company_id', companyId).eq('user_id', userId).maybeSingle();
    if (memberError || !canManageScale(member?.role)) return json({ error: 'Apenas gestores podem acessar o CRM da equipe.' }, 403);
    const { data: allowedUnit } = await client.rpc('has_company_access', { p_company_id: companyId, p_unit_id: unitId, p_manager_only: true });
    if (!allowedUnit) return json({ error: 'Você não pode acessar a equipe desta unidade.' }, 403);
    const { data: unit } = await client.from('company_units').select('id').eq('id', unitId).eq('company_id', companyId).maybeSingle();
    if (!unit) return json({ error: 'Unidade não encontrada.' }, 404);
    if (req.method === 'GET') {
      const { data, error } = await client.from('scale_employees').select('id,display_name,phone,job_title,active,scale_crm_records(stage,notes,follow_up_at)').eq('company_id', companyId).eq('unit_id', unitId).order('display_name');
      if (error) throw error;
      return json({ data: data ?? [] });
    }
    if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
    if (body['confirmed'] !== true) return json({ error: 'Confirme o resumo antes de salvar.' }, 400);
    const name = typeof body['display_name'] === 'string' ? body['display_name'].trim() : '';
    const notes = typeof body['notes'] === 'string' ? body['notes'].trim() : '';
    const job = typeof body['job_title'] === 'string' ? body['job_title'].trim() : '';
    if (!name || name.length > 160 || notes.length > 4000 || job.length > 160 || typeof body['stage'] !== 'string' || !(body['stage'] in CRM_STAGES)) return json({ error: 'Confira nome, cargo e etapa.' }, 400);
    const phone = normalizeEmployeePhone(typeof body['phone'] === 'string' ? body['phone'] : '');
    if (!body['employee_id']) {
      const { data: existing } = await client.from('scale_employees').select('id,display_name').eq('company_id', companyId).eq('unit_id', unitId);
      if (existing?.some(e => e.display_name.trim().toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) return json({ error: 'Já existe um colaborador com este nome nesta unidade. Abra a ficha existente no CRM.' }, 409);
    }
    const followUp = body['follow_up_at'] || null;
    if (followUp !== null && (typeof followUp !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(followUp))) return json({ error: 'Data de acompanhamento inválida.' }, 400);
    if (body['employee_id'] && (typeof body['employee_id'] !== 'string' || !uuid.test(body['employee_id']))) return json({ error: 'Funcionário inválido.' }, 400);
    // One database transaction prevents a partially saved contact/follow-up.
    const { data, error } = await client.rpc('save_scale_crm_contact', { p_company_id: companyId, p_unit_id: unitId, p_employee_id: body['employee_id'] || null, p_name: name, p_phone: phone, p_job: job, p_stage: body['stage'], p_notes: notes, p_follow_up: followUp });
    if (error) return json({ error: error.code === '23505' ? 'Este WhatsApp já está cadastrado nesta unidade.' : 'Não foi possível salvar a ficha.' }, 400);
    return json({ data });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Não foi possível carregar o CRM.' }, 400);
  }
}