import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setupAnswersSchema } from '../lib/scale-setup';
import { makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { applySmartSwap, findSmartDayOffSwaps, findEligibleSubstitutes } from '../lib/scale-substitutes';
import {
  handleExecutePublishedSwap,
  handleNotifyPublishedScale,
  handleScaleConfirmationsSummary,
  isEmployeeScaleConfirmationMessage,
  isDayOffSwapIntent,
  requestedSwapDate,
  tryConfirmEmployeeShiftsViaWhatsApp,
} from '../server/edge/shared/scale-notifications';

const COMPANY_ID = '8c646931-a7a3-49a0-b102-23b04e2ccbb0';
const UNIT_ID = '11111111-1111-4111-8111-111111111111';
const EMP_A = '22222222-2222-4222-8222-222222222222';
const EMP_B = '33333333-3333-4333-8333-333333333333';
const EMP_NO_PHONE = '44444444-4444-4444-8444-444444444444';
const SHIFT_PORTARIA = '55555555-5555-4555-8555-555555555555';

describe('Smart day-off swap engine & WhatsApp CRM notifications', () => {
  it('finds a 0h-overtime same-week day-off swap respecting CLT 5x2 (42h/8h24) and applies it cleanly', () => {
    const shift = { id: SHIFT_PORTARIA, name: 'Portaria Dia', sector: 'Portaria', start: '08:00', end: '17:24', pause: 60 };
    const answers = setupAnswersSchema.parse({
      model: '5x2',
      operating_days: [1, 2, 3, 4, 5, 6, 0],
      daily_minutes: 504,
      weekly_minutes: 2520,
      sectors: ['Portaria'],
      shifts: [shift],
      coverage: [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, shift_id: SHIFT_PORTARIA, minimum: 1, ideal: 1 })),
      employee_ids: [EMP_A, EMP_B],
      employee_shifts: { [EMP_A]: [SHIFT_PORTARIA], [EMP_B]: [SHIFT_PORTARIA] },
      employees_config: {
        [EMP_A]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
        [EMP_B]: { sector: 'Portaria', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42 },
      },
      rest_mode: 'variable',
    });

    const ctx: PlanningContext = {
      answers,
      employees: [
        { id: EMP_A, display_name: 'Douglas', active: true },
        { id: EMP_B, display_name: 'Thaigo', active: true },
      ],
      availability: [],
      absences: [],
      vacations: [],
      existing: [],
      timezone: 'America/Sao_Paulo',
      setup_version: 1,
      rules: { daily: 504, weekly: 2520, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
    };

    // Douglas works Mon-Fri (2026-12-21..25); Thaigo works Wed-Sun (2026-12-23..27)
    const assignments = [
      ...['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) =>
        makeAssignment(EMP_A, shift, d, ctx.timezone),
      ),
      ...['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map((d) =>
        makeAssignment(EMP_B, shift, d, ctx.timezone),
      ),
    ];

    const target = assignments.find((a) => a.employee_id === EMP_A && a.date === '2026-12-21')!;
    const proposals = findSmartDayOffSwaps(target, assignments, ctx);
    const swap = proposals.find((p) => p.kind === 'day_off_swap');

    expect(swap).toBeDefined();
    expect(swap?.substituteEmployeeId).toBe(EMP_B);
    expect(swap?.generatesOvertime).toBe(false);
    expect(swap?.compensationDate).toBeDefined();

    const updated = applySmartSwap(assignments, swap!, ctx);
    const douglasDays = updated.filter((a) => a.employee_id === EMP_A).map((a) => a.date);
    const thaigoDays = updated.filter((a) => a.employee_id === EMP_B).map((a) => a.date);

    expect(douglasDays).not.toContain('2026-12-21');
    expect(douglasDays).toContain(swap!.compensationDate);
    expect(douglasDays.length).toBe(5);
    expect(thaigoDays).toContain('2026-12-21');
    expect(thaigoDays).not.toContain(swap!.compensationDate);
    expect(thaigoDays.length).toBe(5);
    // A direct sixth workday is not allowed even with short hours, but a compensated swap is.
    expect(findEligibleSubstitutes(target,assignments,ctx).find(c=>c.employeeId===EMP_B)?.eligible).toBe(false);
    // The bar's worker must actually be authorized for the target shift.
    ctx.answers.employee_shifts[EMP_B]=[];
    expect(findSmartDayOffSwaps(target,assignments,ctx)).toEqual([]);
  });

  it('recognizes employee confirmation phrases and day-off swap intents in Portuguese', () => {
    expect(isEmployeeScaleConfirmationMessage('CONFIRMO')).toBe(true);
    expect(isEmployeeScaleConfirmationMessage('Recebi!')).toBe(true);
    expect(isEmployeeScaleConfirmationMessage('Sim')).toBe(false);
    expect(isEmployeeScaleConfirmationMessage('OK')).toBe(false);
    expect(isEmployeeScaleConfirmationMessage('Preciso trocar minha folga de quinta')).toBe(false);
    expect(isDayOffSwapIntent('Preciso trocar minha folga de quinta')).toBe(true);
    expect(isDayOffSwapIntent('Quem pode cobrir o Douglas amanhã?')).toBe(true);
  });

  it('records WhatsApp confirmation in scale_shift_confirmations with 0 AI tokens', async () => {
    let upsertedRows: unknown[] = [];
    const admin = {
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          gte: () => chain,
          order: () => chain,
          limit: async () => ({
            data: [
              { id: 'shift-1', unit_id: UNIT_ID, starts_at: '2026-12-21T11:00:00Z' },
              { id: 'shift-2', unit_id: UNIT_ID, starts_at: '2026-12-22T11:00:00Z' },
            ],
            error: null,
          }),
          upsert: async (rows: unknown[]) => {
            if (table === 'scale_shift_confirmations') upsertedRows = rows;
            return { error: null };
          },
        };
        return chain;
      },
    } as unknown as SupabaseClient;

    const result = await tryConfirmEmployeeShiftsViaWhatsApp(admin, COMPANY_ID, EMP_A, 'Confirmo!');
    expect(result.handled).toBe(true);
    expect(result.confirmedCount).toBe(2);
    expect(upsertedRows.length).toBe(2);
    expect(result.reply).toContain('2 turno(s) publicado(s)');
  });

  it('notifies each active employee with only their own published shifts using CRM phone and skips missing phones', async () => {
    const sentMessages: Array<{ instance: string; phone: string; text: string }> = [];
    const makeClient = () =>
      ({
        rpc: async () => ({ data: true, error: null }),
        from: (table: string) => {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            in: () => chain,
            gte: () => chain,
            lte: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => {
              if (table === 'company_units') return { data: { name: 'Matriz', timezone: 'America/Sao_Paulo' }, error: null };
              if (table === 'whatsapp_instances') return { data: { id: 'inst-1', instance_name: 'escala-matriz', status: 'open' }, error: null };
              return { data: null, error: null };
            },
            then: (resolve: (v: unknown) => void) => {
              if (table === 'scale_shifts') {
                return resolve({
                  data: [
                    { id: 's1', employee_id: EMP_A, starts_at: '2026-12-21T11:00:00Z', ends_at: '2026-12-21T20:24:00Z', break_minutes: 60, status: 'published' },
                    { id: 's2', employee_id: EMP_NO_PHONE, starts_at: '2026-12-21T11:00:00Z', ends_at: '2026-12-21T20:24:00Z', break_minutes: 60, status: 'published' },
                  ],
                  error: null,
                });
              }
              if (table === 'scale_employees') {
                return resolve({
                  data: [
                    { id: EMP_A, display_name: 'Douglas', phone: '5511999998888', active: true, scale_crm_records: [{ notes: '', deleted_at: null }] },
                    { id: EMP_NO_PHONE, display_name: 'Carlos', phone: null, active: true, scale_crm_records: [{ notes: '', deleted_at: null }] },
                  ],
                  error: null,
                });
              }
              return resolve({ data: [], error: null });
            },
          };
          return chain;
        },
      }) as unknown as SupabaseClient;

    const client = makeClient();
    const res = await handleNotifyPublishedScale(
      new Request('https://app.test/scale/notify-published', {
        method: 'POST',
        body: JSON.stringify({
          company_id: COMPANY_ID,
          unit_id: UNIT_ID,
          period_start: '2026-12-21',
          period_end: '2026-12-27',
          confirmed: true,
        }),
      }),
      client,
      client,
      'manager-user',
      async (instance, phone, text) => {
        sentMessages.push({ instance, phone, text });
      },
    );

    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.sent_count).toBe(1);
    expect(body.data.skipped_no_phone).toEqual(['Carlos']);
    expect(sentMessages.length).toBe(1);
    expect(sentMessages[0]?.phone).toBe('5511999998888');
    expect(sentMessages[0]?.text).toContain('Douglas');
    expect(sentMessages[0]?.text).not.toContain('Carlos');
    expect(sentMessages[0]?.text).toContain('CONFIRMO');
  });

  it('returns live per-employee confirmations summary (confirmed, pending, no_phone)', async () => {
    const client = {
      rpc: async () => ({ data: true, error: null }),
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          gte: () => chain,
          lte: () => chain,
          order: () => chain,
          then: (resolve: (v: unknown) => void) => {
            if (table === 'scale_shifts') {
              return resolve({
                data: [
                  { id: 's1', employee_id: EMP_A, starts_at: '2026-12-21T11:00:00Z', status: 'published' },
                  { id: 's2', employee_id: EMP_B, starts_at: '2026-12-21T11:00:00Z', status: 'published' },
                  { id: 's3', employee_id: EMP_NO_PHONE, starts_at: '2026-12-21T11:00:00Z', status: 'published' },
                ],
                error: null,
              });
            }
            if (table === 'scale_employees') {
              return resolve({
                data: [
                  { id: EMP_A, display_name: 'Douglas', phone: '5511999998888', active: true, scale_crm_records: [{ notes: '', deleted_at: null }] },
                  { id: EMP_B, display_name: 'Thaigo', phone: '5511999997777', active: true, scale_crm_records: [{ notes: '', deleted_at: null }] },
                  { id: EMP_NO_PHONE, display_name: 'Carlos', phone: null, active: true, scale_crm_records: [{ notes: '', deleted_at: null }] },
                ],
                error: null,
              });
            }
            if (table === 'scale_shift_confirmations') {
              return resolve({
                data: [{ shift_id: 's1', employee_id: EMP_A, response: 'confirmed', message: 'Confirmo', responded_at: '2026-12-20T12:00:00Z' }],
                error: null,
              });
            }
            return resolve({ data: [], error: null });
          },
        };
        return chain;
      },
    } as unknown as SupabaseClient;

    const res = await handleScaleConfirmationsSummary(
      new Request(`https://app.test/scale/confirmations-summary?company_id=${COMPANY_ID}&unit_id=${UNIT_ID}&period_start=2026-12-21&period_end=2026-12-27`),
      client,
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.summary).toMatchObject({
      total_employees: 3,
      confirmed_count: 1,
      pending_count: 1,
      no_phone_count: 1,
    });
    expect(body.data.employees.find((e: { employee_id: string }) => e.employee_id === EMP_A)?.status).toBe('confirmed');
    expect(body.data.employees.find((e: { employee_id: string }) => e.employee_id === EMP_B)?.status).toBe('pending');
    expect(body.data.employees.find((e: { employee_id: string }) => e.employee_id === EMP_NO_PHONE)?.status).toBe('no_phone');
  });

  it('executes published swap via atomic RPC and notifies both employees only after commit', async () => {
    const TARGET_SHIFT_ID = '77777777-7777-4777-8777-777777777777';
    const COMP_SHIFT_ID = '88888888-8888-4888-8888-888888888888';
    const REQ_ID = '99999999-9999-4999-8999-999999999999';
    const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const sent: Array<{ phone: string; text: string }> = [];
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    let commit = true;

    const client = {
      rpc: async (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); return { data: name === 'has_company_access' || commit, error: null }; },
      from: (table: string) => {
        let eqId = '';
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (col: string, val: string) => {
            if (col === 'id') eqId = val;
            return chain;
          },
          in: () => chain,
          limit: () => chain,
          update: (payload: Record<string, unknown>) => {
            updates.push({ table, payload });
            return chain;
          },
          delete: () => chain,
          maybeSingle: async () => {
            if (table === 'scale_shifts' && eqId === TARGET_SHIFT_ID) {
              return { data: { id: TARGET_SHIFT_ID, employee_id: EMP_A, starts_at: '2026-12-21T11:00:00Z', ends_at: '2026-12-21T20:24:00Z', status: 'published' }, error: null };
            }
            if (table === 'scale_shifts' && eqId === COMP_SHIFT_ID) {
              return { data: { id: COMP_SHIFT_ID, employee_id: EMP_B, starts_at: '2026-12-26T11:00:00Z', ends_at: '2026-12-26T20:24:00Z', status: 'published' }, error: null };
            }
            if (table === 'company_units') return { data: { name: 'Matriz', timezone: 'America/Sao_Paulo' }, error: null };
            if (table === 'whatsapp_instances') return { data: { instance_name: 'escala-matriz', status: 'open' }, error: null };
            return { data: null, error: null };
          },
          then: (resolve: (v: unknown) => void) => {
            if (table === 'scale_employees') {
              return resolve({
                data: [
                  { id: EMP_A, display_name: 'Douglas', phone: '5511999998888' },
                  { id: EMP_B, display_name: 'Thaigo', phone: '5511999997777' },
                ],
                error: null,
              });
            }
            return resolve({ data: null, error: null });
          },
        };
        return chain;
      },
    } as unknown as SupabaseClient;

    const execute = () => handleExecutePublishedSwap(
      new Request('https://app.test/scale/execute-swap', {
        method: 'POST',
        body: JSON.stringify({
          company_id: COMPANY_ID,
          unit_id: UNIT_ID,
          target_shift_id: TARGET_SHIFT_ID,
          substitute_employee_id: EMP_B,
          compensation_shift_id: COMP_SHIFT_ID,
          request_id: REQ_ID,
          notify_whatsapp: true,
          confirmed: true,
        }),
      }),
      client,
      client,
      'manager-user',
      async (_inst, phone, text) => {
        sent.push({ phone, text });
      },
    );

    const res = await execute();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data.swapped).toBe(true);
    expect(body.data.compensated).toBe(true);
    expect(body.data.notified_count).toBe(2);
    expect(sent.length).toBe(2);
    expect(updates).toEqual([]);
    expect(calls.find(c => c.name === 'execute_scale_published_swap')?.args).toMatchObject({
      p_company_id: COMPANY_ID, p_unit_id: UNIT_ID, p_target_shift_id: TARGET_SHIFT_ID,
      p_original_employee_id: EMP_A, p_substitute_employee_id: EMP_B,
      p_compensation_shift_id: COMP_SHIFT_ID, p_request_id: REQ_ID,
    });
    commit = false;
    sent.length = 0;
    const refused = await execute();
    expect(refused.status).toBe(409);
    expect(updates).toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe('data explícita de solicitação WhatsApp',()=>{
 it('não interpreta falta de data como próximo turno',()=>expect(requestedSwapDate('Preciso trocar meu turno','2026-12-17')).toBeNull());
 it('respeita sexta-feira e amanhã',()=>{expect(requestedSwapDate('Trocar meu turno de sexta','2026-12-17')).toBe('2026-12-18');expect(requestedSwapDate('Preciso faltar amanhã','2026-12-17')).toBe('2026-12-18');});
 it('valida dia, mês e ano sem escolher entre datas ambíguas',()=>{expect(requestedSwapDate('Trocar dia 22/12/2026','2026-12-17')).toBe('2026-12-22');expect(requestedSwapDate('Trocar 31/02/2027','2026-12-17')).toBeNull();expect(requestedSwapDate('terça ou quinta','2026-12-17')).toBeNull();});
});
