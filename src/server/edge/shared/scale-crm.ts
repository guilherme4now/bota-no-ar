import type { SupabaseClient } from '@supabase/supabase-js';
import type { Json } from '../../../integrations/supabase/types';
import {
  ARCHIVED_MARKER,
  canManageScale,
  CRM_STAGES,
  extractCrmMeta,
  normalizeEmployeePhone,
  SCALE_REGIME_HOURS,
} from '../../../legacy/lib/scaleCrm';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function removeEmployeeFromSetup(client: SupabaseClient, companyId: string, unitId: string, employeeId: string) {
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: setup } = await client
        .from('scale_setup_configs')
        .select('id, answers, version')
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .maybeSingle();
      if (!setup || !setup.answers || typeof setup.answers !== 'object' || Array.isArray(setup.answers)) return;
      const answers = { ...(setup.answers as Record<string, unknown>) };
      let changed = false;

      if (Array.isArray(answers['employee_ids']) && answers['employee_ids'].includes(employeeId)) {
        answers['employee_ids'] = answers['employee_ids'].filter((id) => id !== employeeId);
        changed = true;
      }
      for (const key of ['employee_shifts', 'fixed_rest_days', 'preferences', 'employees_config'] as const) {
        const map = answers[key];
        if (map && typeof map === 'object' && !Array.isArray(map) && employeeId in (map as Record<string, unknown>)) {
          const nextMap = { ...(map as Record<string, unknown>) };
          delete nextMap[employeeId];
          answers[key] = nextMap;
          changed = true;
        }
      }

      if (!changed) return;
      const { data: updated, error } = await client
          .from('scale_setup_configs')
          .update({ answers: answers as Json })
          .eq('id', setup.id)
          .eq('version', setup.version)
          .select('id')
          .maybeSingle();
      if (error || updated) return;
    }
  } catch {
    // Setup cleanup is best-effort; never block archive/delete if setup draft does not exist yet.
  }
}

async function syncEmployeeConfigToSetup(
  client: SupabaseClient,
  companyId: string,
  unitId: string,
  employeeId: string,
  params: { sector?: string; regime?: string; sex?: string; stage: string; includeInScale?: boolean },
) {
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: setup } = await client
        .from('scale_setup_configs')
        .select('id, answers, version')
        .eq('company_id', companyId)
        .eq('unit_id', unitId)
        .maybeSingle();
      if (!setup || !setup.answers || typeof setup.answers !== 'object' || Array.isArray(setup.answers)) return;

      const answers = { ...(setup.answers as Record<string, unknown>) };
      const rawConfigs = answers['employees_config'];
      const existingConfigs =
        rawConfigs && typeof rawConfigs === 'object' && !Array.isArray(rawConfigs)
          ? { ...(rawConfigs as Record<string, Record<string, unknown>>) }
          : {};
      const prev = existingConfigs[employeeId] || {};

      const validRegime = params.regime && params.regime in SCALE_REGIME_HOURS
        ? params.regime
        : (typeof prev['regime'] === 'string' ? prev['regime'] : '5x2_8h24');
      const hours = SCALE_REGIME_HOURS[validRegime] ?? { daily_hours: 8.4, weekly_hours: 42 };
      const sector = params.sector || (typeof prev['sector'] === 'string' ? prev['sector'] : 'Geral');

      existingConfigs[employeeId] = {
        ...prev,
        sector,
        regime: validRegime,
        daily_hours: hours.daily_hours,
        weekly_hours: hours.weekly_hours,
        ...(params.sex === 'F' ? { sunday_rotation_1x1: true } : params.sex === 'M' ? { sunday_rotation_1x1: false } : {}),
      };
      answers['employees_config'] = existingConfigs;

      // Ensure inactive employees are excluded from future setup selection without touching published shifts
      if (params.stage === 'inactive' && Array.isArray(answers['employee_ids'])) {
        answers['employee_ids'] = answers['employee_ids'].filter((id) => id !== employeeId);
      } else if (params.stage === 'active' && params.includeInScale) {
        const currentIds = Array.isArray(answers['employee_ids'])
          ? answers['employee_ids'].filter((id): id is string => typeof id === 'string')
          : [];
        if (!currentIds.includes(employeeId)) {
          answers['employee_ids'] = [...currentIds, employeeId];
        }
        const rawEmpShifts = answers['employee_shifts'];
        const empShifts =
          rawEmpShifts && typeof rawEmpShifts === 'object' && !Array.isArray(rawEmpShifts)
            ? { ...(rawEmpShifts as Record<string, string[]>) }
            : {};
        if (!Array.isArray(empShifts[employeeId]) || empShifts[employeeId].length === 0) {
          const rawShifts = Array.isArray(answers['shifts'])
            ? (answers['shifts'] as Array<{ id?: unknown; sector?: unknown }>)
            : [];
          const sectorNorm = sector.toLocaleLowerCase('pt-BR');
          const matchingShiftIds = rawShifts
            .filter((sh) => typeof sh.id === 'string' && typeof sh.sector === 'string' && sh.sector.toLocaleLowerCase('pt-BR') === sectorNorm)
            .map((sh) => sh.id as string);
          const fallbackShiftId = rawShifts.find((sh) => typeof sh.id === 'string')?.id as string | undefined;
          if (matchingShiftIds.length > 0) {
            empShifts[employeeId] = matchingShiftIds;
          } else if (fallbackShiftId) {
            empShifts[employeeId] = [fallbackShiftId];
          }
          answers['employee_shifts'] = empShifts;
        }
      }

      const { data: updated, error } = await client
        .from('scale_setup_configs')
        .update({ answers: answers as Json })
        .eq('id', setup.id)
        .eq('version', setup.version)
        .select('id')
        .maybeSingle();
      if (error || updated) return;
    }
  } catch {
    // Non-fatal if unit does not have a setup config yet.
  }
}

