// @ts-nocheck
import { Deno } from "../_shim";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Legacy endpoint, disabled on purpose. WhatsApp traffic is received by the evolution-api function.
export const handler = ((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  return new Response(JSON.stringify({ error: "Este endpoint foi desativado." }), {
    status: 410,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
