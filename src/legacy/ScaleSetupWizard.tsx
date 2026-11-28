import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, LayoutGrid, MessageCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { completionIssues, setupAnswersSchema, WEEK_DAYS, type SetupAnswers, type SetupConfig } from '@/lib/scale-setup';
import { getSegmentPreset } from '@/lib/scale-segments';
import { readLatestScaleOnboardingSeed } from '@/lib/onboarding/onboarding-modules';
import { apiFetch } from './lib/api';
import ScaleSetupFields, { type SetupEmployee } from './ScaleSetupFields';
import ScalePreferenceEditor from './ScalePreferenceEditor';
import ScaleCrmEditor from './ScaleCrmEditor';
import ScaleSetupChatMode, { formatMinutesLabel } from './ScaleSetupChatMode';

export interface ScaleSetupWizardProps {
  companyId: string;
  unitId: string;
  companyName: string;
  onClose: () => void;
  onComplete: () => void;
}

const STEP_LABELS = ['Segmento e Horários', 'Período, Dias e Folgas', 'Setores, Turnos e Cobertura', 'Equipe e Preferências'] as const;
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
    <section className="scale-crm text-foreground max-w-3xl mx-auto py-6 px-3 sm:px-6">
      {query.isPending || team.isPending ? (
        <p role="status">Preparando sua configuração…</p>
      ) : query.error || team.error ? (
        <div role="alert">
          <p>Não foi possível carregar a configuração.</p>
          <Button
            onClick={() => {
              void query.refetch();
              void team.refetch();
            }}
          >
            Tentar novamente
          </Button>
        </div>
      ) : (
        <SetupSession {...props} initial={query.data ?? null} employees={team.data ?? []} />
      )}
    </section>
  );
}

interface SetupSessionProps extends ScaleSetupWizardProps {
  initial: SetupConfig | null;
  employees: SetupEmployee[];
}

