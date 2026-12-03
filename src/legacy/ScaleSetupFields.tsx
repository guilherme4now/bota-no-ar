import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Copy, HelpCircle, Search, Moon, Pencil, Plus, Trash2, Sparkles, Clock, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS, defaultPrimaryShiftId, resolveEmployeeShiftIds, shiftDurationDetails, type SetupAnswers } from '@/lib/scale-setup';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '@/lib/scale-segments';
import { getAvailableMonthOptions } from '@/lib/scale-monthly';
import { DEFAULT_REGIMES } from '@/lib/scale-union-compliance';
import { SCALE_REGIMES } from './ScaleCrmEditor';
import ScaleCoverageMatrix from './ScaleCoverageMatrix';
import ScaleUnitRulesEditor from './ScaleUnitRulesEditor';

export interface SetupEmployee {
  id: string;
  display_name: string;
  job_title: string;
  active: boolean;
  phone: string | null;
  sector?: string;
  regime?: string;
  scale_crm_records?: { stage: string; notes: string; follow_up_at: string | null }[];
}

function extractCrmEmployeeMeta(e: SetupEmployee): { sector?: string; regime?: string } {
  const notes = e.scale_crm_records?.[0]?.notes || '';
  const sectorMatch = notes.match(/\[Setor:\s*([^\]]+)\]/i);
  const regimeMatch = notes.match(/\[Escala:\s*([^\]]+)\]/i);
  const sector = e.sector || sectorMatch?.[1]?.trim();
  const regime = e.regime || regimeMatch?.[1]?.trim();
  return {
    ...(sector ? { sector } : {}),
    ...(regime ? { regime } : {}),
  };
}

export interface ScaleSetupFieldsProps {
  step: number;
  answers: SetupAnswers;
  employees: SetupEmployee[];
  onChange: (a: SetupAnswers) => void;
  onCrm: () => void;
  onPreference: (id: string) => void;
}

/** Interactive "?" help button with plain-language explanation without shrinking any element */
function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center align-middle ml-1.5">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label="Ver explicação"
        title={text}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border bg-muted/60 text-muted-foreground transition hover:border-primary hover:text-primary"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-0 top-6 z-30 w-64 rounded-xl border border-border bg-card p-3 text-xs font-normal leading-relaxed text-foreground shadow-lg"
        >
          <span className="block">{text}</span>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }}
            className="mt-1.5 text-[11px] font-semibold text-primary underline"
          >
            Entendi
          </button>
        </span>
      )}
    </span>
  );
}

function formatHoursMinutes(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
}

