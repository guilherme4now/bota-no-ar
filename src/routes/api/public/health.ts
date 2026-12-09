import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/health")({
  server: {
    handlers: {
      GET: async () => {
        const startedAt = Date.now();
        const envReady = Boolean(
          process.env["SUPABASE_URL"] &&
            process.env["SUPABASE_PUBLISHABLE_KEY"] &&
            process.env["SUPABASE_SERVICE_ROLE_KEY"],
        );

        let dbOk = false;
        let dbLatencyMs: number | null = null;
        if (envReady) {
          const probeStart = Date.now();
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { error } = await supabaseAdmin.from("companies").select("id").limit(1);
            dbOk = !error;
            dbLatencyMs = Date.now() - probeStart;
          } catch {
            dbOk = false;
            dbLatencyMs = Date.now() - probeStart;
          }
        }

        const healthy = envReady && dbOk;
        return new Response(
          JSON.stringify({
            status: healthy ? "ok" : "degraded",
            timestamp: new Date().toISOString(),
            latency_ms: Date.now() - startedAt,
            checks: {
              env: envReady ? "ok" : "missing",
              database: dbOk ? "ok" : "error",
              db_latency_ms: dbLatencyMs,
            },
          }),
          {
            status: healthy ? 200 : 503,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
            },
          },
        );
      },
    },
  },
});