function buildInitialAnswers(initial: SetupConfig | null): SetupAnswers {
  if (initial?.answers) return setupAnswersSchema.parse(initial.answers);
  const seed = readLatestScaleOnboardingSeed();
  if (!seed) return setupAnswersSchema.parse({});
  const preset = getSegmentPreset(seed.segmentId);
  const shifts = preset.suggestedShifts.map((s) => ({
    id: crypto.randomUUID(),
    name: s.name,
    sector: s.sector,
    start: s.start,
    end: s.end,
    pause: s.pause,
  }));
  const coverage = shifts.flatMap((s) =>
    preset.defaultOperatingDays.map((day) => ({ day, shift_id: s.id, minimum: 1, ideal: 1 })),
  );
  return setupAnswersSchema.parse({
    segment: seed.segmentId,
    opening_time: preset.defaultOpening,
    closing_time: preset.defaultClosing,
    operating_days: preset.defaultOperatingDays,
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

function SetupSession({ companyId, unitId, companyName, onClose, onComplete, initial, employees }: SetupSessionProps) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'visual' | 'chat'>('visual');
  const [answers, setAnswers] = useState(() => buildInitialAnswers(initial));
  const [step, setStep] = useState(Math.min(initial?.step || 0, 3));
  const [version, setVersion] = useState(initial?.version || 0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(false);
  const [preference, setPreference] = useState<string | null>(null);
  const [crm, setCrm] = useState(false);

  async function save(a: SetupAnswers = answers, next = step, confirmed = false, preferenceConfirmed = false) {
    setSaving(true);
    setError('');
    try {
      const parsed = setupAnswersSchema.parse(a);
      const res = await apiFetch('/scale/setup', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          unit_id: unitId,
          answers: parsed,
          step: next,
          version,
          confirmed,
          preference_confirmed: preferenceConfirmed,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível salvar.');
      setVersion(body.data.version);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ['scale-setup', companyId, unitId] });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!dirty || saving || preference || crm || error) return;
    const timer = setTimeout(() => {
      void save();
    }, 1000);
    return () => clearTimeout(timer);
  }, [answers, dirty, saving, preference, crm, error]);

  const change = (a: SetupAnswers) => {
    setAnswers(a);
    setDirty(true);
    setError('');
  };

  async function createEmployeesBatch(names: string[]): Promise<string[]> {
    const createdIds: string[] = [];
    const defaultSector = answers.sectors[0] || 'Geral';
    const defaultJob = answers.jobs[0] || 'Colaborador';
    const regimeKey = answers.weekly_minutes <= 2400 ? '5x2_8h' : answers.weekly_minutes <= 2520 ? '5x2_8h24' : '5x2_8h48';
    for (const displayName of names) {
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
        if (createdId) createdIds.push(createdId);
      }
    }
    await qc.invalidateQueries({ queryKey: ['scale-setup-team', companyId, unitId] });
    return createdIds;
  }

  const selected = employees.find((e) => e.id === preference);
  async function leave() {
    if (!dirty || (await save())) onClose();
  }
  async function next() {
    const nextStep = Math.min(step + 1, 3);
    if (await save(answers, nextStep)) {
      if (step === 3) setReview(true);
      else setStep(nextStep);
    }
  }
  const issues = completionIssues(answers);

  return (
    <>
      <header className="flex items-center justify-between gap-4 mb-4">
        <div>
          <span className="module-kicker">{companyName}</span>
          <h3>{review && mode === 'visual' ? 'Revisar configuração' : 'Vamos configurar sua escala 5x2'}</h3>
        </div>
        <Button variant="ghost" size="icon" aria-label="Salvar e sair" disabled={saving} onClick={() => void leave()}>
          <X />
        </Button>
      </header>

      {/* Dual-Mode Selector: Visual Cards vs Guided Agent Chat */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-1.5">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setMode('visual')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'visual' ? 'bg-card text-foreground shadow-xs border border-border' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 text-primary" /> Passo a passo visual (Cards)
          </button>
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              mode === 'chat' ? 'bg-[#00a884] text-white shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" /> Conversar com a Tina (Chat)
          </button>
        </div>
        <span role="status" className="px-2 text-xs text-muted-foreground">
          {saving ? 'Salvando…' : error ? 'Não salvo' : dirty ? 'Aguardando salvar' : 'Respostas salvas'}
        </span>
      </div>

      {error && (
        <p role="alert" className="text-destructive mb-4 text-sm">
          {error}
        </p>
      )}

      {mode === 'chat' ? (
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
      ) : (
        <>
          <div className="flex justify-between text-sm text-muted-foreground mb-2">
            <span>{review ? 'Etapa 5 de 5 — Revisão final' : `Etapa ${step + 1} de 5 — ${STEP_LABELS[step]}`}</span>
          </div>
          <progress className="w-full h-1 accent-primary mb-8" max={5} value={review ? 5 : step + 1} aria-label="Progresso da configuração" />

          {review ? (
            <div className="space-y-4">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <dt className="text-muted-foreground">Empresa e Segmento</dt>
                  <dd>
                    {companyName} · {answers.segment || 'geral'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Período e Jornada</dt>
                  <dd>
                    {answers.planning_mode === 'month'
                      ? `Mês inteiro (${answers.planning_month || 'atual'})`
                      : `Semanal (${answers.planning_week || 'próxima semana'})`}{' '}
                    · {formatMinutesLabel(answers.daily_minutes)}/dia · {answers.weekly_minutes / 60}h/semana
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Funcionamento</dt>
                  <dd>
                    {answers.operating_days.map((d) => WEEK_DAYS[d]).join(', ')}
                    {answers.holidays ? ' e feriados' : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Setores e cargos</dt>
                  <dd>
                    {answers.sectors.join(', ')} · {answers.jobs.join(', ') || 'Cargos pendentes'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Turnos e cobertura</dt>
                  <dd>
                    {answers.shifts.map((s) => `${s.name}: ${s.start}–${s.end}`).join('; ')} ({answers.coverage.length} regras de cobertura)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Equipe do CRM</dt>
                  <dd>{answers.employee_ids.length} colaboradores selecionados</dd>
                </div>
              </dl>
              <p className="text-muted-foreground">Ao confirmar, você já vai direto para o planejamento para gerar sua escala.</p>
              {issues.map((i) => (
                <p key={i} className="text-destructive">
                  {i}
                </p>
              ))}
            </div>
          ) : (
            <>
              <h2 className="text-xl font-semibold mb-6">{questions[step]}</h2>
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

          <footer className="flex flex-wrap items-center gap-3 mt-8 pt-5 border-t border-border">
            <Button
              variant="ghost"
              disabled={saving || (!review && step === 0)}
              onClick={async () => {
                if (review) {
                  setReview(false);
                  return;
                }
                const prev = Math.max(0, step - 1);
                if (await save(answers, prev)) setStep(prev);
              }}
            >
              <ArrowLeft />
              Voltar
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => void leave()}>
              Salvar e sair
            </Button>
            <Button
              disabled={saving || (review && issues.length > 0)}
              onClick={async () => {
                if (review) {
                  if (await save(answers, 3, true)) onComplete();
                } else await next();
              }}
            >
              {review ? <Check /> : null}
              {review ? 'Confirmar e planejar escala' : step === 3 ? 'Revisar configuração' : 'Confirmar e continuar'}
            </Button>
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
              // Auto-select the newly created employee and link available shifts
              const newId = typeof body?.data === 'string' ? body.data : body?.data?.id;
              if (newId) {
                const defaultShiftIds = answers.shifts.map((s) => s.id);
                const nextAnswers = {
                  ...answers,
                  employee_ids: Array.from(new Set([...answers.employee_ids, newId])),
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
