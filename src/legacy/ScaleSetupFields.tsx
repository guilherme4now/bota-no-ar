import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Copy, HelpCircle, Search, Moon, Pencil, Plus, Trash2, Sparkles, Clock, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  WEEK_DAYS,
  defaultPrimaryShiftId,
  hasConfiguredScaleOperation,
  resolveEmployeeShiftIds,
  shiftDurationDetails,
  type DayOperatingSchedule,
  type PeriodDemand,
  type SetupAnswers,
} from '@/lib/scale-setup';
import {
  buildScheduleFromDays,
  computeOperatingScheduleStats,
  defaultIntervalsFromLegacy,
  formatCompactOperatingSummary,
  formatEngineHoursMinutes,
  generateShiftsFromSchedule,
  rebalanceShiftsForUnitWorkload,
  resolveOperatingSchedule,
  resolveSectorOperatingSchedule,
  shiftFitsDayOperatingHours,
} from '@/lib/scale-operating-engine';
import { BUSINESS_SEGMENTS, getSegmentPreset, getSegmentJobSuggestions, getSegmentSectorSuggestions } from '@/lib/scale-segments';
import { getAvailableMonthOptions } from '@/lib/scale-monthly';
import { SCALE_PLANNING_START } from '@/lib/scale-planning-period';
import { DEFAULT_REGIMES } from '@/lib/scale-union-compliance';
import { SCALE_REGIMES } from './ScaleCrmEditor';
import { extractCrmMeta } from './lib/scaleCrm';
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

function extractCrmEmployeeMeta(e: SetupEmployee) {
  const meta = extractCrmMeta(e.scale_crm_records?.[0]?.notes || '');
  return { ...meta, sector: e.sector || meta.sector, regime: e.regime || meta.regime };
}

/** Materialize the actual CRM contract instead of merely displaying a fallback.
 * A saved unit configuration always wins over older CRM metadata. */
