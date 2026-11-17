// @ts-nocheck
import { Deno } from "../_shim";
import { createUserClient, getEvolutionConfig, getWebhookBaseUrl, HttpError, log, respond } from "./common";

async function probeEvolution(url: string, apiKey: string) {
  try {
    const res = await fetch(`${url}/instance/fetchInstances`, {
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(8000),
    });
    return { reachable: true, http_status: res.status, api_key_accepted: res.status !== 401 && res.status !== 403 };
  } catch {
    return { reachable: false, http_status: null, api_key_accepted: null };
  }
}

async function probeWebhook() {
  try {
    const res = await fetch(await getWebhookBaseUrl(), { signal: AbortSignal.timeout(8000) });
    return { reachable: true, http_status: res.status };
  } catch {
    return { reachable: false, http_status: null };
  }
}

export async function runDiagnostics(req: Request, userId: string): Promise<Response> {
  const client = createUserClient(req);
  const { data: isAdmin, error } = await client.rpc("is_platform_admin");
  if (error) throw error;
  if (!isAdmin) {
    log("diagnostics.forbidden", { userId });
    throw new HttpError(403, "Apenas administradores da plataforma podem rodar o diagnóstico.");
  }

  const apiUrl = await getEvolutionConfig()
    .then((config) => config.url)
    .catch(() => "");
  const apiKey = await getEvolutionConfig()
    .then((config) => config.apiKey)
    .catch(() => "");
  let apiHost: string | null = null;
  try {
    apiHost = apiUrl ? new URL(apiUrl).host : null;
  } catch {
    apiHost = null;
  }
  let webhookUrl: string | null = null;
  try {
    webhookUrl = await getWebhookBaseUrl();
  } catch {
    webhookUrl = null;
  }

  const evolution = apiUrl && apiKey
    ? await probeEvolution(apiUrl, apiKey)
    : { reachable: false, http_status: null, api_key_accepted: null };
  const webhook = webhookUrl ? await probeWebhook() : { reachable: false, http_status: null };

  log("diagnostics.run", { evolutionReachable: evolution.reachable, webhookReachable: webhook.reachable });
  return respond({
    checked_at: new Date().toISOString(),
    config: {
      evolution_api_url_configured: Boolean(apiUrl),
      evolution_api_host: apiHost,
      evolution_api_key_configured: Boolean(apiKey),
      webhook_url: webhookUrl,
    },
    evolution_api: evolution,
    webhook,
  });
}
