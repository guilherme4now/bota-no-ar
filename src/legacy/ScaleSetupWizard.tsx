import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, format, startOfWeek } from 'date-fns';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, LayoutGrid, MessageCircle, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  completionIssues,
  defaultPrimaryShiftId,
  setupAnswersSchema,
  shiftDurationDetails,
  WEEK_DAYS,
  type DayOperatingSchedule,
  type SetupAnswers,
  type SetupConfig,
} from '@/lib/scale-setup';
import {
  defaultIntervalsFromLegacy,
  estimateMinimumTeamSize,
  formatCompactOperatingSummary,
  formatEngineHoursMinutes,
  isShiftOpenOnDay,
  rebalanceShiftsForWorkload,
  resolveOperatingSchedule,
  resolveSectorOperatingSchedule,
} from '@/lib/scale-operating-engine';
import { getSegmentPreset } from '@/lib/scale-segments';
import { readLatestScaleOnboardingSeed } from '@/lib/onboarding/onboarding-modules';
import { applyFeasibilityAlternative, diagnoseScaleFeasibility } from '@/lib/scale-feasibility';
import { optimizeScaleStrategically } from '@/lib/scale-strategy';
import { DEFAULT_REGIMES } from '@/lib/scale-union-compliance';
import { apiFetch } from './lib/api';
import ScaleSetupFields, { defaultRegimeFor, type SetupEmployee } from './ScaleSetupFields';
import ScalePreferenceEditor from './ScalePreferenceEditor';
import ScaleCrmEditor from './ScaleCrmEditor';
import ScaleSetupChatMode, { formatMinutesLabel } from './ScaleSetupChatMode';

export interface ScaleSetupWizardProps {
  companyId: string;
  unitId: string;
  companyName: string;
  initialMode?: 'visual' | 'chat';
  onClose: () => void;
  onComplete: () => void;
}

const STEP_LABELS = [
  'Segmento e Horários',
  'Período, Dias e Folgas',
  'Setores, Turnos e Cobertura',
  'Equipe e Preferências',
  'Revisar e Gerar',
] as const;

const questions = [
  'Qual o segmento e horários da sua empresa?',
  'Qual período deseja planejar e como funcionam as folgas?',
  'Quais setores, turnos e cobertura mínima por turno?',
  'Quem faz parte da equipe e quais as preferências?',
];

async function read<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || 'Não foi possível carregar.');
  return body.data;
}

function normalizeSelectedEmployeeShifts(a: SetupAnswers): SetupAnswers {
  if (!a.shifts.length) return a;
  const validIds = new Set(a.shifts.map((s) => s.id));
  let changed = false;
  const nextEmployeeShifts: SetupAnswers['employee_shifts'] = {};
  for (const [empId, list] of Object.entries(a.employee_shifts)) {
    const cleaned = Array.from(new Set(list.filter((id) => validIds.has(id))));
    if (cleaned.length !== list.length) changed = true;
    if (cleaned.length > 0) nextEmployeeShifts[empId] = cleaned;
  }
  for (const empId of a.employee_ids) {
    if (!nextEmployeeShifts[empId] || nextEmployeeShifts[empId].length === 0) {
      const primary = defaultPrimaryShiftId(a, empId);
      if (primary) {
        nextEmployeeShifts[empId] = [primary];
        changed = true;
      }
    }
  }
  return changed ? { ...a, employee_shifts: nextEmployeeShifts } : a;
}

