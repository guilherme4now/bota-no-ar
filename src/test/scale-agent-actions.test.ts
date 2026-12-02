import { describe, expect, it, vi } from 'vitest';
import { processScaleAgentActions } from '../server/edge/shared/scale-agent-actions';

const companyId = '11111111-1111-4111-8111-111111111111';
const unitB = '22222222-2222-4222-8222-222222222222';

describe('processScaleAgentActions', () => {
  it('registers a new employee in the selected unit with valid CRM stage "active"', async () => {
    const rpc = vi.fn(async () => ({ data: 'emp-1', error: null }));
    const admin = {
      rpc,
      from(table: string) {
        if (table === 'company_units') {
          const chain = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({ data: { id: unitB }, error: null }),
          };
          return chain;
        }
        if (table === 'scale_employees') {
          const chain = {
            select: () => chain,
            eq: () => chain,
            then: (resolve: (v: { data: unknown[]; error: null }) => unknown) =>
              Promise.resolve({ data: [], error: null }).then(resolve),
          };
          return chain;
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const reply = await processScaleAgentActions(
      admin,
      companyId,
      true,
      'Cadastrando agora.\n[[SCALE_ACTION:{"type":"add_employee","display_name":"Alcione","job_title":"Serviços Gerais","phone":"11999998888"}]]',
      unitB,
    );

    expect(reply).toContain('Colaborador Alcione cadastrado na equipe.');
    expect(rpc).toHaveBeenCalledWith(
      'save_scale_crm_contact',
      expect.objectContaining({
        p_company_id: companyId,
        p_unit_id: unitB,
        p_name: 'Alcione',
        p_stage: 'active',
        p_phone: '5511999998888',
      }),
    );
  });

  it('adds coverage rows when adding a shift through the assistant chat', async () => {
    type SavedSetupUpdate = { answers?: { shifts?: { id: string }[]; coverage?: { day: number; shift_id: string }[] } };
    const savedPayloads: SavedSetupUpdate[] = [];
    const admin = {
      from(table: string) {
        if (table === 'company_units') {
          const chain = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({ data: { id: unitB }, error: null }),
          };
          return chain;
        }
        if (table === 'scale_setup_configs') {
          const chain = {
            select: () => chain,
            eq: () => chain,
            is: () => chain,
            maybeSingle: async () => ({
              data: {
                id: 'cfg-1',
                version: 1,
                answers: { operating_days: [0, 1, 2, 3, 4], sectors: ['Geral'], shifts: [], coverage: [] },
              },
              error: null,
            }),
            update: (payload: SavedSetupUpdate) => {
              savedPayloads.push(payload);
              const u = {
                eq: () => u,
                then: (resolve: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve),
              };
              return u;
            },
          };
          return chain;
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const reply = await processScaleAgentActions(
      admin,
      companyId,
      true,
      'Registrado.\n[[SCALE_ACTION:{"type":"add_shift","name":"Manhã","sector":"Geral","start":"08:00","end":"17:00","pause":60}]]',
      unitB,
    );

    expect(reply).toContain('Turno "Manhã" (Geral: 08:00–17:00) salvo na configuração.');
    const savedPayload = savedPayloads[0];
    expect(savedPayload?.answers?.shifts).toHaveLength(1);
    const shiftId = savedPayload?.answers?.shifts?.[0]?.id;
    expect(savedPayload?.answers?.coverage?.filter((c) => c.shift_id === shiftId)).toHaveLength(5);
  });
});
