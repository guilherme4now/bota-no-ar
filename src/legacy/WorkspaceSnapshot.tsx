import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { loadProtection } from "@/lib/protege/protege.functions";
import { protectionScore } from "@/lib/protege/score";
import { walletSnapshot, scaleSnapshot, type Snapshot } from "@/lib/workspace-snapshot";
import { apiFetch } from "./lib/api";

export interface WorkspaceSnapshotProps {
  moduleKey: string;
  userId: string;
  companyId?: string;
  manager: boolean;
}
export default function WorkspaceSnapshot({
  moduleKey,
  userId,
  companyId,
  manager,
}: WorkspaceSnapshotProps) {
  const protection = useServerFn(loadProtection);
  const query = useQuery({
    queryKey: ["workspace-snapshot", userId, companyId ?? "personal", moduleKey, manager],
    staleTime: 60_000,
    retry: 1,
    queryFn: async (): Promise<Snapshot> => {
      if (moduleKey === "protege") {
        const data = await protection();
        const report = protectionScore(data.state.answers, data.assets);
        const pending = report.risks.filter((risk) => !data.state.completed.includes(risk.id));
        return {
          scope: "Protege · seus registros privados",
          message: data.state.diagnosticCompleted
            ? (pending[0]?.why ?? "Revise seus cuidados sempre que sua rotina mudar.")
            : "Seu diagnóstico ainda não está concluído. Antigolpe e emergência já estão disponíveis; seus bens e documentos ficam separados dos dados da equipe.",
          metrics: [
            ["Bens cadastrados", String(data.assets.length)],
            [
              "Score educativo",
              data.state.diagnosticCompleted ? `${report.score}/100` : "Não avaliado",
            ],
            [
              "Ações pendentes",
              data.state.diagnosticCompleted ? String(pending.length) : "Não avaliado",
            ],
          ],
        };
      }
      if (moduleKey === "wallet") {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString("sv-SE");
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString("sv-SE");
        const response = await apiFetch(`/wallet/summary?start=${start}&end=${end}`);
        if (!response.ok) throw new Error("Não foi possível consultar os gastos.");
        const result = z
          .object({ income_cents: z.number(), expense_cents: z.number() })
          .parse(await response.json());
        return walletSnapshot(result.income_cents, result.expense_cents);
      }
      if (!companyId) throw new Error("Selecione sua organização.");
      if (!manager) {
        const response = await apiFetch(`/scale/my-shifts?company_id=${encodeURIComponent(companyId)}`);
        if (!response.ok) throw new Error("Não foi possível consultar seus turnos.");
        const body = z
          .object({ data: z.array(z.object({ starts_at: z.string(), status: z.string() })) })
          .parse(await response.json());
        const now = Date.now();
        const upcoming = body.data.filter(
          (row) =>
            row.status === "published" &&
            Date.parse(row.starts_at) >= now &&
            Date.parse(row.starts_at) < now + 7 * 86_400_000,
        );
        return {
          scope: "Escala · seus turnos · amostra de até 50 registros",
          message:
            "Confira seus horários na agenda pessoal. Os dados de outros colaboradores não aparecem neste resumo.",
          metrics: [["Próximos turnos publicados (7 dias)", String(upcoming.length)]],
        };
      }
      const now = new Date();
      const end = new Date(now.getTime() + 7 * 86_400_000);
      // These browser queries remain constrained by the signed-in user's RLS.
      const results = await Promise.all([
        supabase
          .from("scale_employees")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("active", true),
        supabase
          .from("scale_shifts")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("status", "published")
          .gte("starts_at", now.toISOString())
          .lt("starts_at", end.toISOString()),
        supabase
          .from("scale_shift_requests")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("status", "pending"),
      ]);
      if (results.some((result) => result.error || result.count == null))
        throw new Error("Não foi possível consultar a equipe.");
      return scaleSnapshot(results[0]?.count ?? 0, results[1]?.count ?? 0, results[2]?.count ?? 0);
    },
  });
  return (
    <section
      className="rounded-2xl border border-border/80 bg-card shadow-[var(--shadow-subtle)] overflow-hidden"
      aria-label={`Resumo ${moduleKey}`}
    >
      <header className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-border/60">
        <strong className="text-xs font-medium text-muted-foreground">
          {query.data?.scope ?? "Visão dos seus registros"}
        </strong>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
          aria-label="Atualizar resumo"
          title="Atualizar resumo"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={13} className={query.isFetching ? "animate-spin" : undefined} />
        </Button>
      </header>
      {query.isPending ? (
        <p className="px-5 py-6 text-xs text-muted-foreground m-0" role="status">
          Consultando seus registros…
        </p>
      ) : query.isError ? (
        <p className="px-5 py-5 text-xs text-destructive m-0" role="alert">
          Não foi possível atualizar este resumo. Tente novamente; não mostramos valores estimados.
        </p>
      ) : (
        <>
          <dl
            className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/60 m-0"
          >
            {query.data.metrics.map(([label, value]) => (
              <div key={label} className="px-5 py-5">
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground tabular-nums m-0 break-words">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-muted/25 border-t border-border/60">
            <p className="text-xs text-muted-foreground leading-relaxed m-0">
              {query.data.message}
            </p>
            <small className="text-[11px] text-muted-foreground/75 shrink-0">
              Dados reais · sem uso de tokens
            </small>
          </div>
        </>
      )}
    </section>
  );
}