function SegmentSelector({ answers: a, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const hasConfiguredSegment = a.sectors.length > 0 || a.shifts.length > 0;
  const currentSegment = hasConfiguredSegment ? a.segment || 'geral' : '';
  const [pendingSegment, setPendingSegment] = useState<string | null>(null);

  function applySegment(segmentId: string) {
    const preset = getSegmentPreset(segmentId);
    const generatedShifts = preset.suggestedShifts.map((s) => ({
      id: crypto.randomUUID(),
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pause: s.pause,
    }));

    const defaultCoverage = generatedShifts.flatMap((s) =>
      preset.defaultOperatingDays.map((day) => ({
        day,
        shift_id: s.id,
        minimum: 1,
        ideal: 1,
      })),
    );

    setPendingSegment(null);
    onChange({
      ...a,
      segment: segmentId,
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
      shifts: generatedShifts,
      coverage: defaultCoverage,
      daily_minutes: Math.round(preset.cctGuidelines.dailyHours * 60),
      weekly_minutes: Math.round(preset.cctGuidelines.weeklyHours * 60),
    });
  }

  function requestApplySegment(segmentId: string) {
    if (hasConfiguredSegment) {
      setPendingSegment(segmentId);
      return;
    }
    applySegment(segmentId);
  }

  return (
    <div className="space-y-6">
      <div>
        <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-2">
          1. Qual é o segmento da sua empresa?
          <HelpTip text="Ao escolher o segmento, o Atentai já preenche automaticamente horários típicos, setores, cargos e turnos recomendados. Você pode editar tudo depois." />
        </h4>
        <p className="text-sm text-muted-foreground mb-4">
          A inteligência artificial analisa o segmento e sugere horários de pico, turnos e convenções coletivas típicas.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.values(BUSINESS_SEGMENTS).map((seg) => {
            const isSelected = currentSegment === seg.id;
            return (
              <Button
                key={seg.id}
                type="button"
                variant={isSelected ? 'default' : 'outline'}
                className={cn('h-auto p-4 flex flex-col items-start text-left whitespace-normal', isSelected && 'ring-2 ring-primary')}
                onClick={() => requestApplySegment(seg.id)}
              >
                <span className="text-2xl mb-1">{seg.icon}</span>
                <strong className="text-sm">{seg.name}</strong>
                <small className={cn('text-xs line-clamp-2 mt-1', isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
                  {seg.description}
                </small>
              </Button>
            );
          })}
        </div>

        {pendingSegment && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2"
          >
            <p className="font-medium text-foreground flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              Aplicar o modelo <strong>{getSegmentPreset(pendingSegment).name}</strong> substituirá os{' '}
              {a.sectors.length} setor(es) e {a.shifts.length} turno(s) configurados atualmente.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => applySegment(pendingSegment)}>
                Substituir com este modelo
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setPendingSegment(null)}>
                Manter minha configuração atual
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="border border-border rounded-lg p-4 bg-muted/30 space-y-4">
        <div className="flex items-center gap-2 text-primary font-medium">
          <Clock className="size-4" />
          <span>
            2. Perguntas-Chave de Operação & Horário de Maior Fluxo
            <HelpTip text="Informe quando sua empresa abre, fecha e qual horário tem mais clientes para a escala reforçar a equipe no pico." />
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-sm">
            Horário de Abertura
            <HelpTip text="Hora em que a empresa abre as portas ou inicia a operação." />
            <input
              type="time"
              className="w-full mt-1"
              value={a.opening_time || '08:00'}
              onChange={(e) => onChange({ ...a, opening_time: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Horário de Fechamento
            <HelpTip text="Hora em que a empresa encerra o atendimento do dia." />
            <input
              type="time"
              className="w-full mt-1"
              value={a.closing_time || '18:00'}
              onChange={(e) => onChange({ ...a, closing_time: e.target.value })}
            />
          </label>
        </div>

        <div className="space-y-2 pt-2 border-t border-border">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={a.lunch_break_enabled}
              onChange={(e) => onChange({ ...a, lunch_break_enabled: e.target.checked })}
            />
            <span className="font-medium">
              A empresa fecha no horário de almoço?
              <HelpTip text="Marque se todos param juntos para almoço. Se a empresa fica aberta sem fechar, deixe desmarcado." />
            </span>
          </label>
          {a.lunch_break_enabled && (
            <div className="grid grid-cols-2 gap-3 pl-6 pt-1">
              <label className="text-xs">
                Início do Almoço
                <input
                  type="time"
                  className="w-full mt-1"
                  value={a.lunch_break_start || '12:00'}
                  onChange={(e) => onChange({ ...a, lunch_break_start: e.target.value })}
                />
              </label>
              <label className="text-xs">
                Fim do Almoço
                <input
                  type="time"
                  className="w-full mt-1"
                  value={a.lunch_break_end || '13:30'}
                  onChange={(e) => onChange({ ...a, lunch_break_end: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
          <label className="block text-sm font-medium text-foreground">
            Horário de maior fluxo / pico (opcional)
            <HelpTip text="Faixa de horário em que o movimento é mais forte (ex.: almoço em restaurante, manhã em padaria)." />
            <small className="block text-muted-foreground font-normal">
              A escala 5x2 priorizará reforço de equipe nesses horários de maior movimento.
            </small>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs">
              Início do Pico
              <input
                type="time"
                className="w-full mt-1"
                value={a.peak_hours_start || '11:30'}
                onChange={(e) => onChange({ ...a, peak_hours_start: e.target.value })}
              />
            </label>
            <label className="text-xs">
              Fim do Pico
              <input
                type="time"
                className="w-full mt-1"
                value={a.peak_hours_end || '14:30'}
                onChange={(e) => onChange({ ...a, peak_hours_end: e.target.value })}
              />
            </label>
            <label className="text-xs">
              Reforço no Pico (Pessoas)
              <input
                type="number"
                min={0}
                max={20}
                className="w-full mt-1"
                value={a.peak_extra_staff === 0 ? '' : String(a.peak_extra_staff ?? 2)}
                placeholder="0"
                onChange={(e) => {
                  const v = e.target.value === '' ? 0 : Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0));
                  onChange({ ...a, peak_extra_staff: v });
                }}
              />
            </label>
          </div>
        </div>

        {a.segment && (
          <div className="pt-2">
            <Button type="button" className="w-full sm:w-auto" onClick={() => requestApplySegment(a.segment)}>
              <Sparkles className="size-4 mr-2" />
              Sincronizar Sugestões de {getSegmentPreset(a.segment).name} com IA
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Names({ label, values, onChange }: { label: string; values: string[]; onChange: (v: string[]) => void }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <Button variant="outline" key={v} type="button" onClick={() => onChange(values.filter((x) => x !== v))} title={`Remover ${v}`}>
            {v}
            <Trash2 />
          </Button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const value = name.trim();
          if (value && !values.some((v) => v.toLocaleLowerCase() === value.toLocaleLowerCase())) {
            onChange([...values, value]);
            setName('');
          }
        }}
      >
        <input aria-label={label} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1" placeholder={label} />
        <Button type="submit" size="icon" aria-label={`Adicionar ${label}`}>
          <Plus />
        </Button>
      </form>
    </div>
  );
}

function ShiftInput({ answers, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    name: '',
    sector: answers.sectors[0] || '',
    start: '08:00',
    end: '17:00',
    pauseStr: '60',
  });

  const effectiveSector = answers.sectors.includes(draft.sector) ? draft.sector : answers.sectors[0] || '';
  const pauseNum = Math.max(0, Math.min(240, parseInt(draft.pauseStr, 10) || 0));
  const draftDetails = shiftDurationDetails(draft.start, draft.end, pauseNum);
  const minutes = draftDetails.clockMinutes;

  function startEdit(s: SetupAnswers['shifts'][number]) {
    setEditingId(s.id);
    setDraft({
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pauseStr: String(s.pause),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft({
      name: '',
      sector: answers.sectors[0] || '',
      start: '08:00',
      end: '17:00',
      pauseStr: '60',
    });
  }

  function saveDraft() {
    if (!draft.name.trim() || !effectiveSector || minutes <= 0) return;
    if (editingId) {
      onChange({
        ...answers,
        shifts: answers.shifts.map((s) =>
          s.id === editingId
            ? { ...s, name: draft.name.trim(), sector: effectiveSector, start: draft.start, end: draft.end, pause: pauseNum }
            : s,
        ),
      });
      cancelEdit();
      return;
    }
    const newId = crypto.randomUUID();
    const newCov = answers.operating_days.map((day) => ({ day, shift_id: newId, minimum: 1, ideal: 1 }));
    onChange({
      ...answers,
      shifts: [
        ...answers.shifts,
        { id: newId, name: draft.name.trim(), sector: effectiveSector, start: draft.start, end: draft.end, pause: pauseNum },
      ],
      coverage: [...answers.coverage, ...newCov],
    });
    setDraft({ ...draft, name: '', sector: effectiveSector });
  }

  return (
    <div className="space-y-4">
      {answers.shifts.map((s) => {
        const details = shiftDurationDetails(s.start, s.end, s.pause);
        const isEditingThis = editingId === s.id;
        return (
          <div
            className={cn(
              'flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5',
              isEditingThis ? 'border-primary bg-primary/5' : 'border-border bg-card',
            )}
            key={s.id}
          >
            <span>
              <strong>{s.name}</strong> · {s.sector}
              {details.isNight && (
                <span className="ml-2 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">
                  <Moon className="h-3 w-3" />
                  Noturno{details.crossesMidnight ? ' · Meia-noite' : ''}
                </span>
              )}
              <small className="block text-muted-foreground">
                {s.start}–{s.end}
                {details.crossesMidnight ? ' (dia seguinte)' : ''} · {s.pause} min de intervalo ·{' '}
                {details.isNight ? (
                  <>
                    {formatHoursMinutes(details.clockMinutes)} no relógio ·{' '}
                    <strong className="font-medium text-foreground">
                      {formatHoursMinutes(details.cltEquivalentMinutes)} equiv. CLT Art. 73 §1º (52m30s)
                    </strong>
                  </>
                ) : (
                  `${formatHoursMinutes(details.clockMinutes)} de trabalho`
                )}
              </small>
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                title={`Editar turno ${s.name}`}
                aria-label={`Editar turno ${s.name}`}
                onClick={() => startEdit(s)}
              >
                <Pencil className="h-4 w-4 text-primary" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                title={`Duplicar turno ${s.name}`}
                aria-label={`Duplicar turno ${s.name}`}
                onClick={() => {
                  const copyId = crypto.randomUUID();
                  const copyCov = answers.operating_days.map((day) => ({ day, shift_id: copyId, minimum: 1, ideal: 1 }));
                  onChange({
                    ...answers,
                    shifts: [...answers.shifts, { ...s, id: copyId, name: `${s.name} (cópia)`.slice(0, 80) }],
                    coverage: [...answers.coverage, ...copyCov],
                  });
                }}
              >
                <Copy className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                title={`Remover turno ${s.name}`}
                aria-label={`Remover turno ${s.name}`}
                onClick={() => {
                  if (editingId === s.id) cancelEdit();
                  const nextEmployeeShifts: SetupAnswers['employee_shifts'] = {};
                  for (const [empId, shiftIds] of Object.entries(answers.employee_shifts)) {
                    const remaining = shiftIds.filter((id) => id !== s.id);
                    if (remaining.length > 0) nextEmployeeShifts[empId] = remaining;
                  }
                  onChange({
                    ...answers,
                    shifts: answers.shifts.filter((x) => x.id !== s.id),
                    coverage: answers.coverage.filter((c) => c.shift_id !== s.id),
                    employee_shifts: nextEmployeeShifts,
                  });
                }}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          </div>
        );
      })}

      {/* Add or Edit Shift Box */}
      <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm text-foreground">
            {editingId ? 'Editando turno selecionado' : 'Adicionar novo turno'}
            <HelpTip text="Você pode criar quantos turnos quiser ou clicar no lápis acima para editar um turno existente (nome, setor, entrada, saída e intervalo em minutos)." />
          </strong>
          {editingId && (
            <Button type="button" variant="ghost" size="sm" onClick={cancelEdit}>
              <X className="h-3.5 w-3.5 mr-1" /> Cancelar edição
            </Button>
          )}
        </div>
        <label className="block text-sm">
          Nome do turno
          <input
            maxLength={80}
            placeholder="Ex.: Abertura, Manhã, Fechamento..."
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          Setor
          <select value={effectiveSector} onChange={(e) => setDraft({ ...draft, sector: e.target.value })}>
            {answers.sectors.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-sm">
            Entrada
            <input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
          </label>
          <label className="text-sm">
            Saída
            <input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
          </label>
          <label className="text-sm">
            Intervalo (min)
            <HelpTip text="Tempo de almoço ou pausa em minutos (ex.: 60 min = 1 hora, 96 min = 1h36min)." />
            <input
              type="text"
              inputMode="numeric"
              placeholder="60"
              value={draft.pauseStr}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                setDraft({ ...draft, pauseStr: digits.slice(0, 3) });
              }}
            />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">
          {draftDetails.clockMinutes > 0 ? (
            draftDetails.isNight ? (
              <>
                {formatHoursMinutes(draftDetails.clockMinutes)} no relógio
                {draftDetails.crossesMidnight ? ' · atravessa meia-noite' : ''} ·{' '}
                <strong className="font-medium text-foreground">
                  {formatHoursMinutes(draftDetails.cltEquivalentMinutes)} equiv. CLT Art. 73 §1º (hora noturna reduzida 52m30s)
                </strong>
              </>
            ) : (
              `${formatHoursMinutes(draftDetails.clockMinutes)} de trabalho`
            )
          ) : (
            'Confira os horários e o intervalo.'
          )}
        </p>
        {draftDetails.clockMinutes > 360 && pauseNum < 60 && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Atenção (CLT Art. 71): jornadas acima de 6h líquidas exigem no mínimo 60 min de intervalo.
          </p>
        )}
        {draftDetails.clockMinutes > 240 && draftDetails.clockMinutes <= 360 && pauseNum < 15 && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Atenção (CLT Art. 71): jornadas de 4h a 6h exigem no mínimo 15 min de intervalo.
          </p>
        )}
        <Button type="button" variant={editingId ? 'default' : 'outline'} disabled={!draft.name.trim() || !effectiveSector || minutes <= 0} onClick={saveDraft}>
          {editingId ? <Check className="h-4 w-4 mr-1" /> : <Plus className="h-4 w-4 mr-1" />}
          {editingId ? 'Salvar alterações do turno' : 'Adicionar turno'}
        </Button>
      </div>
    </div>
  );
}

type EmployeeRegime = SetupAnswers['employees_config'][string]['regime'];
/** Default regime for a newly selected employee, derived from the unit's rest mode and weekly load. */
export function defaultRegimeFor(a: Pick<SetupAnswers, 'rest_mode' | 'weekly_minutes'>): EmployeeRegime {
  if (a.rest_mode === 'alternating_6x1_4x3') return 'alternating_6x1_4x3';
  const byWeekly: Record<number, EmployeeRegime> = { 2640: '5x2_8h48', 2520: '5x2_8h24', 2400: '5x2_8h', 2160: '5x2_36h', 1800: 'part_time_30h', 1560: 'part_time_26h' };
  return byWeekly[a.weekly_minutes] ?? '5x2_8h48';
}
/** Keeps coverage rows aligned with the operating days: adds rows for new days, drops rows for removed days. */
export function syncCoverageWithDays(a: SetupAnswers, days: number[]): SetupAnswers['coverage'] {
  const kept = a.coverage.filter((r) => days.includes(r.day));
  const added = days.flatMap((day) =>
    a.shifts
      .filter((shift) => !kept.some((r) => r.day === day && r.shift_id === shift.id))
      .map((shift) => {
        const sample = a.coverage.find((r) => r.shift_id === shift.id);
        return { day, shift_id: shift.id, minimum: sample?.minimum ?? 1, ideal: sample?.ideal ?? 1 };
      }),
  );
  return [...kept, ...added];
}

export default function ScaleSetupFields({ step, answers: a, employees, onChange, onCrm, onPreference }: ScaleSetupFieldsProps) {
  const [search, setSearch] = useState('');
  const [expandedEmpIds, setExpandedEmpIds] = useState<Record<string, boolean>>({});
  const [coverageByDay, setCoverageByDay] = useState(() =>
    a.shifts.some((s) => {
      const rows = a.coverage.filter((c) => c.shift_id === s.id);
      return rows.some((r) => r.minimum !== rows[0]?.minimum || r.ideal !== rows[0]?.ideal);
    }),
  );
  const set = <K extends keyof SetupAnswers>(key: K, value: SetupAnswers[K]) => onChange({ ...a, [key]: value });
  const monthOptions = getAvailableMonthOptions(6);

  if (step === 0) return <SegmentSelector answers={a} onChange={onChange} />;

  if (step === 1) {
    const dailyH = Math.floor(a.daily_minutes / 60);
    const dailyM = a.daily_minutes % 60;
    const weeklyH = Math.floor(a.weekly_minutes / 60);
    const weeklyM = a.weekly_minutes % 60;

    function updateDailyHM(nextH: number, nextM: number) {
      const clampedH = Math.max(1, Math.min(12, nextH));
      const clampedM = Math.max(0, Math.min(59, nextM));
      const total = Math.max(60, Math.min(720, clampedH * 60 + clampedM));
      set('daily_minutes', total);
    }

    function updateWeeklyHM(nextH: number, nextM: number) {
      const clampedH = Math.max(1, Math.min(60, nextH));
      const clampedM = Math.max(0, Math.min(59, nextM));
      const total = Math.max(60, Math.min(3600, clampedH * 60 + clampedM));
      set('weekly_minutes', total);
    }

    const restOptions: Array<{ value: SetupAnswers['rest_mode']; label: string; sub: string }> = [
      { value: 'fixed', label: 'Duas folgas fixas', sub: 'Sempre nos mesmos dias da semana' },
      { value: 'variable', label: 'Folgas variáveis', sub: 'Alternam a cada semana conforme movimento' },
      { value: 'mixed', label: 'Uma fixa e uma variável', sub: '1 dia fixo + 1 dia rotativo' },
      { value: 'alternating_6x1_4x3', label: 'Alternado 6x1 / 4x3', sub: '1 semana trabalha 6x1, na outra 4x3 (média 5x2)' },
      { value: 'suggest', label: 'Sugerir a melhor combinação', sub: 'A IA escolhe o melhor equilíbrio para sua equipe' },
    ];

    return (
      <div className="space-y-6">
        <div className="border border-border rounded-lg p-4 bg-muted/20 space-y-3">
          <h4 className="text-sm font-semibold">
            1. Qual período você quer planejar primeiro?
            <HelpTip text="Recomendamos 'Mês inteiro' porque a IA encadeia todas as semanas e garante o revezamento correto de domingos e folgas." />
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              type="button"
              variant={a.planning_mode === 'month' ? 'default' : 'outline'}
              className="h-auto py-3 text-left justify-start"
              onClick={() => onChange({ ...a, planning_mode: 'month', planning_month: a.planning_month || monthOptions[0]?.value || '' })}
            >
              <div>
                <strong className="block">Mês inteiro (Recomendado)</strong>
                <small className="opacity-80 font-normal">Gera todas as semanas do mês encadeadas</small>
              </div>
            </Button>
            <Button
              type="button"
              variant={a.planning_mode === 'week' ? 'default' : 'outline'}
              className="h-auto py-3 text-left justify-start"
              onClick={() => set('planning_mode', 'week')}
            >
              <div>
                <strong className="block">Semana específica</strong>
                <small className="opacity-80 font-normal">Planejamento pontual de 7 dias</small>
              </div>
            </Button>
          </div>
          {a.planning_mode === 'month' ? (
            <label className="block text-sm pt-1">
              Mês inicial
              <select
                className="admin-select w-full mt-1"
                value={a.planning_month || monthOptions[0]?.value || ''}
                onChange={(e) => set('planning_month', e.target.value)}
              >
                {monthOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block text-sm pt-1">
              Segunda-feira da semana
              <input type="date" className="w-full mt-1" value={a.planning_week || ''} onChange={(e) => set('planning_week', e.target.value)} />
            </label>
          )}
        </div>

        <div className="space-y-2">
          <h4 className="text-sm font-semibold">
            2. Dias de funcionamento
            <HelpTip text="Marque todos os dias em que a empresa abre. Nos dias desmarcados, ninguém será escalado." />
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {WEEK_DAYS.map((day, i) => (
              <label key={day} className="flex items-center gap-2 border border-border rounded-md p-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={a.operating_days.includes(i)}
                  onChange={(e) =>
                  {
                    const days = (e.target.checked ? [...a.operating_days, i] : a.operating_days.filter((d) => d !== i)).sort((x, y) => x - y);
                    onChange({ ...a, operating_days: days, coverage: syncCoverageWithDays(a, days) });
                  }
                  }
                />
                {day.slice(0, 3)}
              </label>
            ))}
            <label className="flex items-center gap-2 border border-border rounded-md p-2.5 text-sm">
              <input type="checkbox" checked={a.holidays} onChange={(e) => set('holidays', e.target.checked)} />
              Feriados
            </label>
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-semibold">
            3. Modelo 5x2 e Folgas
            <HelpTip text="Escolha como as 2 folgas semanais são distribuídas. Você também pode usar 'Alternado 6x1 / 4x3' (1 semana trabalha 6 dias e folga 1; na próxima trabalha 4 e folga 3)." />
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {restOptions.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                variant={a.rest_mode === opt.value ? 'default' : 'outline'}
                className="h-auto min-h-12 py-2.5 whitespace-normal text-left justify-start"
                onClick={() => set('rest_mode', opt.value)}
              >
                <div>
                  <strong className="block text-sm">{opt.label}</strong>
                  <small className="block text-[11px] opacity-80 font-normal">{opt.sub}</small>
                </div>
              </Button>
            ))}
          </div>

          {a.operating_days.includes(6) && (
            <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                Rodízio de Domingos (Lei 10.101/00 · CLT Art. 67 / Art. 386)
                <HelpTip text="Define a frequência mínima de folga aos domingos para cada colaborador. O gerador usa essa regra para revezar os domingos ao longo do mês e a auditoria CLT sinaliza excessos." />
                <select
                  aria-label="Rodízio de domingos"
                  className="admin-select w-full mt-1.5 text-xs"
                  value={String(a.union_cct?.sunday_rotation_max_weeks ?? 3)}
                  onChange={(ev) => {
                    const maxWeeks = Number(ev.target.value);
                    onChange({
                      ...a,
                      union_cct: {
                        ...a.union_cct,
                        sunday_rotation_max_weeks: Number.isFinite(maxWeeks) ? maxWeeks : 3,
                      },
                    });
                  }}
                >
                  <option value="2">1 domingo de folga a cada 2 semanas (1×1 · máx. 1 seguido)</option>
                  <option value="3">1 domingo de folga a cada 3 semanas (Comércio · Lei 10.101/00 · máx. 2 seguidos)</option>
                  <option value="4">1 domingo de folga a cada 4 semanas (máx. 3 seguidos)</option>
                  <option value="0">Sem rodízio automático (somente folgas semanais)</option>
                </select>
              </label>
              {(a.union_cct?.sunday_rotation_max_weeks ?? 3) !== 2 && (
                <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  <strong>CLT Art. 386 (STF Tema 1222):</strong> colaboradoras mulheres têm direito a folga aos domingos no mínimo a cada 2 semanas (1×1). Se houver mulheres na escala de domingo, selecione “1 a cada 2 semanas” ou revise individualmente.
                </p>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/20 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={a.union_cct?.apply_night_extension_sumula_60 === true}
              onChange={(ev) =>
                onChange({
                  ...a,
                  union_cct: {
                    ...a.union_cct,
                    apply_night_extension_sumula_60: ev.target.checked,
                  },
                })
              }
            />
            <span>
              <strong className="font-medium text-foreground">
                Aplicar Súmula 60, II do TST (prorrogação noturna após 05h)
              </strong>
              <small className="block text-muted-foreground mt-0.5">
                Quando marcado, turnos noturnos integrais que continuam após as 05h também recebem hora reduzida (52m30s) no cálculo de horas previstas/extras.
              </small>
            </span>
          </label>

          <div className="pt-2 space-y-2">
            <span className="text-xs font-semibold text-muted-foreground block">
              Atalhos rápidos de jornada:
              <HelpTip text="Clique em um atalho pronto ou ajuste horas e minutos manualmente abaixo (ex.: 8h 24min = 42h/sem, 8h 48min = 44h/sem)." />
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '44h/sem · 8h 48min/dia (CLT)', weekly: 2640, daily: 528 },
                { label: '42h/sem · 8h 24min/dia (Transição)', weekly: 2520, daily: 504 },
                { label: '40h/sem · 8h 00min/dia (5x2 padrão)', weekly: 2400, daily: 480 },
              ].map((preset) => (
                <Button
                  key={preset.weekly}
                  type="button"
                  size="sm"
                  variant={a.weekly_minutes === preset.weekly && a.daily_minutes === preset.daily ? 'default' : 'outline'}
                  onClick={() => onChange({ ...a, weekly_minutes: preset.weekly, daily_minutes: preset.daily })}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          {/* Editable Hours & Minutes (no confusing decimals like 8,4!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="rounded-lg border border-border bg-card p-3 space-y-1.5">
              <span className="text-sm font-medium block">
                Jornada por dia ({formatHoursMinutes(a.daily_minutes)})
                <HelpTip text="Tempo de trabalho líquido por dia no formato horas e minutos (ex.: 8 horas e 24 minutos, sem usar decimal)." />
              </span>
              <div className="flex items-center gap-2">
                <label className="flex-1 text-xs text-muted-foreground">
                  Horas
                  <input
                    type="text"
                    inputMode="numeric"
                    className="w-full mt-1"
                    value={String(dailyH)}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '');
                      if (!d) return;
                      updateDailyHM(parseInt(d, 10), dailyM);
                    }}
                  />
                </label>
                <span className="pt-4 font-bold text-muted-foreground">h</span>
                <label className="flex-1 text-xs text-muted-foreground">
                  Minutos
                  <input
                    type="text"
                    inputMode="numeric"
                    className="w-full mt-1"
                    value={String(dailyM).padStart(2, '0')}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '').slice(-2);
                      updateDailyHM(dailyH, d ? parseInt(d, 10) : 0);
                    }}
                  />
                </label>
                <span className="pt-4 font-bold text-muted-foreground">min</span>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 space-y-1.5">
              <span className="text-sm font-medium block">
                Jornada por semana ({formatHoursMinutes(a.weekly_minutes)})
                <HelpTip text="Carga horária semanal contratual (ex.: 44h, 42h ou 40h por semana)." />
              </span>
              <div className="flex items-center gap-2">
                <label className="flex-1 text-xs text-muted-foreground">
                  Horas
                  <input
                    type="text"
                    inputMode="numeric"
                    className="w-full mt-1"
                    value={String(weeklyH)}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '');
                      if (!d) return;
                      updateWeeklyHM(parseInt(d, 10), weeklyM);
                    }}
                  />
                </label>
                <span className="pt-4 font-bold text-muted-foreground">h</span>
                <label className="flex-1 text-xs text-muted-foreground">
                  Minutos
                  <input
                    type="text"
                    inputMode="numeric"
                    className="w-full mt-1"
                    value={String(weeklyM).padStart(2, '0')}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, '').slice(-2);
                      updateWeeklyHM(weeklyH, d ? parseInt(d, 10) : 0);
                    }}
                  />
                </label>
                <span className="pt-4 font-bold text-muted-foreground">min</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 2) {
    const fillDefaultCoverage = () => {
      const nextCoverage = a.shifts.flatMap((s) =>
        a.operating_days.map((day) => {
          const existing = a.coverage.find((c) => c.day === day && c.shift_id === s.id);
          return existing || { day, shift_id: s.id, minimum: 1, ideal: 1 };
        }),
      );
      set('coverage', nextCoverage);
    };

    return (
      <div className="space-y-6">
        <div>
          <h4 className="text-sm font-semibold mb-2">
            1. Setores participantes
            <HelpTip text="Áreas da empresa que precisam de escala (ex.: Vendas, Caixa, Cozinha). Clique em um setor para remover ou digite para adicionar." />
          </h4>
          <Names label="Nome do setor (ex: Cozinha, Balcão, Caixa)" values={a.sectors} onChange={(v) => set('sectors', v)} />
        </div>
        <div className="border-t border-border pt-4">
          <h4 className="text-sm font-semibold mb-2">
            2. Cargos da equipe
            <HelpTip text="Funções dos colaboradores (ex.: Vendedor, Operador de Caixa, Padeiro)." />
          </h4>
          <Names label="Nome do cargo" values={a.jobs} onChange={(v) => set('jobs', v)} />
        </div>
        <div className="border-t border-border pt-4">
          <h4 className="text-sm font-semibold mb-2">
            3. Turnos da operação
            <HelpTip text="Horários de trabalho da empresa. Você pode editar qualquer turno clicando no ícone de lápis, duplicar ou adicionar novos turnos." />
          </h4>
          <ShiftInput answers={a} onChange={onChange} />
        </div>
        {a.shifts.length > 0 && a.operating_days.length > 0 && (
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">
                  4. Quantas pessoas por turno (Cobertura mínima)
                  <HelpTip text="Mínimo/dia é a quantidade obrigatória para a operação funcionar; Ideal/dia é quantas pessoas você gostaria de ter quando a equipe estiver completa." />
                </h4>
                <p className="text-xs text-muted-foreground">Defina quantas pessoas precisam estar em cada turno nos dias de funcionamento.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={coverageByDay ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setCoverageByDay((v) => !v)}
                >
                  {coverageByDay ? 'Modo simples (todos os dias iguais)' : 'Personalizar por dia (Seg–Dom)'}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={fillDefaultCoverage}>
                  Preencher padrão (1 por turno)
                </Button>
              </div>
            </div>
            {coverageByDay ? (
              <ScaleCoverageMatrix
                shifts={a.shifts}
                operatingDays={a.operating_days}
                coverage={a.coverage}
                onChange={(next) => set('coverage', next)}
              />
            ) : (
            <div className="space-y-2">
              {a.shifts.map((s) => {
                const firstRow = a.coverage.find((c) => c.shift_id === s.id);
                const minVal = firstRow?.minimum ?? 1;
                const idealVal = firstRow?.ideal ?? 1;
                const updateShiftCov = (min: number, ideal: number) => {
                  const safeMin = Math.max(0, Math.min(50, min));
                  const safeIdeal = Math.max(safeMin, Math.min(50, ideal));
                  const others = a.coverage.filter((c) => c.shift_id !== s.id);
                  const rows = a.operating_days.map((day) => ({ day, shift_id: s.id, minimum: safeMin, ideal: safeIdeal }));
                  set('coverage', [...others, ...rows]);
                };
                return (
                  <div key={s.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center border border-border rounded-md p-2.5 text-sm">
                    <div>
                      <strong>{s.name}</strong>
                      <small className="block text-muted-foreground">
                        {s.sector} · {s.start}–{s.end}
                      </small>
                    </div>
                    <label className="text-xs">
                      Mínimo/dia
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        className="w-full mt-1"
                        value={minVal === 0 ? '' : String(minVal)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '');
                          updateShiftCov(digits ? parseInt(digits, 10) : 0, idealVal);
                        }}
                      />
                    </label>
                    <label className="text-xs">
                      Ideal/dia
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        className="w-full mt-1"
                        value={idealVal === 0 ? '' : String(idealVal)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '');
                          const nextIdeal = digits ? parseInt(digits, 10) : 0;
                          const nextMin = Math.min(minVal, nextIdeal);
                          const others = a.coverage.filter((c) => c.shift_id !== s.id);
                          const rows = a.operating_days.map((day) => ({ day, shift_id: s.id, minimum: nextMin, ideal: Math.max(nextMin, nextIdeal) }));
                          set('coverage', [...others, ...rows]);
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (step === 3) {
    const linkShiftsFor = (ids: string[], configs = a.employees_config) => {
      const nextShifts = { ...a.employee_shifts };
      const validIds = new Set(a.shifts.map((s) => s.id));
      for (const id of ids) {
        const currentValid = (nextShifts[id] || []).filter((shiftId) => validIds.has(shiftId));
        if (currentValid.length > 0) {
          nextShifts[id] = currentValid;
          continue;
        }
        const primary = defaultPrimaryShiftId({ shifts: a.shifts, sectors: a.sectors, employees_config: configs }, id);
        if (primary) nextShifts[id] = [primary];
      }
      return nextShifts;
    };

    const formatShiftOption = (s: SetupAnswers['shifts'][number]) => {
      const details = shiftDurationDetails(s.start, s.end, s.pause);
      return `${s.name} (${s.start}–${s.end} · ${s.sector}${details.isNight ? ' · Noturno' : ''})`;
    };

    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">
          Selecione os colaboradores, defina setor, regime, turno principal e clique em "Preferência de folga" apenas se alguém tiver preferência (é totalmente opcional):
          <HelpTip text="Você NÃO precisa preencher preferência de folga para ninguém. Só clique no botão se algum colaborador pedir um dia específico." />
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              aria-label="Buscar colaborador na configuração"
              placeholder="Buscar por nome, setor ou cargo"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9"
            />
          </div>
          <Button type="button" variant="outline" className="shrink-0" onClick={onCrm}>
            <Plus />
            Novo colaborador
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: 'Todos', ids: () => employees.map((e) => e.id) },
            { label: 'Somente ativos', ids: () => employees.filter((e) => e.active).map((e) => e.id) },
            { label: 'Limpar seleção', ids: () => [] as string[] },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
              onClick={() => {
                const ids = chip.ids();
                onChange({ ...a, employee_ids: ids, employee_shifts: linkShiftsFor(ids) });
              }}
            >
              {chip.label}
            </button>
          ))}
          {a.employee_ids.length >= 3 && (
            <button
              type="button"
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
              onClick={() => {
                const allExpanded = a.employee_ids.every((id) => expandedEmpIds[id] === true);
                const next: Record<string, boolean> = {};
                for (const id of a.employee_ids) next[id] = !allExpanded;
                setExpandedEmpIds(next);
              }}
            >
              {a.employee_ids.every((id) => expandedEmpIds[id] === true) ? 'Recolher todos' : 'Expandir todos'}
            </button>
          )}
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {a.employee_ids.length} de {employees.length} selecionado(s)
          </span>
        </div>
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {employees
            .filter((e) => {
              const crmMeta = extractCrmEmployeeMeta(e);
              return `${e.display_name} ${e.job_title} ${crmMeta.sector || ''}`.toLowerCase().includes(search.toLowerCase());
            })
            .map((e) => {
              const isSelected = a.employee_ids.includes(e.id);
              const crmMeta = extractCrmEmployeeMeta(e);
              const unitDefaultRegimeKey = defaultRegimeFor(a);
              const crmRegimeKey =
                crmMeta.regime && Object.prototype.hasOwnProperty.call(DEFAULT_REGIMES, crmMeta.regime)
                  ? (crmMeta.regime as EmployeeRegime)
                  : unitDefaultRegimeKey;
              const fallbackRegime = DEFAULT_REGIMES[crmRegimeKey] ?? DEFAULT_REGIMES[unitDefaultRegimeKey];
              if (!fallbackRegime) return null;
              const fallbackSector =
                crmMeta.sector && a.sectors.includes(crmMeta.sector)
                  ? crmMeta.sector
                  : a.sectors[0] || 'Geral';
              const empConfig = a.employees_config[e.id] || {
                sector: fallbackSector,
                regime: crmRegimeKey,
                daily_hours: fallbackRegime.dailyHours,
                weekly_hours: fallbackRegime.weeklyHours,
              };
              const requiredFixedRest = a.rest_mode === 'fixed' ? 2 : a.rest_mode === 'mixed' ? 1 : 0;
              const empFixedRest = a.fixed_rest_days[e.id] || [];
              const fixedRestPending = requiredFixedRest > 0 && empFixedRest.length !== requiredFixedRest;
              const pref = a.preferences[e.id];
              const prefDays = pref?.days?.length
                ? pref.days.map((d) => WEEK_DAYS[d]?.slice(0, 3)).join(pref.mode === 'pair' ? ' + ' : ' / ')
                : '';

              const assignedShifts = resolveEmployeeShiftIds(a, e.id);
              const primaryShiftId = assignedShifts[0] || '';
              const primaryShift = a.shifts.find((s) => s.id === primaryShiftId);
              const extraShifts = assignedShifts.slice(1);
              const worksMultipleShifts = assignedShifts.length > 1;
              const remainingShifts = a.shifts.filter((s) => !assignedShifts.includes(s.id));

              const defaultExpanded = a.employee_ids.length <= 2 || fixedRestPending;
              const isExpanded = isSelected && (expandedEmpIds[e.id] ?? defaultExpanded);

              const updateEmployeeShifts = (nextList: string[]) => {
                const deduped = Array.from(new Set(nextList.filter((id) => a.shifts.some((s) => s.id === id))));
                onChange({
                  ...a,
                  employee_shifts: {
                    ...a.employee_shifts,
                    [e.id]: deduped,
                  },
                });
              };

              const pickNextShiftId = (currentIds: string[]) => {
                const candidates = a.shifts.filter((s) => !currentIds.includes(s.id));
                const sameSector = candidates.find((s) => s.sector === empConfig.sector);
                return sameSector?.id ?? candidates[0]?.id ?? null;
              };

              return (
                <div key={e.id} className="px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex gap-3 items-start sm:items-center cursor-pointer min-w-0 flex-1">
                      <input
                        type="checkbox"
                        className="mt-0.5 sm:mt-0"
                        checked={isSelected}
                        onChange={(v) => {
                          const checked = v.target.checked;
                          const nextIds = checked ? [...a.employee_ids, e.id] : a.employee_ids.filter((id) => id !== e.id);
                          const nextShifts = checked ? linkShiftsFor([e.id]) : a.employee_shifts;
                          onChange({ ...a, employee_ids: nextIds, employee_shifts: nextShifts });
                        }}
                      />
                      <span className="min-w-0">
                        <span className="font-medium text-sm text-foreground">
                          {e.display_name}{' '}
                          <small className="text-muted-foreground font-normal">({e.job_title || 'Sem cargo'})</small>
                        </span>
                        {isSelected && !isExpanded && (
                          <small className="block text-[11px] text-muted-foreground truncate mt-0.5">
                            {empConfig.sector}
                            {primaryShift ? ` · ${primaryShift.name} (${primaryShift.start}–${primaryShift.end})` : ''}
                            {extraShifts.length > 0 ? ` +${extraShifts.length}` : ''}
                            {` · ${empConfig.weekly_hours}h/sem`}
                          </small>
                        )}
                      </span>
                    </label>
                    {isSelected && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant={prefDays ? 'default' : 'outline'}
                          size="sm"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => onPreference(e.id)}
                        >
                          {prefDays ? `Folga: ${prefDays}` : 'Preferência de folga'}
                        </Button>
                        {a.employee_ids.length >= 3 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-muted-foreground"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedEmpIds((prev) => ({ ...prev, [e.id]: !isExpanded }))}
                          >
                            {isExpanded ? (
                              <>
                                Recolher <ChevronUp className="ml-1 h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                Configurar <ChevronDown className="ml-1 h-3.5 w-3.5" />
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  {isExpanded && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-border/60 sm:pl-6">
                      <label className="text-xs">
                        Setor do Colaborador:
                        <select
                          className="admin-select w-full mt-1 text-xs"
                          value={a.sectors.length && !a.sectors.includes(empConfig.sector) ? a.sectors[0] : empConfig.sector}
                          onChange={(ev) => {
                            const sector = ev.target.value;
                            const nextConfigs = { ...a.employees_config, [e.id]: { ...empConfig, sector } };
                            const firstSectorShift = a.shifts.find((s) => s.sector === sector);
                            const currentPrimaryShift = a.shifts.find((s) => s.id === primaryShiftId);
                            let nextShifts = a.employee_shifts;
                            if (firstSectorShift && currentPrimaryShift?.sector !== sector) {
                              const deduped = Array.from(new Set([firstSectorShift.id, ...extraShifts.filter((id) => id !== firstSectorShift.id)]));
                              nextShifts = { ...a.employee_shifts, [e.id]: deduped };
                            }
                            onChange({ ...a, employees_config: nextConfigs, employee_shifts: nextShifts });
                          }}
                        >
                          {a.sectors.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                          {!a.sectors.length && <option value="Geral">Geral</option>}
                        </select>
                      </label>
                      <label className="text-xs">
                        Regime de Escala:
                        <select
                          className="admin-select w-full mt-1 text-xs"
                          value={empConfig.regime}
                          onChange={(ev) => {
                            const regime = ev.target.value as SetupAnswers['employees_config'][string]['regime'];
                            const preset = DEFAULT_REGIMES[regime];
                            if (!preset) return;
                            set('employees_config', {
                              ...a.employees_config,
                              [e.id]: {
                                ...empConfig,
                                regime,
                                daily_hours: preset.dailyHours,
                                weekly_hours: preset.weeklyHours,
                              },
                            });
                          }}
                        >
                          {Object.entries(SCALE_REGIMES).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs sm:col-span-2">
                        Turno principal:
                        <select
                          aria-label={`Turno principal de ${e.display_name}`}
                          className="admin-select w-full mt-1 text-xs"
                          value={primaryShiftId}
                          disabled={a.shifts.length === 0}
                          onChange={(ev) => {
                            const nextPrimary = ev.target.value;
                            if (!nextPrimary) return;
                            const existingIdx = assignedShifts.indexOf(nextPrimary);
                            if (existingIdx > 0 && primaryShiftId) {
                              const nextList = [...assignedShifts];
                              nextList[0] = nextPrimary;
                              nextList[existingIdx] = primaryShiftId;
                              updateEmployeeShifts(nextList);
                            } else {
                              updateEmployeeShifts([nextPrimary, ...extraShifts.filter((id) => id !== nextPrimary)]);
                            }
                          }}
                        >
                          {a.shifts.length === 0 ? (
                            <option value="">Cadastre turnos na Etapa 3</option>
                          ) : (
                            a.shifts.map((s) => (
                              <option key={s.id} value={s.id}>
                                {formatShiftOption(s)}
                              </option>
                            ))
                          )}
                        </select>
                      </label>

                      <div className="sm:col-span-2 rounded-md border border-border/70 bg-muted/20 p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-foreground">
                            Trabalha em mais de um turno?
                          </span>
                          <div className="inline-flex gap-1" role="group" aria-label={`Trabalha em mais de um turno — ${e.display_name}`}>
                            <Button
                              type="button"
                              size="sm"
                              variant={!worksMultipleShifts ? 'default' : 'outline'}
                              aria-pressed={!worksMultipleShifts}
                              className="h-7 px-2.5 text-xs"
                              onClick={() => {
                                if (primaryShiftId) updateEmployeeShifts([primaryShiftId]);
                              }}
                            >
                              Não
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={worksMultipleShifts ? 'default' : 'outline'}
                              aria-pressed={worksMultipleShifts}
                              disabled={a.shifts.length < 2}
                              className="h-7 px-2.5 text-xs"
                              onClick={() => {
                                if (worksMultipleShifts) return;
                                const base = primaryShiftId ? [primaryShiftId] : [];
                                const nextId = pickNextShiftId(base);
                                if (nextId) updateEmployeeShifts([...base, nextId]);
                              }}
                            >
                              Sim
                            </Button>
                          </div>
                        </div>

                        {a.shifts.length < 2 && (
                          <p className="text-[11px] text-muted-foreground">
                            Cadastre pelo menos 2 turnos na Etapa 3 para vincular turnos extras.
                          </p>
                        )}

                        {worksMultipleShifts && (
                          <div className="space-y-2 pt-1">
                            {extraShifts.map((shiftId, extraIdx) => {
                              const slotNumber = extraIdx + 2;
                              const usedByOtherSlots = new Set(assignedShifts.filter((_, idx) => idx !== extraIdx + 1));
                              const slotOptions = a.shifts.filter((s) => s.id === shiftId || !usedByOtherSlots.has(s.id));
                              return (
                                <div key={`${e.id}-extra-${slotNumber}`} className="flex items-end gap-2">
                                  <label className="text-xs flex-1">
                                    {slotNumber}º turno:
                                    <select
                                      aria-label={`${slotNumber}º turno de ${e.display_name}`}
                                      className="admin-select w-full mt-1 text-xs"
                                      value={shiftId}
                                      onChange={(ev) => {
                                        const chosen = ev.target.value;
                                        if (!chosen) return;
                                        const nextList = [...assignedShifts];
                                        nextList[extraIdx + 1] = chosen;
                                        updateEmployeeShifts(nextList);
                                      }}
                                    >
                                      {slotOptions.map((s) => (
                                        <option key={s.id} value={s.id}>
                                          {formatShiftOption(s)}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 shrink-0"
                                    title={`Remover ${slotNumber}º turno`}
                                    aria-label={`Remover ${slotNumber}º turno de ${e.display_name}`}
                                    onClick={() => {
                                      const nextList = assignedShifts.filter((_, idx) => idx !== extraIdx + 1);
                                      updateEmployeeShifts(nextList);
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                  </Button>
                                </div>
                              );
                            })}
                            {remainingShifts.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => {
                                  const nextId = pickNextShiftId(assignedShifts);
                                  if (nextId) updateEmployeeShifts([...assignedShifts, nextId]);
                                }}
                              >
                                + Adicionar outro turno
                              </Button>
                            )}
                          </div>
                        )}
                      </div>

                      {a.operating_days.includes(6) && (
                        <label className="sm:col-span-2 flex items-center gap-2 rounded-md border border-border/70 bg-muted/15 px-2.5 py-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`Folga domingo 1×1 (CLT Art. 386) para ${e.display_name}`}
                            checked={empConfig.sunday_rotation_1x1 === true}
                            onChange={(ev) =>
                              set('employees_config', {
                                ...a.employees_config,
                                [e.id]: {
                                  ...empConfig,
                                  sunday_rotation_1x1: ev.target.checked,
                                },
                              })
                            }
                          />
                          <span className="text-foreground">
                            Folga domingo <strong>1×1</strong>{' '}
                            <span className="text-muted-foreground">(CLT Art. 386 · escala feminina)</span>
                          </span>
                        </label>
                      )}

                      {requiredFixedRest > 0 && (
                        <div
                          className={cn(
                            'sm:col-span-2 rounded-md border p-2.5 space-y-2',
                            empFixedRest.length === requiredFixedRest
                              ? 'border-border/70 bg-muted/20'
                              : 'border-amber-500/50 bg-amber-500/10',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">
                              {requiredFixedRest === 2
                                ? 'Folgas fixas aprovadas (escolha 2 dias):'
                                : 'Folga fixa aprovada (escolha 1 dia):'}
                            </span>
                            <span
                              className={cn(
                                'text-[11px] font-semibold',
                                empFixedRest.length === requiredFixedRest ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300',
                              )}
                            >
                              {empFixedRest.length}/{requiredFixedRest} {empFixedRest.length === requiredFixedRest ? 'definida(s)' : 'pendente'}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Folgas fixas de ${e.display_name}`}>
                            {WEEK_DAYS.map((dayName, dayIdx) => {
                              const picked = empFixedRest.includes(dayIdx);
                              const atLimit = !picked && empFixedRest.length >= requiredFixedRest;
                              return (
                                <button
                                  key={dayName}
                                  type="button"
                                  disabled={atLimit}
                                  aria-pressed={picked}
                                  onClick={() => {
                                    const nextDays = picked
                                      ? empFixedRest.filter((d) => d !== dayIdx)
                                      : [...empFixedRest, dayIdx].sort((x, y) => x - y);
                                    onChange({
                                      ...a,
                                      fixed_rest_days: {
                                        ...a.fixed_rest_days,
                                        [e.id]: nextDays,
                                      },
                                    });
                                  }}
                                  className={cn(
                                    'rounded-md border px-2 py-1 text-xs font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                                    picked
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-card text-foreground hover:border-primary/60',
                                  )}
                                >
                                  {dayName.slice(0, 3)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
        {!employees.length && <p className="text-muted-foreground">Você pode cadastrar colaboradores no CRM antes ou durante o uso.</p>}
        <ScaleUnitRulesEditor answers={a} employees={employees} onChange={onChange} />
      </div>
    );
  }
  return null;
}
