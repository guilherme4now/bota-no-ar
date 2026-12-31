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
                eq: () => u, is: () => u, select: () => u, maybeSingle: async () => ({ data: {id:'cfg-1'}, error: null }),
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

  it('registers set_workload (40h with auto-rebalance) and set_operating_schedule (per-sector) through assistant chat', async () => {
    const savedPayloads: Array<{ answers?: Record<string, unknown> }> = [];
    let currentAnswers: Record<string, unknown> = {
      operating_days: [0, 1, 2, 3, 4],
      daily_minutes: 528,
      weekly_minutes: 2640,
      sectors: ['Balcão'],
      shifts: [
        { id: '33333333-3333-4333-8333-333333333333', name: 'Comercial', sector: 'Balcão', start: '08:00', end: '17:48', pause: 60 },
      ],
      coverage: [],
    };
    const admin = {
      from(table: string) {
        if (table === 'company_units') {
          const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { id: unitB }, error: null }) };
          return chain;
        }
        if (table === 'scale_setup_configs') {
          const chain = {
            select: () => chain,
            eq: () => chain,
            is: () => chain,
            maybeSingle: async () => ({ data: { id: 'cfg-1', version: 1, answers: currentAnswers }, error: null }),
            update: (payload: { answers?: Record<string, unknown> }) => {
              savedPayloads.push(payload);
              if (payload.answers) currentAnswers = payload.answers;
              const u = { eq: () => u, is: () => u, select: () => u, maybeSingle: async () => ({ data: {id:'cfg-1'}, error: null }), then: (resolve: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(resolve) };
              return u;
            },
          };
          return chain;
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const reply1 = await processScaleAgentActions(
      admin,
      companyId,
      true,
      'Atualizando.\n[[SCALE_ACTION:{"type":"set_workload","weekly_hours":40,"daily_hours":8,"model":"5x2"}]]',
      unitB,
    );
    expect(reply1).toContain('Jornada atualizada para 40h/sem');
    expect(savedPayloads[0]?.answers?.['weekly_minutes']).toBe(2400);
    expect((savedPayloads[0]?.answers?.['shifts'] as Array<{ end: string }>)[0]?.end).toBe('17:00');

    const reply2 = await processScaleAgentActions(
      admin,
      companyId,
      true,
      'Salvando horário da cozinha.\n[[SCALE_ACTION:{"type":"set_operating_schedule","sector":"Cozinha","days":[{"day":0,"enabled":true,"intervals":[{"start":"05:00","end":"14:00"}]}]}]]',
      unitB,
    );
    expect(reply2).toContain('Horário de funcionamento do setor "Cozinha" atualizado');
    const secSched = savedPayloads[1]?.answers?.['sector_schedules'] as Record<string, unknown[]>;
    expect(secSched?.['Cozinha']).toHaveLength(7);
  });
});


describe('proteção dos dados operacionais da unidade', () => {
  const tag = '[[SCALE_ACTION:{"type":"set_segment","segment":"padaria"}]]';
  it('não substitui a configuração existente por um modelo comercial', async () => {
    const update = vi.fn(), insert = vi.fn();
    const admin = { from(table: string) {
      const chain = { select: () => chain, eq: () => chain, is: () => chain, update, insert,
        maybeSingle: async () => ({ data: table === 'company_units' ? { id: unitB } : { id: 'config', answers: { sectors: ['Portaria', 'Limpeza'] } }, error: null }) };
      return chain;
    }};
    expect(await processScaleAgentActions(admin, companyId, true, tag, unitB)).toContain('foram preservados');
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });
  it('não usa outra unidade quando a unidade solicitada não existe', async () => {
    const from = vi.fn(() => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
      return chain;
    });
    expect(await processScaleAgentActions({ from }, companyId, true, tag, unitB)).toContain('Nenhuma alteração realizada');
    expect(from.mock.calls).toHaveLength(1);
  });
  it('não escolhe a primeira unidade quando há mais de uma', async () => {
    const from = vi.fn(() => {
      const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: async () => ({ data: [{ id: unitB }, { id: 'outra' }], error: null }) };
      return chain;
    });
    expect(await processScaleAgentActions({ from }, companyId, true, tag)).toContain('Nenhuma alteração realizada');
    expect(from.mock.calls).toHaveLength(1);
  });
});
