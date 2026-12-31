import { createElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  normalizeEmployeePhone,
  canManageScale,
  CRM_STAGES,
  getEmployeeLifecycleStatus,
  extractCrmMeta,
} from '../legacy/lib/scaleCrm';
import { handleScaleCrm, handleScaleEmployeeDelete } from '../server/edge/shared/scale-crm';
import ScaleCrmEditor from '../legacy/ScaleCrmEditor';
import { applyFeasibilityAlternative, diagnoseScaleFeasibility } from '../lib/scale-feasibility';
import { setupAnswersSchema } from '../lib/scale-setup';
import { generatePlan } from '../lib/scale-generator';
import type { SupabaseClient } from '@supabase/supabase-js';

const COMPANY_ID = '8c646931-a7a3-49a0-b102-23b04e2ccbb0';
const UNIT_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const EMP_ID_2 = '33333333-3333-4333-8333-333333333333';
const SHIFT_ID = '44444444-4444-4444-8444-444444444444';

function createMockSupabase(options: {
  shiftsCount?: number;
  requestsCount?: number;
  vacationsCount?: number;
  setupAnswers?: Record<string, unknown>;
  onSetupUpdate?: (payload: Record<string, unknown>) => void;
  setupUpdateError?: boolean;
  concurrentSetupAnswers?: Record<string, unknown>;
  onSetupVersionCheck?: (version: unknown) => void;
  onEmployeeDelete?: () => void;
  onEmployeeUpdate?: (payload: Record<string, unknown>) => void;
  onCrmUpdate?: (payload: Record<string, unknown>) => void;
}) {
  let setupVersion = 1;
  let setupAnswers = options.setupAnswers || { employee_ids: [EMP_ID], employees_config: {} };
  return {
    rpc: vi.fn(async (name: string) => {
      if (name === 'has_company_access') return { data: true, error: null };
      if (name === 'save_scale_crm_contact') return { data: EMP_ID, error: null };
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      const state: { isCount?: boolean; mode?: 'select' | 'delete' | 'update' | 'insert'; payload?: Record<string, unknown>; version?: unknown } = {};
      const chain: Record<string, unknown> = {
        select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
          state.isCount = Boolean(opts?.count);
          if (!state.mode) state.mode = 'select';
          return chain;
        },
        eq: (key: string, value: unknown) => { if (key === 'version') state.version = value; return chain; },
        order: () => chain,
        is: () => chain,
        delete: () => {
          state.mode = 'delete';
          return chain;
        },
        update: (payload: Record<string, unknown>) => {
          state.mode = 'update';
          state.payload = payload;
          if (table === 'scale_employees') options.onEmployeeUpdate?.(payload);
          if (table === 'scale_crm_records') options.onCrmUpdate?.(payload);
          return chain;
        },
        insert: (payload: Record<string, unknown>) => {
          state.mode = 'insert';
          state.payload = payload;
          return chain;
        },
        maybeSingle: async () => {
          if (table === 'company_members') return { data: { role: 'manager' }, error: null };
          if (table === 'company_units') return { data: { id: UNIT_ID }, error: null };
          if (table === 'scale_employees') {
            if (state.mode === 'delete') {
              options.onEmployeeDelete?.();
              return { data: { id: EMP_ID }, error: null };
            }
            return { data: { id: EMP_ID, company_id: COMPANY_ID, unit_id: UNIT_ID, display_name: 'Douglas', active: true }, error: null };
          }
          if (table === 'scale_setup_configs') {
            if (state.mode === 'update') {
              if (options.setupUpdateError) return { data: null, error: {code:'42501'} };
              options.onSetupVersionCheck?.(state.version);
              if (setupVersion === 1 && options.concurrentSetupAnswers) {
                setupVersion = 2;
                setupAnswers = options.concurrentSetupAnswers;
              }
              if (state.version !== setupVersion) return { data: null, error: null };
              options.onSetupUpdate?.(state.payload!);
              setupVersion++;
              return { data: { id: 'setup-1' }, error: null };
            }
            return { data: { id: 'setup-1', version: setupVersion, answers: setupAnswers }, error: null };
          }
          if (table === 'scale_crm_records') {
            return { data: { id: 'crm-1', notes: '[Setor: Portaria] [Escala: 5x2_8h24]' }, error: null };
          }
          return { data: null, error: null };
        },
        then: (resolve: (value: unknown) => void) => {
          if (state.isCount) {
            if (table === 'scale_shifts') return resolve({ count: options.shiftsCount ?? 0, error: null });
            if (table === 'scale_shift_requests') return resolve({ count: options.requestsCount ?? 0, error: null });
            if (table === 'scale_vacations') return resolve({ count: options.vacationsCount ?? 0, error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    }),
  } as unknown as SupabaseClient;
}

describe('Employee CRM rules', () => {
  it('identifies a Brazilian employee number with DDD', () => { expect(normalizeEmployeePhone('(11) 98888-7777')).toBe('5511988887777'); });
  it('rejects invalid employee numbers', () => { expect(() => normalizeEmployeePhone('123')).toThrow(); });
  it('allows managers to organize the employee CRM', () => { expect(canManageScale('manager')).toBe(true); });
  it('does not let employees manage team records', () => { expect(canManageScale('employee')).toBe(false); });
  it('includes a follow-up stage for employees', () => { expect(CRM_STAGES.attention).toBe('Acompanhar'); });

  it('separates active, inactive, and archived employee lifecycle states', () => {
    expect(getEmployeeLifecycleStatus({ active: true, scale_crm_records: [{ stage: 'active', notes: '' }] })).toBe('active');
    expect(getEmployeeLifecycleStatus({ active: false, scale_crm_records: [{ stage: 'inactive', notes: '' }] })).toBe('inactive');
    expect(getEmployeeLifecycleStatus({ active: false, scale_crm_records: [{ stage: 'inactive', notes: '[Arquivado]' }] })).toBe('archived');
    expect(getEmployeeLifecycleStatus({ active: false, scale_crm_records: [{ stage: 'inactive', notes: '', deleted_at: '2026-12-10T00:00:00Z' }] })).toBe('archived');
    expect(extractCrmMeta('[Arquivado] [Setor: Portaria] [Escala: 5x2_8h]').archived).toBe(true);
  });

  it('rejects changes before explicit confirmation', async () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { role: 'manager', id: 'unit' } }) };
    const client = { from: () => chain, rpc: (name: string) => { if (name === 'has_company_access') return Promise.resolve({ data: true }); throw new Error('Write must not run'); } } as unknown as SupabaseClient;
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm', { method: 'POST', body: JSON.stringify({ company_id: COMPANY_ID, unit_id: UNIT_ID, confirmed: false }) }), client, 'manager');
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Confirme o resumo antes de salvar.');
  });

  it('deletes an employee without historical dependencies and removes them from setup', async () => {
    let deleted = false;
    let updatedSetup: Record<string, unknown> | null = null;
    const client = createMockSupabase({
      shiftsCount: 0,
      setupAnswers: { employee_ids: [EMP_ID, EMP_ID_2], employees_config: { [EMP_ID]: { sector: 'Portaria', regime: '5x2_8h24' } } },
      onSetupUpdate: (payload) => { updatedSetup = payload; },
      onEmployeeDelete: () => { deleted = true; },
    });

    const response = await handleScaleEmployeeDelete(
      new Request(`https://app.test/scale/employees?id=${EMP_ID}`, { method: 'DELETE' }),
      client,
      'manager-user',
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.deleted).toBe(true);
    expect(deleted).toBe(true);
    expect((updatedSetup as { answers: { employee_ids: string[] } } | null)?.answers.employee_ids).toEqual([EMP_ID_2]);
  });

  it('blocks permanent deletion when employee has historical shifts and offers archiving', async () => {
    const client = createMockSupabase({ shiftsCount: 3 });
    const response = await handleScaleEmployeeDelete(
      new Request(`https://app.test/scale/employees?id=${EMP_ID}`, { method: 'DELETE' }),
      client,
      'manager-user',
    );
    const body = await response.json();
    expect(response.status).toBe(409);
    expect(body.can_archive).toBe(true);
    expect(body.error).toContain('3 turno(s)/escala(s)');
  });

  it('archives an employee when mode=archive, removing them from future setup while preserving history', async () => {
    let deactivated = false;
    let crmArchived = false;
    let updatedSetup: Record<string, unknown> | null = null;
    const client = createMockSupabase({
      shiftsCount: 5,
      setupAnswers: { employee_ids: [EMP_ID], employees_config: { [EMP_ID]: { sector: 'Portaria', regime: '5x2_8h24' } } },
      onEmployeeUpdate: (p) => { if (p['active'] === false) deactivated = true; },
      onCrmUpdate: (p) => { if (typeof p['notes'] === 'string' && p['notes'].includes('[Arquivado]')) crmArchived = true; },
      onSetupUpdate: (p) => { updatedSetup = p; },
    });

    const response = await handleScaleEmployeeDelete(
      new Request(`https://app.test/scale/employees?id=${EMP_ID}&mode=archive`, { method: 'DELETE' }),
      client,
      'manager-user',
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.archived).toBe(true);
    expect(deactivated).toBe(true);
    expect(crmArchived).toBe(true);
    expect((updatedSetup as { answers: { employee_ids: string[] } } | null)?.answers.employee_ids).toEqual([]);
  });

  it('syncs updated regime from CRM save into scale_setup_configs for the generator', async () => {
    let updatedSetup: Record<string, unknown> | null = null;
    const client = createMockSupabase({
      setupAnswers: { employee_ids: [EMP_ID], employees_config: { [EMP_ID]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 } } },
      onSetupUpdate: (p) => { updatedSetup = p; },
    });

    const response = await handleScaleCrm(
      new Request('https://app.test/scale/crm', {
        method: 'POST',
        body: JSON.stringify({
          company_id: COMPANY_ID,
          unit_id: UNIT_ID,
          employee_id: EMP_ID,
          display_name: 'Douglas',
          job_title: 'Porteiro',
          phone: '11999998888',
          stage: 'active',
          sector: 'Portaria',
          regime: '5x2_8h',
          notes: '[Setor: Portaria] [Escala: 5x2_8h]',
          follow_up_at: null,
          confirmed: true,
        }),
      }),
      client,
      'manager-user',
    );
    expect(response.status).toBe(200);
    const synced = (updatedSetup as { answers: { employees_config: Record<string, { regime: string; weekly_hours: number }> } } | null)?.answers.employees_config[EMP_ID];
    expect(synced?.regime).toBe('5x2_8h');
    expect(synced?.weekly_hours).toBe(40);
  });

  it('persists explicit sex changes in both CRM and the planning rules, including clearing a stale female rule', async () => {
    const onSetupUpdate = vi.fn();
    const client = createMockSupabase({
      setupAnswers: {employee_ids:[EMP_ID], employees_config:{[EMP_ID]:{regime:'5x2_8h24', sunday_rotation_1x1:true}}, unit_rules:{sex:{[EMP_ID]:'F',[EMP_ID_2]:'M'}}},
      onSetupUpdate,
    });
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm', {method:'POST', body:JSON.stringify({
      company_id:COMPANY_ID,unit_id:UNIT_ID,employee_id:EMP_ID,display_name:'Douglas',stage:'active',confirmed:true,
      regime:'5x2_8h24',sector:'Portaria',sex:'',notes:'[Sexo: F] [Escala: 5x2_8h] Observação',
    })}),client,'manager');
    expect(response.status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith('save_scale_crm_contact',expect.objectContaining({p_notes:'[Setor: Portaria] [Escala: 5x2_8h24] [Sexo: N] Observação'}));
    expect(onSetupUpdate.mock.calls[0]?.[0]?.answers).toMatchObject({
      employees_config:{[EMP_ID]:{sunday_rotation_1x1:false,weekly_hours:42}},unit_rules:{sex:{[EMP_ID_2]:'M'}},
    });
    expect(onSetupUpdate.mock.calls[0]?.[0]?.answers.unit_rules.sex[EMP_ID]).toBeUndefined();
  });

  it('reports a partial save rather than falsely claiming the planning configuration was updated', async () => {
    const client = createMockSupabase({setupUpdateError:true});
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm',{method:'POST',body:JSON.stringify({
      company_id:COMPANY_ID,unit_id:UNIT_ID,employee_id:EMP_ID,display_name:'Douglas',stage:'active',confirmed:true,sex:'M',regime:'5x2_8h24',
    })}),client,'manager');
    expect(response.status).toBe(200);
    expect((await response.json()).warning).toContain('ainda não foi sincronizada');
  });

  it('offers generic jobs and respects the sectors configured by the unit', () => {
    render(createElement(ScaleCrmEditor,{contact:null,saving:false,onClose:()=>{},onSave:vi.fn(),unitSectors:['Portaria','Limpeza'],segment:'geral'}));
    expect(document.querySelector('#crm-job-options option[value="Motorista"]')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome'),{target:{value:'Nova pessoa'}});
    fireEvent.click(screen.getByRole('button',{name:'Continuar para jornada'}));
    const sector = screen.getByLabelText('Setor de Atuação') as HTMLSelectElement;
    expect(Array.from(sector.options).map(o=>o.value)).toEqual(['Portaria','Limpeza','Geral']);
  });

  it('defers draft updates only for newly created employees in the guided setup', async () => {
    const onSetupUpdate = vi.fn();
    const client = createMockSupabase({ onSetupUpdate });
    const makeRequest = (extra: Record<string, unknown>) => new Request('https://app.test/scale/crm', {
      method: 'POST',
      body: JSON.stringify({ company_id: COMPANY_ID, unit_id: UNIT_ID, display_name: 'Nova QA', stage: 'active',
        sector: 'Portaria', regime: '5x2_8h24', confirmed: true, defer_setup_sync: true, ...extra }),
    });
    const created = await handleScaleCrm(makeRequest({}), client, 'manager-user');
    expect(created.status).toBe(200);
    expect((await created.json()).data).toBe(EMP_ID);
    expect(onSetupUpdate).not.toHaveBeenCalled();
    const edited = await handleScaleCrm(makeRequest({ employee_id: EMP_ID }), client, 'manager-user');
    expect(edited.status).toBe(200);
    expect(onSetupUpdate).toHaveBeenCalledTimes(1);
  });

  it('merges CRM changes into the latest draft if another manager saves during the update', async () => {
    const onSetupUpdate = vi.fn();
    const onSetupVersionCheck = vi.fn();
    const client = createMockSupabase({
      setupAnswers: { employee_ids: [EMP_ID], employees_config: {} },
      concurrentSetupAnswers: { employee_ids: [EMP_ID, EMP_ID_2], fixed_rest_days: { [EMP_ID_2]: [5, 6] }, employees_config: {} },
      onSetupUpdate, onSetupVersionCheck,
    });
    const res = await handleScaleCrm(new Request('https://app.test/scale/crm', {
      method: 'POST', body: JSON.stringify({ company_id: COMPANY_ID, unit_id: UNIT_ID, employee_id: EMP_ID,
        display_name: 'Douglas', stage: 'active', regime: '5x2_8h24', sector: 'Portaria', confirmed: true }),
    }), client, 'manager-user');
    expect(res.status).toBe(200);
    expect(onSetupVersionCheck.mock.calls).toEqual([[1], [2]]);
    expect(onSetupUpdate).toHaveBeenCalledTimes(1);
    expect(onSetupUpdate.mock.calls[0]?.[0]?.answers).toMatchObject({
      employee_ids: [EMP_ID, EMP_ID_2], fixed_rest_days: { [EMP_ID_2]: [5, 6] },
      employees_config: { [EMP_ID]: { weekly_hours: 42, daily_hours: 8.4 } },
    });
  });

  it('auto-includes active imported employee in employee_ids and links matching sector shifts when include_in_scale is true', async () => {
    const SHIFT_1 = 'aaaa1111-1111-4111-8111-111111111111';
    const SHIFT_2 = 'bbbb2222-2222-4222-8222-222222222222';
    let updatedSetup: Record<string, unknown> | null = null;
    const client = createMockSupabase({
      setupAnswers: {
        employee_ids: [],
        employee_shifts: {},
        employees_config: {},
        shifts: [
          { id: SHIFT_1, name: 'Manhã', sector: 'Portaria', start: '07:00', end: '16:24', pause: 60 },
          { id: SHIFT_2, name: 'Tarde', sector: 'Portaria', start: '13:00', end: '22:24', pause: 60 },
        ],
      },
      onSetupUpdate: (p) => { updatedSetup = p; },
    });

    const response = await handleScaleCrm(
      new Request('https://app.test/scale/crm', {
        method: 'POST',
        body: JSON.stringify({
          company_id: COMPANY_ID,
          unit_id: UNIT_ID,
          employee_id: EMP_ID,
          display_name: 'Carlos Importado',
          job_title: 'Porteiro',
          phone: '11988887777',
          stage: 'active',
          sector: 'Portaria',
          regime: '5x2_8h24',
          include_in_scale: true,
          confirmed: true,
          notes: '[Setor: Portaria] [Escala: 5x2_8h24]',
        }),
      }),
      client,
      'manager-user',
    );
    expect(response.status).toBe(200);
    const answers = (updatedSetup as {
      answers: { employee_ids: string[]; employee_shifts: Record<string, string[]> };
    } | null)?.answers;
    expect(answers?.employee_ids).toContain(EMP_ID);
    expect(answers?.employee_shifts[EMP_ID]).toEqual([SHIFT_1, SHIFT_2]);
  });

  it('hides legacy 5x2 44h (8h48) option for new employees and renders optional Próximo acompanhamento field', () => {
    const onSave = vi.fn(async () => {});
    render(createElement(ScaleCrmEditor, { contact: null, saving: false, onClose: () => {}, onSave }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Ana Teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para jornada' }));
    const regimeSelect = screen.getByLabelText(/Tipo de Escala \/ Jornada/i) as HTMLSelectElement;
    const optionValues = Array.from(regimeSelect.options).map((o) => o.value);
    expect(optionValues).not.toContain('5x2_8h48');
    expect(optionValues).toContain('5x2_8h24');
    expect(screen.getByLabelText(/Próximo acompanhamento/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar alterações' }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e salvar' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('keeps legacy 5x2 44h visible when editing an existing employee who already uses it and prompts on regime change', () => {
    const onSave = vi.fn(async () => {});
    render(
      createElement(ScaleCrmEditor, {
        contact: {
          id: EMP_ID,
          display_name: 'Douglas',
          phone: '5511999998888',
          job_title: 'Porteiro',
          active: true,
          scale_crm_records: [{ stage: 'active', notes: '[Setor: Portaria] [Escala: 5x2_8h48]', follow_up_at: null }],
        },
        saving: false,
        onClose: () => {},
        onSave,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para jornada' }));
    const regimeSelect = screen.getByLabelText(/Tipo de Escala \/ Jornada/i) as HTMLSelectElement;
    expect(Array.from(regimeSelect.options).map((o) => o.value)).toContain('5x2_8h48');

    fireEvent.change(regimeSelect, { target: { value: '5x2_8h' } });
    expect(screen.getByText(/Aplicação da nova jornada/i)).toBeInTheDocument();
  });

  it('explains coverage conflict and suggests unlinked sector teammate before recommending hiring', () => {
    const report = diagnoseScaleFeasibility(
      {
        model: '5x2',
        operating_days: [1, 2, 3, 4, 5, 6, 0],
        daily_minutes: 504,
        weekly_minutes: 2520,
        sectors: ['Portaria'],
        shifts: [{ id: SHIFT_ID, name: 'Portaria Noite', sector: 'Portaria', start: '22:00', end: '06:00', pause: 60 }],
        coverage: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, shift_id: SHIFT_ID, minimum: 1, ideal: 1 })),
        employee_ids: [EMP_ID, EMP_ID_2],
        employee_shifts: { [EMP_ID]: [SHIFT_ID], [EMP_ID_2]: [] },
        employees_config: {
          [EMP_ID]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
          [EMP_ID_2]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        },
        rest_mode: 'flexible',
        fixed_rest_days: {},
        preferences: {},
        special_dates: [],
        sector_schedules: {},
      } as never,
      [
        { id: EMP_ID, display_name: 'Douglas', active: true },
        { id: EMP_ID_2, display_name: 'Thaigo', active: true },
      ],
      { strictShiftLinks: true },
    );

    const shiftFinding = report.findings.find((f) => f.code === `shift_capacity_${SHIFT_ID}`);
    expect(shiftFinding?.message).toContain('Turno "Portaria Noite" exige 7 posto(s)/semana');
    expect(shiftFinding?.message).toContain('Thaigo');
    expect(shiftFinding?.message).toContain('antes de contratar');
    expect(shiftFinding?.alternatives?.some((a) => a.action.type === 'link_employee_shift' && a.action.employeeId === EMP_ID_2)).toBe(true);
  });

  it('applies 1-click alternative to link teammate and enable 24h only on Portaria, then generates valid Dec 16 2026 (42h/8h24) multi-sector plan', () => {
    const SHIFT_REC = '55555555-5555-4555-8555-555555555555';
    const EMP_REC = '66666666-6666-4666-8666-666666666666';

    const initialAnswers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [1, 2, 3, 4, 5, 6, 0],
      daily_minutes: 504,
      weekly_minutes: 2520,
      sectors: ['Portaria', 'Recepção'],
      shifts: [
        { id: SHIFT_ID, name: 'Portaria Noite', sector: 'Portaria', start: '22:00', end: '06:00', pause: 60 },
        { id: SHIFT_REC, name: 'Recepção Comercial', sector: 'Recepção', start: '08:00', end: '17:24', pause: 60 },
      ],
      coverage: [
        ...[1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, shift_id: SHIFT_ID, minimum: 1, ideal: 1 })),
        ...[1, 2, 3, 4, 5].map((day) => ({ day, shift_id: SHIFT_REC, minimum: 1, ideal: 1 })),
        ...[6, 0].map((day) => ({ day, shift_id: SHIFT_REC, minimum: 0, ideal: 0 })),
      ],
      employee_ids: [EMP_ID, EMP_ID_2, EMP_REC],
      employee_shifts: { [EMP_ID]: [SHIFT_ID], [EMP_ID_2]: [], [EMP_REC]: [SHIFT_REC] },
      employees_config: {
        [EMP_ID]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        [EMP_ID_2]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        [EMP_REC]: { sector: 'Recepção', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
      },
      sector_schedules: {
        Recepção: [1, 2, 3, 4, 5].map((day) => ({ day, enabled: true, intervals: [{ start: '08:00', end: '18:00' }] })),
      },
      rest_mode: 'variable',
    });

    const employees = [
      { id: EMP_ID, display_name: 'Douglas', active: true },
      { id: EMP_ID_2, display_name: 'Thaigo', active: true },
      { id: EMP_REC, display_name: 'Aline', active: true },
    ];

    const before = diagnoseScaleFeasibility(initialAnswers, employees, { strictShiftLinks: true });
    expect(before.isLikelyFeasible).toBe(false);
    const linkAlt = before.findings
      .find((f) => f.code === `shift_capacity_${SHIFT_ID}`)
      ?.alternatives?.find((a) => a.action.type === 'link_employee_shift' && a.action.employeeId === EMP_ID_2);
    expect(linkAlt).toBeDefined();

    let fixedAnswers = applyFeasibilityAlternative(initialAnswers, linkAlt!);
    fixedAnswers = applyFeasibilityAlternative(fixedAnswers, {
      id: 'enable_24h_Portaria',
      label: 'Ativar 24h Portaria',
      impact: '24h somente Portaria',
      action: { type: 'enable_sector_24h', sector: 'Portaria' },
    });

    // Portaria is 24h, Recepção remains Mon-Fri 08:00-18:00
    expect(fixedAnswers.sector_schedules['Portaria']?.length).toBe(7);
    expect(fixedAnswers.sector_schedules['Recepção']?.length).toBe(5);

    const after = diagnoseScaleFeasibility(fixedAnswers, employees, { strictShiftLinks: true });
    expect(after.isLikelyFeasible).toBe(true);

    const plan = generatePlan('2026-12-21', {
      answers: fixedAnswers,
      employees,
      availability: [],
      absences: [],
      vacations: [],
      existing: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 504, weekly: 2520, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    });

    expect(plan.issues).toEqual([]);
    const alineShifts = plan.assignments.filter((a) => a.employee_id === EMP_REC);
    const portariaShifts = plan.assignments.filter((a) => a.shift_id === SHIFT_ID);
    expect(alineShifts.length).toBe(5);
    expect(alineShifts.every((a) => a.shift_id === SHIFT_REC)).toBe(true);
    expect(new Set(portariaShifts.map((a) => a.starts_at.slice(0, 10))).size).toBe(7);
    expect(portariaShifts.filter((a) => a.employee_id === EMP_ID).length).toBe(5);
    expect(portariaShifts.filter((a) => a.employee_id === EMP_ID_2).length).toBe(5);
  });
});
describe('CRM contract round trip — custom hours and sex', () => {
  const contact = {
    id: EMP_ID, display_name: 'Pessoa QA', phone: null, job_title: 'Porteiro', active: true,
    scale_crm_records: [{ stage: 'active', notes: '[Setor: Geral] [Escala: 5x2_8h24] [Sexo: N]', follow_up_at: null }],
  };

  it('shows the actual saved custom 24h/8h and sex instead of stale CRM metadata; saves changed hours', async () => {
    const onSave = vi.fn(async (_values: Record<string, unknown>) => {});
    render(createElement(ScaleCrmEditor, {
      contact, saving: false, onClose: vi.fn(), onSave, configuredSector: 'Portaria',
      configuredContract: { regime: 'custom', weekly_hours: 24, daily_hours: 8 }, configuredSex: 'F',
      unitSectors: ['Portaria'],
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar para jornada' }));
    expect(screen.getByLabelText(/Tipo de Escala/)).toHaveValue('custom');
    expect(screen.getByLabelText('Setor de Atuação')).toHaveValue('Portaria');
    expect(screen.getByLabelText('Jornada semanal (h)')).toHaveValue(24);
    expect(screen.getByLabelText('Limite diário (h)')).toHaveValue(8);
    expect(screen.getByLabelText(/Sexo \(regras/)).toHaveValue('F');
    fireEvent.change(screen.getByLabelText('Jornada semanal (h)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Sexo \(regras/), { target: { value: 'M' } });
    expect(screen.getByText('Aplicação da nova jornada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revisar alterações' }));
    expect(screen.getByText(/20h\/sem · limite 8h\/dia/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e salvar' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({ regime: 'custom', weekly_hours: 20, daily_hours: 8, sex: 'M', sector: 'Portaria' });
  });

  it('persists a freshly registered custom contract in CRM notes and generator configuration', async () => {
    const onSetupUpdate = vi.fn();
    const client = createMockSupabase({ onSetupUpdate, setupAnswers: { employee_ids: [], employees_config: {} } });
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm', {
      method: 'POST', body: JSON.stringify({ company_id: COMPANY_ID, unit_id: UNIT_ID, display_name: 'Pessoa QA',
        stage: 'active', regime: 'custom', weekly_hours: 24, daily_hours: 8, sector: 'Portaria', sex: 'F', confirmed: true,
        notes: '[Escala: 5x2_8h24] [Horas semanais: 42] [Limite diário: 8.4] [Sexo: M] Observação' }),
    }), client, 'manager');
    expect(response.status).toBe(200);
    const savedNotes = '[Setor: Portaria] [Escala: custom] [Sexo: F] [Horas semanais: 24] [Limite diário: 8] Observação';
    expect(client.rpc).toHaveBeenCalledWith('save_scale_crm_contact', expect.objectContaining({ p_notes: savedNotes }));
    expect(extractCrmMeta(savedNotes)).toMatchObject({ regime: 'custom', sex: 'F', customHours: {weekly_hours:24,daily_hours:8}, cleanNotes: 'Observação' });
    expect(onSetupUpdate.mock.calls[0]?.[0]?.answers).toMatchObject({ employees_config: { [EMP_ID]: { regime: 'custom', weekly_hours: 24, daily_hours: 8, sunday_rotation_1x1: true } }, unit_rules: {sex: {[EMP_ID]:'F'}} });
  });

  it('rejects incomplete custom contract before writing any contact', async () => {
    const client = createMockSupabase({});
    const res = await handleScaleCrm(new Request('https://app.test/scale/crm', {
      method:'POST', body: JSON.stringify({ company_id:COMPANY_ID,unit_id:UNIT_ID,display_name:'Pessoa QA',stage:'active',regime:'custom',weekly_hours:24,confirmed:true }),
    }), client, 'manager');
    expect(res.status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalledWith('save_scale_crm_contact', expect.anything());
  });

  it.each([['5x2_8h', 40, 8, 'M'], ['5x2_36h', 36, 7.2, 'F']] as const)('preserves the non-default contract %s and sex %s in the database payload', async (regime, weekly, daily, sex) => {
    const onSetupUpdate = vi.fn();
    const client = createMockSupabase({ onSetupUpdate, setupAnswers: { employee_ids: [EMP_ID], employees_config:{[EMP_ID]:{regime:'5x2_8h24',weekly_hours:42,daily_hours:8.4}},unit_rules:{sex:{[EMP_ID]: 'F'}} } });
    const response = await handleScaleCrm(new Request('https://app.test/scale/crm', {
      method:'POST', body:JSON.stringify({company_id:COMPANY_ID,unit_id:UNIT_ID,employee_id:EMP_ID,display_name:'Pessoa QA',stage:'active',regime,sex,sector:'Portaria',confirmed:true,notes:'[Escala: 5x2_8h24] [Sexo: N]'}),
    }), client, 'manager');
    expect(response.status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith('save_scale_crm_contact', expect.objectContaining({p_notes:`[Setor: Portaria] [Escala: ${regime}] [Sexo: ${sex}]`}));
    expect(onSetupUpdate.mock.calls[0]?.[0]?.answers).toMatchObject({employees_config:{[EMP_ID]:{regime,weekly_hours:weekly,daily_hours:daily}},unit_rules:{sex:{[EMP_ID]:sex}}});
  });
});
