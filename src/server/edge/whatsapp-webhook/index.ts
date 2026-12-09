// @ts-nocheck
import { corsHeadersFor } from "../_cors";

// Legacy endpoint, disabled on purpose. WhatsApp traffic is received by the evolution-api function.
export const handler = ((req: Request) => {
  const headers = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers });
  return new Response(JSON.stringify({ error: "Este endpoint foi desativado." }), {
    status: 410,
    headers: { ...headers, "Content-Type": "application/json" },
  });
});
