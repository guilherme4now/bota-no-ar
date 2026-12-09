// @ts-nocheck
import { z } from 'zod';
import { getSegmentPreset } from '../../../lib/scale-segments';
import { dayOperatingScheduleSchema, setupAnswersSchema } from '../../../lib/scale-setup';
import { defaultIntervalsFromLegacy, rebalanceShiftsForWorkload } from '../../../lib/scale-operating-engine';
import { normalizeEmployeePhone } from '../../../legacy/lib/scaleCrm';

const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('approve_vacation'),
    employee_name: z.string().trim().min(1).max(160),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().trim().max(500).optional().default(''),
  }),
  z.object({
    type: z.literal('add_employee'),
    display_name: z.string().trim().min(1).max(160),
    job_title: z.string().trim().max(160).optional().default(''),
    phone: z.string().trim().max(40).optional().default(''),
  }),
  z.object({
    type: z.literal('set_segment'),
    segment: z.string().trim().min(1).max(60),
  }),
  z.object({
    type: z.literal('add_shift'),
    name: z.string().trim().min(1).max(80),
    sector: z.string().trim().min(1).max(80),
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    pause: z.number().int().min(0).max(240).optional().default(60),
  }),
  z.object({
    type: z.literal('set_rest_days'),
    employee_name: z.string().trim().min(1).max(160),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(2),
  }),
  z.object({
    type: z.literal('set_workload'),
    weekly_hours: z.number().min(4).max(60),
    daily_hours: z.number().min(1).max(24).optional(),
    model: z.enum(['5x2', '6x1', '12x36', '4x3', 'flexible']).optional(),
  }),
  z.object({
    type: z.literal('set_operating_schedule'),
    sector: z.string().trim().max(80).optional(),
    days: z.array(dayOperatingScheduleSchema).min(1).max(7),
  }),
]);

const ACTION_TAG_RE = /\[\[SCALE_ACTION:(\{[\s\S]*?\})\]\]/g;

export function stripScaleActionTags(reply: string): { cleanReply: string; rawActions: string[] } {
  const rawActions: string[] = [];
  const cleanReply = reply.replace(ACTION_TAG_RE, (_m, jsonStr) => {
    rawActions.push(jsonStr);
    return '';
  }).trim();
  return { cleanReply, rawActions };
}

async function resolveCompanyAndUnit(admin: any, companyId: string, preferredUnitId?: string | null) {
  if (preferredUnitId) {
    const { data: unit } = await admin
      .from('company_units')
      .select('id')
      .eq('company_id', companyId)
      .eq('id', preferredUnitId)
      .maybeSingle();
    if (unit?.id) return unit.id;
  }
  const { data: units } = await admin
    .from('company_units')
    .select('id, name')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true })
    .limit(1);
  return units?.[0]?.id ?? null;
}

