import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, startOfWeek, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { AlertTriangle, CalendarDays, Check, CheckCircle2, Copy, Download, Printer, Settings2, Sparkles, WandSparkles, Save, Send, CalendarRange, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { approvedFullDayOff, analyzePlan, minimumCoveragePercent, completeCoverage, weekDates, type PlanAssignment, type PlanResult, type PlanningContext, type StoredPlan } from '@/lib/scale-planning';
import { analyzeMonthlyPlan, auditMonthlyAssignments, getAvailableMonthOptions, getMonthDays, getMonthMondays, type MonthlyPlanResult } from '@/lib/scale-monthly';
import { calculateMonthlyInWorker, calculateStrategicInWorker } from '@/lib/scale-monthly-client';
import { createScaleDemoContext } from '@/lib/scale-demo';
import { exportAccountingSummaryCsv, exportScaleAssignmentsCsv } from '@/lib/scale-holidays';
import { calculateOvertime, type EmployeeContractRegime } from '@/lib/scale-union-compliance';
import { vacationOnDate } from '@/lib/scale-vacations';
import { detectRuleConflicts } from '@/lib/scale-feasibility';
import {
  type StrategicOptimizationReport,
  type StrategicScenario,
} from '@/lib/scale-strategy';
import { cn } from '@/lib/utils';
import { apiFetch } from './lib/api';
import ScaleJourneySteps from './ScaleJourneySteps';
import ScaleCoverageEditor from './ScaleCoverageEditor';
import ScaleOperationEditor from './ScaleOperationEditor';
import ScaleHourSuggestions from './ScaleHourSuggestions';
import type { HourSuggestion } from '@/lib/scale-hour-suggestions';
import { formatMinutesHM } from '@/lib/scale-5x2-rules';
import ScalePlanPreview from './ScalePlanPreview';
import ScaleRotationHistory from './ScaleRotationHistory';
import ScaleSpecialDatesEditor from './ScaleSpecialDatesEditor';
import { ScaleCctImporter } from './ScaleCctImporter';
import { monthlyCommitSteps, publicationCompatibilityIssues, fingerprint } from '@/lib/scale-publication';
import { clearScaleDraft, readScaleDraft, scaleDraftKey, writeScaleDraft, type LocalScaleDraft } from '@/lib/scale/draft-recovery';
import { SCALE_PLANNING_START, SCALE_PLANNING_FIRST_MONTH, SCALE_PLANNING_FIRST_MONDAY, isPlanningDate, planningDateForWeek, assignmentsBeforePlanningStart } from '@/lib/scale-planning-period';

export interface ScalePlanningTabProps {
  companyId: string;
  userId?: string;
  unitId: string;
  onPublished: () => void;
  onOpenSetup?: () => void;
  onOpenTeam?: () => void;
  onOpenAgenda?: () => void;
  onOpenResults?: (month: string) => void;
  active?: boolean;
  autoCalculate?: boolean;
  onAutoCalculateConsumed?: () => void;
}

// A date picker selects a calendar day, not necessarily a Monday. Keep the
// published-plan identity canonical without altering the strict server contract.
function mondayForDate(value: string): string | null {
  const date = parseISO(value);
  if (Number.isNaN(date.getTime()) || format(date, 'yyyy-MM-dd') !== value) return null;
  const start = format(startOfWeek(date, { weekStartsOn: 1 }), 'yyyy-MM-dd');
  return start < SCALE_PLANNING_FIRST_MONDAY ? SCALE_PLANNING_FIRST_MONDAY : start;
}

export default function ScalePlanningTab({ companyId, userId, unitId, onPublished, onOpenSetup, onOpenTeam, onOpenAgenda, onOpenResults, active = true, autoCalculate = false, onAutoCalculateConsumed }: ScalePlanningTabProps) {
  const qc = useQueryClient();
  const queryKey = ['scale-planning', companyId, unitId];
  const [specialDates, setSpecialDates] = useState(false);
  const [cctOpen, setCctOpen] = useState(false);

  // Modo de planejamento: 'month' (Mês todo) ou 'week' (Semanal)
  const [planningMode, setPlanningMode] = useState<'month' | 'week'>('month');

  // Mês selecionado (padrão: mês atual)
  const monthOptions = getAvailableMonthOptions(6).filter(option=>option.value>=SCALE_PLANNING_FIRST_MONTH);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => monthOptions[0]?.value || format(new Date(), 'yyyy-MM'));

  // Semana selecionada
  const [monday, setMonday] = useState(() => mondayForDate(format(addDays(new Date(), 7), 'yyyy-MM-dd')) || SCALE_PLANNING_FIRST_MONDAY);

  const [referenceDate, setReferenceDate] = useState(() => planningDateForWeek(monday));
  useEffect(() => {
    setReferenceDate(date => mondayForDate(date) === monday ? date : planningDateForWeek(monday));
  }, [monday]);

  const [coverage, setCoverage] = useState(false);
  const [operationEditor, setOperationEditor] = useState(false);
  const [operationPage, setOperationPage] = useState<"shifts" | "hours">("shifts");
  const [hourSuggestion,setHourSuggestion]=useState<HourSuggestion|null>(null);
  const [operationNotice, setOperationNotice] = useState('');
  const [preview, setPreview] = useState<PlanResult | null>(null);
  const [monthlyPreview, setMonthlyPreview] = useState<MonthlyPlanResult | null>(null);
  const [setupVersion, setSetupVersion] = useState(0);
  const [stored, setStored] = useState<StoredPlan | null>(null);
  const draftKey = scaleDraftKey(userId,companyId,unitId);
  const [recovery, setRecovery] = useState<LocalScaleDraft|null>(()=>readScaleDraft(draftKey));
  const [backupFailed,setBackupFailed]=useState(false);
  const [autoSave,setAutoSave]=useState(false);
  const [saveMarker,setSaveMarker]=useState<string|null>(null);
  const [failedMarker,setFailedMarker]=useState<string|null>(null);
  const [savedAt,setSavedAt]=useState<number|null>(null);
  const [autoSaving,setAutoSaving]=useState(false);
  const previewMarker=preview ? `${planningMode}:${planningMode==='month'?selectedMonth:monday}:${setupVersion}:${fingerprint(preview.assignments)}` : null;
  const [completion, setCompletion] = useState<{ kind: 'save' | 'publish'; label: string } | null>(null);
  const reviewAnchor = useRef<HTMLDivElement>(null);
  const confirmationAnchor = useRef<HTMLDivElement>(null);
  const planningRoot = useRef<HTMLElement>(null);
  const blockersDetails = useRef<HTMLDetailsElement>(null);
  // Keep the review actions below the existing mobile module navigation.
  // The offset tracks wrapping at small widths and browser zoom.
  useEffect(() => {
    if (!active || !planningRoot.current) return;
    const root=planningRoot.current;
    const nav=root.closest('.module-shell')?.querySelector('nav[aria-label="Escala"]') ?? document.querySelector('nav[aria-label="Escala"]');
    if (!nav) return;
    const measure=()=>root.style.setProperty('--scale-review-nav-height', `${nav.getBoundingClientRect().height}px`);
    measure();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    observer?.observe(nav);
    window.addEventListener('resize',measure);
    return ()=>{observer?.disconnect();window.removeEventListener('resize',measure);root.style.removeProperty('--scale-review-nav-height');};
  },[active,Boolean(preview)]);
  const [busy, setBusy] = useState(false);
  const [monthlyProgress, setMonthlyProgress] = useState('');
  const [weekProgress, setWeekProgress] = useState<{current:number;total:number}|null>(null);
  const [calculationResult, setCalculationResult] = useState<{milliseconds:number; turns:number; coverage:number; incomplete:boolean}|null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!monthlyProgress) { setElapsed(0); return; }
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now()-started)/1000)), 1000);
    return () => window.clearInterval(timer);
  }, [Boolean(monthlyProgress)]);
  const [demo, setDemo] = useState<{ result: MonthlyPlanResult; context: PlanningContext } | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const monthlyJob = useRef<AbortController | null>(null);
  const previewAnchor = useRef<HTMLDivElement>(null);
  useEffect(() => () => { monthlyJob.current?.abort(); monthlyJob.current = null; }, [companyId, unitId]);
  useEffect(() => { if (active && (preview || demo)) previewAnchor.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' }); }, [Boolean(preview), Boolean(demo), active]);
  useEffect(() => { if (active && completion) reviewAnchor.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, [completion, active]);
  const [error, setError] = useState('');
  const [notifyNotice, setNotifyNotice] = useState('');
  const [notifyingTeam, setNotifyingTeam] = useState(false);
  const [strategicReport, setStrategicReport] = useState<StrategicOptimizationReport | null>(null);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(null);
  const [applyingStrategy, setApplyingStrategy] = useState(false);
  const [confirmations, setConfirmations] = useState<{
    summary: { total_employees: number; confirmed_count: number; pending_count: number; issue_count: number; no_phone_count: number };
    employees: Array<{ employee_id: string; display_name: string; has_phone: boolean; total_shifts: number; confirmed_shifts: number; status: 'confirmed' | 'issue' | 'no_phone' | 'pending'; last_message: string | null }>;
  } | null>(null);
  useEffect(() => { setConfirmations(null); setNotifyNotice(''); }, [monday, selectedMonth, planningMode]);
  const [loadingConfirmations, setLoadingConfirmations] = useState(false);
  const [confirmation, setConfirmation] = useState<'save' | 'publish' | null>(null);
  useEffect(() => { if (active && confirmation) confirmationAnchor.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, [confirmation, active]);
  const [variation, setVariation] = useState(0);
  const [previewContext, setPreviewContext] = useState<PlanningContext | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  async function copyWhatsAppSummary(activeCtx: PlanningContext) {
    if (!preview || preview.assignments.length === 0) return;
    const empMap = new Map((activeCtx.employees || []).map((e) => [e.id, e.display_name]));
    const byDate = new Map<string, string[]>();
    const allowedDates = new Set(planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date=>isPlanningDate(date,SCALE_PLANNING_START)));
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
      publishedView ? 'ESCALA PUBLICADA' : 'PRÉVIA NÃO PUBLICADA — sujeita a alterações; não utilizar como escala oficial.',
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
    refetchOnMount: autoCalculate ? 'always' : true,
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

  async function action(values: Record<string, unknown>, signal?: AbortSignal) {
    const res = await apiFetch('/scale/planning', {
      method: 'POST',
      ...(signal ? { signal } : {}),
      body: JSON.stringify({ ...values, company_id: companyId, unit_id: unitId }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error || body.data == null) {
      throw new Error([body?.error, ...(Array.isArray(body?.issues) ? body.issues : [])].filter(Boolean).join(' ') || `Não foi possível confirmar a operação (HTTP ${res.status}). Confira o histórico antes de tentar novamente.`);
    }
    return body.data;
  }

  async function loadMonthlySnapshot(monthKey: string, signal?: AbortSignal): Promise<{context: PlanningContext; plans: StoredPlan[]}> {
    const res = await apiFetch(`/scale/planning?company_id=${companyId}&unit_id=${unitId}&planning_month=${monthKey}`, signal ? {signal} : {});
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.data?.context || !Array.isArray(body.data?.plans)) throw new Error(body.error || 'Não foi possível conferir o histórico do mês. Tente novamente.');
    return body.data;
  }

  function pendingMonthAssignments(result: MonthlyPlanResult, rows = result.allAssignments) {
    const publishedDates = new Set((result.publishedMondays ?? []).flatMap(weekDates));
    return rows.filter(row => !publishedDates.has(row.date));
  }

  async function buildMonthlyFromContext(monthKey: string, ctx: PlanningContext, signal: AbortSignal): Promise<{ monthResult: MonthlyPlanResult; combined: PlanResult }> {
    const snapshot = await loadMonthlySnapshot(monthKey, signal);
    if (snapshot.context.setup_version !== ctx.setup_version) throw new Error('A configuração mudou. Gere novamente.');
    const calculationContext = {...ctx, existing:snapshot.context.existing, planningStart:SCALE_PLANNING_START, launchCutoffPublicationReady:snapshot.context.launchCutoffPublicationReady===true};
    const monthResult = await calculateMonthlyInWorker(monthKey, calculationContext, variation, signal, (done, total) => {
      setWeekProgress({current:done,total});
      setMonthlyProgress(`Calculando semana ${done} de ${total}…`);
    }, snapshot.plans);
    if(assignmentsBeforePlanningStart(pendingMonthAssignments(monthResult),ctx.timezone))throw new Error('O cálculo retornou turnos anteriores a 16/12/2026.');
    const dateSet = new Set(monthResult.dates);
    const combined: PlanResult = {
      assignments: monthResult.allAssignments,
      issues: monthResult.issues,
      warnings: monthResult.warnings,
      coverage: Object.values(monthResult.weeklySummaries).flatMap(s => s.coverage).filter(row => dateSet.has(row.date)),
      coverage_issues: Object.values(monthResult.weeklySummaries).flatMap(s => s.coverage_issues ?? []),
      preferences: Object.values(monthResult.weeklySummaries).flatMap(s => s.preferences),
      total_minutes: monthResult.totalMinutes,
      coverage_percent: monthResult.overallCoveragePercent,
      context: calculationContext,
    };
    return { monthResult, combined };
  }

  async function loadScenarioIntoPreview(scenario: StrategicScenario, signal: AbortSignal) {
    const monthly = planningMode === 'month'
      ? await buildMonthlyFromContext(selectedMonth, scenario.recommendedContext, signal)
      : null;
    if (signal.aborted) return;
    setSelectedScenarioId(scenario.id);
    setStored(null);
    setConfirmation(null);
    setError('');
    setMonthlyPreview(monthly?.monthResult ?? null);
    setPreview(monthly?.combined ?? scenario.planResult);
    setPreviewContext(monthly?.combined.context ?? scenario.recommendedContext);
    setSetupVersion(scenario.recommendedContext.setup_version);
  }

  // Strategy calculations and scenario previews also run off the UI thread.
  // A cancelled or superseded calculation cannot replace the current preview.
  async function runStrategicJob(work: (signal: AbortSignal) => Promise<void>) {
    if (monthlyJob.current || busy) return;
    const controller = new AbortController();
    monthlyJob.current = controller;
    setBusy(true);
    setError('');
    setWeekProgress(null);
    setCalculationResult(null);
    setMonthlyProgress('Simulando alternativas com a equipe atual…');
    try {
      await work(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Não foi possível executar a otimização estratégica.');
    } finally {
      if (monthlyJob.current === controller) {
        monthlyJob.current = null;
        setBusy(false);
        setMonthlyProgress('');
      }
    }
  }

  async function runStrategicOptimization(baseCtxOverride?: PlanningContext) {
    const source = baseCtxOverride || query.data?.context;
    if (!source || busy || applyingStrategy) return;
    const baseContext = {...source,planningStart:SCALE_PLANNING_START};
    setCompletion(null);
    setDemo(null);
    setConfirmation(null);
    await runStrategicJob(async signal => {
      const snapshot = planningMode === 'month' ? await loadMonthlySnapshot(selectedMonth, signal) : null;
      if (signal.aborted) return;
      if (snapshot && snapshot.context.setup_version !== baseContext.setup_version) throw new Error('A configuração mudou. Gere novamente.');
      const pendingMondays = snapshot ? getMonthMondays(selectedMonth, SCALE_PLANNING_START).filter(day=>!snapshot.plans.some(plan=>plan.period_start===day&&plan.status==='published')) : [];
      const missing = (day:string) => monthlyPreview?.monthKey===selectedMonth
        ? (monthlyPreview.weeklySummaries[day]?.coverage ?? []).filter(row=>row.date.startsWith(selectedMonth)).reduce((n,row)=>n+Math.max(0,row.minimum-row.actual),0)
        : 0;
      const activeDays = (day:string) => weekDates(day).filter(date=>date.startsWith(selectedMonth)&&isPlanningDate(date,SCALE_PLANNING_START)).length;
      const targetMonday = snapshot ? pendingMondays.sort((a,b)=>missing(b)-missing(a)||activeDays(b)-activeDays(a))[0] : monday;
      if (!targetMonday) throw new Error('Todas as semanas do mês já estão publicadas.');
      const report = await calculateStrategicInWorker(targetMonday, snapshot ? {...baseContext,existing:snapshot.context.existing} : baseContext, variation, signal);
      await loadScenarioIntoPreview(report.bestZeroHireScenario, signal);
      if (signal.aborted) return;
      setStrategicReport(report);
      setVariation(v => (v + 1) % 20);
    });
  }

  async function applyStrategicScenario(scenario: StrategicScenario) {
    if (!query.data) return;
    if (!confirm(`Aplicar "${scenario.title}" na configuração da unidade? Os horários/turnos, vínculos e folgas da unidade serão atualizados para permitir salvar e publicar com 0 contratações.`)) {
      return;
    }
    setApplyingStrategy(true);
    setError('');
    setNotifyNotice('');
    try {
      const ans = scenario.recommendedContext.answers;
      await action({
        action: 'configure',
        confirmed: true,
        shifts: ans.shifts,
        coverage: ans.coverage,
        employee_shifts: ans.employee_shifts,
        rest_mode: ans.rest_mode,
        fixed_rest_days: ans.fixed_rest_days,
        special_dates: ans.special_dates,
        setup_version: query.data.context.setup_version,
      });
      const refreshed = await query.refetch();
      setNotifyNotice(`Reorganização "${scenario.title}" aplicada na unidade. Gere e revise a nova proposta antes de salvar ou publicar.`);
      setStrategicReport(null);
      setSelectedScenarioId(null);
      if (refreshed.data) {
        const freshCtx = {...refreshed.data.context,planningStart:SCALE_PLANNING_START};
        setPreview(null);
        setMonthlyPreview(null);
        setStored(null);
        await runStrategicJob(async signal => {
          if (planningMode === 'month') {
            const { monthResult, combined } = await buildMonthlyFromContext(selectedMonth, freshCtx, signal);
            if (signal.aborted) return;
            setMonthlyPreview(monthResult);
            setPreview(combined);
            setPreviewContext(freshCtx);
            setSetupVersion(freshCtx.setup_version);
          } else {
            const nextReport = await calculateStrategicInWorker(monday, freshCtx, variation, signal);
            await loadScenarioIntoPreview(nextReport.bestZeroHireScenario, signal);
            if (!signal.aborted) setStrategicReport(nextReport);
          }
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível aplicar a reorganização estratégica.');
    } finally {
      setApplyingStrategy(false);
    }
  }

  // Geração semanal
  async function generateWeek() {
    if (busy || applyingStrategy) return;
    const startedAt = performance.now();
    setPreview(null);
    setPreviewContext(null);
    setWeekProgress(null); setCalculationResult(null);
    setMonthlyProgress('Calculando escala semanal…');
    setCompletion(null);
    setDemo(null);
    setBusy(true);
    setError('');
    setConfirmation(null);
    setMonthlyPreview(null);
    setStrategicReport(null);
    setSelectedScenarioId(null);
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 45000);
      // Bound the UI wait even if the transport fails to propagate AbortSignal.
      let rejectOnAbort: (() => void) | undefined;
      const aborted = new Promise<never>((_, reject) => {
        rejectOnAbort = () => reject(new DOMException('Calculation timed out', 'AbortError'));
        controller.signal.addEventListener('abort', rejectOnAbort, { once: true });
      });
      const data = await Promise.race([action({ action: 'generate', period_start: monday, variation }, controller.signal), aborted]).finally(() => {
        window.clearTimeout(timeout);
        if (rejectOnAbort) controller.signal.removeEventListener('abort', rejectOnAbort);
      });
      if (!data.summary || !Array.isArray(data.summary.assignments)) throw new Error('O cálculo não retornou um diagnóstico válido. Tente novamente.');
      // Keep the server's diagnostic, even when no legal assignment exists.
      // An empty preview is never publishable or saveable.
      if (!data.summary.assignments.length) {
        setError(data.summary.issues?.join(' ') || 'Nenhum turno gerado. Revise a cobertura e as folgas na prévia abaixo.');
      }
      const generationContext = {...(data.context || query.data?.context),planningStart:SCALE_PLANNING_START};
      if (assignmentsBeforePlanningStart(data.summary.assignments,generationContext.timezone || 'America/Sao_Paulo')) throw new Error('O cálculo retornou turnos anteriores a 16/12/2026. Atualize o sistema antes de salvar.');
      setPreview(data.summary);
      setCalculationResult({milliseconds:performance.now()-startedAt,turns:data.summary.assignments.length,coverage:data.summary.coverage_percent,incomplete:false});
      setPreviewContext(generationContext);
      setSetupVersion(data.setup_version);
      // Recalculation after explicitly reopening a draft preserves its identity/version.
      setStored(current => current?.status === 'draft' && current.period_start === monday ? current : null);
      setVariation((variation + 1) % 20);
    } catch (e) {
      setError(e instanceof Error && e.name === 'AbortError' ? 'O cálculo semanal excedeu 45 segundos. Tente novamente ou revise a equipe e a cobertura.' : e instanceof Error ? e.message : 'Não foi possível gerar.');
    } finally {
      console.info('[scale] weekly elapsed ms', Math.round(performance.now() - startedAt));
      setBusy(false);
      setMonthlyProgress('');
    }
  }

  // O cálculo roda fora da thread da interface. A reorganização é uma
  // decisão separada: nunca substituímos silenciosamente a configuração da unidade.
  async function generateMonth(testMode = false) {
    if (!query.data || monthlyJob.current || busy) return;
    const startedAt = performance.now();
    setCompletion(null);
    let baseContext = {...(testMode ? createScaleDemoContext() : query.data.context),planningStart:SCALE_PLANNING_START};
    const controller = new AbortController();
    monthlyJob.current = controller;
    setBusy(true);
    setDemoBusy(testMode);
    setError('');
    setConfirmation(null);
    setDemo(null);
    setPreview(null);
    setMonthlyPreview(null);
    setStored(null);
    setStrategicReport(null);
    setSelectedScenarioId(null);
    setPreviewContext(null);
    setWeekProgress(null); setCalculationResult(null);
    setMonthlyProgress('Preparando a escala…');
    try {
      const snapshot = testMode ? null : await loadMonthlySnapshot(selectedMonth, controller.signal);
      if (snapshot) baseContext = {...snapshot.context,planningStart:SCALE_PLANNING_START};
      const monthResult = await calculateMonthlyInWorker(selectedMonth, baseContext, variation, controller.signal, (done, total) => {
        setWeekProgress({current:done,total});
        setMonthlyProgress(`Calculando semana ${done} de ${total}…`);
      }, snapshot?.plans ?? []);
      if (controller.signal.aborted) return;
      if(assignmentsBeforePlanningStart(pendingMonthAssignments(monthResult),baseContext.timezone))throw new Error('O cálculo retornou turnos anteriores a 16/12/2026.');
      if (!monthResult.allAssignments.some(a => monthResult.dates.includes(a.date))) {
        setError(monthResult.issues[0] || 'Nenhum turno pôde ser gerado. Confira a cobertura e as folgas na prévia abaixo.');
      }
      const combinedSummary: PlanResult = {
        assignments: monthResult.allAssignments,
        issues: monthResult.issues,
        warnings: monthResult.warnings,
        coverage: Object.values(monthResult.weeklySummaries).flatMap((week) => week.coverage).filter(row => monthResult.dates.includes(row.date)),
        coverage_issues: Object.values(monthResult.weeklySummaries).flatMap(week => week.coverage_issues ?? []),
        preferences: Object.values(monthResult.weeklySummaries).flatMap((week) => week.preferences),
        total_minutes: monthResult.totalMinutes,
        coverage_percent: monthResult.overallCoveragePercent,
        context: baseContext,
      };
      if (!testMode) setCalculationResult({milliseconds:performance.now()-startedAt,turns:monthResult.allAssignments.filter(a=>monthResult.dates.includes(a.date)).length,coverage:monthResult.overallCoveragePercent,incomplete:monthResult.mondays.some(day=>!monthResult.weeklySummaries[day])});
      if (testMode) {
        setDemo({ result: monthResult, context: baseContext });
      } else {
        setMonthlyPreview(monthResult);
        setPreview(combinedSummary);
        setPreviewContext(baseContext);
        setSetupVersion(baseContext.setup_version);
        setVariation((v) => (v + 1) % 20);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Não foi possível gerar a escala mensal.');
    } finally {
      console.info('[scale] monthly elapsed ms', Math.round(performance.now() - startedAt));
      if (monthlyJob.current === controller) {
        monthlyJob.current = null;
        setBusy(false);
        setDemoBusy(false);
        setMonthlyProgress('');
      }
    }
  }

  const commitInFlight = useRef(false);
  async function notifyPublishedPeriod(pendingOnly: boolean): Promise<string> {
    const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date => isPlanningDate(date, SCALE_PLANNING_START));
    const res = await apiFetch('/scale/notify-published', {
      method: 'POST',
      body: JSON.stringify({ company_id: companyId, unit_id: unitId, period_start: periodDates[0] || monday, period_end: periodDates.at(-1) || monday, confirmed: true, pending_only: pendingOnly }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.data || typeof body.data.message !== 'string') throw new Error(body?.error || 'Não foi possível confirmar o envio ao WhatsApp. Confira antes de reenviar.');
    return body.data.message;
  }

  async function commit(notifyAfterPublication = false, automatic = false) {
    const operation=automatic ? 'save' : confirmation;
    if (commitInFlight.current || !preview || !preview.assignments.length || !operation) return;
    if(monthlyPreview?.mondays.some(day=>!monthlyPreview.weeklySummaries[day])) {setError('Há semanas sem cálculo. Gere novamente ou salve cada semana concluída separadamente.');return;}
    if (assignmentsBeforePlanningStart(monthlyPreview ? pendingMonthAssignments(monthlyPreview,preview.assignments) : preview.assignments,(previewContext || query.data?.context)?.timezone || 'America/Sao_Paulo')) { setError('A proposta contém turnos anteriores a 16/12/2026. Gere uma nova escala antes de confirmar.'); return; }
    if (setupVersion !== query.data?.context.setup_version) { setError('A equipe ou a configuração mudou. Gere a escala novamente antes de confirmar.'); return; }
    commitInFlight.current = true;
    setAutoSaving(automatic);
    const savedMarker=previewMarker;
    const localDraft=readScaleDraft(draftKey);
    const localSavedAt=localDraft && localDraft.mode===planningMode && localDraft.setupVersion===setupVersion
      && (planningMode==='month'?localDraft.month===selectedMonth:localDraft.monday===monday)
      && fingerprint(localDraft.assignments)===fingerprint(preview.assignments) ? localDraft.savedAt : undefined;
    setBusy(true);
    setError('');
    let completedWeeks = 0;
    let currentCommitWeek = '';
    let savedWeekId: string | null = null;
    const commitStartedAt = performance.now();
    try {
      if (planningMode === 'month' && monthlyPreview) {
        const latest = await loadMonthlySnapshot(selectedMonth);
        if (latest.context.setup_version !== setupVersion) throw new Error('A configuração mudou. Gere novamente antes de confirmar. Nenhuma semana foi confirmada nesta tentativa.');
        const steps = monthlyCommitSteps(monthlyPreview.mondays, preview.assignments, latest.plans, monthlyPreview.baseline);
        if (operation === 'publish') {
          const problems = steps.filter(step => !step.skip).flatMap(step => publicationCompatibilityIssues(step.assignments, step.monday, {...latest.context,planningStart:SCALE_PLANNING_START}));
          if (problems.length) throw new Error(problems.join(' '));
          const review = analyzeMonthlyPlan(monthlyPreview.mondays,preview.assignments,{...latest.context,planningStart:SCALE_PLANNING_START},steps.filter(step=>step.skip).map(step=>step.monday));
          const freshIssues = [...new Set(review.flatMap(week=>week.issues))];
          if(freshIssues.length)throw new Error('Nenhuma semana foi confirmada nesta tentativa. '+freshIssues.join(' '));
        }
        const savedIds=new Map<string,string>();
        for (const step of steps) {
          if (step.skip) {
            setMonthlyPreview(prev=>prev?{...prev,publishedMondays:[...new Set([...(prev.publishedMondays??[]),step.monday])]}:prev);
            completedWeeks++;continue;
          }
          currentCommitWeek = step.monday;
          const saved=await action({
            action: operation,
            confirmed: true,
            period_start: step.monday,
            week_index: step.weekIndex,
            assignments: step.assignments,
            setup_version: setupVersion,
            plan_id: step.planId,
            version: step.version,
          });
          if (automatic && (typeof saved.id!=='string' || !saved.id)) throw new Error('O servidor não retornou a identificação do rascunho. Confira o histórico antes de tentar novamente.');
          if(operation==='save'&&typeof saved.id==='string')savedIds.set(step.monday,saved.id);
          if(operation==='publish')setMonthlyPreview(prev=>prev?{...prev,publishedMondays:[...new Set([...(prev.publishedMondays??[]),step.monday])],weeklySummaries:{...prev.weeklySummaries,[step.monday]:saved.summary??prev.weeklySummaries[step.monday]}}:prev);
          completedWeeks++;
        }
        if(operation==='save'&&savedIds.size) {
          // Rebase only on a verified snapshot of this exact successful save.
          // A failed refresh does not invalidate the already completed operation.
          try {
            const refreshed=await loadMonthlySnapshot(selectedMonth);
            const baseline={...monthlyPreview.baseline};
            for(const step of steps) {
              const matching=refreshed.plans.find(p=>p.period_start===step.monday&&p.id===savedIds.get(step.monday)&&p.status==='draft'&&fingerprint(p.assignments)===fingerprint(step.assignments));
              if(matching)baseline[step.monday]={id:matching.id,version:matching.version};
            }
            setMonthlyPreview(prev=>prev?{...prev,baseline}:prev);
          } catch { /* Keep the original baseline and require reconciliation on edits. */ }
        }
      } else {
        currentCommitWeek = monday;
        const saved=await action({
          action: operation,
          confirmed: true,
          period_start: monday,
          assignments: preview.assignments,
          setup_version: setupVersion,
          plan_id: stored?.id,
          version: stored?.version,
        });
        if (automatic && (typeof saved.id!=='string' || !saved.id)) throw new Error('O servidor não retornou a identificação do rascunho. Confira o histórico antes de tentar novamente.');
        if (typeof saved.id==='string') savedWeekId=saved.id;
      }
      await qc.invalidateQueries({ queryKey });
      await qc.invalidateQueries({ queryKey: ['scale-results', companyId, unitId] });
      setSaveMarker(savedMarker);
      setSavedAt(Date.now());
      setFailedMarker(null);
      if(localSavedAt!==undefined) clearScaleDraft(draftKey,localSavedAt);
      setRecovery(readScaleDraft(draftKey));
      if (!automatic) setCompletion({ kind: operation, label: planningMode === 'month' ? currentMonthLabel : `Semana de ${monday.split('-').reverse().join('/')}` });
      setConfirmation(null);
      if (operation === 'publish') {
        // Publication is already committed. Notification failure cannot undo it,
        // and a notification is never attempted after a partial/failed batch.
        if (notifyAfterPublication) {
          setNotifyingTeam(true);
          setNotifyNotice('');
          try {
            setNotifyNotice(await notifyPublishedPeriod(false));
          } catch (e) {
            setNotifyNotice('Escala publicada. Envio ao WhatsApp não confirmado: ' + (e instanceof Error ? e.message : 'Confira a conexão antes de reenviar.'));
          } finally { setNotifyingTeam(false); }
        }
        onPublished();
        // Keep the outcome visible when the manager explicitly requested delivery.
        if (!notifyAfterPublication) onOpenResults?.(planningMode === 'month' ? selectedMonth : monday.slice(0, 7));
      } else if (planningMode === 'week') {
        const latest = qc.getQueryData<{ context: PlanningContext; plans: StoredPlan[] }>(queryKey);
        setStored(latest?.plans.find(plan => plan.period_start === monday && plan.status === 'draft' && plan.id===savedWeekId && fingerprint(plan.assignments)===fingerprint(preview.assignments)) || null);
      }
    } catch (e) {
      if (automatic) setFailedMarker(savedMarker);
      const detail = e instanceof Error ? e.message : 'Não foi possível confirmar a operação.';
      const reason = currentCommitWeek ? `Semana de ${currentCommitWeek.split('-').reverse().join('/')}: ${detail}` : detail;
      setError(completedWeeks ? `${completedWeeks} semana(s) já confirmada(s). As demais não foram confirmadas; tente novamente para retomar sem repetir as publicadas. ${reason}` : reason);
      await qc.invalidateQueries({ queryKey });
      await qc.invalidateQueries({ queryKey: ['scale-results', companyId, unitId] });
      if (completedWeeks && operation === 'publish') onPublished();
    } finally {
      console.info('[scale] commit elapsed ms', Math.round(performance.now() - commitStartedAt));
      commitInFlight.current = false;
      setAutoSaving(false);
      setBusy(false);
    }
  }

  const [syncedSetup, setSyncedSetup] = useState(false);

  useEffect(() => {
    if (!query.data || syncedSetup || (autoCalculate && query.isFetching)) return;
    const ans = query.data.context.answers;
    if (ans.planning_mode) setPlanningMode(ans.planning_mode);
    if (ans.planning_month && monthOptions.some(option => option.value === ans.planning_month)) setSelectedMonth(ans.planning_month);
    const configuredMonday = mondayForDate(ans.planning_week || '');
    if (configuredMonday) { setMonday(configuredMonday); setReferenceDate(ans.planning_week && isPlanningDate(ans.planning_week,SCALE_PLANNING_START) ? ans.planning_week : planningDateForWeek(configuredMonday)); }
    setSyncedSetup(true);
  }, [query.data, syncedSetup, autoCalculate, query.isFetching]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoCalculate || autoStarted.current || !active || !syncedSetup || query.isFetching || !query.data || query.error || busy || applyingStrategy) return;
    autoStarted.current = true;
    onAutoCalculateConsumed?.();
    const ctx = query.data.context;
    const employees = ctx.employees.filter(e => e.active && ctx.answers.employee_ids.includes(e.id));
    if (!employees.length || !ctx.answers.shifts.length || !ctx.answers.coverage.length || !completeCoverage(ctx.answers) || !employees.every(e => ctx.answers.employee_shifts[e.id]?.length)) {
      setError('Complete a equipe e a cobertura antes de calcular.');
      return;
    }
    if (planningMode === 'week') {
      if (query.data.plans.some(p => p.period_start === monday)) {
        setError('Já existe uma escala para esta semana. Abra a proposta existente antes de recalcular.');
        return;
      }
      void generateWeek();
    } else {
      void generateMonth();
    }
  }, [autoCalculate, active, syncedSetup, query.isFetching, query.data, query.error, busy, applyingStrategy, planningMode, monday, selectedMonth]);

  const recoveryEligible = Boolean(preview && previewMarker && query.data && setupVersion===query.data.context.setup_version
    && stored?.status!=='published' && completion?.kind!=='publish'
    && (planningMode==='week' || monthlyPreview && monthlyPreview.baseline && monthlyPreview.mondays.every(day=>monthlyPreview.weeklySummaries[day] && Object.prototype.hasOwnProperty.call(monthlyPreview.baseline,day)) && monthlyPreview.publishedMondays?.length!==monthlyPreview.mondays.length)
    && !(strategicReport && (strategicReport.scenarios.find(sc=>sc.id===selectedScenarioId)||strategicReport.bestZeroHireScenario).requiresScheduleChange));
  useEffect(()=>{
    if (busy || !preview || !previewMarker || !recoveryEligible || saveMarker===previewMarker || !draftKey) return;
    const draft:LocalScaleDraft={schema:1,mode:planningMode,month:selectedMonth,monday,setupVersion,assignments:preview.assignments,
      baseline:monthlyPreview?.baseline ?? {[monday]:stored?.status==='draft'?{id:stored.id,version:stored.version}:null},savedAt:Date.now()};
    const ok=writeScaleDraft(draftKey,draft);
    setBackupFailed(!ok);
    if(ok)setRecovery(draft);
  },[busy,previewMarker,recoveryEligible,draftKey,saveMarker,monthlyPreview?.baseline,stored?.id,stored?.version]);
  useEffect(()=>{
    if(!preview){setAutoSave(false);setFailedMarker(null);return;}
    if(!autoSave||!recoveryEligible||!previewMarker||previewMarker===saveMarker||previewMarker===failedMarker||busy||applyingStrategy||confirmation||query.isFetching||!preview.assignments.length)return;
    const timer=window.setTimeout(()=>void commit(false,true),1500);
    return ()=>window.clearTimeout(timer);
  },[previewMarker,autoSave,recoveryEligible,saveMarker,failedMarker,busy,applyingStrategy,confirmation,query.isFetching]);
  useEffect(()=>{
    if(!backupFailed||!previewMarker||previewMarker===saveMarker)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[backupFailed,previewMarker,saveMarker]);

  async function recoverLocalDraft(draft:LocalScaleDraft) {
    if(busy)return;
    setBusy(true);setError('');
    try {
      const snapshot=await loadMonthlySnapshot(draft.mode==='month'?draft.month:draft.monday.slice(0,7));
      const ctx={...snapshot.context,planningStart:SCALE_PLANNING_START};
      if(ctx.setup_version!==draft.setupVersion)throw new Error('A configuração mudou desde a cópia local. Não é seguro recuperá-la; gere novamente para a equipe atual.');
      const dates=draft.mode==='month'?getMonthDays(draft.month,SCALE_PLANNING_START):weekDates(draft.monday).filter(d=>isPlanningDate(d,SCALE_PLANNING_START));
      const mondays=draft.mode==='month'?getMonthMondays(draft.month,SCALE_PLANNING_START):[draft.monday];
      if(!dates.length||assignmentsBeforePlanningStart(draft.assignments,ctx.timezone)||draft.assignments.some(a=>!mondays.some(m=>weekDates(m).includes(a.date))))throw new Error('A cópia contém datas inválidas.');
      if(!mondays.length || !mondays.every(m=>Object.prototype.hasOwnProperty.call(draft.baseline,m)) || (draft.mode==='week'&&mondayForDate(draft.monday)!==draft.monday))throw new Error('A cópia não possui uma referência válida de versão.');
      const steps=monthlyCommitSteps(mondays,draft.assignments,snapshot.plans,draft.baseline);
      const published=steps.filter(step=>step.skip).map(step=>step.monday);
      if(published.length===mondays.length)throw new Error('Este período já está publicado. Consulte Minhas escalas.');
      const baseline=Object.fromEntries(steps.map(step=>[step.monday,step.planId?{id:step.planId,version:step.version}:null]));
      const analyzed=analyzeMonthlyPlan(mondays,draft.assignments,ctx,published);
      let pendingIndex=0;
      const summaries=Object.fromEntries(mondays.map(m=>[m,published.includes(m)?snapshot.plans.find(p=>p.period_start===m)!.summary:analyzed[pendingIndex++]!]));
      const results=Object.values(summaries);
      const coverage=results.flatMap(r=>r.coverage).filter(row=>dates.includes(row.date));
      const minutes=draft.assignments.filter(a=>dates.includes(a.date)).reduce((sum,a)=>sum+(Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000-a.break_minutes,0);
      const summary:PlanResult={assignments:draft.assignments,context:ctx,issues:[...new Set(results.flatMap(r=>r.issues))],warnings:results.flatMap(r=>r.warnings??[]),coverage,coverage_issues:results.flatMap(r=>r.coverage_issues??[]),preferences:results.flatMap(r=>r.preferences),total_minutes:minutes,coverage_percent:minimumCoveragePercent(coverage)};
      setPlanningMode(draft.mode);setSelectedMonth(draft.month);setMonday(draft.monday);setReferenceDate(planningDateForWeek(draft.monday));setSetupVersion(draft.setupVersion);
      setPreviewContext(ctx);setPreview(summary);setCalculationResult(null);setConfirmation(null);setCompletion(null);
      setSaveMarker(null);setAutoSave(false);setStrategicReport(null);setSelectedScenarioId(null);
      setStored(draft.mode==='week'?snapshot.plans.find(p=>p.period_start===draft.monday&&p.status==='draft')??null:null);
      setMonthlyPreview(draft.mode==='month'?{monthKey:draft.month,monthLabel:draft.month,dates,mondays,weeklySummaries:summaries,allAssignments:draft.assignments,totalMinutes:minutes,totalHours:minutes/60,overallCoveragePercent:summary.coverage_percent,issues:summary.issues,warnings:summary.warnings??[],unionAudit:auditMonthlyAssignments(draft.assignments.filter(a=>dates.includes(a.date)),dates,ctx),publishedMondays:published,baseline}:null);
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível recuperar a cópia local.');}
    finally{setBusy(false);}
  }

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
  function openStoredPlan(p: StoredPlan) {
    if (p.period_start < SCALE_PLANNING_FIRST_MONDAY) { setError('O planejamento começa em 16/12/2026. Consulte as escalas anteriores apenas no histórico.'); return; }
    setDemo(null);
    setCompletion(null);
    setError('');
    setNotifyNotice('');
    setConfirmations(null);
    setStrategicReport(null);
    setSelectedScenarioId(null);
    setMonday(p.period_start);
    setReferenceDate(planningDateForWeek(p.period_start));
    setPlanningMode('week');
    setMonthlyPreview(null);
    setStored(p);
    setSaveMarker(`week:${p.period_start}:${p.setup_version}:${fingerprint(p.assignments)}`);
    setSavedAt(null);
    setAutoSave(false);
    setCalculationResult(null);
    setPreview(p.summary);
    if (p.status==='draft' && assignmentsBeforePlanningStart(p.assignments,c.timezone)) setError('Esta proposta antiga contém turnos anteriores a 16/12/2026. Gere outra proposta para atualizar o rascunho.');
    setPreviewContext({...(p.summary.context || c),planningStart:SCALE_PLANNING_START,launchCutoffPublicationReady:c.launchCutoffPublicationReady===true});
    setSetupVersion(p.setup_version);
    setConfirmation(null);
  }
  const selectedWeekPlans = plans.filter(p => p.period_start === monday);
  const activeCtx = {...(previewContext || c),planningStart:SCALE_PLANNING_START,launchCutoffPublicationReady:c.launchCutoffPublicationReady===true};
  const ruleConflicts = detectRuleConflicts(c.answers, c.rules);
  const publicationIssues = preview ? (monthlyPreview
    ? monthlyPreview.mondays.filter(day=>!monthlyPreview.publishedMondays?.includes(day)).flatMap(weekMonday => publicationCompatibilityIssues(preview.assignments.filter(a => weekDates(weekMonday).includes(a.date)), weekMonday, activeCtx))
    : publicationCompatibilityIssues(preview.assignments, monday, activeCtx)) : [];
  const effectiveMode = c.answers.planning_mode || planningMode;
  const effectiveMonth = c.answers.planning_month || selectedMonth;
  const currentMonthLabel = monthOptions.find((m) => m.value === selectedMonth)?.label || selectedMonth;
  const activeEmployees = c.employees.filter(e => e.active && c.answers.employee_ids.includes(e.id));
  const teamReady = activeEmployees.length > 0;
  const coverageReady = c.answers.shifts.length > 0 && c.answers.coverage.length > 0 && completeCoverage(c.answers) && activeEmployees.every(e => c.answers.employee_shifts[e.id]?.length);
  const missingDates=monthlyPreview?.mondays.filter(day=>!monthlyPreview.weeklySummaries[day]).flatMap(weekDates)??[];
  const publishedDates=(monthlyPreview?.publishedMondays??[]).flatMap(weekDates);
  const transitionDates=monthlyPreview?.mondays.flatMap(weekDates).filter(date=>isPlanningDate(date,SCALE_PLANNING_START)&&!monthlyPreview.dates.includes(date))??[];
  const reusedPublishedWeeks = monthlyPreview?.publishedMondays?.length ?? 0;
  const publishedView = completion?.kind === 'publish' || stored?.status === 'published' || Boolean(monthlyPreview?.mondays.length && reusedPublishedWeeks === monthlyPreview.mondays.length);
  const currentStep = publishedView ? 4 : preview ? 3 : !teamReady ? 0 : !coverageReady ? 1 : 2;
  const stalePreview = Boolean(preview && !publishedView && setupVersion !== c.setup_version);
  const strategyNeedsApply = Boolean(strategicReport && (strategicReport.scenarios.find(sc => sc.id === selectedScenarioId) || strategicReport.bestZeroHireScenario).requiresScheduleChange);
  const blockingMessages = preview ? [...new Set([...preview.issues, ...publicationIssues, ...(preview.warnings ?? []).filter(w => w.severity === 'block').map(w => w.message)])] : [];
  const blockerCount = blockingMessages.length;
  const visibleMonthDates = new Set(monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date=>isPlanningDate(date,SCALE_PLANNING_START)));
  const isTransitionIssue = (issue: string) => {
    const date = issue.match(/^\s*(\d{4}-\d{2}-\d{2})\b/)?.[1];
    return Boolean(date && visibleMonthDates && !visibleMonthDates.has(date));
  };
  const publicationBlockers = blockingMessages.filter(issue => publicationIssues.includes(issue));
  const periodBlockers = blockingMessages.filter(issue => !publicationIssues.includes(issue) && !isTransitionIssue(issue));
  const transitionBlockers = blockingMessages.filter(issue => !publicationIssues.includes(issue) && isTransitionIssue(issue));
  const formatIssue = (issue: string) => issue.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
  const missingCoverageSlots = preview?.coverage.reduce((total,row)=>total+Math.max(0,row.minimum-row.actual),0) ?? 0;
  const hasCriticalWarning = preview?.warnings?.some(w => w.severity === 'block') ?? false;
  const canPublish = Boolean(preview && !publishedView && !busy && !applyingStrategy && !stalePreview && !strategyNeedsApply && !blockerCount && !hasCriticalWarning && preview.assignments.length > 0);
  void effectiveMode;
  void effectiveMonth;

  return (
    <section ref={planningRoot} className="scale-crm scale-planning-workspace text-foreground space-y-5">
      <header className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-xl font-semibold tracking-tight">Planejar escala</h3>
          <p className="text-sm text-muted-foreground">{preview ? (publishedView ? "Escala publicada · somente leitura" : stored ? "Proposta aberta · salve as alterações para atualizar" : "Nova proposta · ainda não salva") : "Escolha o período, gere e revise sua escala."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy || applyingStrategy || notifyingTeam} onClick={()=>{setOperationNotice('');setHourSuggestion(null);setOperationPage('shifts');setOperationEditor(true);}}><Clock className="size-4"/> Editar horários e setores</Button>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Configurações</summary>
          <div className="flex flex-wrap items-center gap-2 mt-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setCoverage(true)}>
            <Settings2 className="size-3.5 mr-1.5" /> Cobertura e equipe
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setSpecialDates(true)}>
            <CalendarDays className="size-3.5 mr-1.5" /> Feriados
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setCctOpen(true)}>
            Convenção coletiva (CCT)
          </Button>
          </div>
        </details>
        </div>
      </header>
      {operationNotice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{operationNotice}</p>}
      {c.answers.model==='5x2' && <section aria-label="Referência de jornada" className="rounded-xl border border-border bg-card px-4 py-3 space-y-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><strong>Jornada da unidade: {formatMinutesHM(c.answers.weekly_minutes)}/sem · {formatMinutesHM(c.answers.daily_minutes)}/dia</strong><span className="text-muted-foreground">Limite efetivo: {formatMinutesHM(c.rules.weekly)}/sem · {formatMinutesHM(c.rules.daily)}/dia</span>{c.employees.some(e=>e.active&&c.answers.employee_ids.includes(e.id)&&c.answers.employees_config[e.id]?.weekly_hours===40)&&<span className="text-muted-foreground">{c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id)&&c.answers.employees_config[e.id]?.weekly_hours===40).length} contrato(s) individual(is) de 40h preservado(s)</span>}<Button type="button" variant="outline" size="sm" disabled={busy || applyingStrategy || notifyingTeam} onClick={()=>{setOperationNotice('');setHourSuggestion(null);setOperationPage('hours');setOperationEditor(true);}}>Revisar jornada da unidade</Button></div>
        {c.rules.weekly<c.answers.weekly_minutes||c.rules.daily<c.answers.daily_minutes?<p className="text-sm text-amber-700 dark:text-amber-300">Uma regra da unidade limita a jornada abaixo da configuração. Revise Planejamento → Opções avançadas → Regras antes de aumentar os horários.</p>:<p className="text-xs text-muted-foreground">Novas unidades usam 42h · 8h24 por dia como padrão. Contratos existentes continuam respeitados.</p>}
      </section>}
      {/* O gerador continua acessível sem apagar uma proposta ao navegar. */}
      {recovery && !preview && !busy && <div className="rounded-lg border border-primary/30 bg-card p-3 flex flex-wrap items-center gap-3" role="status"><div className="flex-1"><strong className="text-sm">Proposta recuperável neste navegador</strong><p className="text-xs text-muted-foreground">{recovery.mode==='month'?recovery.month:recovery.monday} · cópia de {new Date(recovery.savedAt).toLocaleString('pt-BR')} · ainda não confirmada no servidor.</p></div><Button size="sm" variant="outline" onClick={()=>void recoverLocalDraft(recovery)}>Recuperar proposta</Button><Button size="sm" variant="ghost" onClick={()=>{clearScaleDraft(draftKey,recovery.savedAt);setRecovery(null);}}>Descartar cópia</Button></div>}
      <section aria-label="Calcular escala" className="space-y-2 rounded-xl border border-border bg-card p-3">
      <div><h4 className="text-base font-semibold">Calcular escala</h4><p className="text-sm text-muted-foreground">{teamReady && coverageReady ? 'Escolha o período e revise antes de publicar.' : 'Complete a equipe e a cobertura para liberar o cálculo.'}</p></div>
      <div className="flex flex-col lg:flex-row lg:items-start gap-3">
      {/* Seletor de Modo: Mês Inteiro vs Semanal */}
      <div className="flex border border-border rounded-xl p-1 bg-muted/40 w-full sm:w-64 shrink-0">
        <button
          type="button"
          className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            planningMode === 'month' ? 'bg-background shadow-xs text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
          disabled={busy || applyingStrategy}
          onClick={() => {
            setCompletion(null);
            if (planningMode === 'month') return;
            setPlanningMode('month');
            setSelectedMonth(referenceDate.slice(0,7));
            setStrategicReport(null);
            setSelectedScenarioId(null);
            setDemo(null);
            setMonthlyPreview(null);
            setConfirmation(null);
            setPreview(null);
            setStored(null);
          }}
        >
          <CalendarRange className="size-3.5" /> Mês inteiro
        </button>
        <button
          type="button"
          className={`flex-1 py-1.5 px-3 text-xs font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
            planningMode === 'week' ? 'bg-background shadow-xs text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
          disabled={busy || applyingStrategy}
          onClick={() => {
            setCompletion(null);
            if (planningMode === 'week') return;
            setPlanningMode('week');
            setStrategicReport(null);
            setSelectedScenarioId(null);
            setDemo(null);
            setMonthlyPreview(null);
            setConfirmation(null);
            setPreview(null);
            setStored(null);
          }}
        >
          <CalendarDays className="size-3.5" /> Semanal
        </button>
      </div>

      {/* Controles de Geração */}
      <div className="flex flex-1 min-w-0 flex-col sm:flex-row sm:flex-wrap sm:items-start gap-2">
        {planningMode === 'month' ? (
          <>
            <label className="flex-1 min-w-0 sm:min-w-56 text-sm">
              <span className="font-medium text-foreground block mb-1">Mês da Escala</span>
              <select
                className="admin-select w-full"
                aria-label="Escolher mês da escala"
                value={selectedMonth}
                disabled={busy}
                onChange={(e) => {
                  setCompletion(null);
                  setSelectedMonth(e.target.value);
                  setDemo(null);
                  setConfirmation(null);
                  setPreview(null);
                  setMonthlyPreview(null);
                  setStored(null);
                  setStrategicReport(null);
                  setSelectedScenarioId(null);
                }}
              >
                {!monthOptions.some(opt=>opt.value===selectedMonth)&&<option value={selectedMonth}>{selectedMonth}</option>}
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {selectedMonth===SCALE_PLANNING_FIRST_MONTH&&<span className="block text-xs text-muted-foreground mt-1">16/12/2026 a 31/12/2026</span>}
            </label>
            <Button type="button" disabled={busy || applyingStrategy || !teamReady || !coverageReady} onClick={() => void generateMonth()} className="bg-primary text-primary-foreground font-semibold min-h-11 h-auto py-3 whitespace-normal">
              <WandSparkles className="size-4 mr-2" />
              {busy && !demoBusy ? 'Calculando escala…' : preview ? 'Gerar outra proposta' : `Gerar Escala 5x2 de ${currentMonthLabel}`}
            </Button>
            <Button type="button" variant="outline" disabled={busy || applyingStrategy} onClick={() => void generateMonth(true)}>
              Testar com equipe fictícia
            </Button>
          </>
        ) : (
          <>
            <label className="flex-1 min-w-0 sm:min-w-44 text-sm">
              <span className="font-medium text-foreground block mb-1">Data de referência da semana</span>
              <input
                aria-label="Data de referência da semana"
                type="date"
                className="w-full"
                value={referenceDate}
                min={SCALE_PLANNING_START}
                disabled={busy || applyingStrategy}
                aria-describedby="scale-week-help"
                onChange={(e) => {
                  const next = mondayForDate(e.target.value);
                  if (!next || !isPlanningDate(e.target.value,SCALE_PLANNING_START)) return;
                  setReferenceDate(e.target.value);
                  if (next === monday) return;
                  setCompletion(null);
                  setError('');
                  setDemo(null);
                  setMonday(next);
                  setConfirmation(null);
                  setPreview(null);
                  setMonthlyPreview(null);
                  setStored(null);
                  setStrategicReport(null);
                  setSelectedScenarioId(null);
                }}
              />
              <span id="scale-week-help" className="mt-1 block text-xs text-muted-foreground">
                Semana de cálculo e publicação: {format(parseISO(planningDateForWeek(monday)), 'dd/MM')} a {format(addDays(parseISO(monday), 6), 'dd/MM/yyyy')} (segunda a domingo). Para visualizar blocos de 7 dias a partir do primeiro dia do mês, selecione Mês inteiro.
              </span>
            </label>
            {selectedWeekPlans.length === 1 && <Button variant="outline" type="button" disabled={busy || applyingStrategy} onClick={() => openStoredPlan(selectedWeekPlans[0]!)}>{selectedWeekPlans[0]?.status === 'published' ? 'Abrir escala publicada' : 'Retomar rascunho salvo'}</Button>}
            {selectedWeekPlans.length > 1 && <p role="alert" className="text-sm text-destructive">Há escalas duplicadas nesta semana. Resolva a duplicidade antes de continuar.</p>}
            {selectedWeekPlans.length === 1 && !(stored?.status === 'draft' && stored.id === selectedWeekPlans[0]?.id) && <p className="text-xs text-muted-foreground max-w-xs" role="status">{selectedWeekPlans[0]?.status === 'published' ? 'Esta semana já foi publicada. Abra a versão para consultar; o cálculo fica indisponível.' : 'Existe um rascunho salvo para esta semana. Retome-o para continuar sem criar outra proposta.'}</p>}
            <Button disabled={busy || applyingStrategy || !teamReady || !coverageReady || selectedWeekPlans.length > 0 && !(selectedWeekPlans.length === 1 && stored?.status === 'draft' && stored.id === selectedWeekPlans[0]?.id)} onClick={() => void generateWeek()}>
              <WandSparkles className="size-4 mr-2" />
              {busy ? 'Gerando…' : preview ? 'Gerar outra sugestão' : 'Gerar Sugestão Semanal'}
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          disabled={busy || applyingStrategy || c.answers.employee_ids.length === 0}
          onClick={() => runStrategicOptimization()}
          title="Aproveita ao máximo a equipe cadastrada, reorganizando turnos, horários e folgas para evitar novas contratações respeitando a CLT"
        >
          <Sparkles className="size-4 mr-2 text-primary" />
          Otimizar com a equipe atual
        </Button>
      </div>

      </div>
      </section>
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3.5 space-y-2.5 text-sm">
          <h4 className="font-semibold text-foreground">Não foi possível concluir a operação</h4>
          <p className="text-destructive font-medium">{error}</p>
          <Button type="button" variant="outline" size="sm" disabled={busy || applyingStrategy} onClick={() => setCoverage(true)}>Revisar cobertura e folgas</Button>
          {c.answers.employee_ids.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={busy || applyingStrategy}
                onClick={() => runStrategicOptimization()}
              >
                <Sparkles className="size-3.5 mr-1.5" />
                Reorganizar horários com a equipe atual
              </Button>
              <span className="text-xs text-muted-foreground">
                O sistema simula alternativas com a equipe cadastrada. Confira as regras e a cobertura antes de publicar.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Visualização da Escala e Ações */}
      {preview && (() => {
        const activeStrategicScenario = strategicReport
          ? strategicReport.scenarios.find((s) => s.id === selectedScenarioId) || strategicReport.bestZeroHireScenario
          : null;
        const requiresStrategyApplyBeforeCommit = Boolean(activeStrategicScenario?.requiresScheduleChange);
        return (
        <>
          <div ref={previewAnchor} className="scroll-mt-24" />
          {calculationResult && !stored && !activeStrategicScenario && <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm"><CheckCircle2 className="size-4 text-primary" aria-hidden="true"/><strong>{calculationResult.incomplete ? 'Cálculo parcial' : 'Cálculo concluído'}</strong><span className="text-muted-foreground">em {(calculationResult.milliseconds/1000).toLocaleString('pt-BR',{maximumFractionDigits:2})}s · {calculationResult.turns} alocações · {calculationResult.coverage}% de cobertura na geração</span></div>}
          {!publishedView && <div className="scale-review-actions no-print" role="region" aria-label="Ações da proposta">
            <div className="scale-review-status">
              {canPublish?<CheckCircle2 className="size-5 shrink-0 text-primary" aria-hidden="true"/>:<AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"/>}
              <div className="min-w-0">
                <strong className="block text-sm">{busy?'Processando escala…':canPublish?'Pronta para revisão final':stalePreview?'Recalcule a escala':strategyNeedsApply?'Confirme a reorganização':'Publicação bloqueada'}</strong>
                <p id="scale-review-action-status" className="text-xs text-muted-foreground">{missingDates.length>0?'Há dias sem cálculo':blockerCount>0?`${blockerCount} pendência(s) a resolver`:hasCriticalWarning?'Há regras a revisar':canPublish?'Salve ou publique após conferir':'Revise a proposta antes de concluir'}</p>
              </div>
              {blockerCount>0&&<Button type="button" size="sm" variant="ghost" className="scale-review-pending-link" onClick={()=>{const el=blockersDetails.current;if(el){el.open=true;el.scrollIntoView?.({block:'center',behavior:'smooth'});el.querySelector('summary')?.focus();}}}>Ver pendências</Button>}
            </div>
            <div className="scale-review-buttons">
              <Button variant="outline" disabled={busy || strategyNeedsApply || stalePreview || !preview.assignments.length || missingDates.length>0} onClick={() => setConfirmation('save')}><Save className="size-4" /> Salvar Proposta</Button>
              <Button disabled={!canPublish} aria-describedby="scale-review-action-status" onClick={() => setConfirmation('publish')}><Send className="size-4" /> Publicar Escala</Button>
            </div>
          </div>}
          {!publishedView && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm" aria-label="Salvamento da proposta"><div role="status"><strong>{autoSaving?'Salvando proposta no servidor…':saveMarker===previewMarker?(savedAt?'Salva no servidor às '+new Date(savedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'Proposta salva no servidor'):failedMarker===previewMarker?'Salvamento automático não confirmado':backupFailed?'Cópia local indisponível':recoveryEligible&&draftKey?'Cópia local automática · não publicada':'Proposta não salva'}</strong><p className="text-xs text-muted-foreground">{failedMarker===previewMarker?(backupFailed?'Confira o erro: nem o salvamento no servidor nem a cópia local foram confirmados.':'Confira o erro e retome o salvamento manual. A cópia local permanece disponível.'):saveMarker===previewMarker?'A publicação continua exigindo confirmação.':'A cópia local permite recuperar a última proposta neste navegador. Salve no servidor para acesso em outros dispositivos.'}</p></div><label className="flex items-center gap-2"><input type="checkbox" checked={autoSave} disabled={busy||stalePreview||strategyNeedsApply||missingDates.length>0||!recoveryEligible||!preview.assignments.length} onChange={e=>{setAutoSave(e.target.checked);setFailedMarker(null);}}/> Salvar automaticamente no servidor</label></div>}
          {!publishedView && <section aria-label="Próximo passo da escala" className="rounded-xl border border-border bg-card p-3 sm:p-4 space-y-3">
            <div><h4 className="font-semibold">{stalePreview ? 'Gere a escala novamente' : strategyNeedsApply ? 'Confirme a reorganização' : blockerCount || hasCriticalWarning ? 'Ajustes necessários antes de publicar' : 'Revise e conclua sua escala'}</h4>
              <p className="text-sm text-muted-foreground">{stalePreview ? 'Sua equipe ou configuração mudou desde a geração.' : strategyNeedsApply ? 'Os horários sugeridos precisam ser aplicados à unidade.' : blockerCount || hasCriticalWarning ? 'Você pode salvar a proposta e corrigir as pendências. A publicação permanece bloqueada.' : 'Confira os horários e folgas abaixo. Salve ou publique quando estiver pronto.'}</p>
            </div>
            {!publishedView && (missingCoverageSlots > 0 || (preview.coverage_issues?.length ?? 0) > 0) && <p role="status" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-foreground"><strong>Proposta com cobertura pendente.</strong> {missingCoverageSlots > 0 ? `${missingCoverageSlots} alocação(ões) mínima(s) em aberto. Confira os postos em vermelho.` : 'Confira as faixas horárias com cobertura insuficiente.'} Revise as pendências antes de publicar.</p>}
            {blockerCount > 0 && <details ref={blockersDetails} className="rounded-lg border border-border text-sm">
              <summary className="cursor-pointer px-3 py-3 font-medium text-destructive break-words">Ver {blockerCount} pendência(s)</summary>
              <div className="px-3 pb-3 space-y-3">
                {[
                  {title:monthlyPreview?'No mês e regras gerais':'No período',rows:periodBlockers,description:''},
                  {title:'Semanas de transição',rows:transitionBlockers,description:'Dias fora do mês pertencem às semanas necessárias para validar a escala. Também bloqueiam a publicação.'},
                  {title:'Compatibilidade com a publicação',rows:publicationBlockers,description:'A configuração e as proteções do banco precisam ser compatíveis antes de publicar.'}
                ].filter(group=>group.rows.length>0).map(group=><section key={group.title} className="rounded-lg border border-border p-3 space-y-2 min-w-0">
                  <h5 className="font-semibold text-foreground">{group.title} <span className="font-normal text-muted-foreground">({group.rows.length})</span></h5>
                  {group.description&&<p className="text-xs text-muted-foreground">{group.description}</p>}
                  <ul className="list-disc pl-4 space-y-1 break-words">{group.rows.slice(0,5).map(issue=><li key={issue}>{formatIssue(issue)}</li>)}</ul>
                  {group.rows.length>5&&<details><summary className="font-medium cursor-pointer text-primary py-1">Ver outras {group.rows.length-5} pendências</summary><ul className="list-disc pl-4 mt-1 space-y-1 break-words">{group.rows.slice(5).map(issue=><li key={issue}>{formatIssue(issue)}</li>)}</ul></details>}
                </section>)}
              </div>
            </details>}
            <div className="flex flex-wrap gap-2">
              {onOpenTeam && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onOpenTeam}>Conferir equipe</Button>}
              {(blockerCount > 0 || hasCriticalWarning || stalePreview) && <><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setCoverage(true)}>Revisar cobertura e folgas</Button><Button type="button" variant="ghost" size="sm" disabled={busy || applyingStrategy || notifyingTeam} onClick={()=>{setOperationNotice('');setHourSuggestion(null);setOperationPage('shifts');setOperationEditor(true);}}><Clock className="size-4"/> Ajustar horários</Button></>}
            </div>
            {confirmation && <div ref={confirmationAnchor} className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
              <p className="text-sm">{confirmation === 'publish' ? `Publicar a escala para ${activeEmployees.length} colaborador(es)? ${monthlyPreview ? 'As semanas serão confirmadas separadamente, inclusive os dias de transição exibidos abaixo.' : ''} A versão ficará bloqueada para edições.` : 'Salvar a prévia como proposta sem publicar?'}</p>
              {confirmation === 'publish' && <p className="text-sm text-muted-foreground">Você pode publicar sem enviar mensagens ou publicar e enviar os horários individuais aos colaboradores com WhatsApp válido e único no CRM. O envio só começa após todas as semanas serem publicadas.</p>}
              <div className="flex flex-wrap gap-2"><Button disabled={busy || stalePreview || (confirmation === 'publish' && !canPublish)} onClick={() => void commit()}>{busy ? 'Confirmando…' : confirmation === 'publish' ? 'Confirmar Publicação' : 'Confirmar Salvamento'}</Button>{confirmation === 'publish' && <Button variant="outline" disabled={!canPublish || busy || notifyingTeam} onClick={() => void commit(true)}><Send className="size-4"/> Publicar e notificar equipe</Button>}<Button variant="ghost" disabled={busy} onClick={() => setConfirmation(null)}>Voltar à revisão</Button></div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </div>}
          </section>}
          {transitionDates.length>0&&!publishedView&&<p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">A confirmação usa semanas completas: inclui também {transitionDates.map(d=>d.split('-').reverse().join('/')).join(', ')}. Esses dias são necessários para validar a jornada e aparecerão no mês correspondente.</p>}
          {missingDates.length>0&&<p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">Há semanas sem cálculo concluído. Esses dias não são folgas. Gere novamente ou abra uma semana individual para salvar uma proposta concluída.</p>}
          {reusedPublishedWeeks > 0 && !publishedView && <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">{reusedPublishedWeeks} semana(s) já publicada(s) preservada(s). Você pode editar os cartões das semanas pendentes; as publicadas permanecem bloqueadas. Para trocas em lote, abra o planejamento semanal. Apenas semanas pendentes serão confirmadas.</p>}
          {!publishedView && !busy && !stalePreview && !strategyNeedsApply && missingDates.length===0 && reusedPublishedWeeks===0 && activeCtx.answers.model==='5x2' && activeCtx.answers.weekly_minutes===2520 && <ScaleHourSuggestions
            key={setupVersion+":"+fingerprint(preview.assignments)}
            context={activeCtx} assignments={preview.assignments}
            dates={(monthlyPreview?monthlyPreview.mondays.flatMap(weekDates):weekDates(monday)).filter(d=>isPlanningDate(d,SCALE_PLANNING_START))}
            onReview={suggestion=>{setOperationNotice('');setHourSuggestion(suggestion);setOperationPage('shifts');setOperationEditor(true);}}
          />}
          <ScaleRotationHistory key={companyId+':'+unitId+':'+(planningMode==='month'?selectedMonth:referenceDate.slice(0,7))}
            companyId={companyId} unitId={unitId} month={planningMode==='month'?selectedMonth:referenceDate.slice(0,7)}
            dates={monthlyPreview?monthlyPreview.dates:weekDates(monday).filter(d=>isPlanningDate(d,SCALE_PLANNING_START))}
            rows={preview.assignments} context={activeCtx} unknownDates={missingDates} historicalDates={publishedDates} published={publishedView}/>
          <ScalePlanPreview
            summary={preview}
            context={activeCtx}
            monday={monday}
            datesOverride={monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date=>isPlanningDate(date,SCALE_PLANNING_START))}
            isMonthly={planningMode === 'month'}
            monthLabel={currentMonthLabel}
            strategicChanges={activeStrategicScenario?.changes}
            defaultViewMode="grid"
            optimizationDisabled={stalePreview||strategyNeedsApply||applyingStrategy||autoSaving||notifyingTeam}
            exportActions={<>
            <Button
              variant="outline" size="sm"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => {
                const map = new Map((activeCtx.employees || []).map((e) => [e.id, e.display_name]));
                const shiftMap = new Map((activeCtx.answers.shifts || []).map((s) => [s.id, s.name]));
                const rowsToExport = planningMode === 'month' && monthlyPreview
                  ? preview.assignments.filter((a) => monthlyPreview.dates.includes(a.date))
                  : preview.assignments;
                exportScaleAssignmentsCsv(rowsToExport, map, publishedView ? 'atentai-escala-5x2-publicada' : 'atentai-escala-5x2-previa-nao-publicada', {
                  shiftNames: shiftMap,
                  timezone: activeCtx.timezone,
                });
              }}
            >
              <Download className="size-4 mr-2" /> Exportar Excel (CSV)
            </Button>
            <Button
              variant="outline" size="sm"
              disabled={busy || preview.assignments.length === 0 || missingDates.length>0}
              onClick={() => {
                const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date=>isPlanningDate(date,SCALE_PLANNING_START));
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
                  const nonWorkedDates = periodDates.filter(d => !empRows.some(row => row.date === d));
                  const vacDays = nonWorkedDates.filter((d) => vacationOnDate(activeCtx.vacations || [], e.id, d)).length;
                  const absenceDays = nonWorkedDates.filter(d => !vacationOnDate(activeCtx.vacations || [], e.id, d) && approvedFullDayOff(activeCtx, e.id, d)).length;
                  const offDays = Math.max(0, nonWorkedDates.length - vacDays - absenceDays);
                  const d = ot[e.id];
                  return {
                    employeeName: e.display_name,
                    sector: cfg?.sector || activeCtx.answers.sectors[0] || 'Geral',
                    regime: cfg?.regime || (activeCtx.answers.rest_mode === 'alternating_6x1_4x3' ? 'alternating_6x1_4x3 (modelo da unidade)' : `${activeCtx.answers.model} (modelo da unidade - sem regime individual)`),
                    workedDays,
                    offDays,
                    vacationDays: vacDays,
                    absenceDays,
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
                exportAccountingSummaryCsv(summaryRows, `${label} — ${publishedView ? 'Publicada' : 'Prévia não publicada'}`, publishedView ? 'atentai-resumo-contabil-5x2-publicada' : 'atentai-resumo-contabil-5x2-previa');
              }}
            >
              <Download className="size-4 mr-2" /> Resumo Contábil (CSV)
            </Button>
            <Button
              variant="outline" size="sm"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => void copyWhatsAppSummary(activeCtx)}
            >
              {copiedWhatsApp ? <Check className="size-4 mr-2 text-emerald-600" /> : <Copy className="size-4 mr-2" />}
              {copiedWhatsApp ? 'Copiado para WhatsApp' : 'Copiar para WhatsApp'}
            </Button>
            <Button
              variant="outline" size="sm"
              disabled={busy || preview.assignments.length === 0}
              onClick={() => window.print()}
            >
              <Printer className="size-4 mr-2" /> Imprimir / PDF
            </Button>
            </>}
            published={publishedView}
            locked={publishedView || busy || missingDates.length>0}
            lockedDates={publishedDates}
            unknownDates={missingDates}
            printEnabled={active}
            onChange={(assignments) => {
              if(missingDates.length>0)return;
              if(fingerprint(assignments.filter(a=>publishedDates.includes(a.date)))!==fingerprint(preview.assignments.filter(a=>publishedDates.includes(a.date)))) {setError('Semanas publicadas não podem ser alteradas.');return;}
              setCompletion(null);
              const activeCtx = previewContext || c;
              if (monthlyPreview) {
                const pendingResults = analyzeMonthlyPlan(monthlyPreview.mondays, assignments, activeCtx,monthlyPreview.publishedMondays);
                const weeklyResults = [...pendingResults,...(monthlyPreview.publishedMondays??[]).flatMap(day=>monthlyPreview.weeklySummaries[day]?[monthlyPreview.weeklySummaries[day]!]:[])];
                const monthDaySet = new Set(monthlyPreview.dates);
                const combinedCoverage = weeklyResults.flatMap((r) => r.coverage).filter((row) => monthDaySet.has(row.date));
                const coveragePercent = minimumCoveragePercent(combinedCoverage);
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
                  coverage_issues: weeklyResults.flatMap(r => r.coverage_issues ?? []),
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



          <div className="flex flex-wrap gap-3 mt-6 pt-4 border-t border-border">
            {!publishedView ? (
              <>
                {requiresStrategyApplyBeforeCommit && activeStrategicScenario && (
                  <Button
                    type="button"
                    disabled={busy || applyingStrategy}
                    onClick={() => void applyStrategicScenario(activeStrategicScenario)}
                  >
                    <Sparkles className="size-4 mr-2" />
                    {applyingStrategy ? 'Aplicando reorganização…' : 'Aplicar reorganização para salvar/publicar'}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => previewAnchor.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })}>Voltar à revisão e concluir</Button>
              </>
            ) : (
              <>
              {[false, true].map(pendingOnly => <Button key={String(pendingOnly)}
                variant={pendingOnly ? "outline" : "default"}
                disabled={busy || notifyingTeam}
                onClick={async () => {
                  if (!confirm(pendingOnly ? 'Enviar um lembrete apenas aos colaboradores que ainda têm turnos sem confirmação? Confira o horário antes do envio.' : 'Enviar a escala publicada no WhatsApp de cada colaborador cadastrado no CRM? Cada pessoa receberá apenas os próprios turnos e poderá responder CONFIRMO.')) {
                    return;
                  }
                  setNotifyingTeam(true);
                  setError('');
                  setNotifyNotice('');
                  try {
                    setNotifyNotice(await notifyPublishedPeriod(pendingOnly));
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Não foi possível notificar a equipe no WhatsApp.');
                  } finally { setNotifyingTeam(false); }
                }}
              >
                <Send className="size-4 mr-2" /> {pendingOnly ? 'Lembrar quem não confirmou' : 'Notificar equipe no WhatsApp'}
              </Button>)}
              </>
            )}
            {publishedView && (
              <Button
                variant="outline"
                disabled={loadingConfirmations}
                onClick={async () => {
                  setLoadingConfirmations(true);
                  try {
                    const periodDates = planningMode === 'month' && monthlyPreview ? monthlyPreview.dates : weekDates(monday).filter(date=>isPlanningDate(date,SCALE_PLANNING_START));
                    const pStart = periodDates[0] || monday;
                    const pEnd = periodDates[periodDates.length - 1] || monday;
                    const res = await apiFetch(
                      `/scale/confirmations-summary?company_id=${companyId}&unit_id=${unitId}&period_start=${pStart}&period_end=${pEnd}`,
                    );
                    const body = await res.json().catch(() => ({}));
                    if (!res.ok || !body.data) throw new Error(body.error || 'Não foi possível consultar as confirmações.');
                    setConfirmations(body.data);
                  } catch (err) {
                    setConfirmations(null);
                    setError(err instanceof Error ? err.message : 'Não foi possível consultar as confirmações.');
                  } finally {
                    setLoadingConfirmations(false);
                  }
                }}
              >
                {loadingConfirmations ? 'Atualizando…' : 'Ver confirmações (WhatsApp)'}
              </Button>
            )}
            {notifyNotice && completion?.kind !== 'publish' && (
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

          </div>

        </>
        );
      })()}


      {/* Histórico de Propostas Salvas */}
      <section aria-label="Escalas salvas" className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-lg font-semibold">Minhas escalas</h4><p className="text-sm text-muted-foreground">Propostas e escalas publicadas disponíveis nesta consulta.</p></div>{onOpenResults && <Button disabled={busy} onClick={() => onOpenResults(planningMode === 'month' ? selectedMonth : monday.slice(0, 7))}><CalendarDays className="size-4" /> Ver calendário e histórico</Button>}</div>
        <details open={!preview && plans.length > 0}>
        <summary className="cursor-pointer text-sm font-medium">Escalas desta consulta · {plans.length}</summary>
        <div className="space-y-2 mt-3">
          {plans.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 border border-border rounded-lg bg-card">
              <span>
                <CalendarDays className="inline size-4 mr-2 text-primary" />
                <strong>{p.period_start}</strong> · {p.status === 'published' ? 'Publicada' : 'Proposta'} · versão {p.version}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || applyingStrategy}
                onClick={() => {
                  openStoredPlan(p);
                }}
              >
                Abrir
              </Button>
            </div>
          ))}
          {!plans.length && <p className="text-muted-foreground text-sm">Nenhuma escala retornada nesta consulta. Consulte outros meses em Minhas escalas ou gere e salve uma proposta.</p>}
        </div>
        </details>
      </section>

      <ScaleJourneySteps labels={['Equipe', 'Turnos e folgas', 'Gerar escala', 'Revisar', 'Concluir']} current={currentStep} />
      {((planningMode === 'month' && selectedMonth === SCALE_PLANNING_FIRST_MONTH) || (planningMode === 'week' && monday === SCALE_PLANNING_FIRST_MONDAY)) && <p className="text-xs text-muted-foreground rounded-lg border border-border bg-muted/20 p-3">Início da escala: 16/12/2026. Nenhum novo turno será calculado, salvo ou publicado antes dessa data. O histórico existente permanece intacto.</p>}
      <div ref={reviewAnchor} className="scroll-mt-24" />
      {completion && <section role="status" className="rounded-xl border border-primary/30 bg-card p-4 space-y-2">
        <h4 className="flex items-center gap-2 font-semibold"><CheckCircle2 className="size-5 text-primary" />{completion.kind === 'publish' ? 'Escala publicada com sucesso' : 'Proposta salva com sucesso'}</h4>
        <p className="text-sm text-muted-foreground">{completion.label} · {completion.kind === 'publish' ? 'Sua escala foi salva. Confira os horários em Minhas escalas ou abaixo. O envio ao WhatsApp depende da confirmação do gestor.' : 'A proposta foi salva. Você pode revisar e publicar quando estiver pronta.'}</p>
        {notifyingTeam && <p role="status" className="text-sm text-muted-foreground">Enviando os horários publicados pelo WhatsApp…</p>}
        {completion.kind === 'publish' && notifyNotice && <p role="status" className="rounded-lg border border-border p-3 text-sm">{notifyNotice}</p>}
        <div className="flex flex-wrap gap-2">
          {onOpenResults && <Button disabled={notifyingTeam} onClick={() => onOpenResults(planningMode === 'month' ? selectedMonth : monday.slice(0, 7))}>{completion.kind === 'publish' ? 'Ver escala publicada' : 'Ver proposta salva'}</Button>}
          {completion.kind === 'publish' && <>
            {onOpenAgenda && <Button variant="outline" onClick={onOpenAgenda}>Ver agenda</Button>}
            <Button variant="ghost" disabled={notifyingTeam} onClick={() => { setCompletion(null); setPreview(null); setMonthlyPreview(null); setStored(null); setStrategicReport(null); setSelectedScenarioId(null); }}>Planejar outra escala</Button>
          </>}
        </div>
      </section>}
      {!preview && !completion && <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h4 className="font-semibold">{!teamReady ? 'Comece pela sua equipe' : !coverageReady ? 'Defina turnos e cobertura' : 'Escolha o período da escala'}</h4>
          <p className="text-sm text-muted-foreground">{!teamReady ? 'Adicione ou selecione os funcionários ativos da unidade.' : !coverageReady ? 'Vincule os colaboradores aos turnos e informe quantas pessoas são necessárias.' : `${activeEmployees.length} funcionário(s) · ${c.answers.shifts.length} turno(s). Escolha o período na área de cálculo acima.`}</p></div>
          {!teamReady && onOpenTeam && <Button onClick={onOpenTeam}>Abrir equipe</Button>}
          {!teamReady && onOpenSetup && <Button variant="outline" onClick={onOpenSetup}>Selecionar equipe</Button>}
          {teamReady && !coverageReady && <Button onClick={() => c.answers.shifts.length ? setCoverage(true) : onOpenSetup?.()}>Configurar turnos e folgas</Button>}
        </div>
        {teamReady && coverageReady && <div className="flex flex-wrap gap-2 text-sm">
          {onOpenTeam && <Button variant="ghost" size="sm" onClick={onOpenTeam}>Editar equipe</Button>}
          <Button variant="ghost" size="sm" onClick={() => setCoverage(true)}>Revisar turnos e folgas</Button>
        </div>}
      </section>}

      {ruleConflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1.5"
        >
          <strong className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            Revise os limites de jornada da unidade antes de publicar
          </strong>
          <details><summary className="cursor-pointer">Ver {ruleConflicts.length} alerta(s)</summary><ul className="list-disc pl-4 space-y-0.5 mt-2">
            {ruleConflicts.map(msg => <li key={msg}>{msg}</li>)}
          </ul></details>
        </div>
      )}

      {monthlyProgress && active && <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4" role="status" aria-live="polite">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center shadow-xl space-y-5">
          <div aria-hidden="true" className="relative mx-auto size-24 rounded-full border-4 border-primary/15 flex items-center justify-center"><div className="absolute -inset-1 rounded-full border-4 border-transparent border-t-primary animate-spin motion-reduce:animate-none"/><CalendarRange className="size-9 text-primary"/></div>
          <div><h3 className="text-xl font-semibold">{monthlyProgress}</h3><p className="mt-2 text-sm text-muted-foreground">Organizando jornadas, folgas e cobertura da equipe.</p></div>
          {weekProgress ? <div className="space-y-1"><progress aria-label="Semanas processadas" className="w-full accent-primary" max={weekProgress.total} value={Math.max(0,weekProgress.current-1)}/><p className="text-xs text-muted-foreground">{Math.max(0,weekProgress.current-1)} de {weekProgress.total} semanas processadas</p></div> : <progress aria-label="Cálculo em andamento" className="w-full accent-primary"/>}
          <p className="text-sm tabular-nums text-muted-foreground">Tempo decorrido: {Math.floor(elapsed/60)}min {String(elapsed%60).padStart(2,'0')}s</p>
          <p className="text-xs text-muted-foreground">{elapsed >= 20 ? 'O cálculo está levando mais tempo. Nenhuma escala será publicada automaticamente.' : 'O tempo varia conforme a equipe e as regras.'}</p>
          {monthlyJob.current && <Button type="button" variant="outline" onClick={() => monthlyJob.current?.abort()}>Cancelar cálculo</Button>}
        </div>
      </div>}
      {!preview && <div ref={previewAnchor} className="scroll-mt-24" />}
      {demo && <section aria-label="Escala de teste" className="rounded-xl border border-primary/30 bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-semibold">Escala de teste — {demo.result.monthLabel}</h4>
            <p className="text-sm text-muted-foreground">Equipe e horários fictícios. Nenhuma alteração, publicação ou envio pelo WhatsApp à sua empresa.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setDemo(null)}>Fechar teste</Button>
        </div>
        {demo.result.issues.length > 0 && <p role="alert" className="text-destructive">{demo.result.issues.join(' ')}</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead><tr><th className="p-2">Data</th>{demo.context.employees.map(e => <th className="p-2" key={e.id}>{e.display_name}</th>)}</tr></thead>
            <tbody>{demo.result.dates.map(date => <tr key={date} className="border-t border-border">
              <td className="p-2 whitespace-nowrap">{format(parseISO(date), 'dd/MM')} · {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][parseISO(date).getDay()]}</td>
              {demo.context.employees.map(e => {
                const shift = demo.result.allAssignments.find(a => a.date === date && a.employee_id === e.id);
                return <td key={e.id} className="p-2 whitespace-nowrap">{shift ? `${formatInTimeZone(shift.starts_at, demo.context.timezone, 'HH:mm')}–${formatInTimeZone(shift.ends_at, demo.context.timezone, 'HH:mm')} · ${shift.break_minutes} min intervalo` : Object.keys(demo.result.weeklySummaries).some(weekMonday => weekDates(weekMonday).includes(date)) ? 'Folga' : 'Não calculado'}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
      </section>}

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

      {!c.answers.coverage.length && (
        <p className="text-muted-foreground">Cobertura mínima e ideal ainda não definidas. Configure em 'Cobertura e equipe'.</p>
      )}

      {/* Painel de Inteligência Estratégica (Prioridade: Equipe Existente · 0 Contratações) */}
      {strategicReport && (() => {
        const activeScenario =
          strategicReport.scenarios.find((s) => s.id === selectedScenarioId) ||
          strategicReport.bestZeroHireScenario;
        return (
          <details className="rounded-xl border border-border bg-card p-4 space-y-4 no-print" open={activeScenario.requiresScheduleChange || undefined}>
            <summary className="cursor-pointer font-medium text-sm">Alternativas de organização · {strategicReport.scenarios.length} cenário(s)</summary>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                  <Sparkles className="size-3.5" />
                  Inteligência Estratégica · Prioridade Equipe Atual (0 Contratações)
                </span>
                <h4 className="text-base font-bold text-foreground">{strategicReport.headline}</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">{strategicReport.diagnosisSummary}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                <div className="rounded-lg border border-border bg-muted/30 px-3 py-1.5">
                  <span className="block text-[10px] text-muted-foreground">Equipe cadastrada</span>
                  <strong className="text-foreground">{strategicReport.registeredTeamCount} pessoa(s)</strong>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 px-3 py-1.5">
                  <span className="block text-[10px] text-muted-foreground">Capacidade / Demanda</span>
                  <strong className="text-foreground">
                    {strategicReport.weeklyCapacitySlots} / {strategicReport.weeklyDemandSlots} postos
                  </strong>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5">
                  <span className="block text-[10px] text-emerald-800 dark:text-emerald-300">Contratações evitadas</span>
                  <strong className="text-emerald-950 dark:text-emerald-200">{strategicReport.hiresAvoided}</strong>
                </div>
              </div>
            </div>

            {/* Comparativo de Cenários Estratégicos */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground block">
                Cenários avaliados com a equipe atual ({strategicReport.scenarios.length})
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {strategicReport.scenarios.map((sc) => {
                  const isSelected = sc.id === activeScenario.id;
                  return (
                    <div
                      key={sc.id}
                      className={cn(
                        'rounded-xl border p-3.5 space-y-2 transition text-xs',
                        isSelected
                          ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                          : 'border-border bg-background hover:border-primary/40',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <strong className="text-sm font-semibold text-foreground block">{sc.title}</strong>
                          <span className="inline-block mt-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                            {sc.badge}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                          {sc.coveragePercent}%
                        </span>
                      </div>
                      <p className="text-muted-foreground leading-relaxed">{sc.summary}</p>
                      {sc.tradeoffs.length > 0 && (
                        <ul className="list-disc pl-4 text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                          {sc.tradeoffs.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? 'default' : 'outline'}
                          className="h-7 text-xs"
                          disabled={busy || applyingStrategy}
                          onClick={() => void runStrategicJob(signal => loadScenarioIntoPreview(sc, signal))}
                        >
                          {isSelected ? (
                            <>
                              <CheckCircle2 className="size-3.5 mr-1" /> Visualizando
                            </>
                          ) : (
                            'Visualizar cenário'
                          )}
                        </Button>
                        {sc.requiresScheduleChange && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={applyingStrategy}
                            className="h-7 text-xs"
                            onClick={() => void applyStrategicScenario(sc)}
                          >
                            {applyingStrategy ? 'Aplicando…' : 'Aplicar na unidade'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Alerta de prévia reorganizada ainda não salva na configuração */}
            {activeScenario.requiresScheduleChange && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-amber-950 dark:text-amber-100">
                  <strong className="font-semibold block">
                    Prévia com horários/turnos reorganizados (ainda não gravada na unidade)
                  </strong>
                  <span>
                    Revise a escala por colaborador abaixo. Quando aprovar esta distribuição sem contratações, clique em aplicar para gravar os novos horários e liberar a publicação.
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={applyingStrategy}
                  onClick={() => void applyStrategicScenario(activeScenario)}
                >
                  {applyingStrategy ? 'Aplicando…' : 'Confirmar e aplicar reorganização'}
                </Button>
              </div>
            )}

            {/* Horários descobertos e alternativas operacionais antes de contratar */}
            {activeScenario.uncoveredSlots.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-2 text-xs">
                <strong className="text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="size-4 text-amber-600 shrink-0" />
                  Postos sem cobertura no modo 100% CLT sem contratar ({activeScenario.uncoveredSlots.length})
                </strong>
                <div className="flex flex-wrap gap-1.5">
                  {activeScenario.uncoveredSlots.slice(0, 10).map((slot, idx) => (
                    <span
                      key={`${slot.date}-${slot.shiftId}-${idx}`}
                      className="rounded-md border border-amber-500/30 bg-background px-2 py-0.5 text-[11px]"
                    >
                      {slot.dayLabel} · {slot.shiftName} ({slot.actual}/{slot.required})
                    </span>
                  ))}
                </div>
                <div className="pt-1 border-t border-amber-500/20 space-y-1">
                  <span className="font-semibold text-[11px] uppercase tracking-wide text-muted-foreground block">
                    Alternativas operacionais antes de contratar
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-foreground/90">
                    {strategicReport.operationalAlternativesBeforeHiring.map((alt) => (
                      <li key={alt}>{alt}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </details>
        );
      })()}

      {operationEditor && <ScaleOperationEditor companyId={companyId} unitId={unitId} initialPage={operationPage} suggestion={hourSuggestion} onClose={()=>{setOperationEditor(false);setHourSuggestion(null);}} onSaved={async()=>{
        setBusy(true);
        setPreview(null);setMonthlyPreview(null);setStored(null);setPreviewContext(null);
        setCompletion(null);setConfirmation(null);setConfirmations(null);setStrategicReport(null);setSelectedScenarioId(null);setDemo(null);setError('');
        try {
          await Promise.all([qc.invalidateQueries({queryKey}),qc.invalidateQueries({queryKey:['scale-setup',companyId,unitId]})]);
          setOperationNotice('Horários e setores salvos. Confira a cobertura e gere uma nova proposta para o mesmo período.');
        } finally {
          setOperationEditor(false);setHourSuggestion(null);setBusy(false);
        }
      }}/>}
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
              setCompletion(null);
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
              setCompletion(null);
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


