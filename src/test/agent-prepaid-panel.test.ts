// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ balance: 0, calls: 0, usage: 0, claims: new Set<string>(), fiscalLoads: 0 }));
vi.mock("../server/edge/shared/fiscal-reform-context", async (original) => {
  const actual = await original<typeof import("../server/edge/shared/fiscal-reform-context")>();
  return { ...actual, loadFiscalReformSnapshot: async () => {
    state.fiscalLoads++;
    return { sources: [], checkedAt: "2027-01-01T12:00:00Z" };
  } };
});
vi.mock("../server/edge/_shim", () => ({
  Deno: { env: { get: () => "test-only" } },
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "payer" } }, error: null }) },
    from: (table: string) => {
      // Legacy quotas must not prevent spending an explicitly recharged balance.
      if (table === "user_subscriptions") throw new Error("Legacy quota queried");
      let result: { data: unknown; error: { code: string } | null } = { data: null, error: null };
      if (table === "agent_registry")
        result.data = {
          slug: "finance",
          category: "accounting",
          display_name: "Bolso",
          license_notice: "",
        };
      if (table === "wallet_entries") result.data = [];
      if (table === "user_token_balances")
        result.data = { balance_tokens: state.balance, is_suspended: false };
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        gte: () => chain,
        insert: (row: { request_id?: string }) => {
          if (table === "agent_request_claims" && row.request_id) {
            if (state.claims.has(row.request_id)) result = { data: null, error: { code: "23505" } };
            else state.claims.add(row.request_id);
          }
          if (table === "agent_usage") state.usage++;
          return chain;
        },
        delete: () => chain,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
    rpc: async (name: string, args: { p_tokens: number }) => {
      if (name === "reserve_agent_tokens") {
        if (state.balance < args.p_tokens) return { error: { code: "P0001" }, data: null };
        state.balance -= args.p_tokens;
      } else if (name === "refund_agent_tokens") state.balance += args.p_tokens;
      return { error: null, data: state.balance };
    },
  }),
}));
vi.mock("@lovable.dev/ai-gateway", async (original) => {
  const sdk = await original<typeof import("@lovable.dev/ai-gateway")>();
  return {
    ...sdk,
    generateResponse: async () => {
      state.calls++;
      return {
        output: [
          { type: "message", content: [{ type: "output_text", text: "Seu resumo financeiro." }] },
        ],
        usage: { input_tokens: 1200, output_tokens: 300 },
      };
    },
  };
});
import { handler } from "../server/edge/run-agent/index";

function request(id: string, message = "Me ajude com meus gastos.", history: unknown[] = []) {
  return new Request("http://localhost/api/public/fn/run-agent", {
    method: "POST",
    headers: { Authorization: "Bearer test-only", "Content-Type": "application/json" },
    body: JSON.stringify({
      request_id: id,
      agent_slug: "finance",
      module_context: "bolso",
      message,
      history,
    }),
  });
}
describe("panel prepaid agent transport", () => {
  beforeEach(() => {
    state.balance = 0;
    state.calls = 0;
    state.usage = 0;
    state.fiscalLoads = 0;
    state.claims.clear();
    vi.stubEnv("LOVABLE_API_KEY", "test-only");
  });
  it("blocks requests before inference when saldo is zero", async () => {
    const result = await handler(request("empty"));
    expect(result.status).toBe(402);
    expect(state.calls).toBe(0);
    expect(state.balance).toBe(0);
  });
  it("a recharged balance permits use and subtracts full token consumption", async () => {
    expect((await handler(request("before"))).status).toBe(402);
    state.balance = 50000;
    const result = await handler(request("after"));
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(body.tokens_used).toBe(1500);
    expect(body.remaining_tokens).toBe(48500);
    expect(state.balance).toBe(48500);
    expect(state.calls).toBe(1);
    expect(state.usage).toBe(1);
  });
  it("keeps fiscal follow-ups in verified, read-only mode on the web", async () => {
    state.balance = 50000;
    const result = await handler(request("fiscal-follow-up", "E o MEI?", [
      { role: "assistant", content: "Consulta às páginas oficiais: 01/01/2027" },
    ]));
    expect(result.status).toBe(200);
    expect(state.fiscalLoads).toBe(1);
    expect((await result.json()).reply).toContain("Não consegui consultar as fontes oficiais");
  });
  it("does not generate twice for the same request identifier", async () => {
    state.balance = 50000;
    expect((await handler(request("same"))).status).toBe(200);
    expect((await handler(request("same"))).status).toBe(409);
    expect(state.calls).toBe(1);
    expect(state.balance).toBe(48500);
  });
});
