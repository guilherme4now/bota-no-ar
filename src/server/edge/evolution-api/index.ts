// @ts-nocheck
import { Deno } from "../_shim";
import { corsHeadersFor } from "../_cors";
import {
  authenticate,
  getAdminClient,
  HttpError,
  log,
  requireUuid,
  respond,
} from "./common";
import { createInstance, getInstanceForCompany, getQrCode, getStatus, sendMessage } from "./instances";
import { runDiagnostics } from "./diagnostics";
import { handleWebhook } from "./webhook";

async function route(req: Request): Promise<Response> {
  const admin = getAdminClient();
  const url = new URL(req.url);
  const rel = url.pathname.replace(/^.*\/evolution-api(?=\/|$)/, "");
  const apiIndex = rel.indexOf("/api/");
  const path = (apiIndex >= 0 ? rel.slice(apiIndex) : rel).replace(/\/+$/, "");
  const segments = path.split("/").filter(Boolean);

  if (req.method === "POST" && path === "/api/webhooks/evolution") return handleWebhook(admin, req);

  const userId = await authenticate(admin, req);

  if (req.method === "GET" && path === "/api/evolution/diagnostics") return runDiagnostics(req, userId);
  if (req.method === "GET" && path === "/api/evolution/instances") return getInstanceForCompany(admin, userId, url);
  if (req.method === "POST" && path === "/api/evolution/instances") return createInstance(admin, userId, req);
  if (req.method === "POST" && path === "/api/evolution/messages/send") return sendMessage(admin, userId, req);

  if (req.method === "GET" && segments.length === 5 && segments[0] === "api" && segments[1] === "evolution" && segments[2] === "instances") {
    const instanceId = requireUuid(segments[3], "Instância inválida.");
    if (segments[4] === "status") return getStatus(admin, userId, instanceId);
    if (segments[4] === "qrcode") return getQrCode(admin, userId, instanceId);
  }

  return respond({ error: "Rota não encontrada." }, 404);
}

export const handler = (async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeadersFor(req) });
  try {
    return await route(req);
  } catch (error) {
    if (error instanceof HttpError) return respond({ error: error.message }, error.status);
    log("request.failed", { message: error instanceof Error ? error.message : String(error) });
    return respond({ error: "Erro interno. Tente novamente." }, 500);
  }
});
