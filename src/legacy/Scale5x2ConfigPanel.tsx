import { AlertTriangle, CheckCircle2, Clock, Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  calculateAuditableShift,
  computeDailyReference,
  createUnitScale5x2Config,
  formatMinutesHM,
  formatReducedHourSeconds,
  validateScale5x2Config,
  type ConfirmationStatus,
  type CoverageGapStatus,
  type DsrReflexPolicy,
  type EffectiveStatus,
  type ExcessHoursTreatment,
  type Scale5x2Config,
} from "@/lib/scale-5x2-rules";

const field =
  "rounded-lg border border-border/80 bg-background px-2.5 py-1.5 text-sm transition focus:border-primary/50 focus:outline-none";

const STATUS_BADGE: Record<ConfirmationStatus, { label: string; className: string }> = {
  confirmado_contadora: {
    label: "Confirmado pela contadora",
    className: "bg-muted/70 text-foreground/80 border-transparent",
  },
  configuravel: {
    label: "Configurável",
    className: "bg-transparent text-muted-foreground border-border/70",
  },
  pendente_confirmacao: {
    label: "Aguardando confirmação",
    className:
      "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/30",
  },
};

function StatusBadge({ status }: { status: ConfirmationStatus }) {
  const cfg = STATUS_BADGE[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
        cfg.className,
      )}
    >
      {cfg.label}
    </span>
  );
}

export interface Scale5x2ConfigPanelProps {
  value: Scale5x2Config | undefined;
  onChange: (next: Scale5x2Config) => void;
  weeklyMinutes?:number;
  dailyMinutes?:number;
  minRestHours?:number;
}

