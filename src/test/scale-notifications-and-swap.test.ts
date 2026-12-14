import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setupAnswersSchema } from '../lib/scale-setup';
import { makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { applySmartSwap, findSmartDayOffSwaps } from '../lib/scale-substitutes';
import {
  handleNotifyPublishedScale,
  isEmployeeScaleConfirmationMessage,
  isDayOffSwapIntent,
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
  });

  it('recognizes employee confirmation phrases and day-off swap intents in Portuguese', () => {
    expect(isEmployeeScaleConfirmationMessage('CONFIRMO')).toBe(true);
    expect(isEmployeeScaleConfirmationMessage('Recebi!')).toBe(true);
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
});
