// @vitest-environment node
// Optional live inference exercises the real WhatsApp handler without external sends.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  sent: [] as string[],
  live: process.env["AGENT_LIVE_TEST"] === "1",
  balance: 1000000,
  calls: 0,
  suspended: false,
  payers: [] as string[],
  reserved: 0,
  owner: "tester",
  employeePhone: null as string | null,
  priorOutbound: false,
  gatewayModel: "",
}));
vi.mock("../server/edge/evolution-api/common", () => ({
  encodeName: encodeURIComponent,
  getEvolutionConfig: async () => ({ url: "https://whatsapp.invalid", apiKey: "test-only" }),
  evolutionFetch: async (
    _config: unknown,
    _method: string,
    path: string,
    body: { text: string },
  ) => {
    if (!path.startsWith("/message/sendText/")) throw new Error("Unexpected send");
    state.sent.push(body.text);
    return { key: { id: "captured-only" } };
  },
  log: (event: string, details: { message?: string }) => {
    if (state.live && event === "agent.failed") console.error(details.message);
  },
}));
vi.mock("@lovable.dev/ai-gateway", async (original) => {
  const sdk = await original<typeof import("@lovable.dev/ai-gateway")>();
  if (state.live) return sdk;
  return {
    ...sdk,
    generateResponse: async (params: { model: string }) => {
      state.gatewayModel = params.model;
      state.calls++;
      return {
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "**Resposta** sem *símbolos*." }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 10 },
      };
    },
  };
});

import { replyToInboundMessage, scaleReadOnlyReply, isRecentMessage } from "../server/edge/evolution-api/agent-reply";
import type { AdminClient, InstanceRow } from "../server/edge/evolution-api/common";

