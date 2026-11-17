// @vitest-environment node
// Optional live inference exercises the real WhatsApp handler without external sends.
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ sent: [] as string[], live: process.env['AGENT_LIVE_TEST'] === '1' }));
vi.mock('../server/edge/evolution-api/common', () => ({
  encodeName: encodeURIComponent,
  getEvolutionConfig: async () => ({ url: 'https://whatsapp.invalid', apiKey: 'test-only' }),
  evolutionFetch: async (_config: unknown, _method: string, path: string, body: { text: string }) => {
    if (!path.startsWith('/message/sendText/')) throw new Error('Unexpected send');
    state.sent.push(body.text);
    return { key: { id: 'captured-only' } };
  },
  log: (event: string, details: { message?: string }) => { if (state.live && event === 'agent.failed') console.error(details.message); },
}));
vi.mock('@lovable.dev/ai-gateway', async (original) => {
  if (state.live) return original();
  return { generateResponse: async () => ({ output: [{ type: 'message', content: [{ type: 'output_text', text: '**Resposta** sem *símbolos*.' }] }], usage: { input_tokens: 10, output_tokens: 10 } }) };
});

import { replyToInboundMessage } from '../server/edge/evolution-api/agent-reply';
import type { AdminClient, InstanceRow } from '../server/edge/evolution-api/common';

function testClient(): AdminClient {
  return {
    from(table: string) {
      const records: Record<string, unknown> = {
        bolso_profiles: [{ user_id: 'tester', phone: '5511999990000' }],
        company_members: { role: 'owner', user_id: 'tester' },
        scale_employees: [{ id: 'employee', user_id: 'tester' }],
        scale_shifts: [], wallet_entries: [],
        agent_registry: { slug: 'test-agent', instructions: 'Never give investment advice.', license_notice: '' },
      };
      const result = { data: records[table] ?? null, error: null };
      const chain = {
        select: () => chain, like: () => chain, eq: () => chain, is: () => chain,
        gte: () => chain, order: () => chain, limit: () => chain, in: () => chain,
        insert: () => chain, maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
  } as unknown as AdminClient;
}

const cases = [
  { module: 'wallet', name: 'investment', text: 'Tenho R$ 500 por mês e nenhuma reserva. Explique Tesouro Selic e CDB, riscos e liquidez. Não quero promessa de ganho.' },
  { module: 'wallet', name: 'informal wallet', text: 'Pô, o tempo lá fora tá feio e tô cansado hoje. Só queria conversar um pouco, sem falar de dinheiro.' },
  { module: 'scale', name: 'schedule', text: 'Analise só este exemplo hipotético, não cadastros: Ana trabalha seg a sáb 08h–17h com 1h de pausa por dia. Bruno sai segunda 22h e entra terça 08h. Quais problemas de 5x2, total semanal e descanso? Não altere nada.' },
  { module: 'scale', name: 'informal scale', text: 'Pô, o tempo lá fora tá feio e tô cansado hoje. Só queria conversar um pouco, sem falar de trabalho.' },
];

describe('WhatsApp agent delivery boundary', () => {
  for (const item of cases) {
    it(item.name, async () => {
      state.sent = [];
      const instance: InstanceRow = { id: 'test', company_id: 'test-company', module_key: item.module, instance_name: 'isolated-test', connection_status: 'open', phone_number: null, profile_name: null };
      await replyToInboundMessage(testClient(), instance, '5511999990000', item.text);
      expect(state.sent).toHaveLength(1);
      const reply = state.sent[0] ?? '';
      expect(reply).not.toContain('*');
      expect(reply).not.toBe('Não consegui responder agora. Tente novamente em alguns instantes.');
      if (state.live) console.info(`LIVE ${item.name}: ${reply}`);
      else expect(reply).toBe('Resposta sem símbolos.');
    }, 120000);
  }
});