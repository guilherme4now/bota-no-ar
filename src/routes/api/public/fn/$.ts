import { createFileRoute } from "@tanstack/react-router";
import { withCors } from "@/server/edge/_cors";

// Hosts the original AtentAI backend functions. Each function verifies the caller itself
// (user token, or a signed token for the WhatsApp webhook), so this prefix is safe to expose.
type Handler = (req: Request) => Response | Promise<Response>;

const loaders: Record<string, () => Promise<{ handler: Handler }>> = {
  "atentai-api": () => import("@/server/edge/atentai-api/index"),
  "evolution-api": () => import("@/server/edge/evolution-api/index"),
  "nfse-api": () => import("@/server/edge/nfse-api/index"),
  "mercadopago-webhook": () => import("@/server/edge/mercadopago-webhook/index"),
  "platform-integrations": () => import("@/server/edge/platform-integrations/index"),
  "protege-antiscam": () => import("@/server/edge/protege-antiscam/index"),
  "protege-checkins": () => import("@/server/edge/protege-checkins/index"),
  "protege-reminders": () => import("@/server/edge/protege-reminders/index"),
  "scale-rest-reminders": () => import("@/server/edge/scale-rest-reminders/index"),
  "run-agent": () => import("@/server/edge/run-agent/index"),
  "whatsapp-webhook": () => import("@/server/edge/whatsapp-webhook/index"),
};

async function dispatch({ request, params }: { request: Request; params: { _splat?: string } }) {
  const name = (params._splat ?? "").split("/")[0] ?? "";
  const load = loaders[name];
  if (!load) return withCors(Response.json({ error: "Not found" }, { status: 404 }), request);
  const { handler } = await load();
  const res = await handler(request);
  return withCors(res, request);
}

export const Route = createFileRoute("/api/public/fn/$")({
  server: {
    handlers: {
      GET: dispatch,
      POST: dispatch,
      PUT: dispatch,
      PATCH: dispatch,
      DELETE: dispatch,
      OPTIONS: dispatch,
    },
  },
});