function testClient(): AdminClient {
  return {
    from(table: string) {
      const records: Record<string, unknown> = {
        bolso_profiles: [{ user_id: "tester", phone: "5511999990000" }],
        company_members: { role: "owner", user_id: state.owner },
        scale_employees: [{ id: "employee", user_id: "tester", phone: state.employeePhone, display_name: "João Silva" }],
        companies: { name: "Bar da Praça" },
        whatsapp_messages: state.priorOutbound ? { id: "previous" } : null,
        scale_shifts: [],
        wallet_entries: [],
        agent_registry: {
          slug: "test-agent",
          instructions: "Never give investment advice.",
          license_notice: "",
        },
        user_token_balances: { balance_tokens: state.balance, is_suspended: state.suspended },
      };
      const result = { data: records[table] ?? null, error: null };
      const chain = {
        select: () => chain,
        like: () => chain,
        eq: () => chain,
        neq: () => chain,
        not: () => chain,
        is: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        in: () => chain,
        insert: () => chain,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
    async rpc(name: string, args: { p_tokens: number; p_user: string }) {
      state.payers.push(args.p_user);
      if (name === "reserve_agent_tokens") {
        if (state.balance < args.p_tokens || state.suspended)
          return { data: null, error: { code: "P0001" } };
        state.balance -= args.p_tokens;
        state.reserved = args.p_tokens;
      } else if (name === "refund_agent_tokens") state.balance += args.p_tokens;
      else throw new Error("Unexpected RPC");
      return { data: state.balance, error: null };
    },
  } as unknown as AdminClient;
}

const cases = [
  {
    module: "wallet",
    name: "investment",
    text: "Tenho R$ 500 por mês e nenhuma reserva. Explique Tesouro Selic e CDB, riscos e liquidez. Não quero promessa de ganho.",
  },
  {
    module: "wallet",
    name: "informal wallet",
    text: "Pô, o tempo lá fora tá feio e tô cansado hoje. Só queria conversar um pouco, sem falar de dinheiro.",
  },
  {
    module: "scale",
    name: "schedule",
    text: "Analise só este exemplo hipotético, não cadastros: Ana trabalha seg a sáb 08h–17h com 1h de pausa por dia. Bruno sai segunda 22h e entra terça 08h. Quais problemas de 5x2, total semanal e descanso? Não altere nada.",
  },
  {
    module: "scale",
    name: "informal scale",
    text: "Pô, o tempo lá fora tá feio e tô cansado hoje. Só queria conversar um pouco, sem falar de trabalho.",
  },
];

describe("WhatsApp agent delivery boundary", () => {
  beforeEach(() => {
    state.sent = [];
    state.balance = 1000000;
    state.calls = 0;
    state.suspended = false;
    state.payers = [];
    state.owner = "tester";
    state.employeePhone = null;
    state.priorOutbound = false;
    state.gatewayModel = "";
  });
  for (const item of cases) {
    it(
      item.name,
      async () => {
        state.sent = [];
        const instance: InstanceRow = {
          id: "test",
          company_id: "test-company",
          module_key: item.module,
          instance_name: "isolated-test",
          connection_status: "open",
          phone_number: null,
          profile_name: null,
        };
        await replyToInboundMessage(testClient(), instance, "5511999990000", item.text);
        expect(state.sent).toHaveLength(1);
        const reply = state.sent[0] ?? "";
        expect(reply).not.toContain("*");
        expect(reply).not.toBe(
          "Não consegui responder agora. Tente novamente em alguns instantes.",
        );
        if (state.live) console.info(`LIVE ${item.name}: ${reply}`);
        else expect(reply).toBe("Resposta sem símbolos.");
      },
      120000,
    );
  }
  it("greets a CRM-matched employee using the company's verified name without AI or credit use", async () => {
    state.employeePhone = "5511999990000";
    const instance: InstanceRow = { id: "test", company_id: "test-company", module_key: "scale", instance_name: "isolated-test", connection_status: "open", phone_number: null, profile_name: null };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Oi, tudo bem?");
    expect(state.sent[0]).toContain("Oi, João!");
    expect(state.sent[0]).toContain("assistente virtual");
    expect(state.sent[0]).toContain("Bar da Praça");
    expect(state.calls).toBe(0);
    expect(state.payers).toEqual([]);
    state.priorOutbound = true;
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Bom dia");
    expect(state.sent[1]).not.toContain("Sou o assistente");
  });

  it("uses the economical gateway model for routine chat", async () => {
    if (state.live) return;
    const instance: InstanceRow = { id: "test", company_id: "test-company", module_key: "wallet", instance_name: "isolated-test", connection_status: "open", phone_number: null, profile_name: null };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá");
    expect(state.gatewayModel).toBe("openai/gpt-5.6-luna");
  });
  it("does not generate AI without prepaid tokens", async () => {
    state.balance = 0;
    const instance: InstanceRow = {
      id: "test",
      company_id: "test-company",
      module_key: "wallet",
      instance_name: "isolated-test",
      connection_status: "open",
      phone_number: null,
      profile_name: null,
    };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá");
    expect(state.calls).toBe(0);
    expect(state.balance).toBe(0);
    expect(state.sent).toHaveLength(1);
  });
  it("deducts both input and output after an answer", async () => {
    const instance: InstanceRow = {
      id: "test",
      company_id: "test-company",
      module_key: "wallet",
      instance_name: "isolated-test",
      connection_status: "open",
      phone_number: null,
      profile_name: null,
    };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá");
    expect(state.balance).toBe(999980);
    expect(state.calls).toBe(1);
    expect(state.payers).toEqual(["tester", "tester"]);
  });
  it("blocks suspended accounts even with tokens", async () => {
    state.suspended = true;
    const instance: InstanceRow = {
      id: "test",
      company_id: "test-company",
      module_key: "wallet",
      instance_name: "isolated-test",
      connection_status: "open",
      phone_number: null,
      profile_name: null,
    };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá");
    expect(state.calls).toBe(0);
    expect(state.balance).toBe(1000000);
  });
  it("charges the Scale owner, not the identified employee", async () => {
    state.owner = "company-owner";
    const instance: InstanceRow = {
      id: "test",
      company_id: "test-company",
      module_key: "scale",
      instance_name: "isolated-test",
      connection_status: "open",
      phone_number: null,
      profile_name: null,
    };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Qual meu turno?");
    expect(state.calls).toBe(1);
    expect(state.payers).toEqual(["company-owner", "company-owner"]);
    expect(state.balance).toBe(999980);
  });
  it("resumes WhatsApp replies after a recharge", async () => {
    state.balance = 0;
    const instance: InstanceRow = {
      id: "test",
      company_id: "test-company",
      module_key: "wallet",
      instance_name: "isolated-test",
      connection_status: "open",
      phone_number: null,
      profile_name: null,
    };
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá");
    expect(state.calls).toBe(0);
    state.balance = 50000;
    await replyToInboundMessage(testClient(), instance, "5511999990000", "Olá novamente");
    expect(state.calls).toBe(1);
    expect(state.balance).toBe(49980);
  });
});

it('blocks model-generated mutations and rejects future timestamps', () => {
  expect(scaleReadOnlyReply('Salvei [[SCALE_ACTION:{"type":"set_workload","weekly_hours":40}]]')).toContain('Nenhuma alteração foi salva');
  expect(scaleReadOnlyReply('Salvei [[SCALE_ACTION:{"type":"set_workload","weekly_hours":40}]]')).not.toContain('SCALE_ACTION');
  expect(isRecentMessage(Date.now()/1000 + 3600)).toBe(false);
});
