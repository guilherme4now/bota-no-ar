import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { corsHeadersFor, withCors } from "@/server/edge/_cors";
import { isPrivateAssetPath } from "@/lib/protege/privacy";

const mockAdminState = {
  companiesError: null as { message: string } | null,
  companiesThrows: false,
  insertedEvents: new Set<string>(),
  claimError: null as { code?: string; message: string } | null,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcError: null as { message: string } | null,
  subscriptionUpsertError: null as { message: string } | null,
  memberships: [{ company_id: "comp-1" }] as Array<{ company_id: string }>,
};

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === "companies") {
        return {
          select: () => ({
            limit: async () => {
              if (mockAdminState.companiesThrows) throw new Error("ECONNREFUSED");
              return { data: mockAdminState.companiesError ? null : [{ id: "c1" }], error: mockAdminState.companiesError };
            },
          }),
        };
      }
      if (table === "stripe_webhook_events") {
        return {
          insert: async (row: { event_id?: string }) => {
            if (mockAdminState.claimError) return { error: mockAdminState.claimError };
            const id = String(row?.event_id ?? "");
            if (mockAdminState.insertedEvents.has(id)) {
              return { error: { code: "23505", message: "duplicate key value violates unique constraint" } };
            }
            mockAdminState.insertedEvents.add(id);
            return { error: null };
          },
        };
      }
      if (table === "company_members") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                limit: async () => ({ data: mockAdminState.memberships, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "company_modules") {
        return {
          upsert: async () => ({ error: null }),
        };
      }
      if (table === "user_subscriptions") {
        return {
          upsert: async () => ({ error: mockAdminState.subscriptionUpsertError }),
          update: () => ({
            eq: async () => ({ error: mockAdminState.subscriptionUpsertError }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { balance_tokens: 100 }, error: null }),
          }),
        }),
        upsert: async () => ({ error: null }),
        insert: async () => ({ error: null }),
      };
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      mockAdminState.rpcCalls.push({ fn, args });
      return { data: null, error: mockAdminState.rpcError };
    },
  },
}));

function signStripe(payload: string, secret: string, ts = Math.floor(Date.now() / 1000), extraV1?: string) {
  const sig = createHmac("sha256", secret).update(`${ts}.${payload}`, "utf8").digest("hex");
  return extraV1 ? `t=${ts},v1=${extraV1},v1=${sig}` : `t=${ts},v1=${sig}`;
}