export function employeeConfigFromCrm(a: SetupAnswers, e: SetupEmployee, defaultSector = a.sectors[0] || 'Geral'): SetupAnswers['employees_config'][string] {
  const saved = a.employees_config[e.id];
  if (saved) return saved;
  const meta = extractCrmEmployeeMeta(e);
  const regime = Object.hasOwn(DEFAULT_REGIMES, meta.regime)
    ? meta.regime as SetupAnswers['employees_config'][string]['regime']
    : defaultRegimeFor(a);
  const preset = DEFAULT_REGIMES[regime] ?? DEFAULT_REGIMES['5x2_8h24']!;
  const custom = regime === 'custom' ? meta.customHours : null;
  const sector = meta.sector && (!a.sectors.length || a.sectors.includes(meta.sector)) ? meta.sector : defaultSector;
  return {
    sector, regime,
    daily_hours: custom?.daily_hours ?? preset.dailyHours,
    weekly_hours: custom?.weekly_hours ?? preset.weeklyHours,
    sunday_rotation_1x1: (a.unit_rules?.sex?.[e.id] ?? meta.sex) === 'F',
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

export function OperatingScheduleEditor({ answers: a, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const schedule = resolveOperatingSchedule(a);
  const stats = computeOperatingScheduleStats(schedule);
  const [showDayDetails, setShowDayDetails] = useState(false);
  const activeDays = schedule.filter((d) => d.enabled);
  const commonInterval = activeDays[0]?.intervals[0];
  const uniform = Boolean(commonInterval) && activeDays.every((d) =>
    d.intervals.length === 1 && d.intervals[0]?.start === commonInterval?.start && d.intervals[0]?.end === commonInterval?.end);
  const detailed = showDayDetails || !uniform;

  function commitSchedule(updater: (day: number, current: DayOperatingSchedule) => DayOperatingSchedule) {
    const next = buildScheduleFromDays(a, updater);
    const nextAnswers: SetupAnswers = {
      ...a,
      operating_schedule: next.operating_schedule,
      operating_days: next.operating_days,
      opening_time: next.opening_time,
      closing_time: next.closing_time,
    };
    onChange({
      ...nextAnswers,
      coverage: syncCoverageWithDays(nextAnswers, next.operating_days, next.operating_schedule),
    });
  }

  function copyFirstWeekdayToWeekdays() {
    const source = schedule.find((d) => d.enabled && d.day <= 4) ?? schedule.find((d) => d.enabled);
    if (!source) return;
    commitSchedule((day, current) =>
      day <= 4 && current.enabled
        ? { ...current, intervals: source.intervals.map((iv) => ({ ...iv })) }
        : current,
    );
  }

  function addIntervalToDay(day: number) {
    commitSchedule((d, cur) => {
      if (d !== day || cur.intervals.length >= 6) return cur;
      const first = cur.intervals[0];
      if (cur.intervals.length === 1 && first && first.start < '12:00' && (first.end > '14:00' || first.end === '24:00')) {
        return {
          ...cur,
          intervals: [
            { start: first.start, end: '12:00' },
            { start: '13:30', end: first.end },
          ],
        };
      }
      return {
        ...cur,
        intervals: [...cur.intervals, { start: '13:30', end: '18:00' }],
      };
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">Horário de abertura da empresa</span>
            <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
              Funcionamento da unidade: {formatEngineHoursMinutes(stats.weeklyOperatingMinutes)}/sem
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Informe quando a empresa abre. A jornada dos funcionários é definida separadamente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detailed && <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={copyFirstWeekdayToWeekdays}>
            Copiar Seg→Sex
          </Button>}
          <label className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={a.holidays}
              onChange={(e) => onChange({ ...a, holidays: e.target.checked })}
            />
            Feriados
          </label>
        </div>
      </div>

      {uniform && commonInterval && !detailed && (
        <div className="rounded-xl border border-border bg-card p-3 space-y-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias de abertura">
            {schedule.map((day) => (
              <button key={day.day} type="button" aria-pressed={day.enabled}
                onClick={() => commitSchedule((d, cur) => d === day.day
                  ? { ...cur, enabled: !cur.enabled, intervals: cur.enabled ? cur.intervals : [{ ...commonInterval }] } : cur)}
                className={cn('rounded-md border px-3 py-2 text-sm', day.enabled ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border')}>
                {WEEK_DAYS[day.day]?.slice(0, 3)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-xs">Abre às
              <input type="time" className="block mt-1" aria-label="Abertura dos dias selecionados" value={commonInterval.start}
                onChange={(e) => { const start = e.target.value; if (start) commitSchedule((_d, cur) => cur.enabled ? { ...cur, intervals: [{ start, end: commonInterval.end }] } : cur); }} />
            </label>
            <label className="text-xs">Fecha às
              <input type="time" className="block mt-1" aria-label="Fechamento dos dias selecionados" value={commonInterval.end === '24:00' ? '00:00' : commonInterval.end}
                onChange={(e) => { const end = e.target.value; if (end) commitSchedule((_d, cur) => cur.enabled ? { ...cur, intervals: [{ start: commonInterval.start, end: end === '00:00' && commonInterval.start === '00:00' ? '24:00' : end }] } : cur); }} />
            </label>
            <Button type="button" variant="outline" size="sm" onClick={() => commitSchedule((_d, cur) => cur.enabled ? { ...cur, intervals: [{ start: '00:00', end: '24:00' }] } : cur)}>24 horas</Button>
          </div>
          <p className="text-xs text-muted-foreground">O horário vale para os dias selecionados. Se fechar após a meia-noite, informe o horário real de fechamento.</p>
        </div>
      )}
      {uniform && <Button type="button" variant="outline" size="sm" aria-expanded={detailed} onClick={() => setShowDayDetails(v => !v)}>
        {detailed ? 'Usar horário igual' : 'Horários diferentes por dia ou intervalos'}
      </Button>}
      {detailed && <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {schedule.map((dayRow) => {
          const dayName = WEEK_DAYS[dayRow.day] || '';
          const dayMins = stats.perDayMinutes[dayRow.day] ?? 0;
          return (
            <div key={dayRow.day} className="p-2.5 sm:px-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer min-w-28">
                  <input
                    type="checkbox"
                    aria-label={`Funciona em ${dayName}`}
                    checked={dayRow.enabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      commitSchedule((d, cur) => (d === dayRow.day ? { ...cur, enabled: checked } : cur));
                    }}
                  />
                  <span>{dayName.slice(0, 3)}</span>
                  <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                    {dayRow.enabled ? `(${formatEngineHoursMinutes(dayMins)})` : 'Fechado'}
                  </span>
                </label>

                {dayRow.enabled && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {dayRow.intervals.length === 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-muted-foreground"
                        onClick={() =>
                          commitSchedule((d, cur) =>
                            d === dayRow.day ? { ...cur, intervals: [{ start: '00:00', end: '24:00' }] } : cur,
                          )
                        }
                      >
                        24h
                      </Button>
                    )}
                    {dayRow.intervals.length < 6 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Adicionar intervalo em ${dayName}`}
                        className="h-7 px-2 text-xs"
                        onClick={() => addIntervalToDay(dayRow.day)}
                      >
                        <Plus className="h-3 w-3 mr-1" /> Intervalo
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {dayRow.enabled && (
                <div className="flex flex-wrap gap-2 pl-6">
                  {dayRow.intervals.map((iv, idx) => (
                    <div key={`${dayRow.day}-${idx}`} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/80 bg-muted/20 px-2 py-1 text-xs">
                      <input
                        type="time"
                        aria-label={`Abertura ${dayName} faixa ${idx + 1}`}
                        className="!w-auto !min-h-7 !px-1.5 !py-0.5 text-xs"
                        value={iv.start}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val) return;
                          commitSchedule((d, cur) =>
                            d === dayRow.day
                              ? {
                                  ...cur,
                                  intervals: cur.intervals.map((item, k) => (k === idx ? { ...item, start: val } : item)),
                                }
                              : cur,
                          );
                        }}
                      />
                      <span className="text-muted-foreground">às</span>
                      <input
                        type="time"
                        aria-label={`Fechamento ${dayName} faixa ${idx + 1}`}
                        className="!w-auto !min-h-7 !px-1.5 !py-0.5 text-xs"
                        value={iv.end === '24:00' ? '00:00' : iv.end}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!raw) return;
                          const val = iv.start === '00:00' && raw === '00:00' ? '24:00' : raw;
                          commitSchedule((d, cur) =>
                            d === dayRow.day
                              ? {
                                  ...cur,
                                  intervals: cur.intervals.map((item, k) => (k === idx ? { ...item, end: val } : item)),
                                }
                              : cur,
                          );
                        }}
                      />
                      {iv.start === '00:00' && iv.end === '24:00' && (
                        <span className="text-[10px] font-semibold text-primary">24h</span>
                      )}
                      {dayRow.intervals.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          aria-label={`Remover faixa ${idx + 1} de ${dayName}`}
                          onClick={() =>
                            commitSchedule((d, cur) =>
                              d === dayRow.day
                                ? { ...cur, intervals: cur.intervals.filter((_, k) => k !== idx) }
                                : cur,
                            )
                          }
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>}

      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={a.allow_prep_outside_operating_hours}
          onChange={(e) => onChange({ ...a, allow_prep_outside_operating_hours: e.target.checked })}
        />
        <span>Permitir turnos de preparação/fechamento fora do horário de funcionamento</span>
      </label>
    </div>
  );
}

export function SectorSchedulesPanel({ answers: a, onChange, allowGenerate = true }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void; allowGenerate?: boolean }) {
  const [editingSector, setEditingSector] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  if (a.sectors.length === 0) return null;

  function updateSectorSchedule(
    sector: string,
    updater: (day: number, current: DayOperatingSchedule) => DayOperatingSchedule,
  ) {
    const { schedule } = resolveSectorOperatingSchedule(a, sector);
    const nextSchedule = schedule.map((row) => updater(row.day, row));
    const nextMap = { ...(a.sector_schedules || {}), [sector]: nextSchedule };
    const nextOpenDays = Array.from(
      new Set([...a.operating_days, ...nextSchedule.filter((d) => d.enabled).map((d) => d.day)]),
    ).sort((x, y) => x - y);
    onChange({
      ...a,
      operating_days: nextOpenDays,
      sector_schedules: nextMap,
      coverage: syncCoverageWithDays({ ...a, operating_days: nextOpenDays, sector_schedules: nextMap }, nextOpenDays),
    });
  }

  function resetSectorToUnit(sector: string) {
    const nextMap = { ...(a.sector_schedules || {}) };
    delete nextMap[sector];
    setEditingSector((cur) => (cur === sector ? null : cur));
    onChange({ ...a, sector_schedules: nextMap });
  }

  function generateForSectors(targetSectors: string[]) {
    const targetSet = new Set(targetSectors);
    const keptShifts = a.shifts.filter((s) => !targetSet.has(s.sector));
    const keptShiftIds = new Set(keptShifts.map((s) => s.id));
    const keptCoverage = a.coverage.filter((r) => keptShiftIds.has(r.shift_id));

    const allOpenDays = new Set<number>(a.operating_days);
    for (const sec of targetSectors) {
      const { schedule } = resolveSectorOperatingSchedule(a, sec);
      for (const row of schedule) if (row.enabled) allOpenDays.add(row.day);
    }
    const mergedOpenDays = Array.from(allOpenDays).sort((x, y) => x - y);

    const newShifts: SetupAnswers['shifts'] = [];
    const newCoverage: SetupAnswers['coverage'] = [];
    for (const sec of targetSectors) {
      const { schedule } = resolveSectorOperatingSchedule(a, sec);
      const gen = generateShiftsFromSchedule(sec, schedule, a.daily_minutes, mergedOpenDays);
      newShifts.push(...gen.shifts);
      newCoverage.push(...gen.coverage);
    }

    const combinedShifts = [...keptShifts, ...newShifts];
    // Ensure kept shifts also have coverage rows for any newly added operating days
    const normalizedKeptCoverage = syncCoverageWithDays(
      { ...a, shifts: keptShifts, coverage: keptCoverage },
      mergedOpenDays,
    );
    const combinedCoverage = [...normalizedKeptCoverage, ...newCoverage];

    // Remap employees whose shifts were replaced so they automatically link to the new shifts of their sector
    const validIds = new Set(combinedShifts.map((s) => s.id));
    const nextEmpShifts: SetupAnswers['employee_shifts'] = {};
    for (const [empId, list] of Object.entries(a.employee_shifts)) {
      const kept = list.filter((id) => validIds.has(id));
      if (kept.length > 0) {
        nextEmpShifts[empId] = kept;
      } else {
        const empSector = a.employees_config?.[empId]?.sector;
        const sectorShiftIds = combinedShifts.filter((s) => s.sector === empSector).map((s) => s.id);
        if (sectorShiftIds.length > 0) nextEmpShifts[empId] = sectorShiftIds;
      }
    }

    setFeedback(
      `${newShifts.length} turno(s) gerado(s) automaticamente para ${targetSectors.length === 1 ? `o setor "${targetSectors[0]}"` : `${targetSectors.length} setores`} (limite ${formatHoursMinutes(a.daily_minutes)}/dia).`,
    );
    onChange({
      ...a,
      operating_days: mergedOpenDays,
      shifts: combinedShifts,
      coverage: combinedCoverage,
      employee_shifts: nextEmpShifts,
    });
  }

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/15 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-foreground block">
            {allowGenerate ? "Funcionamento por setor & geração automática de turnos" : "Horários por setor"}
            <HelpTip text={allowGenerate ? "Cada setor herda o horário da unidade. Personalize e gere turnos se necessário." : "Cada setor herda o horário da unidade. Personalize somente os setores com horário diferente, sem substituir os turnos existentes."} />
          </span>
          <span className="text-[11px] text-muted-foreground">
            Cada setor herda o horário da unidade — personalize só se algum setor abrir diferente.
          </span>
        </div>
        {allowGenerate && <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          onClick={() => generateForSectors(a.sectors)}
        >
          <Sparkles className="h-3.5 w-3.5 mr-1" /> Gerar turnos pelo funcionamento
        </Button>}
      </div>

      {feedback && (
        <p
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5"
        >
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </p>
      )}

      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {a.sectors.map((sector) => {
          const { schedule, isCustom } = resolveSectorOperatingSchedule(a, sector);
          const stats = computeOperatingScheduleStats(schedule);
          const isOpen = editingSector === sector;
          const sectorShiftCount = a.shifts.filter((s) => s.sector === sector).length;
          const isSector24h = schedule.some(
            (d) =>
              d.enabled &&
              d.intervals.some((iv) => iv.start === '00:00' && (iv.end === '24:00' || iv.end === '00:00')),
          );

          function toggleSector24h(enable24h: boolean) {
            const fallbackStart = a.opening_time && a.opening_time !== '00:00' ? a.opening_time : '08:00';
            const fallbackEnd =
              a.closing_time && a.closing_time !== '00:00' && a.closing_time !== '24:00'
                ? a.closing_time
                : '17:00';
            updateSectorSchedule(sector, (_d, cur) => ({
              ...cur,
              intervals: cur.enabled
                ? enable24h
                  ? [{ start: '00:00', end: '24:00' }]
                  : [{ start: fallbackStart, end: fallbackEnd }]
                : [],
            }));
          }

          return (
            <div key={sector} className="p-2.5 sm:px-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-xs font-semibold text-foreground">{sector}</strong>
                    {isSector24h && (
                      <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                        24h
                      </span>
                    )}
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-medium',
                        isCustom
                          ? 'bg-primary/15 text-primary border border-primary/30'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {isCustom
                        ? `Horário próprio · ${formatEngineHoursMinutes(stats.weeklyOperatingMinutes)}/sem`
                        : 'Segue horário da unidade'}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      · {sectorShiftCount} turno(s)
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {formatCompactOperatingSummary(schedule)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-1 text-[11px] font-medium text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      aria-label={`Setor ${sector} funciona 24 horas`}
                      checked={isSector24h}
                      onChange={(ev) => toggleSector24h(ev.target.checked)}
                    />
                    <span>24h</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    aria-label={`Personalizar horário do setor ${sector}`}
                    onClick={() => setEditingSector(isOpen ? null : sector)}
                  >
                    {isOpen ? 'Fechar horário' : 'Personalizar horário'}
                  </Button>
                  {allowGenerate && <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    aria-label={`Gerar turnos para ${sector}`}
                    onClick={() => generateForSectors([sector])}
                  >
                    <Sparkles className="h-3 w-3 mr-1" /> Gerar turnos
                  </Button>}
                </div>
              </div>

              {isOpen && (
                <div className="mt-2 pt-2 border-t border-border/60 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-muted-foreground">
                      Defina os dias e horários reais de <strong>{sector}</strong> (marcar Seg–Dom não ativa 24h automaticamente):
                    </span>
                    {isCustom && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-muted-foreground"
                        onClick={() => resetSectorToUnit(sector)}
                      >
                        Voltar a herdar da unidade
                      </Button>
                    )}
                  </div>
                  <div className="divide-y divide-border/60 rounded-lg border border-border/80 bg-muted/10">
                    {schedule.map((dayRow) => {
                      const dayName = WEEK_DAYS[dayRow.day] || '';
                      return (
                        <div key={`${sector}-${dayRow.day}`} className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <label className="flex items-center gap-1.5 font-medium min-w-20 cursor-pointer">
                            <input
                              type="checkbox"
                              aria-label={`${sector} funciona em ${dayName}`}
                              checked={dayRow.enabled}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateSectorSchedule(sector, (d, cur) => (d === dayRow.day ? { ...cur, enabled: checked } : cur));
                              }}
                            />
                            <span>{dayName.slice(0, 3)}</span>
                          </label>
                          {dayRow.enabled ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {dayRow.intervals.map((iv, idx) => (
                                <div key={`${sector}-${dayRow.day}-${idx}`} className="flex items-center gap-1">
                                  <input
                                    type="time"
                                    aria-label={`Abertura ${sector} ${dayName} faixa ${idx + 1}`}
                                    className="!w-auto !min-h-7 !px-1.5 !py-0.5 text-xs"
                                    value={iv.start}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) return;
                                      updateSectorSchedule(sector, (d, cur) =>
                                        d === dayRow.day
                                          ? { ...cur, intervals: cur.intervals.map((item, k) => (k === idx ? { ...item, start: val } : item)) }
                                          : cur,
                                      );
                                    }}
                                  />
                                  <span className="text-muted-foreground">–</span>
                                  <input
                                    type="time"
                                    aria-label={`Fechamento ${sector} ${dayName} faixa ${idx + 1}`}
                                    className="!w-auto !min-h-7 !px-1.5 !py-0.5 text-xs"
                                    value={iv.end === '24:00' ? '00:00' : iv.end}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      if (!raw) return;
                                      const val = iv.start === '00:00' && raw === '00:00' ? '24:00' : raw;
                                      updateSectorSchedule(sector, (d, cur) =>
                                        d === dayRow.day
                                          ? { ...cur, intervals: cur.intervals.map((item, k) => (k === idx ? { ...item, end: val } : item)) }
                                          : cur,
                                      );
                                    }}
                                  />
                                </div>
                              ))}
                              {dayRow.intervals.length === 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-1.5 text-[11px] text-muted-foreground"
                                  onClick={() =>
                                    updateSectorSchedule(sector, (d, cur) =>
                                      d === dayRow.day ? { ...cur, intervals: [{ start: '00:00', end: '24:00' }] } : cur,
                                    )
                                  }
                                >
                                  24h
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Fechado</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PeriodDemandsEditor({ answers: a, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const demands = a.period_demands || [];
  const schedule = resolveOperatingSchedule(a);

  function addDemand() {
    const firstOpen = schedule.find((d) => d.enabled) ?? schedule[0];
    const iv = firstOpen?.intervals[0] ?? { start: '08:00', end: '18:00' };
    const nextRow: PeriodDemand = {
      id: crypto.randomUUID(),
      day: firstOpen?.day ?? 0,
      start: iv.start,
      end: iv.end,
      minimum: 1,
      ideal: 1,
    };
    onChange({ ...a, period_demands: [...demands, nextRow] });
  }

  function fillFromSchedule() {
    const generated: PeriodDemand[] = [];
    for (const d of schedule) {
      if (!d.enabled) continue;
      for (const iv of d.intervals) {
        generated.push({
          id: crypto.randomUUID(),
          day: d.day,
          start: iv.start,
          end: iv.end,
          minimum: 1,
          ideal: 1,
        });
      }
    }
    onChange({ ...a, period_demands: generated });
  }

  function updateRow(idx: number, patch: Partial<PeriodDemand>) {
    onChange({
      ...a,
      period_demands: demands.map((row, i) => {
        if (i !== idx) return row;
        const merged = { ...row, ...patch };
        if (merged.ideal !== undefined && merged.ideal < merged.minimum) {
          merged.ideal = merged.minimum;
        }
        return merged;
      }),
    });
  }

  return (
    <div className="border-t border-border pt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold">
            5. Pessoas necessárias por período / faixa horária (opcional)
            <HelpTip text="Defina quantas pessoas são necessárias em cada faixa de horário do dia (ex.: Terça 14:00 às 18:00 com mínimo 2 pessoas). O sistema cruza todos os turnos que cobrem essa faixa." />
          </h4>
          <p className="text-xs text-muted-foreground">
            Útil para picos específicos ou quando vários turnos se sobrepõem para cobrir o funcionamento.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={fillFromSchedule}>
            Preencher pelos horários da unidade
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={addDemand}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Adicionar faixa horária
          </Button>
        </div>
      </div>

      {demands.length > 0 && (
        <div className="space-y-2">
          {demands.map((row, idx) => (
            <div
              key={row.id || `pd-${idx}`}
              className="grid grid-cols-1 sm:grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_1fr_auto] gap-2 items-end rounded-lg border border-border bg-card p-2.5 text-xs"
            >
              <label>
                Dia
                <select
                  aria-label={`Dia da faixa ${idx + 1}`}
                  className="admin-select w-full mt-1 text-xs"
                  value={row.day}
                  onChange={(e) => updateRow(idx, { day: Number(e.target.value) })}
                >
                  {WEEK_DAYS.map((name, dayIdx) => (
                    <option key={name} value={dayIdx}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Início
                <input
                  type="time"
                  aria-label={`Início da faixa ${idx + 1}`}
                  className="w-full mt-1"
                  value={row.start}
                  onChange={(e) => e.target.value && updateRow(idx, { start: e.target.value })}
                />
              </label>
              <label>
                Fim
                <input
                  type="time"
                  aria-label={`Fim da faixa ${idx + 1}`}
                  className="w-full mt-1"
                  value={row.end === '24:00' ? '00:00' : row.end}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (!raw) return;
                    updateRow(idx, { end: row.start === '00:00' && raw === '00:00' ? '24:00' : raw });
                  }}
                />
              </label>
              <label>
                Mínimo
                <input
                  type="number"
                  min={0}
                  max={100}
                  aria-label={`Mínimo de pessoas faixa ${idx + 1}`}
                  className="w-full mt-1"
                  value={row.minimum}
                  onChange={(e) => {
                    const min = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
                    updateRow(idx, { minimum: min, ideal: Math.max(min, row.ideal ?? min) });
                  }}
                />
              </label>
              <label>
                Setor (opcional)
                <select
                  aria-label={`Setor da faixa ${idx + 1}`}
                  className="admin-select w-full mt-1 text-xs"
                  value={row.sector || ''}
                  onChange={(e) => updateRow(idx, { sector: e.target.value || undefined })}
                >
                  <option value="">Todos</option>
                  {a.sectors.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover faixa horária ${idx + 1}`}
                onClick={() => onChange({ ...a, period_demands: demands.filter((_, i) => i !== idx) })}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SegmentSelector({ answers: a, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const hasConfiguredSegment = hasConfiguredScaleOperation(a);
  const currentSegment = hasConfiguredSegment ? a.segment || 'geral' : a.segment || '';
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

    const segIntervals = defaultIntervalsFromLegacy({
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
    });
    const segSchedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      enabled: preset.defaultOperatingDays.includes(day),
      intervals: segIntervals.map((iv) => ({ ...iv })),
    }));

    setPendingSegment(null);
    onChange({
      ...a,
      segment: segmentId,
      segment_custom: segmentId === 'geral' ? a.segment_custom : '',
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      operating_days: preset.defaultOperatingDays,
      operating_schedule: segSchedule,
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

  function requestApplySegment(segmentId: string, synchronize = false) {
    // Mesmo sem equipe, os horários e setores já cadastrados pertencem à unidade.
    if (hasConfiguredSegment && segmentId === currentSegment && !synchronize) return;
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
          <HelpTip text="Em uma unidade nova, escolher um modelo preenche sugestões. Em unidades configuradas, é possível mudar apenas o segmento sem substituir horários, setores e turnos." />
        </h4>
        <p className="text-sm text-muted-foreground mb-4">
          A inteligência artificial analisa o segmento e sugere horários de pico, turnos e convenções coletivas típicas.
        </p>

        {pendingSegment && (
          <div
            role="alert"
            className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2"
          >
            <p className="font-medium text-foreground flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              Aplicar o modelo <strong>{getSegmentPreset(pendingSegment).name}</strong> substituirá os{' '}
              {a.sectors.length} setor(es) e {a.shifts.length} turno(s) configurados atualmente.
            </p>
            <div className="flex flex-wrap gap-2">
              {pendingSegment !== currentSegment && (
                <Button type="button" size="sm" onClick={() => {
                  onChange({ ...a, segment: pendingSegment, segment_custom: pendingSegment === 'geral' ? a.segment_custom : '' });
                  setPendingSegment(null);
                }}>
                  Alterar apenas o segmento
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={() => applySegment(pendingSegment)}>
                Substituir com este modelo
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setPendingSegment(null)}>
                Manter minha configuração atual
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.values(BUSINESS_SEGMENTS).map((seg) => {
            const isSelected = currentSegment === seg.id;
            const isPending = pendingSegment === seg.id;
            return (
              <Button
                key={seg.id}
                type="button"
                variant={isSelected ? 'default' : 'outline'}
                className={cn(
                  'h-auto p-4 flex flex-col items-start text-left whitespace-normal',
                  isSelected && 'ring-2 ring-primary',
                  isPending && !isSelected && 'ring-2 ring-amber-500 border-amber-500/60',
                )}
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

        {currentSegment === 'geral' && (
          <div className="mt-3 rounded-lg border border-border bg-muted/20 p-3">
            <label className="block text-xs font-medium text-foreground">
              Qual é o segmento da sua empresa? (opcional)
              <input
                type="text"
                maxLength={120}
                value={a.segment_custom || ''}
                onChange={(e) => onChange({ ...a, segment_custom: e.target.value })}
                placeholder="Ex.: Clube, Condomínio, Academia, Hotel, Transportadora…"
                className="mt-1.5 h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
              />
            </label>
            <div className="flex flex-wrap gap-2 mt-2" aria-label="Sugestões de segmento">
              {['Clube', 'Condomínio', 'Comércio'].map(segment => (
                <Button key={segment} type="button" size="sm" variant="outline" onClick={() => onChange({ ...a, segment_custom: segment })}>{segment}</Button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border border-border rounded-xl p-4 bg-muted/20 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-primary font-medium text-sm">
            <Clock className="size-4" />
            <span>
              2. Horário Base & Pico de Movimento
              <HelpTip text="Resumo dos dias e horários de abertura carregados para este segmento. Você pode personalizar cada dia e adicionar intervalos na Etapa 2." />
            </span>
          </div>
          <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
            {formatEngineHoursMinutes(computeOperatingScheduleStats(resolveOperatingSchedule(a)).weeklyOperatingMinutes)}/sem
          </span>
        </div>

        <div className="rounded-lg border border-border/80 bg-card px-3.5 py-2.5 text-xs space-y-1">
          <p className="font-medium text-foreground">
            {formatCompactOperatingSummary(resolveOperatingSchedule(a))}
            {a.holidays ? ' · Abre em feriados' : ''}
          </p>
          <p className="text-muted-foreground">
            Na próxima etapa você pode ajustar os horários de cada dia da semana, intervalos de almoço e operação 24h.
          </p>
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
          <label className="block text-sm font-medium text-foreground">
            Horário de maior fluxo / pico (opcional)
            <HelpTip text="Faixa de horário em que o movimento é mais forte (ex.: almoço em restaurante, manhã em padaria)." />
            <small className="block text-muted-foreground font-normal">
              A escala priorizará reforço de equipe nesses horários de maior movimento.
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
            <Button type="button" className="w-full sm:w-auto" onClick={() => requestApplySegment(a.segment, true)}>
              <Sparkles className="size-4 mr-2" />
              Sincronizar Sugestões de {getSegmentPreset(a.segment).name} com IA
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Names({ label, values, onChange, suggestions = [] }: { label: string; values: string[]; onChange: (v: string[]) => void; suggestions?: string[] }) {
  const [name, setName] = useState('');
  const available = suggestions.filter(s => !values.some(v => v.toLocaleLowerCase('pt-BR') === s.toLocaleLowerCase('pt-BR')));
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
      {available.length > 0 && <div className="space-y-1"><p className="text-xs text-muted-foreground">Sugestões do segmento</p><div className="flex flex-wrap gap-1.5">
        {available.map(s => <Button key={s} type="button" size="sm" variant="ghost" onClick={() => onChange([...values, s])}><Plus className="h-3 w-3" />{s}</Button>)}
      </div></div>}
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

function ShiftInput({
  answers,
  onChange,
}: {
  answers: SetupAnswers;
  onChange: (a: SetupAnswers) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    name: '',
    sector: answers.sectors[0] || '',
    start: '08:00',
    end: '17:00',
    pauseStr: '60',
    activeDays: [] as number[],
  });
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

  const editEffectiveSector = answers.sectors.includes(editDraft.sector) ? editDraft.sector : answers.sectors[0] || '';
  const editPauseNum = Math.max(0, Math.min(240, parseInt(editDraft.pauseStr, 10) || 0));
  const editDetails = shiftDurationDetails(editDraft.start, editDraft.end, editPauseNum);
  const editMinutes = editDetails.clockMinutes;
  const editSectorSchedule = resolveSectorOperatingSchedule(answers, editEffectiveSector);
  const editSectorOpenDays = new Set(
    answers.operating_days.filter((d) => editSectorSchedule.schedule.find((x) => x.day === d)?.enabled !== false),
  );

  const openDaySet = new Set(answers.operating_days);

  function startEdit(s: SetupAnswers['shifts'][number]) {
    if (editingId === s.id) {
      cancelEdit();
      return;
    }
    const existingActiveDays = answers.coverage
      .filter((r) => r.shift_id === s.id && openDaySet.has(r.day) && (r.minimum > 0 || r.ideal > 0))
      .map((r) => r.day);
    const sectorSched = resolveSectorOperatingSchedule(answers, s.sector);
    const defaultOpenDays = answers.operating_days.filter(
      (d) => sectorSched.schedule.find((x) => x.day === d)?.enabled !== false,
    );
    setEditingId(s.id);
    setEditDraft({
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pauseStr: String(s.pause),
      activeDays: existingActiveDays.length > 0 ? existingActiveDays : defaultOpenDays,
    });
  }

  function cancelEdit() {
    setEditingId(null);
  }

  function saveInlineEdit() {
    if (!editingId || !editDraft.name.trim() || !editEffectiveSector || editMinutes <= 0) return;
    const activeSet = new Set(editDraft.activeDays.filter((d) => editSectorOpenDays.has(d)));
    const existingForShift = answers.coverage.filter((r) => r.shift_id === editingId);
    const positiveSample = existingForShift.find((r) => r.minimum > 0 || r.ideal > 0);
    const fallbackMin = positiveSample?.minimum ?? 1;
    const fallbackIdeal = Math.max(fallbackMin, positiveSample?.ideal ?? 1);
    const others = answers.coverage.filter((r) => r.shift_id !== editingId);
    const updatedCov = answers.operating_days.map((day) => {
      const prev = existingForShift.find((r) => r.day === day);
      if (!activeSet.has(day)) {
        return { day, shift_id: editingId, minimum: 0, ideal: 0 };
      }
      if (prev && (prev.minimum > 0 || prev.ideal > 0)) {
        return prev;
      }
      return { day, shift_id: editingId, minimum: fallbackMin, ideal: fallbackIdeal };
    });
    onChange({
      ...answers,
      shifts: answers.shifts.map((s) =>
        s.id === editingId
          ? {
              ...s,
              name: editDraft.name.trim(),
              sector: editEffectiveSector,
              start: editDraft.start,
              end: editDraft.end,
              pause: editPauseNum,
            }
          : s,
      ),
      coverage: [...others, ...updatedCov],
    });
    cancelEdit();
  }

  function saveNewShift() {
    if (!draft.name.trim() || !effectiveSector || minutes <= 0) return;
    const newId = crypto.randomUUID();
    const newShift = { id: newId, name: draft.name.trim(), sector: effectiveSector, start: draft.start, end: draft.end, pause: pauseNum };
    const { schedule: sched, isCustom: isCustomSector } = resolveSectorOperatingSchedule(answers, effectiveSector);
    const hasExplicit = (answers.operating_schedule?.length ?? 0) > 0 || isCustomSector;
    const fitsAny = answers.operating_days.some((day) => {
      const dayOpen = sched.find((x) => x.day === day)?.enabled !== false;
      return dayOpen && shiftFitsDayOperatingHours(newShift, day, sched).fits;
    });
    const newCov = answers.operating_days.map((day) => {
      const dayOpen = sched.find((x) => x.day === day)?.enabled !== false;
      if (!dayOpen) return { day, shift_id: newId, minimum: 0, ideal: 0 };
      const fitsDay = !hasExplicit || !fitsAny || shiftFitsDayOperatingHours(newShift, day, sched).fits;
      return { day, shift_id: newId, minimum: fitsDay ? 1 : 0, ideal: fitsDay ? 1 : 0 };
    });
    onChange({
      ...answers,
      shifts: [...answers.shifts, newShift],
      coverage: [...answers.coverage, ...newCov],
    });
    setDraft({ ...draft, name: '', sector: effectiveSector });
  }

  return (
    <div className="space-y-4">
      {answers.shifts.map((s) => {
        const details = shiftDurationDetails(s.start, s.end, s.pause);
        const isEditingThis = editingId === s.id;
        const weeklySlots = answers.coverage
          .filter((r) => r.shift_id === s.id && openDaySet.has(r.day))
          .reduce((acc, r) => acc + r.minimum, 0);
        const linkedCount = answers.employee_ids.filter((empId) =>
          resolveEmployeeShiftIds(answers, empId).includes(s.id),
        ).length;
        return (
          <div
            className={cn(
              'rounded-lg border px-3 py-2.5 space-y-3',
              isEditingThis ? 'border-primary bg-primary/5' : 'border-border bg-card',
            )}
            key={s.id}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0">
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
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground tabular-nums">
                    Cobertura: {weeklySlots} turno(s)/sem
                  </span>
                  {answers.employee_ids.length > 0 && (
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 tabular-nums',
                        weeklySlots > 0 && linkedCount === 0
                          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 font-medium'
                          : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {linkedCount} colaborador(es) vinculado(s)
                    </span>
                  )}
                </div>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  size="icon"
                  variant={isEditingThis ? 'secondary' : 'ghost'}
                  title={isEditingThis ? `Fechar edição de ${s.name}` : `Editar turno ${s.name}`}
                  aria-label={`Editar turno ${s.name}`}
                  aria-expanded={isEditingThis}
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
                    const secSched = resolveSectorOperatingSchedule(answers, s.sector).schedule;
                    const copyCov = answers.operating_days.map((day) => {
                      const prev = answers.coverage.find((r) => r.shift_id === s.id && r.day === day);
                      const dayOpen = secSched.find((x) => x.day === day)?.enabled !== false;
                      if (!dayOpen) return { day, shift_id: copyId, minimum: 0, ideal: 0 };
                      return { day, shift_id: copyId, minimum: prev?.minimum ?? 1, ideal: prev?.ideal ?? 1 };
                    });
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

            {isEditingThis && (
              <div className="border-t border-primary/25 pt-3 space-y-3" aria-label={`Editando turno ${s.name}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-sm">
                    Nome do turno
                    <input
                      maxLength={80}
                      value={editDraft.name}
                      onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                    />
                  </label>
                  <label className="block text-sm">
                    Setor
                    <select
                      value={editEffectiveSector}
                      onChange={(e) => {
                        const nextSector = e.target.value;
                        const nextSecSched = resolveSectorOperatingSchedule(answers, nextSector).schedule;
                        const nextAllowedDays = new Set(
                          answers.operating_days.filter((d) => nextSecSched.find((x) => x.day === d)?.enabled !== false),
                        );
                        setEditDraft({
                          ...editDraft,
                          sector: nextSector,
                          activeDays: editDraft.activeDays.filter((d) => nextAllowedDays.has(d)),
                        });
                      }}
                    >
                      {answers.sectors.map((sec) => (
                        <option key={sec}>{sec}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="text-sm">
                    Entrada
                    <input
                      type="time"
                      value={editDraft.start}
                      onChange={(e) => setEditDraft({ ...editDraft, start: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Saída
                    <input
                      type="time"
                      value={editDraft.end}
                      onChange={(e) => setEditDraft({ ...editDraft, end: e.target.value })}
                    />
                  </label>
                  <label className="text-sm">
                    Intervalo (min)
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="60"
                      value={editDraft.pauseStr}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
                        setEditDraft({ ...editDraft, pauseStr: digits.slice(0, 3) });
                      }}
                    />
                  </label>
                </div>
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-foreground">
                    Dias em que este turno opera
                    {editSectorSchedule.isCustom && (
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        (limitado aos dias abertos do setor {editEffectiveSector})
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {answers.operating_days.map((day) => {
                      const sectorOpen = editSectorOpenDays.has(day);
                      const isOn = sectorOpen && editDraft.activeDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          disabled={!sectorOpen}
                          aria-pressed={isOn}
                          aria-label={`${WEEK_DAYS[day]} para turno ${editDraft.name || s.name}`}
                          title={sectorOpen ? `${isOn ? 'Remover' : 'Ativar'} ${WEEK_DAYS[day]}` : `${WEEK_DAYS[day]}: setor ${editEffectiveSector} fechado`}
                          onClick={() => {
                            if (!sectorOpen) return;
                            const nextDays = isOn
                              ? editDraft.activeDays.filter((d) => d !== day)
                              : [...editDraft.activeDays, day].sort((a, b) => a - b);
                            setEditDraft({ ...editDraft, activeDays: nextDays });
                          }}
                          className={cn(
                            'rounded-md border px-2.5 py-1 text-xs font-medium transition',
                            !sectorOpen
                              ? 'border-border/50 bg-muted/40 text-muted-foreground/50 line-through cursor-not-allowed'
                              : isOn
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-card text-foreground hover:border-primary/50',
                          )}
                        >
                          {WEEK_DAYS[day]?.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {editDetails.clockMinutes > 0 ? (
                    editDetails.isNight ? (
                      <>
                        {formatHoursMinutes(editDetails.clockMinutes)} no relógio
                        {editDetails.crossesMidnight ? ' · atravessa meia-noite' : ''} ·{' '}
                        <strong className="font-medium text-foreground">
                          {formatHoursMinutes(editDetails.cltEquivalentMinutes)} equiv. CLT Art. 73 §1º (52m30s)
                        </strong>
                      </>
                    ) : (
                      `${formatHoursMinutes(editDetails.clockMinutes)} de trabalho`
                    )
                  ) : (
                    'Confira os horários e o intervalo.'
                  )}
                </p>
                {editDetails.clockMinutes > 360 && editPauseNum < 60 && (
                  <p role="alert" className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Atenção (CLT Art. 71): jornadas acima de 6h líquidas exigem no mínimo 60 min de intervalo.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!editDraft.name.trim() || !editEffectiveSector || editMinutes <= 0}
                    onClick={saveInlineEdit}
                  >
                    <Check className="h-4 w-4 mr-1" /> Salvar alterações do turno
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={cancelEdit}>
                    <X className="h-3.5 w-3.5 mr-1" /> Cancelar edição
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* Add Shift Box */}
      <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm text-foreground">
            Adicionar novo turno
            <HelpTip text="Você pode criar quantos turnos precisar ou clicar no lápis de qualquer turno acima para editar nome, setor, entrada, saída e intervalo diretamente no card." />
          </strong>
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
        <Button type="button" variant="outline" disabled={!draft.name.trim() || !effectiveSector || minutes <= 0} onClick={saveNewShift}>
          <Plus className="h-4 w-4 mr-1" />
          Adicionar turno
        </Button>
      </div>
    </div>
  );
}

type EmployeeRegime = SetupAnswers['employees_config'][string]['regime'];
/** Default regime for a newly selected employee, derived from the unit's model, rest mode and weekly load. */
export function defaultRegimeFor(
  a: Pick<SetupAnswers, 'rest_mode' | 'weekly_minutes'> & { model?: SetupAnswers['model'] | undefined },
): EmployeeRegime {
  if (a.model === '6x1') return 'scale_6x1';
  if (a.model === '12x36') return 'scale_12x36';
  if (a.model === '4x3') return 'scale_4x3_36h';
  if (a.model === 'flexible') return 'custom';
  if (a.rest_mode === 'alternating_6x1_4x3') return 'alternating_6x1_4x3';
  const byWeekly: Record<number, EmployeeRegime> = {
    2640: '5x2_8h48',
    2520: '5x2_8h24',
    2400: '5x2_8h',
    2160: '5x2_36h',
    1800: 'part_time_30h',
    1560: 'part_time_26h',
  };
  return byWeekly[a.weekly_minutes] ?? '5x2_8h24';
}

/** Keeps coverage rows aligned with the operating days and each shift's sector schedule: zeroes closed sector days, adds rows for new days, drops rows for removed days. */
export function syncCoverageWithDays(
  a: SetupAnswers,
  days: number[],
  scheduleOverride?: DayOperatingSchedule[],
): SetupAnswers['coverage'] {
  const shiftById = new Map(a.shifts.map((s) => [s.id, s]));
  const hasExplicitUnit = (a.operating_schedule?.length ?? 0) > 0 || Boolean(scheduleOverride);
  const resolveForShift = (shift: SetupAnswers['shifts'][number]) => {
    const sectorRes = resolveSectorOperatingSchedule(a, shift.sector);
    if (sectorRes.isCustom) return sectorRes;
    if (scheduleOverride) return { schedule: scheduleOverride, isCustom: false };
    return sectorRes;
  };
  const kept = a.coverage
    .filter((r) => days.includes(r.day))
    .map((r) => {
      const shift = shiftById.get(r.shift_id);
      if (!shift) return r;
      const { schedule: shiftSched, isCustom } = resolveForShift(shift);
      if (isCustom || hasExplicitUnit) {
        const dayRow = shiftSched.find((d) => d.day === r.day);
        if (!dayRow?.enabled) {
          return { ...r, minimum: 0, ideal: 0 };
        }
      }
      return r;
    });
  const added = days.flatMap((day) =>
    a.shifts
      .filter((shift) => !kept.some((r) => r.day === day && r.shift_id === shift.id))
      .map((shift) => {
        const sample =
          a.coverage.find((r) => r.shift_id === shift.id && (r.minimum > 0 || r.ideal > 0)) ??
          a.coverage.find((r) => r.shift_id === shift.id);
        const { schedule: shiftSched, isCustom } = resolveForShift(shift);
        if (isCustom || hasExplicitUnit) {
          const dayRow = shiftSched.find((d) => d.day === day);
          if (!dayRow?.enabled) {
            return { day, shift_id: shift.id, minimum: 0, ideal: 0 };
          }
          const fitsThisDay = shiftFitsDayOperatingHours(shift, day, shiftSched).fits;
          const fitsAnotherOpenDay = days.some((d) => d !== day && shiftFitsDayOperatingHours(shift, d, shiftSched).fits);
          if (!fitsThisDay && fitsAnotherOpenDay) {
            return { day, shift_id: shift.id, minimum: 0, ideal: 0 };
          }
        }
        return { day, shift_id: shift.id, minimum: sample?.minimum ?? 1, ideal: sample?.ideal ?? 1 };
      }),
  );
  return [...kept, ...added];
}

export default function ScaleSetupFields({ step, answers: a, employees, onChange, onCrm, onPreference }: ScaleSetupFieldsProps) {
  const [search, setSearch] = useState('');
  const [expandedEmpIds, setExpandedEmpIds] = useState<Record<string, boolean>>({});
  const [rebalanceNotice, setRebalanceNotice] = useState('');
  const [showSpecialRegimes, setShowSpecialRegimes] = useState(false);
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

    function applyUnitWorkload(nextDaily: number, nextWeekly: number, nextModel = a.model) {
      const rebalanced = rebalanceShiftsForUnitWorkload(a.shifts, a.daily_minutes, nextDaily);
      if (rebalanced.adjustedCount > 0) {
        setRebalanceNotice(
          `${rebalanced.adjustedCount} turno(s) ajustado(s) automaticamente para o limite de ${formatHoursMinutes(nextDaily)}/dia (${formatHoursMinutes(nextWeekly)}/sem).`,
        );
      } else {
        setRebalanceNotice('');
      }
      onChange({
        ...a,
        model: nextModel,
        daily_minutes: nextDaily,
        weekly_minutes: nextWeekly,
        shifts: rebalanced.shifts,
      });
    }

    function updateDailyHM(nextH: number, nextM: number) {
      const clampedH = Math.max(1, Math.min(12, nextH));
      const clampedM = Math.max(0, Math.min(59, nextM));
      const total = Math.max(60, Math.min(720, clampedH * 60 + clampedM));
      applyUnitWorkload(total, a.weekly_minutes);
    }

    function updateWeeklyHM(nextH: number, nextM: number) {
      const clampedH = Math.max(1, Math.min(60, nextH));
      const clampedM = Math.max(0, Math.min(59, nextM));
      const total = Math.max(60, Math.min(3600, clampedH * 60 + clampedM));
      applyUnitWorkload(a.daily_minutes, total);
    }

    const modelOptions: Array<{ value: SetupAnswers['model']; label: string; sub: string; defaultDaily?: number; defaultWeekly?: number }> = [
      { value: '5x2', label: 'Escala 5x2', sub: '5 dias de trabalho · 2 folgas por semana' },
      { value: '6x1', label: 'Escala 6x1', sub: '6 dias de trabalho · 1 folga por semana' },
      { value: '12x36', label: 'Escala 12x36', sub: '12h de trabalho · 36h de descanso', defaultDaily: 720, defaultWeekly: 2520 },
      { value: '4x3', label: 'Escala 4x3', sub: '4 dias de trabalho · 3 folgas por semana', defaultDaily: 540, defaultWeekly: 2160 },
      { value: 'flexible', label: 'Flexível / Mista', sub: 'Cada colaborador segue sua própria jornada' },
    ];

    const restOptions: Array<{ value: SetupAnswers['rest_mode']; label: string; sub: string }> = [
      { value: 'fixed', label: 'Duas folgas fixas', sub: 'Sempre nos mesmos dias da semana' },
      { value: 'variable', label: 'Folgas variáveis', sub: 'Alternam a cada semana conforme movimento' },
      { value: 'mixed', label: 'Uma fixa e uma variável', sub: '1 dia fixo + 1 dia rotativo' },
      { value: 'alternating_6x1_4x3', label: 'Alternado 6x1 / 4x3', sub: '1 semana trabalha 6x1, na outra 4x3 (média 5x2)' },
      { value: 'suggest', label: 'Sugerir a melhor combinação', sub: 'O sistema sugere folgas respeitando as regras configuradas' },
    ];

    return (
      <div className="space-y-6">
        <div className="border border-border rounded-lg p-4 bg-muted/20 space-y-3">
          <h4 className="text-sm font-semibold">
            1. Qual período você quer planejar primeiro?
            <HelpTip text="Recomendamos 'Mês inteiro' porque o sistema analisa as semanas em conjunto para planejar domingos e folgas." />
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
              Data de referência da semana
              <input type="date" min={SCALE_PLANNING_START} className="w-full mt-1" value={a.planning_week || ''} onChange={(e) => set('planning_week', e.target.value)} />
              <span className="block text-xs text-muted-foreground mt-1">Escolha qualquer dia do período. O cálculo e a publicação usam a semana de segunda a domingo.</span>
            </label>
          )}
        </div>

        <div className="space-y-2">
          <h4 className="text-sm font-semibold">
            2. Dias e horários de funcionamento
            <HelpTip text="Marque os dias de abertura e os horários (com intervalos, se houver). A soma semanal do funcionamento da empresa é independente da jornada de cada colaborador." />
          </h4>
          <OperatingScheduleEditor answers={a} onChange={onChange} />
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-semibold">
            3. Modelo de escala padrão e Folgas
            <HelpTip text="Escolha o modelo padrão da unidade (5x2, 6x1, 12x36, 4x3 ou flexível) e como as folgas semanais são distribuídas. Na Etapa 4 você ainda pode personalizar por colaborador." />
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {modelOptions.filter(opt => showSpecialRegimes || opt.value === '5x2' || opt.value === a.model).map((opt) => (
              <Button
                key={opt.value}
                type="button"
                variant={a.model === opt.value ? 'default' : 'outline'}
                className="h-auto py-2 px-3 whitespace-normal text-left justify-start"
                onClick={() =>
                  applyUnitWorkload(
                    opt.defaultDaily ?? a.daily_minutes,
                    opt.defaultWeekly ?? a.weekly_minutes,
                    opt.value,
                  )
                }
              >
                <div>
                  <strong className="block text-xs">{opt.label}</strong>
                  <small className="block text-[10px] opacity-80 font-normal">{opt.sub}</small>
                </div>
              </Button>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" aria-expanded={showSpecialRegimes} onClick={() => setShowSpecialRegimes(v => !v)}>{showSpecialRegimes ? 'Ocultar regimes especiais' : 'Outros regimes / acordo coletivo'}</Button>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {restOptions.filter(opt => showSpecialRegimes || opt.value !== 'alternating_6x1_4x3' || a.rest_mode === opt.value).map((opt) => (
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

          <div className="pt-2 space-y-2.5">
            <span className="text-xs font-semibold text-foreground block">
              Jornada contratual padrão da equipe:
              <HelpTip text="Jornada de referência da unidade: 42h na transição atual, 40h por opção explícita. Ao alterar, turnos acima do limite são reajustados automaticamente. Não precisa ser igual ao horário de funcionamento da empresa." />
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { label: '42h/sem · 8h 24min/dia', sub: 'Regra vigente 16/12/2026 (EC 141/2026)', weekly: 2520, daily: 504 },
                { label: '40h/sem · 8h/dia', sub: 'Opção da empresa · adoção antecipada', weekly: 2400, daily: 480 },
                ...(a.weekly_minutes === 2640
                  ? [{ label: '44h/sem · 8h 48min/dia', sub: 'Cadastro anterior / exceção em CCT', weekly: 2640, daily: 528 }]
                  : []),
              ].map((preset) => {
                const active = a.weekly_minutes === preset.weekly && a.daily_minutes === preset.daily;
                return (
                  <Button
                    key={`${preset.weekly}-${preset.daily}`}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    className="h-auto py-2 px-3 whitespace-normal text-left justify-start"
                    onClick={() => applyUnitWorkload(preset.daily, preset.weekly)}
                  >
                    <div>
                      <strong className="block text-xs">{preset.label}</strong>
                      <small className="block text-[10px] opacity-80 font-normal">{preset.sub}</small>
                    </div>
                  </Button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Contratos individuais já cadastrados não são alterados ao mudar a referência da unidade. Para ampliar turnos, revise as sugestões no planejamento.
            </p>
            {rebalanceNotice && (
              <p
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>{rebalanceNotice}</span>
              </p>
            )}
          </div>

          <details className="rounded-xl border border-border bg-muted/15 p-3 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
              Opções avançadas (ajuste fino por empresa/CCT em horas/minutos e Súmula 60 do TST)
            </summary>
            <div className="mt-3 space-y-3 pt-3 border-t border-border/60">
              <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-3 text-xs cursor-pointer">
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

              {/* Editable Hours & Minutes (no confusing decimals like 8,4!) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          </details>
        </div>
      </div>
    );
  }

  if (step === 2) {
    const fillDefaultCoverage = () => {
      const nextCoverage = a.shifts.flatMap((s) => {
        const secSched = resolveSectorOperatingSchedule(a, s.sector).schedule;
        return a.operating_days.map((day) => {
          const dayOpen = secSched.find((x) => x.day === day)?.enabled !== false;
          if (!dayOpen) return { day, shift_id: s.id, minimum: 0, ideal: 0 };
          const existing = a.coverage.find((c) => c.day === day && c.shift_id === s.id);
          return existing || { day, shift_id: s.id, minimum: 1, ideal: 1 };
        });
      });
      set('coverage', nextCoverage);
    };

    return (
      <div className="space-y-6">
        <div>
          <h4 className="text-sm font-semibold mb-2">
            1. Setores participantes
            <HelpTip text="Áreas da empresa que precisam de escala (ex.: Vendas, Caixa, Cozinha). Clique em um setor para remover ou digite para adicionar." />
          </h4>
          <Names label="Nome do setor" values={a.sectors} onChange={(v) => set('sectors', v)} suggestions={getSegmentSectorSuggestions(a.segment, a.segment_custom)} />
          <details className="mt-3 rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Horários diferentes por setor (opcional)</summary><div className="mt-3"><SectorSchedulesPanel answers={a} onChange={onChange} /></div></details>
        </div>
        <div className="border-t border-border pt-4">
          <h4 className="text-sm font-semibold mb-2">
            2. Cargos da equipe
            <HelpTip text="Funções dos colaboradores (ex.: Vendedor, Operador de Caixa, Padeiro)." />
          </h4>
          <Names label="Nome do cargo" values={a.jobs} onChange={(v) => set('jobs', v)} suggestions={getSegmentJobSuggestions(a.segment, a.segment_custom, a.jobs)} />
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
                const secSched = resolveSectorOperatingSchedule(a, s.sector).schedule;
                const isSectorOpen = (day: number) => secSched.find((x) => x.day === day)?.enabled !== false;
                const firstRow =
                  a.coverage.find((c) => c.shift_id === s.id && isSectorOpen(c.day) && (c.minimum > 0 || c.ideal > 0)) ??
                  a.coverage.find((c) => c.shift_id === s.id && isSectorOpen(c.day)) ??
                  a.coverage.find((c) => c.shift_id === s.id);
                const minVal = firstRow?.minimum ?? 1;
                const idealVal = firstRow?.ideal ?? 1;
                const updateShiftCov = (min: number, ideal: number) => {
                  const safeMin = Math.max(0, Math.min(50, min));
                  const safeIdeal = Math.max(safeMin, Math.min(50, ideal));
                  const others = a.coverage.filter((c) => c.shift_id !== s.id);
                  const rows = a.operating_days.map((day) =>
                    isSectorOpen(day)
                      ? { day, shift_id: s.id, minimum: safeMin, ideal: safeIdeal }
                      : { day, shift_id: s.id, minimum: 0, ideal: 0 },
                  );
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
                          updateShiftCov(minVal, Math.max(minVal, nextIdeal));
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
        {a.operating_days.length > 0 && (
          <details
            open={(a.period_demands?.length ?? 0) > 0}
            className="rounded-xl border border-border bg-muted/15 p-3.5"
          >
            <summary className="cursor-pointer text-sm font-semibold text-foreground select-none flex items-center justify-between gap-2">
              <span>5. Reforço por faixa horária / picos (opcional)</span>
              <span className="text-xs font-normal text-muted-foreground">
                {(a.period_demands?.length ?? 0) > 0
                  ? `${a.period_demands.length} faixa(s) configurada(s)`
                  : 'Clique para definir picos por horário'}
              </span>
            </summary>
            <div className="mt-3">
              <PeriodDemandsEditor answers={a} onChange={onChange} />
            </div>
          </details>
        )}
      </div>
    );
  }

  if (step === 3) {
    const activeEmployees = employees.filter((e) => e.active);
    const activeIdsSet = new Set(activeEmployees.map((e) => e.id));
    const selectedActiveIds = a.employee_ids.filter((id) => activeIdsSet.has(id));
    const inactiveCount = employees.length - activeEmployees.length;

    const configsFor = (ids: string[]) => {
      const configs = { ...a.employees_config };
      for (const employee of activeEmployees) {
        if (ids.includes(employee.id) && !configs[employee.id]) configs[employee.id] = employeeConfigFromCrm(a, employee);
      }
      return configs;
    };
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
          Selecione os colaboradores ativos, defina setor, regime, turno principal e clique em "Preferência de folga" apenas se alguém tiver preferência (é totalmente opcional):
          <HelpTip text="Você NÃO precisa preencher preferência de folga para ninguém. Colaboradores inativados são preservados no histórico e não aparecem para novas escalas." />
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
            { label: 'Todos ativos', ids: () => activeEmployees.map((e) => e.id) },
            { label: 'Limpar seleção', ids: () => [] as string[] },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
              onClick={() => {
                const ids = chip.ids();
                const configs = configsFor(ids);
                onChange({ ...a, employee_ids: ids, employees_config: configs, employee_shifts: linkShiftsFor(ids, configs) });
              }}
            >
              {chip.label}
            </button>
          ))}
          {selectedActiveIds.length >= 3 && (
            <button
              type="button"
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
              onClick={() => {
                const allExpanded = selectedActiveIds.every((id) => expandedEmpIds[id] === true);
                const next: Record<string, boolean> = {};
                for (const id of selectedActiveIds) next[id] = !allExpanded;
                setExpandedEmpIds(next);
              }}
            >
              {selectedActiveIds.every((id) => expandedEmpIds[id] === true) ? 'Recolher todos' : 'Expandir todos'}
            </button>
          )}
          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
            {selectedActiveIds.length} de {activeEmployees.length} ativo(s) selecionado(s)
          </span>
        </div>
        {inactiveCount > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {inactiveCount} colaborador(es) inativado(s) preservado(s) no histórico e oculto(s) de novas escalas.
          </p>
        )}
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {activeEmployees
            .filter((e) => {
              const crmMeta = extractCrmEmployeeMeta(e);
              return `${e.display_name} ${e.job_title} ${crmMeta.sector || ''}`.toLowerCase().includes(search.toLowerCase());
            })
            .map((e) => {
              const isSelected = a.employee_ids.includes(e.id);
              const crmMeta = extractCrmEmployeeMeta(e);
              const empConfig = employeeConfigFromCrm(a, e);
              const femaleSundayRule = (a.unit_rules?.sex?.[e.id] ?? crmMeta.sex) === 'F';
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
                          const configs = checked ? configsFor([e.id]) : a.employees_config;
                          const nextShifts = checked ? linkShiftsFor([e.id], configs) : a.employee_shifts;
                          onChange({ ...a, employee_ids: nextIds, employees_config: configs, employee_shifts: nextShifts });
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
                      <label className="text-xs">
                        Jornada semanal (h):
                        <input
                          type="number"
                          min={4}
                          max={60}
                          step={0.5}
                          aria-label={`Jornada semanal de ${e.display_name}`}
                          className="w-full mt-1 text-xs"
                          value={empConfig.weekly_hours}
                          onChange={(ev) => {
                            const val = Number(ev.target.value);
                            if (!Number.isFinite(val)) return;
                            const clamped = Math.max(4, Math.min(60, val));
                            set('employees_config', {
                              ...a.employees_config,
                              [e.id]: { ...empConfig, weekly_hours: clamped },
                            });
                          }}
                        />
                      </label>
                      <label className="text-xs">
                        Limite diário (h):
                        <input
                          type="number"
                          min={1}
                          max={24}
                          step={0.5}
                          aria-label={`Limite diário de ${e.display_name}`}
                          className="w-full mt-1 text-xs"
                          value={empConfig.daily_hours}
                          onChange={(ev) => {
                            const val = Number(ev.target.value);
                            if (!Number.isFinite(val)) return;
                            const clamped = Math.max(1, Math.min(24, val));
                            set('employees_config', {
                              ...a.employees_config,
                              [e.id]: { ...empConfig, daily_hours: clamped },
                            });
                          }}
                        />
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
                            checked={empConfig.sunday_rotation_1x1 === true || femaleSundayRule}
                            disabled={femaleSundayRule}
                            onChange={(ev) => {
                              const checked = ev.target.checked;
                              onChange({
                                ...a,
                                employees_config: {
                                  ...a.employees_config,
                                  [e.id]: {
                                    ...empConfig,
                                    sunday_rotation_1x1: checked,
                                  },
                                },
                              });
                            }}
                          />
                          <span className="text-foreground">
                            Folga domingo <strong>1×1</strong>{' '}
                            <span className="text-muted-foreground">{femaleSundayRule ? '(regra da ficha · altere o sexo somente no cadastro)' : '(revezamento adicional opcional)'}</span>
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
        {!activeEmployees.length && <p className="text-muted-foreground">Você pode cadastrar colaboradores ativos no CRM antes ou durante o uso.</p>}
        <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Regras especiais da unidade e convenção coletiva</summary><div className="mt-3"><ScaleUnitRulesEditor answers={a} employees={activeEmployees} onChange={onChange} /></div></details>
      </div>
    );
  }
  return null;
}