export default function ScaleSetupWizard(props: ScaleSetupWizardProps) {
  const { companyId, unitId } = props;
  const query = useQuery({
    queryKey: ['scale-setup', companyId, unitId],
    staleTime: 30000,
    retry: false,
    queryFn: () => read<SetupConfig | null>(`/scale/setup?company_id=${companyId}&unit_id=${unitId}`),
  });
  const team = useQuery({
    queryKey: ['scale-setup-team', companyId, unitId],
    staleTime: 30000,
    retry: false,
    queryFn: () => read<SetupEmployee[]>(`/scale/crm?company_id=${companyId}&unit_id=${unitId}`),
  });
  return (
    <section className="scale-crm text-foreground max-w-3xl mx-auto pt-6 pb-0 px-3 sm:px-6">
      {query.isPending || team.isPending ? (
        <p role="status" className="pb-6">Preparando sua configuração…</p>
      ) : query.error || team.error ? (
        <div role="alert" className="pb-6">
          <p>Não foi possível carregar a configuração.</p>
          <p className="text-xs text-muted-foreground mb-3">{(query.error ?? team.error)?.message}</p>
          <Button
            onClick={() => {
              void query.refetch();
              void team.refetch();
            }}
          >
            Tentar novamente
          </Button>
          <Button variant="outline" className="ml-2" onClick={props.onClose}>
            Voltar
          </Button>
        </div>
      ) : (
        <SetupSession key={`${companyId}:${unitId}`} {...props} initial={query.data ?? null} employees={team.data ?? []} />
      )}
    </section>
  );
}

interface SetupSessionProps extends ScaleSetupWizardProps {
  initial: SetupConfig | null;
  employees: SetupEmployee[];
}

function buildInitialAnswers(initial: SetupConfig | null): SetupAnswers {
  // Se já existe rascunho/configuração salva para ESTA empresa/unidade, carrega exatamente ela.
  if (initial?.answers) return setupAnswersSchema.parse(initial.answers);

  // Para uma unidade nova, reaproveita segmento e jornada (40h/42h/44h) escolhidos no Onboarding da Aline, se houver.
  const seed = readLatestScaleOnboardingSeed();
  if (seed) {
    const preset = getSegmentPreset(seed.segmentId);
    const baseDaily = Math.round(preset.cctGuidelines.dailyHours * 60);
    const rawShifts = preset.suggestedShifts.map((s) => ({
      id: crypto.randomUUID(),
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pause: s.pause,
    }));
    const { shifts } = rebalanceShiftsForWorkload(rawShifts, baseDaily, seed.dailyMinutes);
    const coverage = shifts.flatMap((s) =>
      preset.defaultOperatingDays.map((day) => ({ day, shift_id: s.id, minimum: 1, ideal: 1 })),
    );
    const intervals = defaultIntervalsFromLegacy({
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
    });
    const operating_schedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      enabled: preset.defaultOperatingDays.includes(day),
      intervals: intervals.map((iv) => ({ ...iv })),
    }));
    return setupAnswersSchema.parse({
      model: '5x2',
      segment: preset.id,
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      operating_days: preset.defaultOperatingDays,
      operating_schedule,
      holidays: preset.defaultHolidays,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
      peak_hours_start: preset.peakHours.start,
      peak_hours_end: preset.peakHours.end,
      sectors: preset.sectors,
      jobs: preset.jobs,
      shifts,
      coverage,
      daily_minutes: seed.dailyMinutes,
      weekly_minutes: seed.weeklyMinutes,
    });
  }

  return setupAnswersSchema.parse({});
}

