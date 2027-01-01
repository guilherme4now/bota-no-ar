// @ts-nocheck
import { Deno } from "../_shim";
import { createClient } from "../_shim";
import { corsHeadersFor } from "../_cors";
import { mpConfig, mpReady, requestedMpMode } from "@/lib/billing/mercadopago.server";

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  Vary: "Origin",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

type IntegrationStatus = {
  key: "openai" | "evolution" | "stripe" | "mercadopago" | "nfse_signer";
  label: string;
  configured: boolean;
  http_status: number | null;
  gateway_ready?: boolean;
  mode?: string;
};

function respond(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

async function probe(url: string, headers: Record<string, string>): Promise<number | null> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    return res.status;
  } catch {
    return null;
  }
}

async function integrationStatus(): Promise<IntegrationStatus[]> {
  const serviceClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const getSecret = async (key: string): Promise<string | undefined> => {
    const envValue = Deno.env.get(key);
    if (envValue) return envValue;
    const { data } = await serviceClient.from("app_secrets").select("value").eq("key", key).maybeSingle();
    return data?.value ?? undefined;
  };

  const openaiKey = await getSecret("OPENAI_API_KEY");
  const evolutionUrl = await getSecret("EVOLUTION_API_URL");
  const evolutionKey = await getSecret("EVOLUTION_API_KEY");
  const stripeKey = await getSecret("STRIPE_SECRET_KEY");
  const nfseSignerUrl = await getSecret("NFSE_SIGNER_URL");
  const nfseSignerToken = await getSecret("NFSE_SIGNER_TOKEN");
  const nfseCertKey = await getSecret("NFSE_CERT_ENCRYPTION_KEY");

  const openaiStatus = openaiKey
    ? await probe("https://api.openai.com/v1/models", { Authorization: `Bearer ${openaiKey}` })
    : null;
  const evolutionStatus = evolutionUrl && evolutionKey
    ? await probe(`${evolutionUrl.replace(/\/$/, "")}/instance/fetchInstances`, { apikey: evolutionKey })
    : null;
  const stripeStatus = stripeKey
    ? await probe("https://api.stripe.com/v1/account", { Authorization: `Bearer ${stripeKey}` })
    : null;
  const nfseConfigured = Boolean(nfseSignerUrl && nfseSignerToken && nfseCertKey);
  const nfseStatus = nfseConfigured
    ? await probe(`${nfseSignerUrl!.replace(/\/$/, "")}/health`, {})
    : null;

  const mpMode=requestedMpMode();
  const mp=mpMode?mpConfig(mpMode):null;
  // No provider request: readiness is the combined, fail-closed DB/secret contract.
  const mpCheckoutReady=mpMode?await mpReady(mpMode):false;
  return [
    { key: "mercadopago", label: "Mercado Pago (novos pagamentos)", configured: Boolean(mp), http_status:null, gateway_ready:mpCheckoutReady, mode:mpMode||"desativado" },
    { key: "nfse_signer", label: "Assinador NFS-e Nacional (mTLS)", configured: nfseConfigured, http_status: nfseStatus },
    { key: "evolution", label: "Evolution API (WhatsApp)", configured: Boolean(evolutionUrl && evolutionKey), http_status: evolutionStatus },
    { key: "stripe", label: "Stripe (contratos legados)", configured: Boolean(stripeKey), http_status: stripeStatus },
    { key: "openai", label: "OpenAI (Chave direta)", configured: Boolean(openaiKey), http_status: openaiStatus },
  ];
}

export const handler = (async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeadersFor(req) });

  try {
    if (req.method !== "GET") return respond({ error: "Method not allowed" }, 405);

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ") || authHeader.slice(7).trim().length === 0) {
      return respond({ error: "Unauthorized" }, 401);
    }

    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: isAdmin, error: adminError } = await userClient.rpc("is_platform_admin");
    if (adminError) {
      const code = String((adminError as { code?: string }).code || "");
      const msg = String(adminError.message || "").toLowerCase();
      if (code === "PGRST301" || code === "401" || msg.includes("jwt") || msg.includes("expired") || msg.includes("unauthorized")) {
        return respond({ error: "Session expired or invalid token" }, 401);
      }
      throw adminError;
    }
    if (!isAdmin) return respond({ error: "Platform administrator access required" }, 403);

    return respond({ data: await integrationStatus() });
  } catch (err) {
    console.error("platform-integrations failed", err);
    return respond({ error: "Não foi possível verificar as integrações." }, 500);
  }
});