export async function handleScaleEmployeeDelete(
  req: Request,
  client: SupabaseClient,
  userId: string,
  overrideEmployeeId?: string | null,
): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    const url = new URL(req.url);
    const employeeId = overrideEmployeeId || url.searchParams.get('employee_id') || url.searchParams.get('id');
    const mode = url.searchParams.get('mode') === 'archive' ? 'archive' : 'delete';

    if (!employeeId || !UUID_RE.test(employeeId)) {
      return json({ error: 'Colaborador inválido.' }, 400);
    }

    const { data: employee, error: empError } = await client
      .from('scale_employees')
      .select('id, company_id, unit_id, display_name, active')
      .eq('id', employeeId)
      .maybeSingle();

    if (empError) throw empError;
    if (!employee) {
      return json({ error: 'Colaborador não encontrado ou sem permissão.' }, 404);
    }

    const { data: member, error: memberError } = await client
      .from('company_members')
      .select('role')
      .eq('company_id', employee.company_id)
      .eq('user_id', userId)
      .maybeSingle();
    if (memberError || !canManageScale(member?.role)) {
      return json({ error: 'Apenas gestores podem excluir ou arquivar colaboradores.' }, 403);
    }

    const { data: allowedUnit } = await client.rpc('has_company_access', {
      p_company_id: employee.company_id,
      p_unit_id: employee.unit_id,
      p_manager_only: true,
    });
    if (!allowedUnit) {
      return json({ error: 'Você não tem permissão para gerenciar colaboradores desta unidade.' }, 403);
    }

    if (mode === 'archive') {
      const { error: deactivateError } = await client
        .from('scale_employees')
        .update({ active: false })
        .eq('id', employeeId);
      if (deactivateError) throw deactivateError;

      const { data: existingCrm } = await client
        .from('scale_crm_records')
        .select('id, notes')
        .eq('employee_id', employeeId)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const baseNotes = existingCrm?.notes || '';
      const archivedNotes = /\[Arquivado\]/i.test(baseNotes)
        ? baseNotes
        : [ARCHIVED_MARKER, baseNotes].filter(Boolean).join(' ');

      if (existingCrm?.id) {
        await client
          .from('scale_crm_records')
          .update({ stage: 'inactive', notes: archivedNotes, deleted_at: nowIso })
          .eq('id', existingCrm.id);
      } else {
        await client.from('scale_crm_records').insert({
          company_id: employee.company_id,
          employee_id: employeeId,
          stage: 'inactive',
          notes: archivedNotes,
          deleted_at: nowIso,
        });
      }

      await removeEmployeeFromSetup(client, employee.company_id, employee.unit_id, employeeId);
      return json({
        success: true,
        archived: true,
        message: 'Colaborador arquivado com sucesso. Ele foi retirado da equipe ativa e não entrará em novas escalas, preservando o histórico.',
      });
    }

    // Check historical/operational dependencies before permanent deletion
    const [shiftsRes, requestsRes, vacationsRes] = await Promise.all([
      client.from('scale_shifts').select('id', { count: 'exact', head: true }).eq('employee_id', employeeId),
      client.from('scale_shift_requests').select('id', { count: 'exact', head: true }).eq('requester_employee_id', employeeId),
      client.from('scale_vacations').select('id', { count: 'exact', head: true }).eq('employee_id', employeeId),
    ]);

    const shiftsCount = shiftsRes.count ?? 0;
    const requestsCount = requestsRes.count ?? 0;
    const vacationsCount = vacationsRes.count ?? 0;

    if (shiftsCount > 0 || requestsCount > 0 || vacationsCount > 0) {
      const reasons: string[] = [];
      if (shiftsCount > 0) reasons.push(`${shiftsCount} turno(s)/escala(s)`);
      if (requestsCount > 0) reasons.push(`${requestsCount} solicitação(ões)`);
      if (vacationsCount > 0) reasons.push(`${vacationsCount} registro(s) de férias`);
      return json(
        {
          error: `Não é possível excluir definitivamente porque ${employee.display_name} possui vínculos históricos (${reasons.join(', ')}). Você pode arquivar o colaborador para retirá-lo da equipe ativa sem perder o histórico.`,
          code: 'EMPLOYEE_HAS_DEPENDENCIES',
          can_archive: true,
          dependencies: { shifts: shiftsCount, requests: requestsCount, vacations: vacationsCount },
        },
        409,
      );
    }

    // Remove non-historical links and setup references before deleting the employee
    await removeEmployeeFromSetup(client, employee.company_id, employee.unit_id, employeeId);
    await client.from('scale_employee_availability').delete().eq('employee_id', employeeId);
    await client.from('scale_crm_records').delete().eq('employee_id', employeeId);

    const { data: deleted, error: deleteError } = await client
      .from('scale_employees')
      .delete()
      .eq('id', employeeId)
      .select('id')
      .maybeSingle();

    if (deleteError) {
      if (deleteError.code === '23503') {
        return json(
          {
            error: `Não é possível excluir definitivamente porque ${employee.display_name} possui registros vinculados no histórico do sistema. Você pode arquivar o colaborador como alternativa.`,
            code: 'EMPLOYEE_HAS_DEPENDENCIES',
            can_archive: true,
          },
          409,
        );
      }
      throw deleteError;
    }

    if (!deleted) {
      return json({ error: 'Colaborador não encontrado ou sem permissão para excluir.' }, 404);
    }

    return json({ success: true, deleted: true, message: 'Colaborador excluído com sucesso.' });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Não foi possível excluir o colaborador.' }, 400);
  }
}