function SetupSession({ companyId, unitId, companyName, initialMode, onClose, onComplete, initial, employees }: SetupSessionProps) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'visual' | 'chat'>(() => initialMode ?? 'visual');
  const [answers, setAnswers] = useState(() => buildInitialAnswers(initial));
  const [step, setStep] = useState(() => Math.max(0, Math.min(initial?.step ?? 0, 4)));
  const [version, setVersion] = useState(initial?.version || 0);
  const versionRef = useRef(initial?.version || 0);
  const saveInFlight = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [preference, setPreference] = useState<string | null>(null);
  const [crm, setCrm] = useState(false);

  const review = step === 4;

  function clearAutosaveTimer() {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }

  function scrollDialogToTop() {
    const dialog = headerRef.current?.closest('.scale-setup-dialog');
    if (dialog && typeof dialog.scrollTo === 'function') {
      dialog.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function save(a: SetupAnswers = answers, nextStep = step, confirmed = false, preferenceConfirmed = false) {
    if (saveInFlight.current) return false;
    saveInFlight.current = true;
    clearAutosaveTimer();
    setSaving(true);
    setError('');
    try {
      const normalized = normalizeSelectedEmployeeShifts(a);
      const parsed = setupAnswersSchema.parse(normalized);
      const res = await apiFetch('/scale/setup', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          unit_id: unitId,
          answers: parsed,
          step: nextStep,
          version: versionRef.current,
          confirmed,
          preference_confirmed: preferenceConfirmed,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível salvar.');
      const nextVersion = typeof body?.data?.version === 'number' ? body.data.version : versionRef.current + 1;
      versionRef.current = nextVersion;
      setVersion(nextVersion);
      if (normalized !== a) setAnswers(parsed);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ['scale-setup', companyId, unitId] });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
      return false;
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!dirty || saving || preference || crm || error) return;
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      void save();
    }, 1000);
    return clearAutosaveTimer;
  }, [answers, dirty, saving, preference, crm, error, step, version]);

  const change = (a: SetupAnswers) => {
    setAnswers(a);
    setDirty(true);
    setError('');
  };

  async function createEmployeesBatch(names: string[]): Promise<Array<string | null>> {
    const createdIds: Array<string | null> = [];
    const defaultSector = answers.sectors[0] || 'Geral';
    const defaultJob = answers.jobs[0] || 'Colaborador';
    const regimeKey = answers.weekly_minutes <= 2400 ? '5x2_8h' : answers.weekly_minutes <= 2520 ? '5x2_8h24' : '5x2_8h48';
    for (const displayName of names) {
      try {
      const res = await apiFetch('/scale/crm', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          unit_id: unitId,
          display_name: displayName,
          phone: '',
          job_title: defaultJob,
          stage: 'active',
          notes: `[Setor: ${defaultSector}] [Escala: ${regimeKey}]`,
          follow_up_at: null,
          confirmed: true,
        }),
      });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        const createdId = typeof body?.data === 'string' ? body.data : body?.data?.id;
        createdIds.push(typeof createdId === 'string' && createdId ? createdId : null);
      } else createdIds.push(null);
      } catch { createdIds.push(null); }
    }
    await qc.invalidateQueries({ queryKey: ['scale-setup-team', companyId, unitId] });
    return createdIds;
  }

  const selected = employees.find((e) => e.id === preference);

  async function leave() {
    if (saveInFlight.current) return;
    if (await save()) onClose();
  }

  async function goToStep(targetStep: number) {
    const clamped = Math.max(0, Math.min(targetStep, 4));
    if (clamped === step) return;
    if (await save(answers, clamped, false)) {
      setStep(clamped);
      scrollDialogToTop();
    }
  }

  async function next() {
    await goToStep(step + 1);
  }

  const issues = completionIssues(answers);
  const reviewFeasibility = review && mode === 'visual' ? diagnoseScaleFeasibility(answers, employees) : null;
  const needsTeam = Boolean(reviewFeasibility && reviewFeasibility.weeklyDemandSlots > 0 && reviewFeasibility.weeklyCapacitySlots === 0);

  return (
    <>
      <header ref={headerRef} className="flex items-center justify-between gap-4 mb-4">
        <div>
          <span className="module-kicker">{companyName}</span>
          <h3>{review && mode === 'visual' ? 'Revisar e Gerar escala 5x2' : 'Vamos configurar sua escala 5x2'}</h3>
        </div>
        <Button variant="ghost" size="icon" aria-label="Salvar e sair" disabled={saving} onClick={() => void leave()}>
          <X />
        </Button>
      </header>

      {/* Dual-Mode Selector: Intuitive Side-by-Side Cards (Visual Cards vs Guided Chat) */}
      <div className="mb-5 space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="group" aria-label="Modo de configuração">
          <button
            type="button"
            aria-pressed={mode === 'visual'}
            onClick={() => setMode('visual')}
            className={cn(
              'flex items-start gap-3 rounded-xl border p-3 text-left transition cursor-pointer',
              mode === 'visual'
                ? 'border-primary bg-primary/5 ring-1 ring-primary/40 shadow-xs'
                : 'border-border bg-card hover:border-primary/40',
            )}
          >
            <span
              className={cn(
                'grid h-8 w-8 shrink-0 place-items-center rounded-lg',
                mode === 'visual' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <strong className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                Visual (Cards)
                <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Completo
                </span>
              </strong>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                Setores, horários por setor, dias de cada turno, folgas fixas e CLT Art. 386.
              </span>
            </span>
          </button>

          <button
            type="button"
            aria-pressed={mode === 'chat'}
            onClick={() => setMode('chat')}
            className={cn(
              'flex items-start gap-3 rounded-xl border p-3 text-left transition cursor-pointer',
              mode === 'chat'
                ? 'border-primary bg-primary/5 ring-1 ring-primary/40 shadow-xs'
                : 'border-border bg-card hover:border-primary/40',
            )}
          >
            <span
              className={cn(
                'grid h-8 w-8 shrink-0 place-items-center rounded-lg',
                mode === 'chat' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              <MessageCircle className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <strong className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                Chat guiado (Tina)
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  Atalho rápido
                </span>
              </strong>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                5 perguntas rápidas para montar a base em 1 minuto e depois ajustar nos cards.
              </span>
            </span>
          </button>
        </div>
        <div className="flex justify-end">
          <span role="status" className="px-1 text-xs text-muted-foreground">
            {saving ? 'Salvando…' : error ? 'Não salvo' : dirty ? 'Aguardando salvar' : 'Respostas salvas'}
          </span>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-destructive mb-4 text-sm">
          {error}
        </p>
      )}

      {mode === 'chat' ? (
        <div className="pb-6">
          <ScaleSetupChatMode
            companyName={companyName}
            answers={answers}
            employees={employees}
            saving={saving}
            onChange={change}
            onSaveNow={(a, st, conf) => save(a, st, Boolean(conf))}
            onCreateEmployees={createEmployeesBatch}
            onOpenCrmModal={() => setCrm(true)}
            onSwitchToVisual={() => setMode('visual')}
            onComplete={onComplete}
          />
        </div>
      ) : (
        <>
          <nav aria-label="Etapas da configuração" className="mb-6">
            <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
              <span className="font-medium">{`Etapa ${step + 1} de 5 — ${STEP_LABELS[step]}`}</span>
              <span className="tabular-nums opacity-80">{Math.round(((step + 1) / 5) * 100)}%</span>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1.5 sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0 mb-2.5">
              {STEP_LABELS.map((label, idx) => {
                const isCurrent = idx === step;
                const isCompleted = idx < step;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={saving}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => void goToStep(idx)}
                    className={cn(
                      'shrink-0 sm:shrink flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition cursor-pointer disabled:opacity-60',
                      isCurrent
                        ? 'border-primary bg-primary text-primary-foreground font-semibold'
                        : isCompleted
                        ? 'border-primary/30 bg-primary/5 text-foreground hover:border-primary/60'
                        : 'border-border bg-card text-muted-foreground hover:border-border/80 hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                        isCurrent
                          ? 'bg-primary-foreground/20 text-primary-foreground'
                          : isCompleted
                          ? 'bg-primary/15 text-primary'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {isCompleted ? <Check className="h-3 w-3" /> : idx + 1}
                    </span>
                    <span className="whitespace-nowrap sm:truncate">{label}</span>
                  </button>
                );
              })}
            </div>
            <div
              className="h-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={5}
              aria-valuenow={step + 1}
              aria-label="Progresso da configuração"
            >
              <div
                className={cn(
                  'h-1 rounded-full bg-primary transition-all motion-reduce:transition-none',
                  ['w-1/5', 'w-2/5', 'w-3/5', 'w-4/5', 'w-full'][step],
                )}
              />
            </div>

            {!review && (() => {
              const est = estimateMinimumTeamSize(answers);
              const teamOk = est.selectedTeam >= est.recommendedMinTeam;
              const missing = Math.max(0, est.recommendedMinTeam - est.selectedTeam);
              return (
                <div
                  aria-label="Resumo ao vivo da escala"
                  className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-border/80 bg-card/80 px-3 py-2 text-[11px]"
                >
                  <div>
                    <span className="block text-muted-foreground">Funcionamento</span>
                    <strong className="font-semibold text-foreground tabular-nums">
                      {formatEngineHoursMinutes(est.weeklyOperatingMinutes)}/sem · {est.openDaysCount}d
                    </strong>
                  </div>
                  <div>
                    <span className="block text-muted-foreground">Jornada ({answers.model})</span>
                    <strong className="font-semibold text-foreground tabular-nums">
                      {formatEngineHoursMinutes(answers.weekly_minutes)}/sem · {formatMinutesLabel(answers.daily_minutes)}/dia
                    </strong>
                  </div>
                  <div>
                    <span className="block text-muted-foreground">Equipe mín. estimada</span>
                    <strong className="font-semibold text-foreground tabular-nums">
                      {est.recommendedMinTeam} {est.recommendedMinTeam === 1 ? 'pessoa' : 'pessoas'}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-muted-foreground">Selecionados</span>
                    <strong
                      className={cn(
                        'font-semibold tabular-nums',
                        teamOk ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400',
                      )}
                    >
                      {est.selectedTeam}/{est.recommendedMinTeam}{' '}
                      {teamOk ? '· OK' : `· falta ${missing}`}
                    </strong>
                  </div>
                </div>
              );
            })()}
          </nav>

          {review ? (
            <div className="space-y-4">
              {(() => {
                const est = estimateMinimumTeamSize(answers);
                const estBySector = new Map((est.bySector || []).map((s) => [s.sector, s]));
                const activeSelected = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
                const activeCount = employees.length > 0 ? activeSelected.length : answers.employee_ids.length;
                const fixedRestEntries = activeSelected
                  .map((e) => ({ name: e.display_name, days: answers.fixed_rest_days[e.id] || [] }))
                  .filter((x) => x.days.length > 0);
                const prefEntries = activeSelected
                  .map((e) => ({ name: e.display_name, pref: answers.preferences[e.id] }))
                  .filter((x) => (x.pref?.days?.length ?? 0) > 0);

                return (
                  <>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm">
                      <div>
                        <dt className="text-xs text-muted-foreground">Empresa e Segmento</dt>
                        <dd className="font-medium mt-0.5">
                          {companyName} · {answers.segment || 'geral'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Período e Jornada ({answers.model})</dt>
                        <dd className="font-medium mt-0.5">
                          {answers.planning_mode === 'month'
                            ? `Mês inteiro (${answers.planning_month || 'atual'})`
                            : `Semanal (${answers.planning_week || 'próxima semana'})`}{' '}
                          · {formatMinutesLabel(answers.daily_minutes)}/dia · {answers.weekly_minutes / 60}h/sem
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Funcionamento geral da unidade</dt>
                        <dd className="mt-0.5">
                          {formatCompactOperatingSummary(resolveOperatingSchedule(answers))}
                          {answers.holidays ? ' · Feriados' : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Setores e cargos</dt>
                        <dd className="mt-0.5">
                          {answers.sectors.join(', ')} · {answers.jobs.join(', ') || 'Cargos pendentes'}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-muted-foreground">Equipe ativa selecionada vs necessária</dt>
                        <dd className="font-medium mt-0.5">
                          {activeCount} colaborador(es) ativo(s) selecionado(s) · mínimo estimado: {est.recommendedMinTeam} pessoa(s)
                        </dd>
                      </div>
                      {(fixedRestEntries.length > 0 || prefEntries.length > 0) && (
                        <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border/60 text-xs">
                          <div>
                            <dt className="text-muted-foreground">Folgas fixas configuradas</dt>
                            <dd className="mt-0.5">
                              {fixedRestEntries.length > 0
                                ? fixedRestEntries
                                    .map((x) => `${x.name} (${x.days.map((d) => WEEK_DAYS[d]?.slice(0, 3)).join(', ')})`)
                                    .join('; ')
                                : 'Nenhuma folga fixa definida'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Preferências de folga</dt>
                            <dd className="mt-0.5">
                              {prefEntries.length > 0
                                ? prefEntries
                                    .map(
                                      (x) =>
                                        `${x.name} (${(x.pref?.days || []).map((d) => WEEK_DAYS[d]?.slice(0, 3)).join(', ')})`,
                                    )
                                    .join('; ')
                                : 'Nenhuma preferência informada'}
                            </dd>
                          </div>
                        </div>
                      )}
                    </dl>

                    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Resumo por setor (horários, intervalos e cobertura mínima)
                        </h4>
                        <span className="text-[11px] text-muted-foreground">
                          {answers.shifts.length} turno(s) · {answers.coverage.length} regra(s) de cobertura
                        </span>
                      </div>
                      <div className="divide-y divide-border/70">
                        {answers.sectors.map((sector) => {
                          const { schedule: sectorSched, isCustom } = resolveSectorOperatingSchedule(answers, sector);
                          const is24h = sectorSched.some(
                            (d) =>
                              d.enabled &&
                              d.intervals.some((iv) => iv.start === '00:00' && (iv.end === '24:00' || iv.end === '00:00')),
                          );
                          const sectorShifts = answers.shifts.filter((s) => s.sector === sector);
                          const sectorEst = estBySector.get(sector);
                          return (
                            <div key={sector} className="py-2.5 first:pt-0 last:pb-0 space-y-1 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="text-foreground">{sector}</strong>
                                  <span
                                    className={cn(
                                      'rounded-full px-2 py-0.5 text-[10px] font-medium border',
                                      is24h
                                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                        : 'border-border bg-muted/40 text-muted-foreground',
                                    )}
                                  >
                                    {is24h ? '24 horas' : 'Horário definido (não 24h)'}
                                  </span>
                                </div>
                                {sectorEst && (
                                  <span className="tabular-nums text-[11px] text-muted-foreground">
                                    Equipe: <strong className="text-foreground">{sectorEst.selectedTeam}</strong> · mín. estimado:{' '}
                                    <strong className="text-foreground">{sectorEst.recommendedMinTeam}</strong>
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground">
                                Funcionamento: {isCustom ? formatCompactOperatingSummary(sectorSched) : 'Segue o horário geral da unidade'}
                              </p>
                              {sectorShifts.length > 0 ? (
                                <ul className="space-y-0.5 pl-3 list-disc text-[11px] text-foreground/90">
                                  {sectorShifts.map((s) => {
                                    const d = shiftDurationDetails(s.start, s.end, s.pause);
                                    const openCov = answers.coverage.filter(
                                      (r) => r.shift_id === s.id && r.minimum > 0 && isShiftOpenOnDay(answers, s, r.day),
                                    );
                                    const minPerDay =
                                      openCov.length > 0 ? Math.max(...openCov.map((r) => r.minimum)) : 0;
                                    return (
                                      <li key={s.id}>
                                        <strong>{s.name}</strong>: {s.start}–{s.end} · intervalo {s.pause} min · jornada efetiva{' '}
                                        {formatMinutesLabel(d.clockMinutes)}
                                        {d.isNight ? ` (${formatMinutesLabel(d.cltEquivalentMinutes)} CLT)` : ''} · mín.{' '}
                                        {minPerDay} pessoa(s)/dia ({openCov.length} dia(s)/sem)
                                      </li>
                                    );
                                  })}
                                </ul>
                              ) : (
                                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                  Nenhum turno cadastrado para este setor.
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                );
              })()}
              <p className="text-xs text-muted-foreground">Ao confirmar, você vai direto para o planejamento para gerar sua escala.</p>

              {(() => {
                const feasibility = reviewFeasibility ?? diagnoseScaleFeasibility(answers, employees);
                const ok = feasibility.isLikelyFeasible && issues.length === 0;
                return (
                  <div
                    role="status"
                    className={cn(
                      'rounded-xl border p-4 space-y-2 text-xs',
                      ok
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="flex items-center gap-1.5 text-sm">
                        {ok ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                        )}
                        {ok
                          ? 'Diagnóstico 5x2: pronto para gerar a escala'
                          : 'Diagnóstico 5x2: pontos para ajustar antes de gerar'}
                      </strong>
                      <span className="font-mono text-[11px] opacity-90">
                        Demanda: {feasibility.weeklyDemandSlots} posto(s)/sem · Equipe: {feasibility.weeklyCapacitySlots} posto(s)/sem
                      </span>
                    </div>
                    <p className="text-[11px] opacity-80">
                      Cada "posto/sem" equivale a 1 turno preenchido em 1 dia da semana (soma de todos os turnos × dias abertos — não é o número de pessoas necessárias).
                    </p>
                    {needsTeam && <p className="text-sm font-medium">Primeiro vincule sua equipe aos turnos. Seus horários e a cobertura serão preservados.</p>}
                    {feasibility.findings.length > 0 && !needsTeam && (
                      <ul className="space-y-2 pl-4 list-disc">
                        {feasibility.findings.map((f) => (
                          <li key={f.code} className="space-y-1.5">
                            <span>{f.message}</span>
                            {f.alternatives && f.alternatives.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {f.alternatives.map((alt) => (
                                  <Button
                                    key={alt.id}
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="h-auto py-1 px-2.5 text-[11px] whitespace-normal text-left"
                                    title={alt.impact}
                                    disabled={saving}
                                    onClick={() => change(applyFeasibilityAlternative(answers, alt))}
                                  >
                                    <span>
                                      <strong className="font-semibold">{alt.label}</strong>
                                      <span className="block text-[10px] opacity-80 font-normal">{alt.impact}</span>
                                    </span>
                                  </Button>
                                ))}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {!ok && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {answers.employee_ids.length > 0 && answers.shifts.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="h-7 text-xs"
                            onClick={() => {
                              try {
                                const nextMonday = format(
                                  startOfWeek(addDays(new Date(), 7), { weekStartsOn: 1 }),
                                  'yyyy-MM-dd',
                                );
                                const report = optimizeScaleStrategically(nextMonday, {
                                  answers,
                                  employees: employees.map((e) => ({
                                    id: e.id,
                                    display_name: e.display_name,
                                    active: e.active !== false,
                                  })),
                                  existing: [],
                                  availability: [],
                                  absences: [],
                                  vacations: [],
                                  timezone: 'America/Sao_Paulo',
                                  setup_version: version,
                                  rules: {
                                    daily: answers.daily_minutes,
                                    weekly: answers.weekly_minutes,
                                    rest: Math.round((answers.union_cct?.min_interjourney_hours ?? 11) * 60),
                                    pause: answers.union_cct?.min_intrajourney_minutes ?? 60,
                                    weeklyRest: 1440,
                                    restDay: 'flexible',
                                  },
                                });
                                change(report.bestZeroHireScenario.recommendedContext.answers);
                              } catch {
                                // ignore if setup is still incomplete
                              }
                            }}
                          >
                            <Sparkles className="h-3.5 w-3.5 mr-1" />
                            Reorganizar horários sem contratar
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void goToStep(2)}>
                          Ajustar Turnos e Cobertura (Etapa 3)
                        </Button>
                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void goToStep(3)}>
                          Ajustar Equipe e Folgas (Etapa 4)
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {issues.map((i) => (
                <p key={i} className="text-destructive text-sm">
                  {i}
                </p>
              ))}
            </div>
          ) : (
            <>
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight mb-5">{questions[step]}</h2>
              <fieldset disabled={saving} className="min-w-0">
                <ScaleSetupFields
                  step={step}
                  answers={answers}
                  employees={employees}
                  onChange={change}
                  onCrm={() => setCrm(true)}
                  onPreference={setPreference}
                />
              </fieldset>
            </>
          )}

          <footer className="sticky bottom-0 z-20 -mx-3 sm:-mx-6 mt-8 border-t border-border bg-background/95 px-3 py-3 sm:py-4 backdrop-blur supports-[backdrop-filter]:bg-background/90 sm:px-6 shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.12)] space-y-2">
            {error && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={onClose}
                  className="underline font-medium text-muted-foreground hover:text-foreground shrink-0"
                >
                  Fechar sem salvar
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <Button
                variant="ghost"
                size="sm"
                className="sm:h-9"
                disabled={saving || step === 0}
                onClick={() => void goToStep(step - 1)}
              >
                <ArrowLeft className="h-4 w-4" />
                Voltar
              </Button>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" className="sm:h-9" disabled={saving} onClick={() => void leave()}>
                  Salvar e sair
                </Button>
                <Button
                  size="sm"
                  className="sm:h-9"
                  disabled={saving || (review && !needsTeam && issues.length > 0)}
                  onClick={async () => {
                    if (review) {
                      if (needsTeam) { await goToStep(3); return; }
                      if (await save(answers, 4, true)) onComplete();
                    } else {
                      await next();
                    }
                  }}
                >
                  {review ? <Check className="h-4 w-4" /> : null}
                  {saving ? 'Salvando…' : review
                    ? needsTeam ? 'Configurar minha equipe' : 'Confirmar e ir gerar escala'
                    : step === 3
                    ? 'Ir para Etapa 5: Revisar'
                    : 'Confirmar e continuar'}
                </Button>
              </div>
            </div>
          </footer>
        </>
      )}

      {selected && (
        <ScalePreferenceEditor
          name={selected.display_name}
          value={answers.preferences[selected.id]}
          onClose={() => setPreference(null)}
          onSave={async (v) => {
            const a = { ...answers, preferences: { ...answers.preferences, [selected.id]: v } };
            if (!(await save(a, step, false, true))) throw new Error('Não foi possível salvar a preferência.');
            setAnswers(a);
          }}
        />
      )}

      {crm && (
        <ScaleCrmEditor
          contact={null}
          saving={saving}
          unitSectors={answers.sectors}
          defaultRegime={defaultRegimeFor(answers)}
          onClose={() => setCrm(false)}
          onSave={async (values) => {
            setSaving(true);
            try {
              const res = await apiFetch('/scale/crm', {
                method: 'POST',
                body: JSON.stringify({ ...values, company_id: companyId, unit_id: unitId }),
              });
              const body = await res.json();
              if (!res.ok) throw new Error(body.error);
              // Auto-select the newly created employee, sync sector/regime, and link primary shift
              const newId = typeof body?.data === 'string' ? body.data : body?.data?.id;
              if (newId) {
                const chosenSector =
                  typeof values['sector'] === 'string' && values['sector']
                    ? values['sector']
                    : answers.sectors[0] || 'Geral';
                const chosenRegimeKey =
                  typeof values['regime'] === 'string' && Object.prototype.hasOwnProperty.call(DEFAULT_REGIMES, values['regime'])
                    ? (values['regime'] as SetupAnswers['employees_config'][string]['regime'])
                    : defaultRegimeFor(answers);
                const regimePreset = DEFAULT_REGIMES[chosenRegimeKey] ?? DEFAULT_REGIMES['5x2_8h24'];
                const nextEmployeesConfig: SetupAnswers['employees_config'] = {
                  ...answers.employees_config,
                  [newId]: {
                    sector: chosenSector,
                    regime: chosenRegimeKey,
                    daily_hours: regimePreset?.dailyHours ?? 8.8,
                    weekly_hours: regimePreset?.weeklyHours ?? 44,
                  },
                };
                const primaryShift = defaultPrimaryShiftId(
                  { shifts: answers.shifts, sectors: answers.sectors, employees_config: nextEmployeesConfig },
                  newId,
                );
                const defaultShiftIds = primaryShift ? [primaryShift] : [];
                const nextAnswers: SetupAnswers = {
                  ...answers,
                  employee_ids: Array.from(new Set([...answers.employee_ids, newId])),
                  employees_config: nextEmployeesConfig,
                  employee_shifts: {
                    ...answers.employee_shifts,
                    [newId]: answers.employee_shifts[newId]?.length ? answers.employee_shifts[newId] : defaultShiftIds,
                  },
                };
                setAnswers(nextAnswers);
                setDirty(true);
              }
              await qc.invalidateQueries({ queryKey: ['scale-setup-team', companyId, unitId] });
              setCrm(false);
            } finally {
              setSaving(false);
            }
          }}
        />
      )}
    </>
  );
}