describe("QA Suite — CORS, Health, Auth, Authorization, Webhooks, Concurrency & Tenant Isolation", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_ANON_KEY: "sb_anon_test",
      SUPABASE_SERVICE_ROLE_KEY: "sb_service_test",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret_123",
      ABACATEPAY_WEBHOOK_SECRET: "abacate_secret_123",
    };
    mockAdminState.companiesError = null;
    mockAdminState.companiesThrows = false;
    mockAdminState.insertedEvents.clear();
    mockAdminState.claimError = null;
    mockAdminState.rpcCalls = [];
    mockAdminState.rpcError = null;
    mockAdminState.subscriptionUpsertError = null;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("1. CORS Allowlist & Security Headers", () => {
    it("allows trusted origins and never emits wildcard *", () => {
      for (const origin of [
        "https://atentai.com.br",
        "https://www.atentai.com.br",
        "https://bota-no-ar.lovable.app",
        "http://localhost:5173",
      ]) {
        const req = new Request("https://atentai.com.br/api/public/fn/atentai-api", {
          headers: { origin },
        });
        const headers = corsHeadersFor(req);
        expect(headers["Access-Control-Allow-Origin"]).toBe(origin);
        expect(headers["Vary"]).toBe("Origin");
      }
    });

    it("blocks untrusted origins and strips any pre-existing wildcard", () => {
      const req = new Request("https://atentai.com.br/api/public/fn/atentai-api", {
        headers: { origin: "https://evil-attacker.example.com" },
      });
      const base = new Response("ok", { headers: { "Access-Control-Allow-Origin": "*" } });
      const wrapped = withCors(base, req);
      expect(wrapped.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(wrapped.headers.get("Vary")).toBe("Origin");
    });
  });

  describe("2. Health Check (/api/public/health)", () => {
    it("returns 200 ok with no-store when env and DB are healthy", async () => {
      const { Route } = await import("@/routes/api/public/health");
      const getHandler = (Route.options.server as any).handlers.GET;
      const res: Response = await getHandler();
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(body.status).toBe("ok");
      expect(body.checks.database).toBe("ok");
    });

    it("returns 503 degraded when DB returns an error or throws network failure", async () => {
      const { Route } = await import("@/routes/api/public/health");
      const getHandler = (Route.options.server as any).handlers.GET;

      mockAdminState.companiesError = { message: "connection timeout" };
      const resErr: Response = await getHandler();
      expect(resErr.status).toBe(503);

      mockAdminState.companiesError = null;
      mockAdminState.companiesThrows = true;
      const resThrow: Response = await getHandler();
      expect(resThrow.status).toBe(503);
      expect((await resThrow.json()).status).toBe("degraded");
    });

    it("returns 503 when required env vars are missing", async () => {
      delete process.env["SUPABASE_SERVICE_ROLE_KEY"];
      const { Route } = await import("@/routes/api/public/health");
      const getHandler = (Route.options.server as any).handlers.GET;
      const res: Response = await getHandler();
      const body = await res.json();
      expect(res.status).toBe(503);
      expect(body.checks.env).toBe("missing");
    });
  });

  describe("3. Authentication & Authorization (platform-integrations & whatsapp-webhook)", () => {
    it("rejects unauthenticated, malformed Bearer, and wrong HTTP methods on platform-integrations", async () => {
      const { handler } = await import("@/server/edge/platform-integrations/index");

      const postRes = await handler(new Request("https://atentai.com.br/api/public/fn/platform-integrations", { method: "POST" }));
      expect(postRes.status).toBe(405);

      const noAuthRes = await handler(new Request("https://atentai.com.br/api/public/fn/platform-integrations"));
      expect(noAuthRes.status).toBe(401);

      const badSchemeRes = await handler(
        new Request("https://atentai.com.br/api/public/fn/platform-integrations", {
          headers: { Authorization: "Basic dGVzdDp0ZXN0" },
        }),
      );
      expect(badSchemeRes.status).toBe(401);
    });

    it("returns 401 (not 500) when session JWT is expired on platform-integrations", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "PGRST301", message: "JWT expired" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const { handler } = await import("@/server/edge/platform-integrations/index");
      const res = await handler(
        new Request("https://atentai.com.br/api/public/fn/platform-integrations", {
          headers: { Authorization: "Bearer expired.jwt.token" },
        }),
      );
      expect(res.status).toBe(401);
    });

    it("returns 403 for authenticated non-admin user on platform-integrations", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify(false), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const { handler } = await import("@/server/edge/platform-integrations/index");
      const res = await handler(
        new Request("https://atentai.com.br/api/public/fn/platform-integrations", {
          headers: { Authorization: "Bearer valid.user.token" },
        }),
      );
      expect(res.status).toBe(403);
    });

    it("returns 410 for legacy whatsapp-webhook with allowlisted CORS", async () => {
      const { handler } = await import("@/server/edge/whatsapp-webhook/index");
      const res = await handler(
        new Request("https://atentai.com.br/api/public/fn/whatsapp-webhook", {
          method: "POST",
          headers: { origin: "https://evil.example.com" },
        }),
      );
      expect(res.status).toBe(410);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });
  });

  describe("4. Stripe Webhook — Signatures, Rotation, Idempotency, Concurrency & Errors", () => {
    it("rejects missing secret (503), invalid signature (400), expired timestamp (400), and missing event.id (400)", async () => {
      const { Route } = await import("@/routes/api/public/stripe/webhook");
      const post = (Route.options.server as any).handlers.POST;

      // Invalid signature
      const badSigRes: Response = await post({
        request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": "t=123,v1=deadbeef" },
          body: JSON.stringify({ id: "evt_1", type: "checkout.session.completed" }),
        }),
      });
      expect(badSigRes.status).toBe(400);

      // Expired timestamp (> 300s)
      const payload = JSON.stringify({ id: "evt_old", type: "checkout.session.completed" });
      const oldTs = Math.floor(Date.now() / 1000) - 600;
      const expiredRes: Response = await post({
        request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": signStripe(payload, "whsec_test_secret_123", oldTs) },
          body: payload,
        }),
      });
      expect(expiredRes.status).toBe(400);

      // Valid signature but empty object missing event.id / event.type
      const emptyPayload = JSON.stringify({});
      const missingIdRes: Response = await post({
        request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": signStripe(emptyPayload, "whsec_test_secret_123") },
          body: emptyPayload,
        }),
      });
      expect(missingIdRes.status).toBe(400);

      // Missing env secret
      delete process.env["STRIPE_WEBHOOK_SECRET"];
      const noSecretRes: Response = await post({
        request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
          method: "POST",
          body: payload,
        }),
      });
      expect(noSecretRes.status).toBe(503);
    });

    it("accepts rotated multi-v1 Stripe signatures and prevents double-credit on concurrent deliveries", async () => {
      const { Route } = await import("@/routes/api/public/stripe/webhook");
      const post = (Route.options.server as any).handlers.POST;

      const payload = JSON.stringify({
        id: "evt_concurrent_1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_1",
            metadata: { user_id: "user-1", kind: "token_pack", pack_id: "starter", tokens: "50000" },
          },
        },
      });
      const sig = signStripe(payload, "whsec_test_secret_123", Math.floor(Date.now() / 1000), "0000000000000000000000000000000000000000000000000000000000000000");

      const [r1, r2] = await Promise.all([
        post({
          request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
            method: "POST",
            headers: { "stripe-signature": sig },
            body: payload,
          }),
        }),
        post({
          request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
            method: "POST",
            headers: { "stripe-signature": sig },
            body: payload,
          }),
        }),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const bodies = await Promise.all([r1.json(), r2.json()]);
      expect(bodies.some((b) => b.duplicate === true)).toBe(true);
      // Atomic recharge must have been called strictly ONCE!
      expect(mockAdminState.rpcCalls).toHaveLength(1);
      expect(mockAdminState.rpcCalls[0]).toMatchObject({
        fn: "admin_recharge_tokens",
        args: { p_user: "user-1", p_tokens: 50000 },
      });
    });

    it("returns 500 when subscription activation DB write fails so Stripe retries", async () => {
      const { Route } = await import("@/routes/api/public/stripe/webhook");
      const post = (Route.options.server as any).handlers.POST;

      mockAdminState.subscriptionUpsertError = { message: "deadlock detected" };
      const payload = JSON.stringify({
        id: "evt_sub_fail_1",
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_sub_1",
            metadata: { user_id: "user-1", kind: "subscription", plan_key: "scale" },
          },
        },
      });

      const res: Response = await post({
        request: new Request("https://atentai.com.br/api/public/stripe/webhook", {
          method: "POST",
          headers: { "stripe-signature": signStripe(payload, "whsec_test_secret_123") },
          body: payload,
        }),
      });
      expect(res.status).toBe(500);
    });
  });

  describe("5. PIX Webhook (AbacatePay) — Auth, Validation, Idempotency & DB Failure", () => {
    it("rejects wrong secret (401), missing eventId (400), and deduplicates replays", async () => {
      const { Route } = await import("@/routes/api/public/pix/webhook");
      const post = (Route.options.server as any).handlers.POST;

      const unauth: Response = await post({
        request: new Request("https://atentai.com.br/api/public/pix/webhook?webhookSecret=wrong", {
          method: "POST",
          body: JSON.stringify({ id: "pix_1", event: "billing.paid" }),
        }),
      });
      expect(unauth.status).toBe(401);

      const missingId: Response = await post({
        request: new Request("https://atentai.com.br/api/public/pix/webhook", {
          method: "POST",
          headers: { "x-webhook-secret": "abacate_secret_123", "Content-Type": "application/json" },
          body: JSON.stringify({ event: "billing.paid", data: {} }),
        }),
      });
      expect(missingId.status).toBe(400);

      const validBody = JSON.stringify({
        id: "pix_evt_1",
        event: "billing.paid",
        data: {
          billing: {
            id: "bill_1",
            metadata: { user_id: "user-2", kind: "token_pack", item_id: "pro", tokens: "500000" },
          },
        },
      });

      const ok1: Response = await post({
        request: new Request("https://atentai.com.br/api/public/pix/webhook", {
          method: "POST",
          headers: { "x-webhook-secret": "abacate_secret_123", "Content-Type": "application/json" },
          body: validBody,
        }),
      });
      expect(ok1.status).toBe(200);
      expect(mockAdminState.rpcCalls).toHaveLength(1);

      const dup: Response = await post({
        request: new Request("https://atentai.com.br/api/public/pix/webhook", {
          method: "POST",
          headers: { "x-webhook-secret": "abacate_secret_123", "Content-Type": "application/json" },
          body: validBody,
        }),
      });
      expect(dup.status).toBe(200);
      expect((await dup.json()).duplicate).toBe(true);
      expect(mockAdminState.rpcCalls).toHaveLength(1);
    });
  });

  describe("6. Cross-Tenant Isolation & Upload Path Security (Protege)", () => {
    it("blocks cross-client paths, path traversal, and non-UUID segments", () => {
      const userA = "11111111-1111-4111-8111-111111111111";
      const userB = "22222222-2222-4222-8222-222222222222";
      const assetId = "33333333-3333-4333-8333-333333333333";
      const fileId = "44444444-4444-4444-8444-444444444444";

      expect(isPrivateAssetPath(`${userA}/${assetId}/${fileId}`, userA, assetId)).toBe(true);
      expect(isPrivateAssetPath(`${userB}/${assetId}/${fileId}`, userA, assetId)).toBe(false);
      expect(isPrivateAssetPath(`${userA}/../${userB}/${fileId}`, userA, assetId)).toBe(false);
      expect(isPrivateAssetPath(`${userA}/${assetId}/evil.pdf`, userA, assetId)).toBe(false);
      expect(isPrivateAssetPath("", userA, assetId)).toBe(false);
    });
  });
});
