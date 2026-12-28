import { useEffect, useMemo, useRef, useState } from 'react';
import { format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { ShieldCheck, AlertTriangle, Clock, Filter, FileText, Moon, Copy, Check, ArrowLeftRight, UserCheck, Sparkles, Users, Table2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { shiftDurationDetails, WEEK_DAYS, type SetupAnswers } from '@/lib/scale-setup';
import { evaluatePeriodDemands } from '@/lib/scale-operating-engine';
import { closedDate } from '@/lib/scale-special-dates';
import { getNationalHolidaysBR } from '@/lib/scale-holidays';
import { vacationOnDate } from '@/lib/scale-vacations';
import { analyzePlan, assignmentAllowed, approvedFullDayOff, makeAssignment, weekDates, type PlanAssignment, type PlanResult, type PlanningContext } from '@/lib/scale-planning';
import { auditUnionCompliance, calculateOvertime, type EmployeeContractRegime } from '@/lib/scale-union-compliance';
import { applySmartSwap, applySubstitute, findEligibleSubstitutes, findSmartDayOffSwaps, swapCellAssignments } from '@/lib/scale-substitutes';
import { evaluateWeeklyHoursForPeriod } from '@/lib/scale/scale-transition-rules';
import { auditScale5x2Schedule, formatMinutesHM } from '@/lib/scale-5x2-rules';
import {
  buildEmployeeScheduleSheets,
  explainPlanDistribution,
  type StrategicChangeSummary,
} from '@/lib/scale-strategy';

const DAY_SHIFT_THEMES = [
  { cell: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-950 dark:text-emerald-200 font-medium', dot: 'bg-emerald-600' },
  { cell: 'bg-sky-500/15 border-sky-500/40 text-sky-950 dark:text-sky-200 font-medium', dot: 'bg-sky-600' },
  { cell: 'bg-amber-500/15 border-amber-500/40 text-amber-950 dark:text-amber-200 font-medium', dot: 'bg-amber-600' },
  { cell: 'bg-violet-500/15 border-violet-500/40 text-violet-950 dark:text-violet-200 font-medium', dot: 'bg-violet-600' },
  { cell: 'bg-rose-500/15 border-rose-500/40 text-rose-950 dark:text-rose-200 font-medium', dot: 'bg-rose-600' },
] as const;

const NIGHT_SHIFT_THEME = {
  cell: 'bg-indigo-500/15 border-indigo-500/40 text-indigo-950 dark:text-indigo-200 font-medium',
  dot: 'bg-indigo-600',
};

function getShiftVisual(shift: SetupAnswers['shifts'][number], index: number) {
  const details = shiftDurationDetails(shift.start, shift.end, shift.pause);
  const palette = details.isNight
    ? NIGHT_SHIFT_THEME
    : (DAY_SHIFT_THEMES[index % DAY_SHIFT_THEMES.length] ?? DAY_SHIFT_THEMES[0]);
  return { ...palette, isNight: details.isNight, details };
}

export interface ScalePlanPreviewProps {
  summary: PlanResult;
  context: PlanningContext;
  monday: string;
  locked: boolean;
  published: boolean;
  datesOverride?: string[] | undefined;
  isMonthly?: boolean;
  monthLabel?: string;
  strategicChanges?: StrategicChangeSummary | undefined;
  defaultViewMode?: 'grid' | 'employee';
  onChange: (a: PlanAssignment[]) => void;
}

export default function ScalePlanPreview({
  summary,
  context: c,
  monday,
  locked,
  published,
  datesOverride,
  isMonthly = false,
  monthLabel,
  strategicChanges,
  defaultViewMode = 'grid',
  onChange,
}: ScalePlanPreviewProps) {
  const rawDates = datesOverride && datesOverride.length > 0 ? datesOverride : weekDates(monday);
  const [selectedSector, setSelectedSector] = useState('all');
  const [selectedShiftId, setSelectedShiftId] = useState('all');
  const [dayView, setDayView] = useState<'all' | 'sundays' | 'holidays'>('all');
  const [scheduleView, setScheduleView] = useState<'grid' | 'employee' | 'kanban'>(defaultViewMode);
  const [gapTarget, setGapTarget] = useState<{date:string;shiftId:string} | null>(null);
  const [showUnionAudit, setShowUnionAudit] = useState(false);
  const [mobileDate, setMobileDate] = useState<string>(() => rawDates[0] || '');
  const [copiedEmpId, setCopiedEmpId] = useState<string | null>(null);
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistMode, setAssistMode] = useState<'cover' | 'swap'>('cover');
  const [coverDate, setCoverDate] = useState<string>(() => rawDates[0] || monday);
  const [coverEmpId, setCoverEmpId] = useState<string>('');
  const [swapEmpA, setSwapEmpA] = useState<string>('');
  const [swapDateA, setSwapDateA] = useState<string>(() => rawDates[0] || monday);
  const [swapEmpB, setSwapEmpB] = useState<string>('');
  const [swapDateB, setSwapDateB] = useState<string>(() => rawDates[0] || monday);

  const assignmentIndex = useMemo(() => {
    const index = new Map<string, Map<string, PlanAssignment>>();
    for (const assignment of summary.assignments) {
      let days = index.get(assignment.employee_id);
      if (!days) { days = new Map(); index.set(assignment.employee_id, days); }
      if (!days.has(assignment.date)) days.set(assignment.date, assignment);
    }
    return index;
  }, [summary.assignments]);

  const specialDateSet = new Set([
    ...(c.answers.special_dates || []).map(d => d.date),
    ...[...new Set(rawDates.map(date => Number(date.slice(0, 4))))].flatMap(year => getNationalHolidaysBR(year).map(h => h.date)),
  ]);
  const dates = rawDates.filter((d) => {
    if (dayView === 'sundays') return new Date(`${d}T12:00:00`).getDay() === 0;
    if (dayView === 'holidays') return specialDateSet.has(d);
    return true;
  });

  const activeDay = dates.includes(mobileDate) ? mobileDate : dates[0] || '';
  const weekOf = (date: string) => format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
  const visibleWeeks = [...new Set(dates.map(weekOf))];
  const activeWeek = activeDay ? weekOf(activeDay) : '';
  const gridDates = isMonthly ? dates.filter(date => weekOf(date) === activeWeek) : dates;
  const gridDateSet = new Set(gridDates);
  const gridAnchor = useRef<HTMLDivElement>(null);
  const jumpToGrid = useRef(false);
  useEffect(() => {
    if (scheduleView === 'grid' && jumpToGrid.current) {
      jumpToGrid.current = false;
      gridAnchor.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }
  }, [scheduleView]);
  const dayCoverage = (date: string) => summary.coverage.filter(row => {
    if (row.date !== date || closedDate(c.answers, date)) return false;
    const shift = c.answers.shifts.find(sh => sh.id === row.shift_id);
    return (selectedShiftId === 'all' || row.shift_id === selectedShiftId)
      && (selectedSector === 'all' || shift?.sector.toLowerCase() === selectedSector.toLowerCase());
  });
  const isClosedDay = (date: string) => Boolean(closedDate(c.answers, date)) ||
    !c.answers.operating_days.includes((parseISO(date).getDay() + 6) % 7);
  const coverageLabel = (date: string, rows: PlanResult['coverage']) => {
    const missing = rows.reduce((total, row) => total + Math.max(0, row.minimum - row.actual), 0);
    return { missing, label: missing > 0 ? `Faltam ${missing}` : rows.length > 0 ? 'Atendido' : isClosedDay(date) ? 'Fechado' : 'Sem dados neste filtro' };
  };

  // Colaboradores da configuração
  const allEmployees = c.employees.filter((e) => e.active && c.answers.employee_ids.includes(e.id));

  // Setores disponíveis
  const availableSectors = c.answers.sectors.length > 0 ? c.answers.sectors : ['Geral'];

  // Função para obter setor do colaborador
  function getEmpSector(empId: string): string {
    const config = c.answers.employees_config?.[empId];
    return config?.sector || c.answers.sectors[0] || 'Geral';
  }

  // Filtra colaboradores pelo setor e turno selecionados
  const employees = allEmployees.filter((e) => {
    const matchesSector = selectedSector === 'all' || getEmpSector(e.id).toLowerCase() === selectedSector.toLowerCase();
    const matchesShift =
      selectedShiftId === 'all' ||
      summary.assignments.some((a) => a.employee_id === e.id && a.shift_id === selectedShiftId);
    return matchesSector && matchesShift;
  });

  // Regimes contratuais por colaborador
  const employeeRegimes: Record<string, EmployeeContractRegime> = {};
  for (const e of allEmployees) {
    const cfg = c.answers.employees_config?.[e.id];
    const isFemale = c.answers.unit_rules?.sex?.[e.id] === 'F';
    if (cfg) {
      employeeRegimes[e.id] = {
        sector: cfg.sector,
        regime: cfg.regime,
        dailyHours: cfg.daily_hours,
        weeklyHours: cfg.weekly_hours,
        sundayRotation1x1: cfg.sunday_rotation_1x1 === true || isFemale,
      };
    } else if (isFemale) {
      employeeRegimes[e.id] = {
        sector: c.answers.sectors[0] || 'Geral',
        regime: '5x2_8h24',
        dailyHours: Math.round(((c.answers.daily_minutes || 504) / 60) * 100) / 100,
        weeklyHours: Math.round(((c.answers.weekly_minutes || 2520) / 60) * 100) / 100,
        sundayRotation1x1: true,
      };
    }
  }

  // Auditoria de Conformidade CLT / Regras (sempre sobre todas as datas do período)
  const includeNightExtension = c.answers.union_cct?.apply_night_extension_sumula_60 === true;
  const unionAudit = auditUnionCompliance(
    summary.assignments.filter(a => rawDates.includes(a.date)),
    rawDates,
    allEmployees,
    employeeRegimes,
    c.rules,
    {
      timezone: c.timezone,
      alternating: c.answers.rest_mode === 'alternating_6x1_4x3',
      sundayRotationMaxWeeks: c.answers.union_cct?.sunday_rotation_max_weeks ?? 3,
      specialDates: c.answers.special_dates,
      includeNightExtension,
    },
  );

  // Cálculo de horas extras (com hora noturna reduzida, feriados 100% e domingos sem folga 100%)
  const periodAssignments = summary.assignments.filter(a => rawDates.includes(a.date));
  const overtimeReport = calculateOvertime(periodAssignments, allEmployees, employeeRegimes, c.rules, c.timezone, {
    specialDates: c.answers.special_dates,
    includeNightExtension,
    alternating: c.answers.rest_mode === 'alternating_6x1_4x3',
  });

  // Memória de cálculo auditável dos parâmetros 5x2 configurados na unidade
  const scale5x2Config = c.answers.unit_rules?.scale_5x2;
  const scale5x2Audit = scale5x2Config
    ? auditScale5x2Schedule(
        summary.assignments,
        rawDates,
        scale5x2Config,
        new Map(allEmployees.map((e) => [e.id, e.display_name])),
        c.timezone,
        c.answers.unit_rules?.sex || {},
      )
    : null;

  // Mapa visual de cada turno (cores distintas + destaque noturno)
  const shiftVisualMap = new Map(
    c.answers.shifts.map((sh, idx) => [sh.id, { shift: sh, ...getShiftVisual(sh, idx) }]),
  );

  // Resumo por colaborador no período exibido (T = trabalho, F = folga, Dom = domingos, h = horas CLT)
  const rawDateSet = new Set(rawDates);
  function getEmployeeStats(empId: string) {
    const empRows = summary.assignments.filter((a) => a.employee_id === empId && rawDateSet.has(a.date));
    const workedDateSet = new Set(empRows.map((a) => a.date));
    const workedDays = workedDateSet.size;
    let vacationDays = 0;
    let absenceDays = 0;
    let sundaysWorked = 0;
    for (const d of rawDates) {
      if (!workedDateSet.has(d)) {
        if (vacationOnDate(c.vacations || [], empId, d)) vacationDays++;
        else if (approvedFullDayOff(c, empId, d)) absenceDays++;
      }
      if (workedDateSet.has(d) && new Date(`${d}T12:00:00`).getDay() === 0) sundaysWorked++;
    }
    const offDays = Math.max(0, rawDates.length - workedDays - vacationDays - absenceDays);
    const ot = overtimeReport[empId];
    const workedHours = ot ? Math.round((ot.totalWorkedMinutes / 60) * 10) / 10 : 0;
    return { workedDays, offDays, vacationDays, absenceDays, sundaysWorked, workedHours };
  }

  async function copyIndividualWhatsApp(emp: { id: string; display_name: string }) {
    const title = isMonthly && monthLabel ? monthLabel : `Semana ${monday.split('-').reverse().join('/')}`;
    const lines = [
      `Olá ${emp.display_name}! Segue sua Escala 5x2 — ${title}:`,
      published ? 'ESCALA PUBLICADA' : 'PRÉVIA NÃO PUBLICADA — sujeita a alterações; não utilizar como escala oficial.',
      '',
      ...rawDates.map((d) => {
        const dayIdx = (new Date(`${d}T12:00:00`).getDay() + 6) % 7;
        const dayLabel = `${WEEK_DAYS[dayIdx]?.slice(0, 3)} ${d.slice(8)}/${d.slice(5, 7)}`;
        const vac = vacationOnDate(c.vacations || [], emp.id, d);
        const a = assignmentIndex.get(emp.id)?.get(d);
        const absent = approvedFullDayOff(c, emp.id, d);
        if (a && (vac || absent)) return `• ${dayLabel}: CONFLITO — turno e ${vac ? 'férias' : 'ausência aprovada'}. Confirme com o gestor.`;
        if (vac) return `• ${dayLabel}: Férias`;
        if (!a) return `• ${dayLabel}: ${approvedFullDayOff(c, emp.id, d) ? 'Ausência aprovada' : 'Folga'}`;
        const sh = c.answers.shifts.find((s) => s.id === a.shift_id);
        return `• ${dayLabel}: ${sh?.name || 'Turno'} (${formatInTimeZone(a.starts_at, c.timezone, 'HH:mm')}–${formatInTimeZone(a.ends_at, c.timezone, 'HH:mm')})`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedEmpId(emp.id);
      window.setTimeout(() => setCopiedEmpId((cur) => (cur === emp.id ? null : cur)), 2500);
    } catch {
      // ignore clipboard denial
    }
  }

  // Avaliação parametrizada da transição 44h -> 42h (16/12/2026) -> 40h (16/12/2027) considerando todas as datas do período
  const plannedWeeklyHours = Math.round(((c.answers.weekly_minutes || 2520) / 60) * 10) / 10;
  const transitionEval = evaluateWeeklyHoursForPeriod(plannedWeeklyHours, rawDates.length ? rawDates : [monday]);

  const periodDemandIssues: string[] = [];
  if ((c.answers.period_demands?.length ?? 0) > 0 && rawDates.length > 0) {
    const wkMondays = Array.from(
      new Set(rawDates.map((d) => format(startOfWeek(parseISO(d), { weekStartsOn: 1 }), 'yyyy-MM-dd'))),
    );
    for (const wkMonday of wkMondays) {
      const wkDates = weekDates(wkMonday);
      const daysToCheck = wkDates
        .map((dt, day) => ({ dt, day }))
        .filter(({ dt, day }) => rawDateSet.has(dt) && c.answers.operating_days.includes(day) && !closedDate(c.answers, dt))
        .map(({ day }) => day);
      if (daysToCheck.length > 0) {
        const deficits = evaluatePeriodDemands(c.answers, allEmployees, {
          assignments: summary.assignments,
          dates: wkDates,
          timezone: c.timezone,
          daysToCheck,
        });
        for (const d of deficits) periodDemandIssues.push(d.message);
      }
    }
  }
  const displayIssues = Array.from(new Set([...summary.issues, ...periodDemandIssues]));
  const distributionExplanation = explainPlanDistribution(summary, c, rawDates, strategicChanges, unionAudit);
  const filteredEmployeeIds = new Set(employees.map((e) => e.id));
  const employeeSheets = buildEmployeeScheduleSheets(summary.assignments, dates, c).filter((s) =>
    filteredEmployeeIds.has(s.employeeId),
  );

  // Only move a surplus assignment within the same week. Never remove another
  // minimum coverage slot, add workdays, or apply a suggestion automatically.
  const gapSuggestions = useMemo(() => {
    if (!gapTarget || locked || published) return [];
    const {date, shiftId} = gapTarget;
    const shift = c.answers.shifts.find(sh => sh.id === shiftId);
    const target = summary.coverage.find(row => row.date === date && row.shift_id === shiftId);
    if (!shift || !target || target.actual >= target.minimum) return [];
    const week = format(startOfWeek(parseISO(date), {weekStartsOn:1}), 'yyyy-MM-dd');
    const weekSet = new Set(weekDates(week));
    const adjacent = summary.assignments.filter(a => !weekSet.has(a.date));
    const ctx = {...c, existing:[...c.existing,...adjacent.map(a=>({...a,status:'published'}))]};
    const baseline = analyzePlan(summary.assignments.filter(a=>weekSet.has(a.date)),week,ctx);
    const results: {employeeId:string;from:string;rows:PlanAssignment[]}[] = [];
    for (const source of summary.assignments) {
      if (source.shift_id !== shiftId || source.date === date || !weekSet.has(source.date)) continue;
      if (!c.answers.employee_ids.includes(source.employee_id) || !c.employees.some(e=>e.id===source.employee_id&&e.active) || !c.answers.employee_shifts[source.employee_id]?.includes(shiftId)) continue;
      if (summary.assignments.some(a=>a.employee_id===source.employee_id&&a.date===date)) continue;
      const origin = baseline.coverage.find(row=>row.date===source.date&&row.shift_id===shiftId);
      if (!origin || origin.actual <= origin.minimum) continue;
      const next = makeAssignment(source.employee_id,shift,date,c.timezone);
      if (!assignmentAllowed(next,ctx) || approvedFullDayOff(c,source.employee_id,date) || vacationOnDate(c.vacations || [],source.employee_id,date)) continue;
      const rows = [...summary.assignments.filter(a=>a!==source),next];
      const after = analyzePlan(rows.filter(a=>weekSet.has(a.date)),week,ctx);
      // Coverage messages change as a deficit shrinks; compare those numerically below.
      const coverageMessages = (plan: typeof baseline) => new Set(plan.coverage
        .filter(row => row.actual < row.minimum)
        .map(row => `${row.date} · ${c.answers.shifts.find(sh => sh.id === row.shift_id)?.name}: faltam ${row.minimum-row.actual} pessoa(s) para a cobertura mínima.`));
      const beforeCoverageMessages = coverageMessages(baseline);
      const afterCoverageMessages = coverageMessages(after);
      const beforeIssues = baseline.issues.filter(issue => !beforeCoverageMessages.has(issue));
      const afterIssues = after.issues.filter(issue => !afterCoverageMessages.has(issue));
      if (afterIssues.some(issue => afterIssues.filter(x => x === issue).length > beforeIssues.filter(x => x === issue).length)) continue;
      if ((after.warnings??[]).some(w=>!(baseline.warnings??[]).some(old=>old.message===w.message&&old.severity===w.severity))) continue;
      if (after.coverage.some(row=>Math.max(0,row.minimum-row.actual)>Math.max(0,row.minimum-(baseline.coverage.find(old=>old.date===row.date&&old.shift_id===row.shift_id)?.actual??0)))) continue;
      results.push({employeeId:source.employee_id,from:source.date,rows});
      if(results.length>=5) break;
    }
    return results;
  }, [gapTarget, locked, published, c, summary]);

  return (
    <div className="space-y-4 scale-print-area">
      {/* Cabeçalho exclusivo para impressão em paisagem */}
      <div className="hidden print:block border-b border-black pb-2 mb-3">
        <h2 className="text-base font-bold">
          Escala 5x2 — {isMonthly && monthLabel ? monthLabel : `Semana ${monday.split('-').reverse().join('/')}`}
        </h2>
        <p className="text-xs">
          {published ? 'ESCALA PUBLICADA' : 'PRÉVIA NÃO PUBLICADA'} · {allEmployees.length} colaboradores · Cobertura mínima: {summary.coverage_percent}% · {Math.round((summary.total_minutes / 60) * 10) / 10}h previstas
        </p>
      </div>

      <div className="sticky top-0 z-30 bg-background/95 backdrop-blur py-2 print:hidden flex flex-wrap items-center justify-between gap-2 border-b border-border">
        <span className="font-semibold text-sm">Visualização da escala</span>
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5" role="group" aria-label="Formato de visualização da escala">
            <button
              type="button"
              aria-pressed={scheduleView === 'grid'} onClick={() => setScheduleView('grid')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition',
                scheduleView === 'grid'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Table2 className="size-3.5" />
              Grade por Dia
            </button>
            <button type="button" aria-pressed={scheduleView === 'kanban'} onClick={() => setScheduleView('kanban')} className={cn('rounded-md px-3 py-2 text-xs font-medium', scheduleView === 'kanban' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground')}>Kanban</button>
            <button
              type="button"
              aria-pressed={scheduleView === 'employee'} onClick={() => setScheduleView('employee')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition',
                scheduleView === 'employee'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Users className="size-3.5" />
              Por Colaborador
            </button>
          </div>
      </div>
      {/* Cards de Métricas Principais */}
      <div className="rounded-2xl border border-border/80 bg-card shadow-[var(--shadow-subtle)] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-border/60 overflow-hidden no-print">
        <div className="p-4 sm:p-5">
          <span className="text-xs text-muted-foreground font-medium">Cobertura Mínima</span>
          <strong className="mt-1.5 block text-2xl sm:text-3xl tracking-tight text-foreground font-semibold tabular-nums">{summary.coverage.some(row => rawDates.includes(row.date)) ? `${summary.coverage_percent}%` : '—'}</strong>
          <small className="mt-0.5 block text-[11px] text-muted-foreground">Alocações mínimas atendidas</small>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-muted-foreground font-medium">Horas Previstas</span>
          <strong className="mt-1.5 block text-2xl sm:text-3xl tracking-tight text-foreground font-semibold tabular-nums">
            {Math.round((summary.total_minutes / 60) * 10) / 10}h
          </strong>
          <small className="mt-0.5 block text-[11px] text-muted-foreground">
            {isMonthly ? 'Total do mês planejado' : 'Total da semana'} · {distributionExplanation.metrics.utilizationPercent}% aproveitamento
          </small>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-muted-foreground font-medium">Horas Extras (CCT)</span>
          <strong className={cn('mt-1.5 block text-2xl sm:text-3xl tracking-tight font-semibold tabular-nums', unionAudit.totalOvertimeHours > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground')}>
            {unionAudit.totalOvertimeHours}h
          </strong>
          <small className="mt-0.5 block text-[11px] text-muted-foreground">
            {unionAudit.totalOvertime50Hours}h (50%) · {unionAudit.totalOvertime100Hours}h (100%)
          </small>
        </div>

        <div className="p-4 sm:p-5">
          <span className="text-xs text-muted-foreground font-medium">Verificação de regras</span>
          <div className="flex items-center gap-1.5 mt-2">
            {unionAudit.isCompliant && displayIssues.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 text-primary font-semibold text-sm">
                <ShieldCheck className="size-4 shrink-0" /> Sem alertas detectados
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-destructive font-semibold text-sm">
                <AlertTriangle className="size-4 shrink-0" /> Revisão necessária
              </span>
            )}
          </div>
          <small className="block text-[11px] text-muted-foreground mt-1">Não certifica conformidade trabalhista. Revise com o RH.</small>
          <button
            type="button"
            className="text-xs text-primary hover:underline block mt-1.5 text-left font-medium"
            onClick={() => setShowUnionAudit(!showUnionAudit)}
          >
            {showUnionAudit ? 'Ocultar auditoria' : 'Ver auditoria e memória'}
          </button>
        </div>
      </div>

      {/* Diagnóstico Operacional e Por que esta Distribuição é a Mais Adequada */}
      <details
        aria-label="Diagnóstico estratégico da escala"
        className={cn(
          'rounded-xl border p-4 space-y-2.5 text-xs no-print',
          distributionExplanation.status === 'structural_deficit'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100'
            : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100',
        )}
      >
        <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer">
          <strong className="flex items-center gap-1.5 text-sm font-semibold">
            {distributionExplanation.status === 'structural_deficit' ? (
              <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            Diagnóstico da escala · {distributionExplanation.status === 'structural_deficit' ? 'Cobertura a revisar' : 'Ver detalhes'}
          </strong>
          <span className="inline-flex items-center gap-1 rounded-full border border-current/25 px-2.5 py-0.5 text-[11px] font-semibold">
            <Sparkles className="size-3" />
            {distributionExplanation.status === 'structural_deficit'
              ? 'Equipe atual · revisar cobertura'
              : 'Mínimos avaliados atendidos'}
          </span>
        </summary>
        <p className="font-medium">{distributionExplanation.headline}</p>
        <p className="opacity-90 leading-relaxed">{distributionExplanation.summary}</p>
        <div className="pt-1 border-t border-current/15 space-y-1">
          <span className="font-semibold block text-[11px] uppercase tracking-wide opacity-80">
            Como esta proposta foi avaliada
          </span>
          <ul className="list-disc pl-4 space-y-1 opacity-95">
            {distributionExplanation.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      </details>

      {/* Alerta parametrizado da Transição 5x2 (44h -> 42h -> 40h) conforme data da escala */}
      <details
        role="status"
        className={cn(
          'rounded-xl border px-3.5 py-2.5 text-xs no-print',
          transitionEval.severity === 'legal_review'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
            : 'border-border bg-muted/20 text-foreground',
        )}
      >
        <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none">
          <strong className="font-medium">
            Referência de jornada · {transitionEval.classification} · Ref. {transitionEval.referenceRule.reference_weekly_hours}h/sem ({transitionEval.referenceRule.stage_label})
          </strong>
          <span className="rounded-full border border-current/20 px-2.5 py-0.5 text-[10px] font-medium tabular-nums">
            Escala: {plannedWeeklyHours}h/sem · Início {(rawDates[0] || monday).split('-').reverse().join('/')}
          </span>
        </summary>
        <p className="mt-2 pt-2 border-t border-current/15 opacity-90">{transitionEval.message}</p>
      </details>

      {/* Painel Expansível de Auditoria de Conformidade */}
      {showUnionAudit && (
        <div className="border border-border rounded-lg p-4 bg-muted/20 space-y-3 no-print">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              Auditoria de Jornada e CLT (Escala 5x2)
            </h4>
            <span className="text-xs text-muted-foreground font-mono">
              Resultado das verificações: {unionAudit.score}%
            </span>
          </div>

          <p className="text-xs text-muted-foreground">{unionAudit.summaryMessage}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
            {unionAudit.checks.map((chk) => (
              <div
                key={chk.id}
                className={cn(
                  'p-3 rounded-md border text-xs',
                  chk.status === 'passed' && 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-300',
                  chk.status === 'warning' && 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-300',
                  chk.status === 'error' && 'bg-destructive/10 border-destructive/30 text-destructive'
                )}
              >
                <div className="flex items-center justify-between font-semibold mb-1">
                  <span>{chk.title}</span>
                  <span className="text-[10px] opacity-75 font-mono">{chk.lawArticle}</span>
                </div>
                <p className="opacity-90">{chk.description}</p>
              </div>
            ))}
          </div>

          {/* Extrato de Horas Normais, Noturnas & Extras por Colaborador (Conferência Contábil/DP) */}
          <div className="pt-3 border-t border-border space-y-2">
            <h5 className="text-xs font-semibold uppercase text-muted-foreground">
              Extrato de Conferência (Contabilidade / DP)
            </h5>
            <div className="max-h-56 overflow-y-auto divide-y divide-border/50 text-xs">
              {allEmployees.map((e) => {
                const ot = overtimeReport[e.id];
                const regH = ot ? Math.round((ot.regularMinutes / 60) * 10) / 10 : 0;
                const ot50H = ot ? Math.round((ot.overtimeWeekdayMinutes / 60) * 10) / 10 : 0;
                const ot100H = ot ? Math.round((ot.overtimeSundayMinutes / 60) * 10) / 10 : 0;
                const nightRawH = ot ? Math.round((ot.rawNightMinutes / 60) * 10) / 10 : 0;
                const nightRedH = ot ? Math.round((ot.reducedNightMinutes / 60) * 10) / 10 : 0;
                return (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>
                      <strong className="font-medium">{e.display_name}</strong>{' '}
                      <small className="text-muted-foreground">({getEmpSector(e.id)})</small>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 tabular-nums">
                      <span>Normais: {regH}h</span>
                      {nightRawH > 0 && (
                        <span className="text-indigo-700 dark:text-indigo-300">
                          Noturna: {nightRawH}h → {nightRedH}h CLT
                        </span>
                      )}
                      {ot50H > 0 && <strong className="text-amber-600 dark:text-amber-400">+{ot50H}h (50%)</strong>}
                      {ot100H > 0 && <strong className="text-destructive">+{ot100H}h (100%)</strong>}
                      {ot50H === 0 && ot100H === 0 && (
                        <span className="text-muted-foreground">sem extras</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-muted-foreground">
                Apuração de jornada prevista (escala 5x2). Não substitui ponto eletrônico (Portaria 671/2021 MTP) nem folha de pagamento/eSocial.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
                  const header = [
                    'Colaborador',
                    'Setor',
                    'Regime',
                    'Jornada_Semanal_h',
                    'Jornada_Diaria_h',
                    'Regra_Domingos_CLT_Art386',
                    'Turno_Principal',
                    'Intervalo_min',
                    'Dias_Trabalhados_Periodo',
                    'Domingos_Periodo',
                    'Horas_Previstas',
                    'Base_Legal',
                  ];
                  const rows = allEmployees.map((emp) => {
                    const reg = employeeRegimes[emp.id];
                    const st = getEmployeeStats(emp.id);
                    const primaryShiftId = c.answers.employee_shifts?.[emp.id]?.[0];
                    const primaryShift = primaryShiftId ? shiftVisualMap.get(primaryShiftId)?.shift : undefined;
                    return [
                      emp.display_name,
                      reg?.sector || c.answers.sectors[0] || 'Geral',
                      reg?.regime || '5x2_8h24',
                      reg?.weeklyHours ?? Math.round(((c.answers.weekly_minutes || 2520) / 60) * 10) / 10,
                      reg?.dailyHours ?? Math.round(((c.answers.daily_minutes || 504) / 60) * 10) / 10,
                      reg?.sundayRotation1x1 ? 'Sim (1x1 quinzenal · CLT Art. 386)' : 'Padrão',
                      primaryShift ? `${primaryShift.name} (${primaryShift.start}-${primaryShift.end})` : '—',
                      primaryShift?.pause ?? c.rules.pause,
                      st.workedDays,
                      st.sundaysWorked,
                      st.workedHours,
                      'EC 141/2026 · Liminar STF 11/12/2026 · Envio eSocial S-2206 até 15/01/2027',
                    ]
                      .map(esc)
                      .join(';');
                  });
                  const csv = '\uFEFF' + [header.map(esc).join(';'), ...rows].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `resumo-contadora-esocial-5x2-${monday}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <FileText className="size-3.5 mr-1.5" />
                Exportar p/ Contadora (eSocial · 15/01)
              </Button>
            </div>
          </div>

          {scale5x2Audit && (
            <div className="pt-3 border-t border-border space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="font-semibold uppercase text-muted-foreground">
                  Memória de Cálculo Auditável (Parâmetros 5x2)
                </h5>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  Ref. semanal: {formatMinutesHM(scale5x2Audit.weeklyReferenceMinutes)} · Ref. diária: {formatMinutesHM(scale5x2Audit.dailyReferenceMinutes)}
                </span>
              </div>

              {scale5x2Audit.shiftAudits.length > 0 && (
                <div className="max-h-52 overflow-y-auto divide-y divide-border/50 rounded-md border border-border bg-background/70 px-2.5">
                  {scale5x2Audit.shiftAudits.slice(0, 20).map((s, idx) => (
                    <div key={`${s.employeeId}-${s.date}-${idx}`} className="py-1.5 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong>
                          {s.employeeName} · {s.date} ({s.start}–{s.end})
                        </strong>
                        <span className="tabular-nums text-muted-foreground">
                          Bruta: {formatMinutesHM(s.grossMinutes)} · Intervalo:{' '}
                          {s.breakInformed && s.breakMinutes !== null ? formatMinutesHM(s.breakMinutes) : 'não informado'} · Líquida:{' '}
                          {s.netClockMinutes !== null ? formatMinutesHM(s.netClockMinutes) : 'pendente'}
                          {s.rawNightMinutes > 0 && ` · Noturna: ${formatMinutesHM(s.rawNightMinutes)} → ${formatMinutesHM(s.reducedNightMinutes)} (${s.nightAdditionalPercent}%)`}
                          {s.differenceClockMinutes !== null && s.differenceClockMinutes !== 0 && ` · Dif.: ${formatMinutesHM(s.differenceClockMinutes, true)}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {scale5x2Audit.pendingDecisions.length > 0 && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Pendências aguardando confirmação da contadora ({scale5x2Audit.pendingDecisions.length})
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {scale5x2Audit.pendingDecisions.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Barra de Filtros: Setor, Turno, Domingos e Feriados */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="size-4 text-muted-foreground" />
          <select
            aria-label="Filtrar por setor"
            className="admin-select text-xs"
            value={selectedSector}
            onChange={(e) => setSelectedSector(e.target.value)}
          >
            <option value="all">Todos os setores</option>
            {availableSectors.map((s) => (
              <option key={s} value={s}>
                {s} ({allEmployees.filter((e) => getEmpSector(e.id).toLowerCase() === s.toLowerCase()).length})
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar por turno"
            className="admin-select text-xs"
            value={selectedShiftId}
            onChange={(e) => setSelectedShiftId(e.target.value)}
          >
            <option value="all">Todos os turnos</option>
            {c.answers.shifts.map((sh) => (
              <option key={sh.id} value={sh.id}>{sh.name} ({sh.start}–{sh.end})</option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            {([
              ['all', 'Todos os dias'],
              ['sundays', 'Domingos'],
              ['holidays', 'Feriados'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`bolso-pill text-xs ${dayView === key ? 'selected' : ''}`}
                onClick={() => setDayView(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!locked && allEmployees.length >= 2 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const firstDate = rawDates[0] || monday;
                const firstScheduled = summary.assignments.find((a) => a.date === firstDate) || summary.assignments[0];
                setCoverDate(firstScheduled?.date || firstDate);
                setCoverEmpId(firstScheduled?.employee_id || allEmployees[0]?.id || '');
                setSwapEmpA(allEmployees[0]?.id || '');
                setSwapEmpB(allEmployees[1]?.id || '');
                setSwapDateA(firstDate);
                setSwapDateB(firstDate);
                setAssistOpen(true);
              }}
            >
              <ArrowLeftRight className="size-3.5 mr-1.5" />
              Cobrir falta / Trocar
            </Button>
          )}
          {c.answers.peak_hours_start && c.answers.peak_hours_end && (
            <div className="text-xs text-muted-foreground bg-muted/40 px-3 py-1.5 rounded-md flex items-center gap-1.5">
              <Clock className="size-3.5 text-primary" />
              <span>Pico informado: <strong>{c.answers.peak_hours_start} às {c.answers.peak_hours_end}</strong></span>
            </div>
          )}

        </div>
      </div>

      {/* Legenda de Cores por Turno (com intervalo intrajornada) */}
      {c.answers.shifts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]" aria-label="Legenda de turnos">
          <span className="font-semibold text-muted-foreground">Turnos:</span>
          {c.answers.shifts.map((sh) => {
            const vis = shiftVisualMap.get(sh.id);
            return (
              <span
                key={sh.id}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5',
                  vis?.cell,
                )}
              >
                <span className={cn('h-2 w-2 rounded-full', vis?.dot)} aria-hidden />
                {vis?.isNight && <Moon className="h-3 w-3" aria-label="Noturno" />}
                <span>
                  {sh.name} ({sh.start}–{sh.end}){sh.pause > 0 ? ` · interv. ${sh.pause}min` : ''}
                </span>
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-muted-foreground">
            Folga
          </span>
        </div>
      )}

      {/* As semanas limitam a visualização, não a validação nem os totais. */}
      {isMonthly && scheduleView !== 'employee' && <div className="rounded-xl border border-border bg-card p-3 space-y-2 no-print" aria-label="Visão mensal por semanas">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Semana do mês</h3><span className="text-xs text-muted-foreground">Indicadores consideram o mês inteiro</span></div>
        {visibleWeeks.length ? <div className="flex flex-wrap gap-1.5" role="group" aria-label="Selecionar semana do mês">
          {visibleWeeks.map(week => {
            const days = rawDates.filter(date => weekOf(date) === week);
            const first = dates.find(date => weekOf(date) === week) || week;
            return <button key={week} type="button" aria-pressed={week === activeWeek} onClick={() => setMobileDate(first)} className={cn('rounded-lg border px-3 py-2 text-xs font-medium tabular-nums transition', week === activeWeek ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border hover:border-primary')}>{format(parseISO(days[0] || first), 'dd/MM')} – {format(parseISO(days[days.length - 1] || first), 'dd/MM')}</button>;
          })}
        </div> : <p className="text-sm text-muted-foreground">Nenhuma data para este filtro.</p>}
      </div>}

      {scheduleView === 'kanban' && <section className="space-y-3 print:hidden rounded-xl border border-border bg-card p-3 sm:p-4" aria-label="Kanban de cobertura">
        <h3 className="text-base font-semibold">Cobertura por dia</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5" role="group" aria-label="Selecionar dia da cobertura">
          {gridDates.map(date => {
            const rows = dayCoverage(date);
            const { missing, label } = coverageLabel(date, rows);
            return <button key={date} type="button" aria-pressed={date === activeDay} onClick={() => setMobileDate(date)} className={cn('min-w-0 rounded-lg border bg-background p-2.5 text-left transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', date === activeDay && 'border-primary ring-1 ring-primary')}>
              <span className="block text-xs text-muted-foreground">{['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][parseISO(date).getDay()]}</span>
              <strong className="block text-lg font-semibold tabular-nums">{format(parseISO(date),'dd/MM')}</strong>
              <span className={cn('block text-xs font-medium', missing ? 'text-destructive' : rows.length ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}>{label}</span>
            </button>;
          })}
        </div>
        {(() => {
          const date = activeDay;
          if (!date) return <p className="text-sm text-muted-foreground">Nenhuma data neste filtro.</p>;
          const rows = dayCoverage(date);
          const { missing, label } = coverageLabel(date, rows);
          const cards = rows.map(row => ({row, shift: c.answers.shifts.find(sh => sh.id === row.shift_id), actual: row.actual}));
          if (!rows.length) return <p className="rounded-lg border p-3 text-sm text-muted-foreground">{label} · {format(parseISO(date), 'dd/MM/yyyy')}</p>;
          return <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold text-sm">{format(parseISO(date),'dd/MM/yyyy')} · {rows.length} turno(s)</h4><span className={cn('text-xs font-medium', missing ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400')}>{missing ? `${missing} alocação(ões) em aberto` : 'Todos os turnos exibidos atendidos'}</span></div>
            <div className={cn('grid grid-cols-1 gap-3', missing > 0 && cards.some(card => card.actual >= card.row.minimum) && 'md:grid-cols-2')}>
              {[{title:'Precisa de cobertura', deficit:true},{title:'Cobertura mínima atendida',deficit:false}].map(lane => {
                const items = cards.filter(card => (card.actual < card.row.minimum) === lane.deficit);
                if (!items.length) return null;
                return <div key={lane.title} className={cn('rounded-lg border p-2.5 space-y-2', lane.deficit ? 'border-destructive/25 bg-destructive/5' : 'border-emerald-500/25 bg-emerald-500/5')}>
                  <h4 className="flex items-center justify-between gap-2 text-sm font-semibold"><span>{lane.title}</span><span className="rounded-full bg-background border px-2 py-0.5 tabular-nums">{items.length}</span></h4>
                  <div className={cn('grid gap-2', missing === 0 && 'sm:grid-cols-2 lg:grid-cols-3')}>
                    {items.map(({row,shift,actual}) => <div key={row.shift_id} className="rounded-lg border border-border bg-card p-3 space-y-1.5">
                      <strong className="block text-sm">{shift?.name || 'Turno'}</strong>
                      <p className="text-xs text-muted-foreground">{shift?.sector} · {shift?.start}–{shift?.end}</p>
                      <p className={cn('text-sm font-medium',lane.deficit ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400')}>{actual} de {row.minimum} pessoas · {lane.deficit ? 'Faltam ' + (row.minimum - actual) : 'Mínimo atendido'}</p>
                      {!locked && !published && <div className="flex flex-wrap gap-1.5">
                        {lane.deficit && <Button size="sm" onClick={()=>setGapTarget({date,shiftId:row.shift_id})}>Sugerir troca com a Tina</Button>}
                        <Button size="sm" variant="outline" onClick={() => { setMobileDate(date); jumpToGrid.current = true; setScheduleView('grid'); }}>Editar na grade</Button>
                      </div>}
                    </div>)}
                  </div>
                </div>;
              })}
            </div>
          </div>;
        })()}
      </section>}

      <div ref={gridAnchor} className="scroll-mt-20" />
      {/* Visão Completa Organizada por Colaborador (Entrada, Saída, Intervalo, Dias Trabalhados e Folgas) */}
      {scheduleView === 'employee' && (
        <div className="space-y-3" aria-label="Escala organizada por colaborador">
          {employeeSheets.length === 0 ? (
            <p className="text-xs text-muted-foreground p-4 border border-border rounded-lg">
              Nenhum colaborador encontrado para os filtros selecionados.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {employeeSheets.map((sheet) => {
                const empObj = allEmployees.find((e) => e.id === sheet.employeeId);
                return (
                  <article
                    key={sheet.employeeId}
                    className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-[var(--shadow-subtle)]"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-2.5">
                      <div className="min-w-0">
                        <h4 className="font-semibold text-sm text-foreground truncate">{sheet.displayName}</h4>
                        <p className="text-[11px] text-muted-foreground">
                          {sheet.sector} · {sheet.regimeLabel}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                          {Math.round((sheet.totalNetMinutes / 60) * 10) / 10}h · {sheet.utilizationPercent}%
                        </span>
                        {empObj && (
                          <button
                            type="button"
                            onClick={() => void copyIndividualWhatsApp(empObj)}
                            title={`Copiar escala individual de ${sheet.displayName}`}
                            aria-label={`Copiar escala de ${sheet.displayName}`}
                            className="no-print rounded border border-border/70 p-1 text-muted-foreground hover:border-primary hover:text-foreground"
                          >
                            {copiedEmpId === sheet.employeeId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                        <span className="block text-muted-foreground">Entrada / Saída</span>
                        <strong className="font-mono text-foreground">
                          {sheet.typicalEntry}–{sheet.typicalExit}
                        </strong>
                      </div>
                      <div className="rounded-lg bg-muted/40 px-2.5 py-1.5">
                        <span className="block text-muted-foreground">Intervalo</span>
                        <strong className="text-foreground">
                          {sheet.typicalBreakMinutes > 0 ? `${sheet.typicalBreakMinutes} min` : 'Sem pausa'}
                        </strong>
                      </div>
                      <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5">
                        <span className="block text-emerald-800 dark:text-emerald-300">Dias trabalhados</span>
                        <strong className="text-emerald-950 dark:text-emerald-200">{sheet.workedDaysCount} dia(s)</strong>
                      </div>
                      <div className="rounded-lg bg-sky-500/10 px-2.5 py-1.5">
                        <span className="block text-sky-800 dark:text-sky-300">Dias de folga</span>
                        <strong className="text-sky-950 dark:text-sky-200">
                          {sheet.offDaysCount} dia(s){sheet.vacationDaysCount > 0 ? ` · ${sheet.vacationDaysCount} férias` : ''}{sheet.absenceDaysCount > 0 ? ` · ${sheet.absenceDaysCount} ausência(s)` : ''}
                        </strong>
                      </div>
                    </div>

                    {/* Dias Trabalhados detalhados */}
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Jornada detalhada (Entrada · Saída · Intervalo)
                      </span>
                      {sheet.workedDays.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Nenhum turno escalado no período.</p>
                      ) : (
                        <div className="divide-y divide-border/50 rounded-lg border border-border/70 text-xs max-h-56 overflow-y-auto">
                          {sheet.workedDays.map((wd) => (
                            <div
                              key={`${sheet.employeeId}-${wd.date}`}
                              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground min-w-16">{wd.dayLabel}</span>
                                <span className="text-muted-foreground">{wd.shiftName}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                                <span className="font-semibold text-foreground">
                                  {wd.entryTime} → {wd.exitTime}
                                </span>
                                <span className="text-muted-foreground">
                                  Interv.: {wd.breakWindow}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Dias de Folga */}
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Folgas, férias e ausências
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {sheet.offDays.length === 0 ? (
                          <span className="text-[11px] text-muted-foreground">Nenhuma folga no filtro exibido.</span>
                        ) : (
                          sheet.offDays.map((od) => (
                            <span
                              key={`${sheet.employeeId}-off-${od.date}`}
                              className={cn(
                                'rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                                od.reason === 'ferias'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                  : 'border-border bg-muted/50 text-muted-foreground',
                              )}
                            >
                              {od.dayLabel} · {od.reason === 'ferias' ? 'Férias' : od.reason === 'fechado' ? 'Unidade fechada' : od.reason === 'ausencia' ? 'Ausência aprovada' : 'Folga'}
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Visão Mobile em Cards por Dia (< 640px) */}
      <div className={cn('space-y-3 no-print', scheduleView === 'grid' ? 'block sm:hidden' : 'hidden')}>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Selecionar dia da escala">
          {gridDates.map((d) => {
            const activeDay = dates.includes(mobileDate) ? mobileDate : (dates[0] || '');
            const dayIndex = (new Date(d + 'T12:00:00').getDay() + 6) % 7;
            const isSelected = activeDay === d;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setMobileDate(d)}
                className={cn(
                  'shrink-0 rounded-lg border px-2.5 py-1.5 text-center text-xs transition',
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : 'border-border bg-card text-foreground',
                )}
              >
                <span className="block uppercase text-[10px]">{WEEK_DAYS[dayIndex]?.slice(0, 3)}</span>
                <span>{d.slice(8)}/{d.slice(5, 7)}</span>
              </button>
            );
          })}
        </div>
        {(() => {
          const activeDay = dates.includes(mobileDate) ? mobileDate : (dates[0] || '');
          if (!activeDay) return <p className="text-xs text-muted-foreground">Nenhuma data para o filtro selecionado.</p>;
          const dayCoverageRows = dayCoverage(activeDay);
          return (
            <div className="space-y-2">
              {dayCoverageRows.length > 0 && (
                <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-muted/30 p-2 text-[11px]">
                  {dayCoverageRows.map((row) => {
                    const actual = row.actual;
                    const shiftName = c.answers.shifts.find((s) => s.id === row.shift_id)?.name || 'Turno';
                    const ok = actual >= row.minimum;
                    return (
                      <span
                        key={row.shift_id}
                        className={cn(
                          'rounded-full px-2 py-0.5 font-semibold',
                          ok ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' : 'bg-destructive/15 text-destructive',
                        )}
                      >
                        {shiftName}: {actual}/{row.minimum}
                      </span>
                    );
                  })}
                </div>
              )}
              {employees.map((e) => {
                const a = assignmentIndex.get(e.id)?.get(activeDay);
                const vacation = vacationOnDate(c.vacations || [], e.id, activeDay);
                const absence = approvedFullDayOff(c, e.id, activeDay);
                const stats = getEmployeeStats(e.id);
                const shiftVis = a ? shiftVisualMap.get(a.shift_id) : undefined;
                return (
                  <div key={e.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <strong className="block text-sm font-medium text-foreground truncate">{e.display_name}</strong>
                        <span className="block text-[11px] text-muted-foreground">
                          {getEmpSector(e.id)} · {stats.workedDays}T · {stats.offDays}F{stats.absenceDays > 0 ? ` · ${stats.absenceDays} ausência(s)` : ''}
                          {stats.sundaysWorked > 0 ? ` · ${stats.sundaysWorked} Dom` : ''} · {stats.workedHours}h
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void copyIndividualWhatsApp(e)}
                          title={`Copiar escala individual de ${e.display_name}`}
                          aria-label={`Copiar escala de ${e.display_name}`}
                          className="rounded border border-border p-1 text-muted-foreground hover:text-foreground"
                        >
                          {copiedEmpId === e.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', vacation ? 'bg-amber-500/15 text-amber-600' : shiftVis ? shiftVis.cell : 'bg-muted text-muted-foreground')}>
                          {a && (vacation || absence) ? 'Turno em conflito' : vacation ? 'Férias' : absence ? 'Ausência aprovada' : a ? (shiftVis?.isNight ? 'Noturno' : 'Escalado') : 'Folga'}
                        </span>
                      </div>
                    </div>
                    <select
                      disabled={locked || ((!a) && (Boolean(vacation) || absence))}
                      aria-label={`${e.display_name} em ${activeDay}`}
                      className="admin-select w-full text-xs"
                      value={a?.shift_id || ''}
                      onChange={(v) => {
                        const shift = c.answers.shifts.find((s) => s.id === v.target.value);
                        const rows = summary.assignments.filter((x) => !(x.employee_id === e.id && x.date === activeDay));
                        onChange(shift ? [...rows, makeAssignment(e.id, shift, activeDay, c.timezone)] : rows);
                      }}
                    >
                      <option value="">{vacation ? 'Férias' : absence ? 'Ausência aprovada' : 'Folga'}</option>
                      {c.answers.shifts
                        .filter(
                          (s) =>
                            s.id === a?.shift_id || (!(vacation || absence) && (
                            !c.answers.employee_shifts[e.id]?.length ||
                            c.answers.employee_shifts[e.id]?.includes(s.id))),
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.start}–{s.end} · {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Tabela de Escala Interativa (Desktop / Tablet com rolagem e impressão paisagem) */}
      <div className={cn('print:block scale-crm-table overflow-auto max-h-[70vh] print:max-h-none print:overflow-visible border border-border rounded-lg', scheduleView === 'grid' ? 'hidden sm:block' : 'hidden')}>
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-20 bg-background">
            <tr className="bg-muted/40">
              <th className="sticky left-0 bg-muted/90 backdrop-blur z-10 min-w-36 sm:min-w-52 px-3 py-2 text-left font-semibold">
                Colaborador / Resumo
              </th>
              {dates.map((d) => {
                const dayIndex = (new Date(d + 'T12:00:00').getDay() + 6) % 7;
                const isSunday = dayIndex === 6;
                const isSaturday = dayIndex === 5;
                return (
                  <th
                    key={d}
                    className={cn(
                      'min-w-36 text-center px-2 py-2 font-medium',
                      !gridDateSet.has(d) && 'hidden print:table-cell',
                      isSunday && 'bg-red-500/10 text-red-600 dark:text-red-400',
                      isSaturday && 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                    )}
                  >
                    <span className="block text-xs font-semibold uppercase">{WEEK_DAYS[dayIndex]?.slice(0, 3)}</span>
                    <small className="block text-[11px] opacity-80">{d.slice(8)}/{d.slice(5, 7)}</small>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {employees.map((e) => {
              const sector = getEmpSector(e.id);
              const stats = getEmployeeStats(e.id);
              return (
                <tr key={e.id} className="hover:bg-muted/20 border-b border-border">
                  <td className="sticky left-0 bg-background/95 backdrop-blur z-10 px-3 py-2">
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <strong className="block font-medium truncate">{e.display_name}</strong>
                        <span className="block text-[11px] text-muted-foreground">{sector}</span>
                        <span className="block text-[10px] font-mono text-muted-foreground mt-0.5">
                          {stats.workedDays}T · {stats.offDays}F{stats.absenceDays > 0 ? ` · ${stats.absenceDays} ausência(s)` : ''}
                          {stats.sundaysWorked > 0 ? ` · ${stats.sundaysWorked} Dom` : ''} · {stats.workedHours}h
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyIndividualWhatsApp(e)}
                        title={`Copiar escala individual de ${e.display_name} para WhatsApp`}
                        aria-label={`Copiar escala de ${e.display_name}`}
                        className="no-print shrink-0 rounded border border-border/70 p-1 text-muted-foreground transition hover:border-primary hover:text-foreground"
                      >
                        {copiedEmpId === e.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </td>
                  {dates.map((date) => {
                    const a = assignmentIndex.get(e.id)?.get(date);
                    const vacation = vacationOnDate(c.vacations || [], e.id, date);
                    const absence = approvedFullDayOff(c, e.id, date);
                    const isOff = !a && !vacation && !absence;
                    const shiftVis = a ? shiftVisualMap.get(a.shift_id) : undefined;
                    const assignedShift = shiftVis?.shift;

                    return (
                      <td key={date} className={cn("p-1 text-center align-top", !gridDateSet.has(date) && "hidden print:table-cell")}>
                        <span className="hidden print:block text-[9px] leading-tight font-medium">
                          {a && (vacation || absence)
                            ? 'Turno em conflito com ausência/férias'
                            : vacation
                            ? 'Férias'
                            : a
                            ? `${formatInTimeZone(a.starts_at, c.timezone, 'HH:mm')}–${formatInTimeZone(a.ends_at, c.timezone, 'HH:mm')} · ${assignedShift?.name || 'Turno'}`
                            : absence ? 'Ausência aprovada' : 'Folga'}
                        </span>
                        <select
                          disabled={locked || ((!a) && (Boolean(vacation) || absence))}
                          aria-label={`${e.display_name} em ${date}`}
                          className={cn(
                            'text-xs w-full rounded border px-1.5 py-1 transition-colors tabular-nums',
                            isOff && 'bg-muted/50 text-muted-foreground border-transparent',
                            a && (shiftVis?.cell || 'bg-primary/10 border-primary/30 text-primary font-medium'),
                            (vacation || absence) && 'bg-amber-500/10 border-amber-500/30 text-amber-600'
                          )}
                          value={a?.shift_id || ''}
                          onChange={(v) => {
                            const selectedId = v.target.value;
                            if (selectedId === (a?.shift_id || '')) return;
                            const shift = c.answers.shifts.find((s) => s.id === selectedId);
                            if (selectedId && !shift) return;
                            const rows = summary.assignments.filter(
                              (x) => !(x.employee_id === e.id && x.date === date)
                            );
                            onChange(shift ? [...rows, makeAssignment(e.id, shift, date, c.timezone)] : rows);
                          }}
                        >
                          <option value="">{vacation ? 'Férias' : absence ? 'Ausência aprovada' : 'Folga'}</option>
                          {a && !assignedShift && <option value={a.shift_id}>{formatInTimeZone(a.starts_at, c.timezone, 'HH:mm')}–{formatInTimeZone(a.ends_at, c.timezone, 'HH:mm')} · Turno não cadastrado</option>}
                          {c.answers.shifts
                            .filter(
                              (s) =>
                                s.id === a?.shift_id || (!(vacation || absence) && (
                                !c.answers.employee_shifts[e.id]?.length ||
                                c.answers.employee_shifts[e.id]?.includes(s.id))),
                            )
                            .map((s) => {
                              const vis = shiftVisualMap.get(s.id);
                              return (
                                <option key={s.id} value={s.id}>
                                  {a && s.id === a.shift_id ? `${formatInTimeZone(a.starts_at, c.timezone, 'HH:mm')}–${formatInTimeZone(a.ends_at, c.timezone, 'HH:mm')}` : `${s.start}–${s.end}`} · {s.name}{vis?.isNight ? ' · Noturno' : ''}
                                </option>
                              );
                            })}
                        </select>
                        {a && (vacation || absence) && (
                          <span role="status" className="no-print block text-[10px] font-semibold text-destructive mt-0.5">Conflito com férias/ausência</span>
                        )}
                        {assignedShift && (
                          <span className="no-print block text-[10px] text-muted-foreground truncate mt-0.5 px-0.5">
                            {assignedShift.name}
                            {assignedShift.pause > 0 ? ` · ${assignedShift.pause}m` : ''}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot aria-label="Cobertura por dia e turno">
            <tr className="bg-muted/40 border-t-2 border-border">
              <th className="sticky left-0 bg-muted/95 backdrop-blur z-10 px-3 py-2 text-left text-xs font-semibold">
                Cobertura (real / mín.)
              </th>
              {dates.map((date) => {
                const covRows = dayCoverage(date);
                const dayTotalPeople = new Set(
                  summary.assignments.filter((a) => a.date === date).map((a) => a.employee_id),
                ).size;
                return (
                  <td key={date} className={cn("px-1.5 py-1.5 align-top", !gridDateSet.has(date) && "hidden print:table-cell")}>
                    {covRows.length === 0 ? (
                      <span className="block text-center text-[10px] text-muted-foreground">{coverageLabel(date, covRows).label}</span>
                    ) : (
                      <div className="space-y-1">
                        {covRows.map((row) => {
                          const actual = row.actual;
                          const sh = c.answers.shifts.find((s) => s.id === row.shift_id);
                          const shortName = (sh?.name || 'Turno').slice(0, 10);
                          const met = actual >= row.minimum;
                          return (
                            <div
                              key={row.shift_id}
                              title={`${sh?.name || 'Turno'} (${sh ? `${sh.start}–${sh.end}` : ''}): ${actual} escalado(s) / mínimo ${row.minimum}`}
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-mono text-center leading-tight',
                                met
                                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-destructive/15 text-destructive font-bold',
                              )}
                            >
                              {!met && !locked && !published ? <button type="button" className="w-full cursor-pointer underline underline-offset-2" aria-label={`Sugerir cobertura para ${sh?.name || 'Turno'} em ${date}`} onClick={()=>setGapTarget({date,shiftId:row.shift_id})}>{shortName} {actual}/{row.minimum}</button> : <span className="block truncate">{shortName} {actual}/{row.minimum}</span>}
                              {sh && (
                                <span className="block text-[9px] opacity-80 tabular-nums">
                                  {sh.start}–{sh.end}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        <span className="block text-center text-[9px] text-muted-foreground font-medium pt-0.5 tabular-nums">
                          {dayTotalPeople} pessoa{dayTotalPeople === 1 ? '' : 's'} no dia
                        </span>
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      <section className="space-y-3" aria-label="Central de pendências da escala">
        <div><h3 className="text-lg font-semibold">Central de pendências</h3><p className="text-sm text-muted-foreground">Revise os problemas por prioridade. Os cartões refletem a análise de toda a escala, mesmo com filtros ativos.</p></div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {[
            { title: 'Ajustar antes de publicar', rows: [...displayIssues, ...(summary.warnings ?? []).filter(w => w.severity === 'block').map(w => w.message)], tone: 'border-destructive/40', empty: 'Nenhum bloqueio identificado nesta análise.' },
            { title: 'Revisar regras legais', rows: (summary.warnings ?? []).filter(w => w.severity === 'legal').map(w => w.message), tone: 'border-amber-500/40', empty: 'Nenhum alerta legal identificado nesta análise.' },
            { title: 'Atenção operacional', rows: (summary.warnings ?? []).filter(w => w.severity === 'operational').map(w => w.message), tone: 'border-border', empty: 'Nenhum aviso operacional identificado nesta análise.' },
          ].map(lane => {
            const rows = Array.from(new Set(lane.rows));
            return <section key={lane.title} className={cn('min-w-0 rounded-xl border bg-muted/20 p-3 space-y-3', lane.tone)}>
              <h4 className="flex items-center justify-between gap-2 text-sm font-semibold">{lane.title}<span className="rounded-full bg-background px-2 py-1 tabular-nums">{rows.length}</span></h4>
              {!rows.length && <p className="text-sm text-muted-foreground">{lane.empty}</p>}
              {rows.slice(0, 4).map(message => <div key={message} className="rounded-lg border border-border bg-card p-3 text-sm break-words">{message}</div>)}
              {rows.length > 4 && <details><summary className="cursor-pointer py-2 text-sm font-medium">Ver mais {rows.length - 4}</summary><div className="max-h-64 overflow-y-auto space-y-2">{rows.slice(4).map(message => <div key={message} className="rounded-lg border border-border bg-card p-3 text-sm break-words">{message}</div>)}</div></details>}
            </section>;
          })}
        </div>
      </section>

      {/* Preferências de folga atendidas */}
      <details className="border border-border rounded-lg p-4 bg-muted/10 space-y-2">
        <summary className="font-medium cursor-pointer text-sm">Preferências individuais de folga</summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {summary.preferences
            .filter((p) => p.requested.length > 0)
            .map((p, idx) => {
              const emp = allEmployees.find((e) => e.id === p.employee_id);
              return (
                <div key={`${p.employee_id}-${idx}`} className="p-2 border border-border/60 rounded bg-background">
                  <strong>{emp?.display_name}</strong>: {p.met ? (
                    <span className="text-emerald-500 font-medium"> Preferência atendida</span>
                  ) : (
                    <span className="text-amber-500 font-medium"> Ajustada pela cobertura da jornada</span>
                  )}
                  <span className="block text-muted-foreground text-[11px] mt-0.5">
                    Folgas na escala: {p.off.map((d) => WEEK_DAYS[d]).join(', ') || 'Nenhuma'}
                  </span>
                </div>
              );
            })}
        </div>
      </details>

      {published && (
        <Button variant="outline" className="w-full sm:w-auto" disabled>
          Versão publicada
        </Button>
      )}

      <Dialog open={assistOpen} onOpenChange={setAssistOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Cobrir falta ou trocar turno</DialogTitle>
            <DialogDescription>
              Encontre quem pode cobrir uma falta/atestado respeitando 11h, 35h de DSR e férias, ou troque dois turnos em 1 clique.
            </DialogDescription>
          </DialogHeader>

          <div className="inline-flex w-full rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setAssistMode('cover')}
              className={cn(
                'flex-1 rounded-lg py-1.5 px-3 text-xs font-medium transition',
                assistMode === 'cover' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <UserCheck className="inline h-3.5 w-3.5 mr-1.5" />
              Cobrir falta / atestado
            </button>
            <button
              type="button"
              onClick={() => setAssistMode('swap')}
              className={cn(
                'flex-1 rounded-lg py-1.5 px-3 text-xs font-medium transition',
                assistMode === 'swap' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ArrowLeftRight className="inline h-3.5 w-3.5 mr-1.5" />
              Trocar 2 colaboradores
            </button>
          </div>

          {assistMode === 'cover' ? (
            (() => {
              const scheduledOnDate = summary.assignments.filter((a) => a.date === coverDate);
              const target =
                scheduledOnDate.find((a) => a.employee_id === coverEmpId) || scheduledOnDate[0] || null;
              const targetShift = target ? c.answers.shifts.find((s) => s.id === target.shift_id) : null;
              const substitutes = target ? findEligibleSubstitutes(target, summary.assignments, c, true) : [];
              const smartSwaps = target
                ? findSmartDayOffSwaps(target, summary.assignments, c, true).filter((p) => p.kind === 'day_off_swap')
                : [];
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="text-xs font-medium text-foreground">
                      Data da ausência
                      <select
                        className="admin-select w-full mt-1 text-xs"
                        value={coverDate}
                        onChange={(ev) => {
                          const nextDate = ev.target.value;
                          setCoverDate(nextDate);
                          const firstOnDay = summary.assignments.find((a) => a.date === nextDate);
                          setCoverEmpId(firstOnDay?.employee_id || '');
                        }}
                      >
                        {rawDates.map((d) => {
                          const idx = (new Date(`${d}T12:00:00`).getDay() + 6) % 7;
                          return (
                            <option key={d} value={d}>
                              {WEEK_DAYS[idx]?.slice(0, 3)} {d.slice(8)}/{d.slice(5, 7)}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                    <label className="text-xs font-medium text-foreground">
                      Quem vai faltar?
                      <select
                        className="admin-select w-full mt-1 text-xs"
                        value={target?.employee_id || ''}
                        disabled={scheduledOnDate.length === 0}
                        onChange={(ev) => setCoverEmpId(ev.target.value)}
                      >
                        {scheduledOnDate.length === 0 ? (
                          <option value="">Ninguém escalado neste dia</option>
                        ) : (
                          scheduledOnDate.map((a) => {
                            const emp = allEmployees.find((e) => e.id === a.employee_id);
                            const sh = c.answers.shifts.find((s) => s.id === a.shift_id);
                            return (
                              <option key={`${a.employee_id}-${a.shift_id}`} value={a.employee_id}>
                                {emp?.display_name || 'Colaborador'} · {sh ? `${sh.name} (${sh.start}–${sh.end})` : 'Turno'}
                              </option>
                            );
                          })
                        )}
                      </select>
                    </label>
                  </div>

                  {target && targetShift && smartSwaps.length > 0 && (
                    <div className="space-y-2">
                      <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Trocas de folga sem horas extras na simulação:
                      </span>
                      <div className="divide-y divide-border rounded-xl border border-emerald-500/30 bg-emerald-500/5 max-h-48 overflow-y-auto">
                        {smartSwaps.map((prop) => (
                          <div key={prop.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                            <div className="min-w-0">
                              <strong className="block font-medium text-foreground truncate">{prop.substituteName}</strong>
                              <span className="block text-[11px] text-muted-foreground">{prop.summary}</span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 px-2.5 text-xs shrink-0"
                              onClick={() => {
                                onChange(applySmartSwap(summary.assignments, prop, c));
                                setAssistOpen(false);
                              }}
                            >
                              Aplicar troca
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {target && targetShift && (
                    <div className="space-y-2">
                      <span className="block text-[11px] font-medium text-muted-foreground">
                        Coberturas diretas avaliadas para {targetShift.name} ({targetShift.start}–{targetShift.end}):
                      </span>
                      <div className="divide-y divide-border rounded-xl border border-border bg-card max-h-64 overflow-y-auto">
                        {substitutes.map((cand) => (
                          <div key={cand.employeeId} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                            <div className="min-w-0">
                              <strong className="block font-medium text-foreground truncate">{cand.displayName}</strong>
                              <span className="block text-[11px] text-muted-foreground">
                                {cand.eligible
                                  ? cand.generatesOvertime
                                    ? `Permitido · pode gerar HE (${Math.round((cand.weeklyMinutesAfter / 60) * 10) / 10}h/sem)`
                                    : `Recomendado · sem HE (${Math.round((cand.weeklyMinutesAfter / 60) * 10) / 10}h/sem)`
                                  : cand.reason}
                              </span>
                            </div>
                            {cand.eligible ? (
                              <Button
                                type="button"
                                size="sm"
                                variant={cand.generatesOvertime ? 'outline' : 'default'}
                                className="h-7 px-2.5 text-xs shrink-0"
                                onClick={() => {
                                  onChange(applySubstitute(summary.assignments, target, cand.employeeId, c));
                                  setAssistOpen(false);
                                }}
                              >
                                Substituir
                              </Button>
                            ) : (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground shrink-0">
                                Impedido
                              </span>
                            )}
                          </div>
                        ))}
                        {substitutes.length === 0 && (
                          <p className="p-3 text-xs text-muted-foreground">Nenhum outro colaborador ativo disponível.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="text-xs font-medium text-foreground">
                  Colaborador A
                  <select className="admin-select w-full mt-1 text-xs" value={swapEmpA} onChange={(e) => setSwapEmpA(e.target.value)}>
                    {allEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.display_name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-foreground">
                  Data A
                  <select className="admin-select w-full mt-1 text-xs" value={swapDateA} onChange={(e) => setSwapDateA(e.target.value)}>
                    {rawDates.map((d) => {
                      const idx = (new Date(`${d}T12:00:00`).getDay() + 6) % 7;
                      return (
                        <option key={d} value={d}>
                          {WEEK_DAYS[idx]?.slice(0, 3)} {d.slice(8)}/{d.slice(5, 7)}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="text-xs font-medium text-foreground">
                  Colaborador B
                  <select className="admin-select w-full mt-1 text-xs" value={swapEmpB} onChange={(e) => setSwapEmpB(e.target.value)}>
                    {allEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.display_name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-foreground">
                  Data B
                  <select className="admin-select w-full mt-1 text-xs" value={swapDateB} onChange={(e) => setSwapDateB(e.target.value)}>
                    {rawDates.map((d) => {
                      const idx = (new Date(`${d}T12:00:00`).getDay() + 6) % 7;
                      return (
                        <option key={d} value={d}>
                          {WEEK_DAYS[idx]?.slice(0, 3)} {d.slice(8)}/{d.slice(5, 7)}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>
              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={!swapEmpA || !swapEmpB || (swapEmpA === swapEmpB && swapDateA === swapDateB)}
                onClick={() => {
                  onChange(swapCellAssignments(summary.assignments, swapEmpA, swapDateA, swapEmpB, swapDateB, c));
                  setAssistOpen(false);
                }}
              >
                <ArrowLeftRight className="size-3.5 mr-1.5" />
                Trocar turnos agora
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(gapTarget)} onOpenChange={open=>{if(!open)setGapTarget(null);}}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Tina · Sugestões de cobertura</DialogTitle><DialogDescription>{gapTarget && `${c.answers.shifts.find(sh=>sh.id===gapTarget.shiftId)?.name || 'Turno'} · ${format(parseISO(gapTarget.date),'dd/MM/yyyy')}`}</DialogDescription></DialogHeader>
          <p className="text-sm text-muted-foreground">Buscamos mover um turno excedente da mesma semana, sem criar nova falta de cobertura ou novos alertas na análise semanal.</p>
          {!gapSuggestions.length && <p className="rounded-lg border p-3 text-sm">Nenhuma troca simples encontrada com estes critérios. Revise a equipe ou use a ferramenta de troca manual.</p>}
          {gapSuggestions.map(proposal=><div key={proposal.employeeId+proposal.from} className="rounded-xl border p-3 space-y-2">
            <strong>{c.employees.find(e=>e.id===proposal.employeeId)?.display_name}</strong>
            <p className="text-sm">Mover turno de {format(parseISO(proposal.from),'dd/MM')} para {gapTarget && format(parseISO(gapTarget.date),'dd/MM')}.</p>
            <Button disabled={locked||published} onClick={()=>{onChange(proposal.rows);setGapTarget(null);}}>Aplicar ao rascunho</Button>
          </div>)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