export async function handleScaleCrm(req: Request, client: SupabaseClient, userId: string): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  try {
    if (req.method === 'DELETE') {
      return handleScaleEmployeeDelete(req, client, userId);
    }
    const url = new URL(req.url);
    const body = req.method === 'POST' ? await req.json() as Record<string, unknown> : {};
    const companyId = req.method === 'GET' ? url.searchParams.get('company_id') : body['company_id'];
    const unitId = req.method === 'GET' ? url.searchParams.get('unit_id') : body['unit_id'];
    if (typeof companyId !== 'string' || typeof unitId !== 'string' || !UUID_RE.test(companyId) || !UUID_RE.test(unitId)) return json({ error: 'Empresa ou unidade inválida.' }, 400);
    const { data: member, error: memberError } = await client.from('company_members').select('role').eq('company_id', companyId).eq('user_id', userId).maybeSingle();
    if (memberError || !canManageScale(member?.role)) return json({ error: 'Apenas gestores podem acessar o CRM da equipe.' }, 403);
    const { data: allowedUnit } = await client.rpc('has_company_access', { p_company_id: companyId, p_unit_id: unitId, p_manager_only: true });
    if (!allowedUnit) return json({ error: 'Você não pode acessar a equipe desta unidade.' }, 403);
    const { data: unit } = await client.from('company_units').select('id').eq('id', unitId).eq('company_id', companyId).maybeSingle();
    if (!unit) return json({ error: 'Unidade não encontrada.' }, 404);
    if (req.method === 'GET') {
      const { data, error } = await client.from('scale_employees').select('id,display_name,phone,job_title,active,scale_crm_records(stage,notes,follow_up_at,deleted_at)').eq('company_id', companyId).eq('unit_id', unitId).order('display_name');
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
    if (body['employee_id'] && (typeof body['employee_id'] !== 'string' || !UUID_RE.test(body['employee_id']))) return json({ error: 'Funcionário inválido.' }, 400);
    // One database transaction prevents a partially saved contact/follow-up.
    const { data, error } = await client.rpc('save_scale_crm_contact', { p_company_id: companyId, p_unit_id: unitId, p_employee_id: body['employee_id'] || null, p_name: name, p_phone: phone, p_job: job, p_stage: body['stage'], p_notes: notes, p_follow_up: followUp });
    if (error) return json({ error: error.code === '23505' ? 'Este WhatsApp já está cadastrado nesta unidade.' : 'Não foi possível salvar a ficha.' }, 400);

    const savedEmployeeId = typeof data === 'string' && UUID_RE.test(data)
      ? data
      : typeof body['employee_id'] === 'string'
        ? body['employee_id']
        : null;

    if (savedEmployeeId) {
      const meta = extractCrmMeta(notes);
      const regime = typeof body['regime'] === 'string' && body['regime'] ? body['regime'] : meta.regime;
      const sector = typeof body['sector'] === 'string' && body['sector'] ? body['sector'] : meta.sector;
      const sex = typeof body['sex'] === 'string' && body['sex'] ? body['sex'] : meta.sex;

      // Clear archived flag if reactivating/saving via CRM editor
      if (body['stage'] !== 'inactive') {
        await client.from('scale_crm_records').update({ deleted_at: null }).eq('employee_id', savedEmployeeId);
      }

      // The guided wizard saves the selected new employee and its local answers
      // together using the existing version check. A second draft update here
      // would increment the version behind the wizard's back. Never defer edits
      // to existing employees from the standalone CRM.
      const deferSetupSync = body['defer_setup_sync'] === true && !body['employee_id'] && body['include_in_scale'] !== true;
      if (!deferSetupSync) await syncEmployeeConfigToSetup(client, companyId, unitId, savedEmployeeId, {
        sector,
        regime,
        sex,
        stage: body['stage'],
        includeInScale: body['include_in_scale'] === true,
      });
    }

    return json({ data });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Não foi possível carregar o CRM.' }, 400);
  }
}