import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, startOfWeek, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { AlertTriangle, CalendarDays, Check, Copy, Download, Printer, Settings2, WandSparkles, Save, Send, CalendarRange, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { analyzePlan, weekDates, type PlanResult, type PlanningContext, type StoredPlan } from '@/lib/scale-planning';
import { analyzeMonthlyPlan, generateMonthlyPlan, getAvailableMonthOptions, type MonthlyPlanResult } from '@/lib/scale-monthly';
import { exportAccountingSummaryCsv, exportScaleAssignmentsCsv } from '@/lib/scale-holidays';
import { calculateOvertime, type EmployeeContractRegime } from '@/lib/scale-union-compliance';
import { vacationOnDate } from '@/lib/scale-vacations';
import { detectRuleConflicts } from '@/lib/scale-feasibility';
import { apiFetch } from './lib/api';
import ScaleCoverageEditor from './ScaleCoverageEditor';
import ScalePlanPreview from './ScalePlanPreview';
import ScaleSpecialDatesEditor from './ScaleSpecialDatesEditor';
import { ScaleCctImporter } from './ScaleCctImporter';
import { monthlyCommitSteps, publicationCompatibilityIssues } from '@/lib/scale-publication';

export interface ScalePlanningTabProps {
  companyId: string;
  unitId: string;
  onPublished: () => void;
  onOpenSetup?: () => void;
}

export default function ScalePlanningTab({ companyId, unitId, onPublished, onOpenSetup }: ScalePlanningTabProps) {
  const qc = useQueryClient();
  const queryKey = ['scale-planning', companyId, unitId];
  const [specialDates, setSpecialDates] = useState(false);
  const [cctOpen, setCctOpen] = useState(false);

  // Modo de planejamento: 'month' (Mês todo) ou 'week' (Semanal)
  const [planningMode, setPlanningMode] = useState<'month' | 'week'>('month');

  // Mês selecionado (padrão: mês atual)
  const monthOptions = getAvailableMonthOptions(6);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => monthOptions[0]?.value || format(new Date(), 'yyyy-MM'));

  // Semana selecionada
  const [monday, setMonday] = useState(() => format(startOfWeek(addDays(new Date(), 7), { weekStartsOn: 1 }), 'yyyy-MM-dd'));

  const [coverage, setCoverage] = useState(false);
  const [preview, setPreview] = useState<PlanResult | null>(null);
  const [monthlyPreview, setMonthlyPreview] = useState<MonthlyPlanResult | null>(null);
  const [setupVersion, setSetupVersion] = useState(0);
  const [stored, setStored] = useState<StoredPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notifyNotice, setNotifyNotice] = useState('');
  const [confirmations, setConfirmations] = useState<{
    summary: { total_employees: number; confirmed_count: number; pending_count: number; issue_count: number; no_phone_count: number };
    employees: Array<{ employee_id: string; display_name: string; has_phone: boolean; total_shifts: number; confirmed_shifts: number; status: 'confirmed' | 'issue' | 'no_phone' | 'pending'; last_message: string | null }>;
  } | null>(null);
  const [loadingConfirmations, setLoadingConfirmations] = useState(false);
  const [confirmation, setConfirmation] = useState<'save' | 'publish' | null>(null);
  const [variation, setVariation] = useState(0);
  const [previewContext, setPreviewContext] = useState<PlanningContext | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  async function copyWhatsAppSummary(activeCtx: PlanningContext) {
    if (!preview || preview.assignments.length === 0) return;
    const empMap = new Map((activeCtx.employees || []).map((e) => [e.id, e.display_name]));
    const byDate = new Map<string, string[]>();
    const allowedDates = planningMode === 'month' && monthlyPreview ? new Set(monthlyPreview.dates) : null;
    for (const a of preview.assignments) {
      if (allowedDates && !allowedDates.has(a.date)) continue;
      const list = byDate.get(a.date) || [];
      const name = empMap.get(a.employee_id) || 'Colaborador';
      // Show local unit time, not UTC.
      const start = formatInTimeZone(a.starts_at, activeCtx.timezone, 'HH:mm');
      const end = formatInTimeZone(a.ends_at, activeCtx.timezone, 'HH:mm');
      const shiftName = activeCtx.answers.shifts.find(shift => shift.id === a.shift_id)?.name || a.shift_id;
      list.push(`• ${name}: ${shiftName} (${start}–${end})`);
      byDate.set(a.date, list);
    }
    const sortedDates = Array.from(byDate.keys()).sort();
    const lines = [
      `Escala 5x2 — ${planningMode === 'month' ? currentMonthLabel : `Semana ${monday}`}`,
      '',
      ...sortedDates.flatMap((d) => [
        d.split('-').reverse().join('/'),
        ...(byDate.get(d) || []),
        '',
      ]),
      'Gerado no Atentai Escala 5x2',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWhatsApp(true);
      window.setTimeout(() => setCopiedWhatsApp(false), 3000);
    } catch {
      setError('Não foi possível copiar para a área de transferência.');
    }
  }

  const query = useQuery<{ context: PlanningContext; plans: StoredPlan[] }>({
    queryKey,
    staleTime: 10000,
    retry: false,
    queryFn: async ({ signal }) => {
      const timeoutSignal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(15000) : undefined;
      const combinedSignal = signal && timeoutSignal && 'any' in AbortSignal ? AbortSignal.any([signal, timeoutSignal]) : signal ?? timeoutSignal;
      const res = await apiFetch(`/scale/planning?company_id=${companyId}&unit_id=${unitId}`, { signal: combinedSignal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Não foi possível carregar o planejamento.');
      return body.data;
    },
  });

  async function action(values: Record<string, unknown>) {
    const res = await apiFetch('/scale/planning', {
      method: 'POST',
      body: JSON.stringify({ ...values, company_id: companyId, unit_id: unitId }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error([body.error, ...(Array.isArray(body.issues) ? body.issues : [])].filter(Boolean).join(' '));
    return body.data;
  }

  // Geração semanal
  async function generateWeek() {
    setBusy(true);
    setError('');
    setConfirmation(null);
    setMonthlyPreview(null);
    try {
      const data = await action({ action: 'generate', period_start: monday, variation });
      setPreview(data.summary);
      setPreviewContext(data.context);
      setSetupVersion(data.setup_version);
      setStored(null);
      setVariation((variation + 1) % 20);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar.');
    } finally {
      setBusy(false);
    }
  }

  // Geração mensal completa
  async function generateMonth() {
    if (!query.data) return;
    setBusy(true);
    setError('');
    setConfirmation(null);
    try {
      const baseContext = query.data.context;
      const monthResult = generateMonthlyPlan(selectedMonth, baseContext, variation);
      setMonthlyPreview(monthResult);

      // Converte o resultado mensal em um PlanResult consolidado
      const combinedSummary: PlanResult = {
        assignments: monthResult.allAssignments,
        issues: monthResult.issues,
        warnings: monthResult.warnings,
        coverage: Object.values(monthResult.weeklySummaries).flatMap((s) => s.coverage),
        preferences: Object.values(monthResult.weeklySummaries).flatMap((s) => s.preferences),
        total_minutes: monthResult.totalMinutes,
        coverage_percent: monthResult.overallCoveragePercent,
        context: baseContext,
      };

      setPreview(combinedSummary);
      setPreviewContext(baseContext);
      setSetupVersion(baseContext.setup_version);
      setStored(null);
      setVariation((variation + 1) % 20);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar a escala mensal.');
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview || !confirmation) return;
    setBusy(true);
    setError('');
    let completedWeeks = 0;
    try {
      if (planningMode === 'month' && monthlyPreview) {
        const latest = await query.refetch();
        if (!latest.data || latest.error) throw new Error('Não foi possível conferir o histórico antes de confirmar. Tente novamente.');
        const steps = monthlyCommitSteps(monthlyPreview.mondays, preview.assignments, latest.data.plans);
        if (confirmation === 'publish') {
          const problems = steps.filter(step => !step.skip).flatMap(step => publicationCompatibilityIssues(step.assignments, step.monday, latest.data.context));
          if (problems.length) throw new Error(problems.join(' '));
        }
        for (const step of steps) {
          if (step.skip) { completedWeeks++; continue; }
          await action({
            action: confirmation,
            confirmed: true,
            period_start: step.monday,
            week_index: step.weekIndex,
            assignments: step.assignments,
            setup_version: setupVersion,
            plan_id: step.planId,
            version: step.version,
          });
          completedWeeks++;
        }
      } else {
        await action({
          action: confirmation,
          confirmed: true,
          period_start: monday,
          assignments: preview.assignments,
          setup_version: setupVersion,
          plan_id: stored?.id,
          version: stored?.version,
        });
      }
      await qc.invalidateQueries({ queryKey });
      setPreview(null);
      setMonthlyPreview(null);
      setConfirmation(null);
      setStored(null);
      if (confirmation === 'publish') onPublished();
    } catch (e) {
      const reason = e instanceof Error ? e.message : 'Não foi possível salvar.';
      setError(completedWeeks ? `${completedWeeks} semana(s) já confirmada(s). As demais não foram confirmadas; tente novamente para retomar sem repetir as publicadas. ${reason}` : reason);
      await qc.invalidateQueries({ queryKey });
      if (completedWeeks && confirmation === 'publish') onPublished();
    } finally {
      setBusy(false);
    }
  }

  const [syncedSetup, setSyncedSetup] = useState(false);

  useEffect(() => {
    if (!query.data || syncedSetup) return;
    const ans = query.data.context.answers;
    if (ans.planning_mode) setPlanningMode(ans.planning_mode);
    if (ans.planning_month) setSelectedMonth(ans.planning_month);
    if (ans.planning_week) setMonday(ans.planning_week);
    setSyncedSetup(true);
  }, [query.data, syncedSetup]);

  if (query.isPending) return <p role="status">Preparando planejamento…</p>;
  if (query.error || !query.data) {
    const msg = query.error?.message || 'Não foi possível carregar o planejamento.';
    const needsSetup = msg.toLowerCase().includes('configuração guiada');
    if (needsSetup) {
      return (
        <div className="scale-crm text-foreground space-y-3 p-5 border border-border rounded-lg bg-card">
          <h4 className="text-base font-semibold">Configure sua Escala 5x2 em poucos passos</h4>
          <p className="text-sm text-muted-foreground">
            Antes de gerar sua escala, informe o segmento da empresa, horários de funcionamento, setores e equipe.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenSetup && (
              <Button onClick={onOpenSetup}>
                <Settings2 className="size-4 mr-2" /> Começar configuração agora
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Atualizar
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="scale-crm text-foreground space-y-3 p-4 border border-border rounded-lg bg-card">
        <p role="alert" className="text-sm text-destructive font-medium">{msg}</p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const { context: c, plans } = query.data;
  const activeCtx = previewContext || c;
  const ruleConflicts = detectRuleConflicts(c.answers, c.rules);
  const publicationIssues = preview ? (monthlyPreview
    ? monthlyPreview.mondays.flatMap(weekMonday => publicationCompatibilityIssues(preview.assignments.filter(a => weekDates(weekMonday).includes(a.date)), weekMonday, activeCtx))
    : publicationCompatibilityIssues(preview.assignments, monday, activeCtx)) : [];
  const effectiveMode = c.answers.planning_mode || planningMode;
  const effectiveMonth = c.answers.planning_month || selectedMonth;
  const currentMonthLabel = monthOptions.find((m) => m.value === selectedMonth)?.label || selectedMonth;
  void effectiveMode;
  void effectiveMonth;

  return (
    <section className="scale-crm text-foreground space-y-5">
      <header className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <span className="module-kicker">Planejamento Inteligente</span>
          <h3 className="text-xl font-bold">Escala 5x2</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setCoverage(true)}>
            <Settings2 className="size-3.5 mr-1.5" /> Cobertura e equipe
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setSpecialDates(true)}>
            <CalendarDays className="size-3.5 mr-1.5" /> Feriados
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setCctOpen(true)}>
            Importar Convenção Coletiva (CCT)
          </Button>
        </div>
      </header>

      {ruleConflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1.5"
        >
          <strong className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            Atenção: a aba Regras da unidade está restringindo sua configuração do Wizard
          </strong>
          <ul className="list-disc pl-4 space-y-0.5">
            {ruleConflicts.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Seletor de Modo: Mês Inteiro vs Semanal */}
      <div className="flex border border-border rounded-xl p-1 bg-muted/40 w-full sm:max-w-sm">
        <button
          type="button"
          className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            planningMode === 'month' ? 'bg-background shadow-xs text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => {
            setPlanningMode('month');
            setPreview(null);
            setStored(null);
          }}
        >
          <CalendarRange className="size-3.5" /> Mês Todo (Recomendado)
        </button>
        <button
          type="button"
          className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            planningMode === 'week' ? 'bg-background shadow-xs text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => {
            setPlanningMode('week');
            setPreview(null);
            setStored(null);
          }}
        >
          <CalendarDays className="size-3.5" /> Semanal
        </button>
      </div>

      {/* Controles de Geração */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3 p-4 border border-border rounded-xl bg-card">
        {planningMode === 'month' ? (
          <>
            <label className="flex-1 min-w-56 text-sm">
              <span className="font-medium text-foreground block mb-1">Mês da Escala</span>
              <select
                className="admin-select w-full"
                aria-label="Escolher mês da escala"
                value={selectedMonth}
                disabled={busy}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setPreview(null);
                  setMonthlyPreview(null);
                  setStored(null);
                }}
              >
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <Button disabled={busy} onClick={() => void generateMonth()} className="bg-primary text-primary-foreground font-semibold">
              <WandSparkles className="size-4 mr-2" />
              {busy ? 'Calculando Mês com IA…' : preview ? 'Gerar Outra Proposta Mensal' : `Gerar Escala 5x2 de ${currentMonthLabel}`}
            </Button>
          </>
        ) : (
          <>
            <label className="flex-1 min-w-44 text-sm">
              <span className="font-medium text-foreground block mb-1">Semana começando em</span>
              <input
                aria-label="Semana começando em"
                type="date"
                className="w-full"
                value={monday}
                disabled={busy}
                onChange={(e) => {
                  setMonday(e.target.value);
                  setPreview(null);
                  setMonthlyPreview(null);
                  setStored(null);
                }}
              />
            </label>
            <Button disabled={busy} onClick={() => void generateWeek()}>
              <WandSparkles className="size-4 mr-2" />
              {busy ? 'Gerando…' : preview ? 'Gerar Outra Sugestão' : 'Gerar Sugestão Semanal'}
            </Button>
          </>
        )}
      </div>

      {/* Resumo de Feriados no Período */}
      {c.answers.special_dates.length > 0 && (
        <div className="text-xs text-muted-foreground space-y-1">
          {c.answers.special_dates.map((r) => (
            <p key={r.date}>
              • {r.date}: <strong>{r.name}</strong> — {r.closed ? 'Unidade Fechada' : 'Cobertura Especial'}
            </p>
          ))}
        </div>
      )}

      {error && <p role="alert" className="text-destructive font-medium">{error}</p>}
      {!c.answers.coverage.length && (
        <p className="text-muted-foreground">Cobertura mínima e ideal ainda não definidas. Configure em 'Cobertura e equipe'.</p>
      )}

      {/* Visualização da Escala e Ações */}
      {preview && (
        <>
          <ScalePlanPreview
            summary={preview}
            context={previewContext || c}
            monday={monday}
            datesOverride={monthlyPreview ? monthlyPreview.dates : undefined}
            isMonthly={planningMode === 'month'}
            monthLabel={currentMonthLabel}
            published={stored?.status === 'published'}
            locked={stored?.status === 'published' || busy}
            onChange={(assignments) => {
              const activeCtx = previewContext || c;
              if (monthlyPreview) {
                const weeklyResults = analyzeMonthlyPlan(monthlyPreview.mondays, assignments, activeCtx);
                const monthDaySet = new Set(monthlyPreview.dates);
                const combinedCoverage = weeklyResults.flatMap((r) => r.coverage).filter((row) => monthDaySet.has(row.date));
                const minTotal = combinedCoverage.reduce((n, r) => n + r.minimum, 0);
                const coveragePercent = minTotal
                  ? Math.round((100 * combinedCoverage.reduce((n, r) => n + Math.min(r.actual, r.minimum), 0)) / minTotal)
                  : 100;
                const monthOnlyMinutes = assignments
                  .filter((a) => monthDaySet.has(a.date))
                  .reduce((acc, a) => {
                    const dur = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000 - (a.break_minutes || 0);
                    return acc + Math.max(0, Math.round(dur));
                  }, 0);
                setPreview({
                  ...preview,
                  assignments,
                  issues: [...new Set(weeklyResults.flatMap((r) => r.issues))],
                  warnings: [...new Map(weeklyResults.flatMap((r) => r.warnings || []).map((w) => [w.message, w])).values()],
                  coverage: combinedCoverage,
                  preferences: weeklyResults.flatMap((r) => r.preferences),
                  total_minutes: monthOnlyMinutes,
                  coverage_percent: coveragePercent,
                });
              } else {
                setPreview(analyzePlan(assignments, monday, activeCtx));
              }
              setConfirmation(null);
            }}
          />

          {publicationIssues.length > 0 && (
            <div role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">
              <strong>Prévia disponível; publicação limitada pelas proteções atuais.</strong>
              <ul>{publicationIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>
            </div>
          )}

          <div className="flex flex-wrap gap-3 mt-6 pt-4 border-t border-border">
            {stored?.status !== 'published' ? (
              <>
                <Button variant="outline" disabled={busy} onClick={() => setConfirmation('save')}>
                  <Save className="size-4 mr-2" /> Salvar Proposta
                </Button>
                <Button disabled={busy || preview.issues.length > 0 || publicationIssues.length > 0} onClick={() => setConfirmation('publish')}>
                  <Send className="size-4 mr-2" /> Publicar Escala
                </Button>
              </>
            ) : (
              <Button
                variant="default"
                disabled={busy}
                onClick={async () => {
                  if (!confirm('Enviar a escala publicada no WhatsApp de cada colaborador cadastrado no CRM? Cada pessoa receberá apenas os próprios turnos e poderá responder CONFIRMO.')) {
                    return;
                  }
                  setError('');
                  setNotifyNotice('');
                  try {
                    const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday);
                    const periodStart = periodDates[0] || monday;
                    const periodEnd = periodDates[periodDates.length - 1] || monday;
                    const res = await apiFetch('/scale/notify-published', {
                      method: 'POST',
                      body: JSON.stringify({
                        company_id: companyId,
                        unit_id: unitId,
                        period_start: periodStart,
                        period_end: periodEnd,
                        confirmed: true,
                      }),
                    });
                    const body = await res.json().catch(() => ({}));
                    if (!res.ok) throw new Error(body.error || 'Não foi possível notificar a equipe no WhatsApp.');
                    setNotifyNotice(body.data?.message || 'Equipe notificada no WhatsApp.');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Não foi possível notificar a equipe no WhatsApp.');
                  }
                }}
              >
                <Send className="size-4 mr-2" /> Notificar equipe no WhatsApp
              </Button>
            )}
            {stored?.status === 'published' && (
              <Button
                variant="outline"
                disabled={loadingConfirmations}
                onClick={async () => {
                  setLoadingConfirmations(true);
                  try {
                    const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday);
                    const pStart = periodDates[0] || monday;
                    const pEnd = periodDates[periodDates.length - 1] || monday;
                    const res = await apiFetch(
                      `/scale/confirmations-summary?company_id=${companyId}&unit_id=${unitId}&period_start=${pStart}&period_end=${pEnd}`,
                    );
                    const body = await res.json().catch(() => ({}));
                    if (res.ok && body.data) setConfirmations(body.data);
                  } finally {
                    setLoadingConfirmations(false);
                  }
                }}
              >
                {loadingConfirmations ? 'Atualizando…' : 'Ver confirmações (WhatsApp)'}
              </Button>
            )}
            {notifyNotice && (
              <p role="status" className="w-full rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
                {notifyNotice}
              </p>
            )}
            {confirmations && (
              <div className="w-full rounded-xl border border-border bg-card p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-foreground">Confirmações da equipe (WhatsApp / App)</strong>
                  <span className="text-muted-foreground">
                    {confirmations.summary.confirmed_count}/{confirmations.summary.total_employees} confirmados · {confirmations.summary.pending_count} aguardando
                    {confirmations.summary.no_phone_count > 0 ? ` · ${confirmations.summary.no_phone_count} sem WhatsApp` : ''}
                    {confirmations.summary.issue_count > 0 ? ` · ${confirmations.summary.issue_count} com ajuste` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {confirmations.employees.map((emp) => (
                    <div key={emp.employee_id} className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-2.5 py-1.5">
                      <span className="font-medium truncate">{emp.display_name}</span>
                      <span className="shrink-0 text-[11px]">
                        {emp.status === 'confirmed'
                          ? `✅ Confirmou (${emp.confirmed_shifts}/${emp.total_shifts})`
                          : emp.status === 'issue'
                            ? '❗ Ajuste solicitado'
                            : emp.status === 'no_phone'
                              ? '⚠️ Sem WhatsApp'
                              : '⏳ Aguardando'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <Button
              variant="outline"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => {
                const map = new Map((activeCtx.employees || []).map((e) => [e.id, e.display_name]));
                const shiftMap = new Map((activeCtx.answers.shifts || []).map((s) => [s.id, s.name]));
                const rowsToExport = planningMode === 'month' && monthlyPreview
                  ? preview.assignments.filter((a) => monthlyPreview.dates.includes(a.date))
                  : preview.assignments;
                exportScaleAssignmentsCsv(rowsToExport, map, 'atentai-escala-5x2', {
                  shiftNames: shiftMap,
                  timezone: activeCtx.timezone,
                });
              }}
            >
              <Download className="size-4 mr-2" /> Exportar Excel (CSV)
            </Button>
            <Button
              variant="outline"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => {
                const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday);
                const dateSet = new Set(periodDates);
                const periodAssignments = preview.assignments.filter((a) => dateSet.has(a.date));
                const activeEmps = (activeCtx.employees || []).filter(
                  (e) => e.active && activeCtx.answers.employee_ids.includes(e.id),
                );
                const regimes: Record<string, EmployeeContractRegime> = {};
                for (const e of activeEmps) {
                  const cfg = activeCtx.answers.employees_config?.[e.id];
                  if (cfg) {
                    regimes[e.id] = {
                      sector: cfg.sector,
                      regime: cfg.regime,
                      dailyHours: cfg.daily_hours,
                      weeklyHours: cfg.weekly_hours,
                    };
                  }
                }
                const ot = calculateOvertime(periodAssignments, activeEmps, regimes, activeCtx.rules, activeCtx.timezone, {
                  specialDates: activeCtx.answers.special_dates,
                  includeNightExtension: activeCtx.answers.union_cct?.apply_night_extension_sumula_60 === true,
                  alternating: activeCtx.answers.rest_mode === 'alternating_6x1_4x3',
                });
                const summaryRows = activeEmps.map((e) => {
                  const cfg = activeCtx.answers.employees_config?.[e.id];
                  const empRows = periodAssignments.filter((a) => a.employee_id === e.id);
                  const workedDays = new Set(empRows.map((a) => a.date)).size;
                  const vacDays = periodDates.filter((d) => vacationOnDate(activeCtx.vacations || [], e.id, d)).length;
                  const offDays = Math.max(0, periodDates.length - workedDays - vacDays);
                  const d = ot[e.id];
                  return {
                    employeeName: e.display_name,
                    sector: cfg?.sector || activeCtx.answers.sectors[0] || 'Geral',
                    regime: cfg?.regime || '5x2_8h24',
                    workedDays,
                    offDays,
                    vacationDays: vacDays,
                    sundaysWorked: d?.sundayCount ?? 0,
                    holidaysWorked: d?.holidayCount ?? 0,
                    regularMinutes: d?.regularMinutes ?? 0,
                    rawNightMinutes: d?.rawNightMinutes ?? 0,
                    reducedNightMinutes: d?.reducedNightMinutes ?? 0,
                    nightExtensionRawMinutes: d?.nightExtensionRawMinutes ?? 0,
                    overtime50Minutes: d?.overtimeWeekdayMinutes ?? 0,
                    overtime100Minutes: d?.overtimeSundayMinutes ?? 0,
                    totalWorkedMinutes: d?.totalWorkedMinutes ?? 0,
                  };
                });
                const label = planningMode === 'month' ? currentMonthLabel : `Semana ${monday.split('-').reverse().join('/')}`;
                exportAccountingSummaryCsv(summaryRows, label);
              }}
            >
              <Download className="size-4 mr-2" /> Resumo Contábil (CSV)
            </Button>
            <Button
              variant="outline"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => void copyWhatsAppSummary(activeCtx)}
            >
              {copiedWhatsApp ? <Check className="size-4 mr-2 text-emerald-600" /> : <Copy className="size-4 mr-2" />}
              {copiedWhatsApp ? 'Copiado para WhatsApp' : 'Copiar para WhatsApp'}
            </Button>
            <Button
              variant="outline"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => window.print()}
            >
              <Printer className="size-4 mr-2" /> Imprimir / PDF
            </Button>
          </div>

          {confirmation && (
            <div className="border border-border bg-muted/30 rounded-lg p-4 mt-5 space-y-3">
              <p className="text-sm">
                {confirmation === 'publish'
                  ? `Publicar a escala para ${c.answers.employee_ids.length} colaboradores? ${monthlyPreview ? 'Cada semana é confirmada separadamente. Se houver interrupção, a confirmação pode ser retomada.' : ''} A versão será bloqueada para edições.`
                  : 'Salvar esta prévia como proposta de trabalho?'}
              </p>
              <div className="flex gap-3">
                <Button disabled={busy} onClick={() => void commit()}>
                  {confirmation === 'publish' ? 'Confirmar Publicação' : 'Confirmar Salvamento'}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Histórico de Propostas Salvas */}
      <div className="mt-8 border-t border-border pt-5">
        <h4 className="font-semibold text-sm mb-3">Escalas Salvas & Histórico</h4>
        <div className="space-y-2">
          {plans.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 border border-border rounded-lg bg-card">
              <span>
                <CalendarDays className="inline size-4 mr-2 text-primary" />
                <strong>{p.period_start}</strong> · {p.status === 'published' ? 'Publicada' : 'Proposta'} · versão {p.version}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMonday(p.period_start);
                  setPlanningMode('week');
                  setMonthlyPreview(null);
                  setStored(p);
                  setPreview(p.summary);
                  setPreviewContext(p.summary.context || c);
                  setSetupVersion(p.setup_version);
                  setConfirmation(null);
                }}
              >
                Abrir
              </Button>
            </div>
          ))}
          {!plans.length && <p className="text-muted-foreground text-sm">Nenhuma proposta salva ainda.</p>}
        </div>
      </div>

      {coverage && (
        <ScaleCoverageEditor
          context={c}
          saving={busy}
          onClose={() => setCoverage(false)}
          onSave={async (rows, links, rest_mode, fixed_rest_days) => {
            setBusy(true);
            try {
              await action({
                action: 'configure',
                confirmed: true,
                coverage: rows,
                employee_shifts: links,
                rest_mode,
                fixed_rest_days,
                setup_version: c.setup_version,
              });
              await qc.invalidateQueries({ queryKey });
              setCoverage(false);
              setPreview(null);
              setMonthlyPreview(null);
              setStored(null);
              setConfirmation(null);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

      {specialDates && (
        <ScaleSpecialDatesEditor
          answers={c.answers}
          employees={c.employees}
          saving={busy}
          onClose={() => setSpecialDates(false)}
          onSave={async (dates) => {
            setBusy(true);
            try {
              await action({
                action: 'special_dates',
                confirmed: true,
                special_dates: dates,
                setup_version: c.setup_version,
              });
              await qc.invalidateQueries({ queryKey });
              setSpecialDates(false);
              setPreview(null);
              setMonthlyPreview(null);
              setStored(null);
              setConfirmation(null);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      <ScaleCctImporter open={cctOpen} onOpenChange={setCctOpen} companyId={companyId} />
    </section>
  );
}