async function executeOneAction(admin: any, companyId: string, rawJson: string, preferredUnitId?: string | null): Promise<string> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    return 'Não foi possível interpretar os dados da ação.';
  }
  const parsed = actionSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return 'Dados incompletos ou inválidos para gravar no sistema.';
  }

  const unitId = await resolveCompanyAndUnit(admin, companyId, preferredUnitId);
  if (!unitId) return 'Nenhuma unidade encontrada para esta organização.';

  const act = parsed.data;

  if (act.type === 'approve_vacation') {
    if (act.end_date < act.start_date) {
      return 'A data final das férias deve ser igual ou posterior à data inicial.';
    }
    const { data: employees, error: empErr } = await admin
      .from('scale_employees')
      .select('id, display_name')
      .eq('company_id', companyId)
      .eq('unit_id', unitId)
      .eq('active', true);
    if (empErr) return 'Erro ao consultar colaboradores.';

    const target = act.employee_name.toLocaleLowerCase('pt-BR');
    const exact = (employees ?? []).filter((e: any) => e.display_name.trim().toLocaleLowerCase('pt-BR') === target);
    const partial = exact.length ? exact : (employees ?? []).filter((e: any) => e.display_name.trim().toLocaleLowerCase('pt-BR').includes(target));

    if (partial.length === 0) {
      return `Colaborador "${act.employee_name}" não encontrado na equipe ativa.`;
    }
    if (partial.length > 1) {
      return `Mais de um colaborador corresponde a "${act.employee_name}" (${partial.map((p: any) => p.display_name).join(', ')}). Informe o nome completo.`;
    }

    const emp = partial[0];
    const { error: insErr } = await admin
      .from('scale_vacations')
      .insert({
        company_id: companyId,
        unit_id: unitId,
        employee_id: emp.id,
        start_date: act.start_date,
        end_date: act.end_date,
        note: act.note || 'Registrado via Assistente IA',
        status: 'approved',
      });
    if (insErr) {
      if (insErr.message?.includes('Published shift')) {
        return `Já existem turnos publicados para ${emp.display_name} nesse período. Ajuste na aba Férias.`;
      }
      if (insErr.message?.includes('Overlapping vacation')) {
        return `${emp.display_name} já possui férias aprovadas nesse período.`;
      }
      return `Não foi possível gravar as férias de ${emp.display_name}.`;
    }
    return `Férias registradas e aprovadas para ${emp.display_name} (${act.start_date} a ${act.end_date}).`;
  }

  if (act.type === 'add_employee') {
    const { data: existing } = await admin
      .from('scale_employees')
      .select('id, display_name')
      .eq('company_id', companyId)
      .eq('unit_id', unitId);
    const target = act.display_name.toLocaleLowerCase('pt-BR');
    if ((existing ?? []).some((e: any) => e.display_name.trim().toLocaleLowerCase('pt-BR') === target)) {
      return `Colaborador ${act.display_name} já está cadastrado nesta unidade.`;
    }
    let phone: string | null = null;
    try {
      phone = normalizeEmployeePhone(act.phone || '');
    } catch {
      return 'Informe um WhatsApp válido com DDD (ex.: 11999999999) ou deixe em branco.';
    }
    const { error: crmErr } = await admin.rpc('save_scale_crm_contact', {
      p_company_id: companyId,
      p_unit_id: unitId,
      p_employee_id: null,
      p_name: act.display_name,
      p_phone: phone,
      p_job: act.job_title || '',
      p_stage: 'active',
      p_notes: 'Cadastrado via Assistente IA',
      p_follow_up: null,
    });
    if (crmErr) return `Não foi possível cadastrar ${act.display_name}.`;
    return `Colaborador ${act.display_name} cadastrado na equipe.`;
  }

  if (act.type === 'set_segment') {
    const preset = getSegmentPreset(act.segment);
    const { data: current } = await admin
      .from('scale_setup_configs')
      .select('id, answers, step, version, status')
      .eq('unit_id', unitId)
      .is('deleted_at', null)
      .maybeSingle();

    const baseAnswers = setupAnswersSchema.parse(current?.answers || {});
    const generatedShifts = preset.suggestedShifts.map((s) => ({
      id: crypto.randomUUID(),
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pause: s.pause,
    }));
    const generatedCoverage = generatedShifts.flatMap((s) =>
      preset.defaultOperatingDays.map((day) => ({ day, shift_id: s.id, minimum: 1, ideal: 1 })),
    );

    const segIntervals = defaultIntervalsFromLegacy({
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
    });
    const operating_schedule = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      enabled: preset.defaultOperatingDays.includes(day),
      intervals: segIntervals.map((iv) => ({ ...iv })),
    }));

    const nextAnswers = setupAnswersSchema.parse({
      ...baseAnswers,
      segment: preset.id,
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      operating_days: preset.defaultOperatingDays,
      operating_schedule,
      holidays: preset.defaultHolidays,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
      peak_hours_start: preset.peakHours.start,
      peak_hours_end: preset.peakHours.end,
      sectors: preset.sectors,
      jobs: preset.jobs,
      shifts: generatedShifts,
      coverage: generatedCoverage,
      daily_minutes: Math.round(preset.cctGuidelines.dailyHours * 60),
      weekly_minutes: Math.round(preset.cctGuidelines.weeklyHours * 60),
    });

    if (current) {
      const { error: updErr } = await admin
        .from('scale_setup_configs')
        .update({ answers: nextAnswers })
        .eq('id', current.id)
        .eq('version', current.version);
      if (updErr) return 'Não foi possível atualizar o segmento na configuração.';
    } else {
      const { error: insErr } = await admin
        .from('scale_setup_configs')
        .insert({
          company_id: companyId,
          unit_id: unitId,
          answers: nextAnswers,
          step: 1,
          status: 'draft',
        });
      if (insErr) return 'Não foi possível salvar o segmento inicial.';
    }
    return `Segmento "${preset.name}" aplicado com ${preset.sectors.length} setores e ${generatedShifts.length} turnos sugeridos.`;
  }

  if (act.type === 'add_shift') {
    const { data: current } = await admin
      .from('scale_setup_configs')
      .select('id, answers, version')
      .eq('unit_id', unitId)
      .is('deleted_at', null)
      .maybeSingle();

    const baseAnswers = setupAnswersSchema.parse(current?.answers || {});
    const sectors = baseAnswers.sectors.includes(act.sector)
      ? baseAnswers.sectors
      : [...baseAnswers.sectors, act.sector];
    const newShift = {
      id: crypto.randomUUID(),
      name: act.name,
      sector: act.sector,
      start: act.start,
      end: act.end,
      pause: act.pause,
    };
    const newCoverage = baseAnswers.operating_days.map((day) => ({
      day,
      shift_id: newShift.id,
      minimum: 1,
      ideal: 1,
    }));
    const nextAnswers = setupAnswersSchema.parse({
      ...baseAnswers,
      sectors,
      shifts: [...baseAnswers.shifts, newShift],
      coverage: [...baseAnswers.coverage, ...newCoverage],
    });

    if (current) {
      const { error: updErr } = await admin
        .from('scale_setup_configs')
        .update({ answers: nextAnswers })
        .eq('id', current.id)
        .eq('version', current.version);
      if (updErr) return 'Não foi possível adicionar o turno na configuração.';
    } else {
      const { error: insErr } = await admin
        .from('scale_setup_configs')
        .insert({ company_id: companyId, unit_id: unitId, answers: nextAnswers, step: 2, status: 'draft' });
      if (insErr) return 'Não foi possível criar a configuração com o turno.';
    }
    return `Turno "${act.name}" (${act.sector}: ${act.start}–${act.end}) salvo na configuração.`;
  }

  if (act.type === 'set_rest_days') {
    const { data: employees } = await admin
      .from('scale_employees')
      .select('id, display_name')
      .eq('company_id', companyId)
      .eq('unit_id', unitId)
      .eq('active', true);

    const target = act.employee_name.toLocaleLowerCase('pt-BR');
    const exact = (employees ?? []).filter((e: any) => e.display_name.trim().toLocaleLowerCase('pt-BR') === target);
    const partial = exact.length ? exact : (employees ?? []).filter((e: any) => e.display_name.trim().toLocaleLowerCase('pt-BR').includes(target));
    if (partial.length === 0) return `Colaborador "${act.employee_name}" não encontrado na equipe ativa.`;
    if (partial.length > 1) return `Mais de um colaborador corresponde a "${act.employee_name}". Informe o nome completo.`;
    const emp = partial[0];

    const { data: current } = await admin
      .from('scale_setup_configs')
      .select('id, answers, version')
      .eq('unit_id', unitId)
      .is('deleted_at', null)
      .maybeSingle();

    const baseAnswers = setupAnswersSchema.parse(current?.answers || {});
    const uniqueDays = [...new Set(act.days)];
    const nextAnswers = setupAnswersSchema.parse({
      ...baseAnswers,
      rest_mode: uniqueDays.length === 2 ? 'fixed' : 'mixed',
      fixed_rest_days: { ...baseAnswers.fixed_rest_days, [emp.id]: uniqueDays },
    });

    if (current) {
      const { error: updErr } = await admin
        .from('scale_setup_configs')
        .update({ answers: nextAnswers })
        .eq('id', current.id)
        .eq('version', current.version);
      if (updErr) return 'Não foi possível salvar a folga fixa.';
    } else {
      const { error: insErr } = await admin
        .from('scale_setup_configs')
        .insert({ company_id: companyId, unit_id: unitId, answers: nextAnswers, step: 3, status: 'draft' });
      if (insErr) return 'Não foi possível salvar a folga fixa.';
    }
    const dayNames = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
    return `Folga fixa atualizada para ${emp.display_name}: ${uniqueDays.map((d) => dayNames[d]).join(' e ')}.`;
  }

  if (act.type === 'set_workload') {
    const { data: current } = await admin
      .from('scale_setup_configs')
      .select('id, answers, version')
      .eq('unit_id', unitId)
      .is('deleted_at', null)
      .maybeSingle();

    const baseAnswers = setupAnswersSchema.parse(current?.answers || {});
    const nextModel = act.model ?? baseAnswers.model;
    const nextWeekly = Math.max(60, Math.min(3600, Math.round(act.weekly_hours * 60)));
    const defaultDaily =
      nextModel === '12x36'
        ? 720
        : nextModel === '4x3'
          ? Math.round(nextWeekly / 4)
          : nextModel === '6x1'
            ? Math.min(480, Math.round(nextWeekly / 6))
            : Math.round(nextWeekly / 5);
    const nextDaily = Math.max(60, Math.min(720, Math.round((act.daily_hours ? act.daily_hours * 60 : defaultDaily))));
    const rebalanced = rebalanceShiftsForWorkload(baseAnswers.shifts, baseAnswers.daily_minutes, nextDaily);

    const nextConfigs = { ...baseAnswers.employees_config };
    for (const [empId, cfg] of Object.entries(nextConfigs)) {
      if (Math.round(cfg.weekly_hours * 60) === baseAnswers.weekly_minutes) {
        nextConfigs[empId] = {
          ...cfg,
          daily_hours: Math.round((nextDaily / 60) * 100) / 100,
          weekly_hours: Math.round((nextWeekly / 60) * 100) / 100,
        };
      }
    }

    const nextAnswers = setupAnswersSchema.parse({
      ...baseAnswers,
      model: nextModel,
      daily_minutes: nextDaily,
      weekly_minutes: nextWeekly,
      shifts: rebalanced.shifts,
      employees_config: nextConfigs,
    });

    if (current) {
      const { error: updErr } = await admin
        .from('scale_setup_configs')
        .update({ answers: nextAnswers })
        .eq('id', current.id)
        .eq('version', current.version);
      if (updErr) return 'Não foi possível salvar a jornada.';
    } else {
      const { error: insErr } = await admin
        .from('scale_setup_configs')
        .insert({ company_id: companyId, unit_id: unitId, answers: nextAnswers, step: 1, status: 'draft' });
      if (insErr) return 'Não foi possível criar a configuração de jornada.';
    }
    const rebalanceMsg = rebalanced.adjustedCount > 0 ? ` (${rebalanced.adjustedCount} turno(s) reajustado(s) automaticamente)` : '';
    return `Jornada atualizada para ${act.weekly_hours}h/sem (${Math.round((nextDaily / 60) * 100) / 100}h/dia · modelo ${nextModel})${rebalanceMsg}.`;
  }

  if (act.type === 'set_operating_schedule') {
    const { data: current } = await admin
      .from('scale_setup_configs')
      .select('id, answers, version')
      .eq('unit_id', unitId)
      .is('deleted_at', null)
      .maybeSingle();

    const baseAnswers = setupAnswersSchema.parse(current?.answers || {});
    const byDay = new Map(act.days.map((d) => [d.day, d]));
    const normalizedDays = [0, 1, 2, 3, 4, 5, 6].map((day) => {
      const row = byDay.get(day);
      if (row) return row;
      return { day, enabled: false, intervals: [{ start: baseAnswers.opening_time || '08:00', end: baseAnswers.closing_time || '18:00' }] };
    });
    const enabledDays = normalizedDays.filter((d) => d.enabled).map((d) => d.day);
    const sectorName = act.sector?.trim();

    let nextAnswers;
    if (sectorName) {
      const sectors = baseAnswers.sectors.includes(sectorName) ? baseAnswers.sectors : [...baseAnswers.sectors, sectorName];
      const mergedOperatingDays = Array.from(new Set([...baseAnswers.operating_days, ...enabledDays])).sort((a, b) => a - b);
      nextAnswers = setupAnswersSchema.parse({
        ...baseAnswers,
        sectors,
        operating_days: mergedOperatingDays,
        sector_schedules: { ...(baseAnswers.sector_schedules || {}), [sectorName]: normalizedDays },
      });
    } else {
      const firstOpen = normalizedDays.find((d) => d.enabled);
      nextAnswers = setupAnswersSchema.parse({
        ...baseAnswers,
        operating_days: enabledDays.length ? enabledDays : baseAnswers.operating_days,
        operating_schedule: normalizedDays,
        opening_time: firstOpen?.intervals[0]?.start ?? baseAnswers.opening_time,
        closing_time: firstOpen?.intervals[firstOpen.intervals.length - 1]?.end === '24:00' ? '23:59' : (firstOpen?.intervals[firstOpen.intervals.length - 1]?.end ?? baseAnswers.closing_time),
      });
    }

    if (current) {
      const { error: updErr } = await admin
        .from('scale_setup_configs')
        .update({ answers: nextAnswers })
        .eq('id', current.id)
        .eq('version', current.version);
      if (updErr) return 'Não foi possível salvar o horário de funcionamento.';
    } else {
      const { error: insErr } = await admin
        .from('scale_setup_configs')
        .insert({ company_id: companyId, unit_id: unitId, answers: nextAnswers, step: 1, status: 'draft' });
      if (insErr) return 'Não foi possível criar a configuração de horários.';
    }
    return sectorName
      ? `Horário de funcionamento do setor "${sectorName}" atualizado (${enabledDays.length} dia(s) ativo(s)).`
      : `Horário de funcionamento da unidade atualizado (${enabledDays.length} dia(s) ativo(s)).`;
  }

  return 'Ação não suportada.';
}

export async function processScaleAgentActions(
  admin: any,
  companyId: string | null,
  isManager: boolean,
  rawReply: string,
  preferredUnitId?: string | null,
): Promise<string> {
  const { cleanReply, rawActions } = stripScaleActionTags(rawReply);
  if (rawActions.length === 0) return cleanReply;
  if (!companyId || !isManager) {
    return `${cleanReply}\n\nApenas gestores autorizados podem gravar alterações na escala.`.trim();
  }

  const results: string[] = [];
  for (const raw of rawActions) {
    results.push(await executeOneAction(admin, companyId, raw, preferredUnitId));
  }
  return `${cleanReply}\n\n${results.join('\n')}`.trim();
}