export default function Scale5x2ConfigPanel({ value, onChange, weeklyMinutes, dailyMinutes, minRestHours }: Scale5x2ConfigPanelProps) {
  const cfg = value ?? createUnitScale5x2Config(weeklyMinutes,dailyMinutes,minRestHours);
  const isSavedOnUnit = Boolean(value);

  const patch = (next: Partial<Scale5x2Config>) => onChange({ ...cfg, ...next });
  const dailyInfo = computeDailyReference(cfg);
  const portariaAudit = calculateAuditableShift(
    {
      start: cfg.portaria_night_shift.start,
      end: cfg.portaria_night_shift.end,
      breakMinutes: cfg.portaria_night_shift.break_minutes,
      label: `Portaria (${cfg.portaria_night_shift.start}–${cfg.portaria_night_shift.end})`,
    },
    cfg,
  );
  const validationIssues = validateScale5x2Config(cfg);
  const blockIssues = validationIssues.filter((i) => i.severity === "block");
  const pendingIssues = validationIssues.filter((i) => i.severity === "pending");

  const reducedMin = Math.floor(cfg.night_additional.reduced_hour_seconds / 60);
  const reducedSec = cfg.night_additional.reduced_hour_seconds % 60;

  return (
    <section
      aria-label="Configuração centralizada da escala 5x2"
      className="mt-5 rounded-2xl border border-border/80 bg-card shadow-[var(--shadow-subtle)] p-5 sm:p-6 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h4 className="text-base font-semibold tracking-tight flex items-center gap-2 text-foreground">
            <Clock className="h-4 w-4 text-primary" />
            Parâmetros Centralizados da Escala 5x2 (Contadora / Regras Editáveis)
          </h4>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Regras editáveis em um só lugar. Itens marcados como{" "}
            <strong className="text-foreground/80">Aguardando confirmação</strong> nunca são presumidos automaticamente.
          </p>
        </div>
        {!isSavedOnUnit && (
          <button
            type="button"
            onClick={() => onChange(cfg)}
            className="rounded-full border border-primary/40 bg-primary/5 px-3.5 py-1.5 text-xs font-medium text-primary transition hover:bg-primary/10"
          >
            Ativar parâmetros 5x2 nesta unidade
          </button>
        )}
      </div>

      {/* Faixa executiva: o que importa em destaque */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-border/60 rounded-xl border border-border/70 bg-background/60 overflow-hidden m-0">
        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium text-muted-foreground">Jornada 5x2</dt>
          <dd className="mt-1 text-base font-semibold tracking-tight text-foreground tabular-nums m-0">
            {formatMinutesHM(dailyInfo.weeklyMinutes)} · {formatMinutesHM(dailyInfo.effectiveDailyMinutes)}/dia
          </dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium text-muted-foreground">Adicional noturno</dt>
          <dd className="mt-1 text-base font-semibold tracking-tight text-foreground tabular-nums m-0">
            {cfg.night_additional.window_start}–{cfg.night_additional.window_end} · {cfg.night_additional.percentage}%
          </dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium text-muted-foreground">Interjornada / Domingos</dt>
          <dd className="mt-1 text-base font-semibold tracking-tight text-foreground tabular-nums m-0">
            {cfg.interjourney.min_hours}h · {cfg.sunday_work.men_max_worked_per_month} dom/mês (H)
          </dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-[11px] font-medium text-muted-foreground">Pendências contadora</dt>
          <dd
            className={cn(
              "mt-1 text-base font-semibold tracking-tight tabular-nums m-0",
              pendingIssues.length > 0 ? "text-amber-700 dark:text-amber-300" : "text-primary",
            )}
          >
            {pendingIssues.length > 0 ? `${pendingIssues.length} em aberto` : "Tudo confirmado"}
          </dd>
        </div>
      </dl>

      {blockIssues.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-3.5 text-xs text-destructive space-y-1"
        >
          <div className="font-semibold flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4" /> Erros de validação da configuração 5x2
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {blockIssues.map((i) => (
              <li key={`${i.field}-${i.message}`}>{i.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 1. Jornada 5x2 */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">1. Jornada 5x2 e distribuição</legend>
          <div className="flex gap-1.5">
            <StatusBadge status={cfg.portaria_enabled?"confirmado_contadora":"configuravel"} />
            <StatusBadge status="configuravel" />
          </div>
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label>
            Dias de trabalho/sem{" "}
            <input
              type="number"
              min={1}
              max={6}
              aria-label="Dias de trabalho por semana 5x2"
              className={cn(field, "w-16")}
              value={cfg.journey.workdays_per_week}
              onChange={(e) => {
                const workdays = Math.max(1, Math.min(6, Number(e.target.value) || 5));
                const offDays = 7 - workdays;
                const uniformDaily = Math.floor(cfg.journey.weekly_reference_minutes / workdays);
                patch({
                  journey: {
                    ...cfg.journey,
                    workdays_per_week: workdays,
                    off_days_per_week: offDays,
                    daily_reference_minutes: uniformDaily,
                  },
                });
              }}
            />
          </label>
          <label>
            Folgas/sem{" "}
            <input
              type="number"
              min={1}
              max={6}
              aria-label="Dias de folga por semana 5x2"
              className={cn(field, "w-16")}
              value={cfg.journey.off_days_per_week}
              onChange={(e) =>
                patch({
                  journey: {
                    ...cfg.journey,
                    off_days_per_week: Math.max(1, Math.min(6, Number(e.target.value) || 2)),
                  },
                })
              }
            />
          </label>
          <label>
            Jornada semanal (min){" "}
            <input
              type="number"
              min={60}
              max={3600}
              step={30}
              aria-label="Jornada semanal de referência em minutos"
              className={cn(field, "w-24")}
              value={cfg.journey.weekly_reference_minutes}
              onChange={(e) => {
                const weekly = Math.max(60, Number(e.target.value) || 2520);
                const uniformDaily = Math.floor(weekly / cfg.journey.workdays_per_week);
                patch({
                  journey: {
                    ...cfg.journey,
                    weekly_reference_minutes: weekly,
                    daily_reference_minutes:
                      cfg.journey.distribution_mode === "uniforme"
                        ? uniformDaily
                        : cfg.journey.daily_reference_minutes,
                  },
                });
              }}
            />
            <span className="ml-1 text-xs text-muted-foreground">
              ({formatMinutesHM(cfg.journey.weekly_reference_minutes)})
            </span>
          </label>
          <label>
            Distribuição{" "}
            <select
              aria-label="Modo de distribuição diária"
              className={field}
              value={cfg.journey.distribution_mode}
              onChange={(e) => {
                const mode = e.target.value as "uniforme" | "personalizada";
                const nextCustom =
                  mode === "personalizada" &&
                  cfg.journey.custom_daily_minutes.length !== cfg.journey.workdays_per_week
                    ? Array.from(
                        { length: cfg.journey.workdays_per_week },
                        () => dailyInfo.uniformDailyMinutes,
                      )
                    : cfg.journey.custom_daily_minutes;
                patch({
                  journey: {
                    ...cfg.journey,
                    distribution_mode: mode,
                    custom_daily_minutes: nextCustom,
                  },
                });
              }}
            >
              <option value="uniforme">
                Uniforme ({formatMinutesHM(dailyInfo.uniformDailyMinutes)}/dia)
              </option>
              <option value="personalizada">Personalizada por dia</option>
            </select>
          </label>
        </div>
        {cfg.journey.distribution_mode === "personalizada" && (
          <div className="flex flex-wrap gap-2 items-center text-xs pt-1">
            {cfg.journey.custom_daily_minutes.map((mins, idx) => (
              <label key={idx} className="flex items-center gap-1">
                Dia {idx + 1} (min)
                <input
                  type="number"
                  min={60}
                  max={720}
                  aria-label={`Jornada personalizada dia ${idx + 1}`}
                  className={cn(field, "w-20 text-xs")}
                  value={mins}
                  onChange={(e) => {
                    const next = [...cfg.journey.custom_daily_minutes];
                    next[idx] = Math.max(60, Number(e.target.value) || 480);
                    patch({ journey: { ...cfg.journey, custom_daily_minutes: next } });
                  }}
                />
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{dailyInfo.formula}</p>
      </fieldset>

      {/* 2. Adicional noturno */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">2. Adicional noturno e hora reduzida</legend>
          <div className="flex gap-1.5">
            <StatusBadge status={cfg.portaria_enabled?"confirmado_contadora":"configuravel"} />
            {cfg.night_additional.dsr_reflex_policy === "pendente_confirmacao" && (
              <StatusBadge status="pendente_confirmacao" />
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              aria-label="Ativar cálculo de adicional noturno"
              checked={cfg.night_additional.enabled}
              onChange={(e) =>
                patch({ night_additional: { ...cfg.night_additional, enabled: e.target.checked } })
              }
            />
            Ativo
          </label>
          <label>
            Início{" "}
            <input
              type="time"
              aria-label="Início da janela noturna"
              className={field}
              value={cfg.night_additional.window_start}
              onChange={(e) =>
                patch({
                  night_additional: { ...cfg.night_additional, window_start: e.target.value },
                })
              }
            />
          </label>
          <label>
            Fim{" "}
            <input
              type="time"
              aria-label="Fim da janela noturna"
              className={field}
              value={cfg.night_additional.window_end}
              onChange={(e) =>
                patch({ night_additional: { ...cfg.night_additional, window_end: e.target.value } })
              }
            />
          </label>
          <label>
            Percentual (%){" "}
            <input
              type="number"
              min={0}
              max={100}
              aria-label="Percentual de adicional noturno"
              className={cn(field, "w-20")}
              value={cfg.night_additional.percentage}
              onChange={(e) =>
                patch({
                  night_additional: {
                    ...cfg.night_additional,
                    percentage: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  },
                })
              }
            />
          </label>
          <label>
            Hora noturna (min){" "}
            <input
              type="number"
              min={30}
              max={60}
              aria-label="Minutos da hora noturna reduzida"
              className={cn(field, "w-16")}
              value={reducedMin}
              onChange={(e) => {
                const m = Math.max(30, Math.min(60, Number(e.target.value) || 52));
                patch({
                  night_additional: {
                    ...cfg.night_additional,
                    reduced_hour_seconds: Math.min(3600, m * 60 + reducedSec),
                  },
                });
              }}
            />
          </label>
          <label>
            (seg){" "}
            <input
              type="number"
              min={0}
              max={59}
              aria-label="Segundos da hora noturna reduzida"
              className={cn(field, "w-16")}
              value={reducedSec}
              onChange={(e) => {
                const s = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                patch({
                  night_additional: {
                    ...cfg.night_additional,
                    reduced_hour_seconds: Math.min(3600, reducedMin * 60 + s),
                  },
                });
              }}
            />
            <span className="ml-1 text-xs text-muted-foreground">
              ({formatReducedHourSeconds(cfg.night_additional.reduced_hour_seconds)})
            </span>
          </label>
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm pt-1">
          <label>
            Reflexo no repouso/DSR{" "}
            <select
              aria-label="Reflexo do adicional noturno no repouso/DSR"
              className={field}
              value={cfg.night_additional.dsr_reflex_policy}
              onChange={(e) =>
                patch({
                  night_additional: {
                    ...cfg.night_additional,
                    dsr_reflex_policy: e.target.value as DsrReflexPolicy,
                  },
                })
              }
            >
              <option value="pendente_confirmacao">
                Pendente de confirmação (desativado até retorno da contadora)
              </option>
              <option value="sem_reflexo_dsr">Sem reflexo no DSR (confirmado)</option>
              <option value="com_reflexo_dsr">Com reflexo no DSR (confirmado)</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{cfg.night_additional.dsr_reflex_note}</span>
        </p>
      </fieldset>

      {/* 3. Trabalho aos domingos */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">
            3. Trabalho aos domingos (somente funcionários homens · CCT)
          </legend>
          <StatusBadge status="configuravel" />
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label>
            Máximo de domingos trabalhados/mês (homens){" "}
            <input
              type="number"
              min={0}
              max={5}
              aria-label="Máximo de domingos trabalhados por mês para homens"
              className={cn(field, "w-16")}
              value={cfg.sunday_work.men_max_worked_per_month}
              onChange={(e) =>
                patch({
                  sunday_work: {
                    ...cfg.sunday_work,
                    men_max_worked_per_month: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                  },
                })
              }
            />
          </label>
          <span className="text-xs text-muted-foreground">
            Aplicado exclusivamente aos colaboradores marcados como <strong>Masculino</strong>.
          </span>
        </div>
        <p className="text-xs text-muted-foreground flex items-start gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{cfg.sunday_work.cct_validation_note}</span>
        </p>
      </fieldset>

      {/* 4. Intervalo entre jornadas */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">
            4. Intervalo entre jornadas (interjornada)
          </legend>
          <StatusBadge status="configuravel" />
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label>
            Mínimo entre jornadas (horas){" "}
            <input
              type="number"
              min={1}
              max={24}
              aria-label="Intervalo mínimo entre jornadas 5x2 em horas"
              className={cn(field, "w-20")}
              value={cfg.interjourney.min_hours}
              onChange={(e) =>
                patch({
                  interjourney: {
                    ...cfg.interjourney,
                    min_hours: Math.max(1, Math.min(24, Number(e.target.value) || 12)),
                  },
                })
              }
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground flex items-start gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{cfg.interjourney.source_note}</span>
        </p>
      </fieldset>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={cfg.portaria_enabled} onChange={e=>patch({portaria_enabled:e.target.checked})} />
        Configurar regras específicas de portaria nesta unidade
      </label>
      {cfg.portaria_enabled && <>
      {/* 5. Turno da portaria 18h às 05h */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">
            5. Turno da portaria ({cfg.portaria_night_shift.start} às {cfg.portaria_night_shift.end}
            )
          </legend>
          <StatusBadge
            status={
              cfg.portaria_night_shift.break_minutes === null ||
              cfg.portaria_night_shift.excess_treatment === "pendente_definicao"
                ? "pendente_confirmacao"
                : "configuravel"
            }
          />
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label>
            Início{" "}
            <input
              type="time"
              aria-label="Início do turno da portaria"
              className={field}
              value={cfg.portaria_night_shift.start}
              onChange={(e) =>
                patch({
                  portaria_night_shift: { ...cfg.portaria_night_shift, start: e.target.value },
                })
              }
            />
          </label>
          <label>
            Fim{" "}
            <input
              type="time"
              aria-label="Fim do turno da portaria"
              className={field}
              value={cfg.portaria_night_shift.end}
              onChange={(e) =>
                patch({
                  portaria_night_shift: { ...cfg.portaria_night_shift, end: e.target.value },
                })
              }
            />
          </label>
          <label>
            Intervalo efetivo (min){" "}
            <input
              type="number"
              min={0}
              max={240}
              placeholder="Informar"
              aria-label="Intervalo efetivo do turno da portaria em minutos"
              className={cn(field, "w-24")}
              value={cfg.portaria_night_shift.break_minutes ?? ""}
              onChange={(e) =>
                patch({
                  portaria_night_shift: {
                    ...cfg.portaria_night_shift,
                    break_minutes:
                      e.target.value === ""
                        ? null
                        : Math.max(0, Math.min(240, Number(e.target.value))),
                  },
                })
              }
            />
          </label>
          <label>
            Tratamento da diferença acima de {formatMinutesHM(dailyInfo.effectiveDailyMinutes)}{" "}
            <select
              aria-label="Tratamento das horas excedentes da portaria"
              className={field}
              value={cfg.portaria_night_shift.excess_treatment}
              onChange={(e) =>
                patch({
                  portaria_night_shift: {
                    ...cfg.portaria_night_shift,
                    excess_treatment: e.target.value as ExcessHoursTreatment,
                  },
                })
              }
            >
              <option value="pendente_definicao">
                Pendente de definição pela empresa/contadora
              </option>
              <option value="pagamento_horas_extras">Pagamento de horas extras</option>
              <option value="compensacao">Compensação</option>
              <option value="banco_de_horas">Banco de horas</option>
            </select>
          </label>
        </div>

        {/* Memória de cálculo auditável em tempo real */}
        <div className="rounded-md border border-border bg-background p-3 text-xs space-y-1.5">
          <div className="font-semibold text-foreground">
            Memória de cálculo auditável do turno da portaria
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-muted-foreground">
            {portariaAudit.auditSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ul>
          {portariaAudit.pendingDecisions.length > 0 && (
            <div className="pt-1 text-amber-800 dark:text-amber-300 font-medium">
              {portariaAudit.pendingDecisions.map((d, i) => (
                <div key={i} className="flex items-start gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{d}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </fieldset>

      {/* 6. Cobertura da portaria */}
      <fieldset className="space-y-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">6. Cobertura da portaria</legend>
          <div className="flex gap-1.5">
            <StatusBadge status="configuravel" />
            {cfg.portaria_coverage.dawn_gap_status === "pendente_confirmacao" && (
              <StatusBadge status="pendente_confirmacao" />
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              aria-label="Permitir portaria sem porteiro na faixa diurna com apoio"
              checked={cfg.portaria_coverage.daytime_unmanned_enabled}
              onChange={(e) =>
                patch({
                  portaria_coverage: {
                    ...cfg.portaria_coverage,
                    daytime_unmanned_enabled: e.target.checked,
                  },
                })
              }
            />
            Sem porteiro das
          </label>
          <input
            type="time"
            aria-label="Início da faixa diurna sem porteiro"
            className={field}
            value={cfg.portaria_coverage.daytime_unmanned_start}
            onChange={(e) =>
              patch({
                portaria_coverage: {
                  ...cfg.portaria_coverage,
                  daytime_unmanned_start: e.target.value,
                },
              })
            }
          />
          <span>às</span>
          <input
            type="time"
            aria-label="Fim da faixa diurna sem porteiro"
            className={field}
            value={cfg.portaria_coverage.daytime_unmanned_end}
            onChange={(e) =>
              patch({
                portaria_coverage: {
                  ...cfg.portaria_coverage,
                  daytime_unmanned_end: e.target.value,
                },
              })
            }
          />
        </div>
        <input
          type="text"
          aria-label="Observação de apoio na faixa sem porteiro"
          className={cn(field, "w-full text-xs")}
          value={cfg.portaria_coverage.daytime_support_note}
          onChange={(e) =>
            patch({
              portaria_coverage: { ...cfg.portaria_coverage, daytime_support_note: e.target.value },
            })
          }
        />
        <div className="flex flex-wrap gap-3 items-center text-sm pt-1">
          <span className="font-medium">
            Faixa {cfg.portaria_coverage.dawn_gap_start}–{cfg.portaria_coverage.dawn_gap_end}:
          </span>
          <select
            aria-label="Status da faixa descoberta das 05h às 06h"
            className={field}
            value={cfg.portaria_coverage.dawn_gap_status}
            onChange={(e) =>
              patch({
                portaria_coverage: {
                  ...cfg.portaria_coverage,
                  dawn_gap_status: e.target.value as CoverageGapStatus,
                },
              })
            }
          >
            <option value="pendente_confirmacao">Pendência (não esclarecida pela contadora)</option>
            <option value="coberta">Coberta por escala</option>
            <option value="autorizada_com_apoio">Autorizada sem porteiro (confirmado)</option>
          </select>
        </div>
        {cfg.portaria_coverage.dawn_gap_status === "pendente_confirmacao" && (
          <p className="text-xs text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{cfg.portaria_coverage.dawn_gap_note}</span>
          </p>
        )}
      </fieldset>

      </>}

      {/* 7. Vigência */}
      <fieldset className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">
            7. Vigência da escala de {formatMinutesHM(cfg.journey.weekly_reference_minutes)}
          </legend>
          <StatusBadge
            status={
              cfg.effective_period.status === "confirmada"
                ? "confirmado_contadora"
                : "pendente_confirmacao"
            }
          />
        </div>
        <div className="flex flex-wrap gap-3 items-center text-sm">
          <label>
            Data de início{" "}
            <input
              type="date"
              aria-label="Data de início da vigência 5x2"
              className={field}
              value={cfg.effective_period.start_date}
              onChange={(e) =>
                patch({
                  effective_period: {
                    ...cfg.effective_period,
                    start_date: e.target.value || cfg.effective_period.start_date,
                  },
                })
              }
            />
          </label>
          <label>
            Status da vigência{" "}
            <select
              aria-label="Status da vigência 5x2"
              className={field}
              value={cfg.effective_period.status}
              onChange={(e) =>
                patch({
                  effective_period: {
                    ...cfg.effective_period,
                    status: e.target.value as EffectiveStatus,
                  },
                })
              }
            >
              <option value="pendente_confirmacao">Pendente de confirmação</option>
              <option value="confirmada">Confirmada</option>
            </select>
          </label>
          <label>
            Escalas/folhas fechadas até{" "}
            <input
              type="date"
              aria-label="Data de fechamento retroativo"
              className={field}
              value={cfg.effective_period.closed_until_date || ""}
              onChange={(e) =>
                patch({
                  effective_period: {
                    ...cfg.effective_period,
                    closed_until_date: e.target.value || undefined,
                  },
                })
              }
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">{cfg.effective_period.note}</p>
      </fieldset>

      {/* Resumo de pendências aguardando a contadora */}
      {pendingIssues.length > 0 ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> Pendências aguardando confirmação da contadora (
            {pendingIssues.length})
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {pendingIssues.map((i) => (
              <li key={`${i.field}-${i.message}`}>{i.message}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4" /> Todos os parâmetros da escala 5x2 estão definidos e
          sem pendências abertas.
        </div>
      )}
    </section>
  );
}

