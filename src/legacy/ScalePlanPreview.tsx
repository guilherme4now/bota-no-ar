import { useState } from 'react';
import { ShieldCheck, AlertTriangle, Clock, Users, Calendar, Filter, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS } from '@/lib/scale-setup';
import { vacationOnDate } from '@/lib/scale-vacations';
import { makeAssignment, weekDates, type PlanAssignment, type PlanResult, type PlanningContext } from '@/lib/scale-planning';
import { auditUnionCompliance, calculateOvertime, type EmployeeContractRegime } from '@/lib/scale-union-compliance';
import { evaluateWeeklyHoursForDate } from '@/lib/scale/scale-transition-rules';

export interface ScalePlanPreviewProps {
  summary: PlanResult;
  context: PlanningContext;
  monday: string;
  locked: boolean;
  published: boolean;
  datesOverride?: string[] | undefined;
  isMonthly?: boolean;
  monthLabel?: string;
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
  onChange,
}: ScalePlanPreviewProps) {
  const rawDates = datesOverride && datesOverride.length > 0 ? datesOverride : weekDates(monday);
  const [selectedSector, setSelectedSector] = useState('all');
  const [selectedShiftId, setSelectedShiftId] = useState('all');
  const [dayView, setDayView] = useState<'all' | 'sundays' | 'holidays'>('all');
  const [showUnionAudit, setShowUnionAudit] = useState(false);
  const [mobileDate, setMobileDate] = useState<string>(() => rawDates[0] || '');

  const specialDateSet = new Set((c.answers.special_dates || []).map((d) => d.date));
  const dates = rawDates.filter((d) => {
    if (dayView === 'sundays') return new Date(`${d}T12:00:00`).getDay() === 0;
    if (dayView === 'holidays') return specialDateSet.has(d);
    return true;
  });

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
    if (cfg) {
      employeeRegimes[e.id] = {
        sector: cfg.sector,
        regime: cfg.regime,
        dailyHours: cfg.daily_hours,
        weeklyHours: cfg.weekly_hours,
      };
    }
  }

  // Auditoria de Conformidade CLT / Regras (sempre sobre todas as datas do período)
  const unionAudit = auditUnionCompliance(
    summary.assignments,
    rawDates,
    allEmployees,
    employeeRegimes,
    c.rules,
    {
      timezone: c.timezone,
      alternating: c.answers.rest_mode === 'alternating_6x1_4x3',
      sundayRotationMaxWeeks: c.answers.union_cct?.sunday_rotation_max_weeks ?? 3,
    },
  );

  // Cálculo de horas extras (com hora noturna reduzida no fuso da unidade)
  const overtimeReport = calculateOvertime(summary.assignments, allEmployees, employeeRegimes, c.rules, c.timezone);

  // Avaliação parametrizada da transição 44h -> 42h (16/12/2026) -> 40h (16/12/2027)
  const plannedWeeklyHours = Math.round(((c.answers.weekly_minutes || 2640) / 60) * 10) / 10;
  const transitionEval = evaluateWeeklyHoursForDate(plannedWeeklyHours, rawDates[0] || monday);

  return (
    <div className="space-y-6">
      {/* Cards de Métricas Principais */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 py-4 border-y border-border bg-card/40 rounded-lg px-4">
        <div>
          <span className="text-xs text-muted-foreground uppercase font-semibold">Cobertura Mínima</span>
          <strong className="block text-2xl text-foreground font-bold">{summary.coverage_percent}%</strong>
          <small className="text-xs text-muted-foreground">Postos garantidos</small>
        </div>

        <div>
          <span className="text-xs text-muted-foreground uppercase font-semibold">Horas Previstas</span>
          <strong className="block text-2xl text-foreground font-bold">
            {Math.round((summary.total_minutes / 60) * 10) / 10}h
          </strong>
          <small className="text-xs text-muted-foreground">
            {isMonthly ? 'Total do mês planejado' : 'Total da semana'}
          </small>
        </div>

        <div>
          <span className="text-xs text-muted-foreground uppercase font-semibold">Horas Extras (CCT)</span>
          <strong className={cn('block text-2xl font-bold', unionAudit.totalOvertimeHours > 0 ? 'text-amber-500' : 'text-emerald-500')}>
            {unionAudit.totalOvertimeHours}h
          </strong>
          <small className="text-xs text-muted-foreground">
            {unionAudit.totalOvertime50Hours}h (50%) · {unionAudit.totalOvertime100Hours}h (100%)
          </small>
        </div>

        <div>
          <span className="text-xs text-muted-foreground uppercase font-semibold">Conformidade CLT</span>
          <div className="flex items-center gap-1.5 mt-0.5">
            {unionAudit.isCompliant && summary.issues.length === 0 ? (
              <span className="inline-flex items-center gap-1 text-primary font-bold text-sm">
                <ShieldCheck className="size-5" /> Sem conflitos verificados
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-destructive font-bold text-sm">
                <AlertTriangle className="size-5" /> Revisão necessária
              </span>
            )}
          </div>
          <button
            type="button"
            className="text-xs text-primary underline hover:opacity-80 block mt-0.5 text-left"
            onClick={() => setShowUnionAudit(!showUnionAudit)}
          >
            {showUnionAudit ? 'Ocultar regras' : 'Ver regras de conformidade'}
          </button>
        </div>
      </div>

      {/* Alerta parametrizado da Transição 5x2 (44h -> 42h -> 40h) conforme data da escala */}
      <div
        role="status"
        className={cn(
          'rounded-lg border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2',
          transitionEval.severity === 'legal_review'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
            : 'border-border bg-muted/30 text-foreground',
        )}
      >
        <div>
          <strong className="font-semibold">
            {transitionEval.classification} · Ref. {transitionEval.referenceRule.reference_weekly_hours}h/sem ({transitionEval.referenceRule.stage_label})
          </strong>
          <p className="mt-0.5 opacity-90">{transitionEval.message}</p>
        </div>
        <span className="rounded-full border border-current/20 px-2.5 py-0.5 text-[10px] font-semibold">
          Escala: {plannedWeeklyHours}h/sem · Início {(rawDates[0] || monday).split('-').reverse().join('/')}
        </span>
      </div>

      {/* Painel Expansível de Auditoria de Conformidade */}
      {showUnionAudit && (
        <div className="border border-border rounded-lg p-4 bg-muted/20 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm flex items-center gap-2">
              <FileText className="size-4 text-primary" />
              Auditoria de Jornada e CLT (Escala 5x2)
            </h4>
            <span className="text-xs text-muted-foreground font-mono">
              Score de Conformidade: {unionAudit.score}%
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

          {/* Extrato de Horas Extras por Funcionário */}
          <div className="pt-3 border-t border-border">
            <h5 className="text-xs font-semibold uppercase text-muted-foreground mb-2">Cálculo de Horas Normais & Extras por Colaborador</h5>
            <div className="max-h-48 overflow-y-auto space-y-1 text-xs">
              {allEmployees.map((e) => {
                const ot = overtimeReport[e.id];
                const workedHours = ot ? Math.round((ot.totalWorkedMinutes / 60) * 10) / 10 : 0;
                const otHours = ot ? Math.round((ot.totalOvertimeMinutes / 60) * 10) / 10 : 0;
                return (
                  <div key={e.id} className="flex justify-between py-1 border-b border-border/40">
                    <span>{e.display_name} <small className="text-muted-foreground">({getEmpSector(e.id)})</small></span>
                    <span>
                      {workedHours}h trabalhadas
                      {otHours > 0 ? (
                        <strong className="text-amber-500 ml-2">+{otHours}h extras</strong>
                      ) : (
                        <span className="text-muted-foreground ml-2">sem horas extras</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Barra de Filtros: Setor, Turno, Domingos e Feriados */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="size-4 text-muted-foreground" />
          <select
            aria-label="Filtrar por setor"
            className="admin-select text-xs"
            value={selectedSector}
            onChange={(e) => setSelectedSector(e.target.value)}
          >
            <option value="all">Todos os Setores ({allEmployees.length})</option>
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
            <option value="all">Todos os Turnos</option>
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

        {c.answers.peak_hours_start && c.answers.peak_hours_end && (
          <div className="text-xs text-muted-foreground bg-muted/40 px-3 py-1.5 rounded-md flex items-center gap-1.5">
            <Clock className="size-3.5 text-primary" />
            <span>Pico da empresa: <strong>{c.answers.peak_hours_start} às {c.answers.peak_hours_end}</strong> (cobertura prioritária)</span>
          </div>
        )}
      </div>

      {/* Visão Mobile em Cards por Dia (< 640px) */}
      <div className="sm:hidden space-y-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Selecionar dia da escala">
          {dates.map((d) => {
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
          return (
            <div className="space-y-2">
              {employees.map((e) => {
                const a = summary.assignments.find((x) => x.employee_id === e.id && x.date === activeDay);
                const vacation = vacationOnDate(c.vacations || [], e.id, activeDay);
                return (
                  <div key={e.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <strong className="block text-sm font-medium text-foreground">{e.display_name}</strong>
                        <span className="text-[11px] text-muted-foreground">{getEmpSector(e.id)}</span>
                      </div>
                      <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', vacation ? 'bg-amber-500/15 text-amber-600' : a ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>
                        {vacation ? 'Férias' : a ? 'Escalado' : 'Folga'}
                      </span>
                    </div>
                    <select
                      disabled={locked || Boolean(vacation)}
                      aria-label={`${e.display_name} em ${activeDay}`}
                      className="admin-select w-full text-xs"
                      value={a?.shift_id || ''}
                      onChange={(v) => {
                        const shift = c.answers.shifts.find((s) => s.id === v.target.value);
                        const rows = summary.assignments.filter((x) => !(x.employee_id === e.id && x.date === activeDay));
                        onChange(shift ? [...rows, makeAssignment(e.id, shift, activeDay, c.timezone)] : rows);
                      }}
                    >
                      <option value="">{vacation ? 'Férias' : 'Folga'}</option>
                      {c.answers.shifts
                        .filter((s) => !c.answers.employee_shifts[e.id]?.length || c.answers.employee_shifts[e.id]?.includes(s.id))
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.start}–{s.end})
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

      {/* Tabela de Escala Interativa (Desktop / Tablet com rolagem) */}
      <div className="hidden sm:block scale-crm-table overflow-x-auto border border-border rounded-lg">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/40">
              <th className="sticky left-0 bg-muted/90 backdrop-blur z-10 min-w-44 px-3 py-2 text-left font-semibold">
                Colaborador / Setor
              </th>
              {dates.map((d) => {
                const dayIndex = (new Date(d + 'T12:00:00').getDay() + 6) % 7;
                const isSunday = dayIndex === 6;
                const isSaturday = dayIndex === 5;
                return (
                  <th
                    key={d}
                    className={cn(
                      'min-w-28 text-center px-2 py-2 font-medium',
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
              return (
                <tr key={e.id} className="hover:bg-muted/20 border-b border-border">
                  <td className="sticky left-0 bg-background/95 backdrop-blur z-10 px-3 py-2">
                    <strong className="block font-medium">{e.display_name}</strong>
                    <span className="text-[11px] text-muted-foreground">{sector}</span>
                  </td>
                  {dates.map((date) => {
                    const a = summary.assignments.find((x) => x.employee_id === e.id && x.date === date);
                    const vacation = vacationOnDate(c.vacations || [], e.id, date);
                    const isOff = !a && !vacation;

                    return (
                      <td key={date} className="p-1 text-center">
                        <select
                          disabled={locked || Boolean(vacation)}
                          aria-label={`${e.display_name} em ${date}`}
                          className={cn(
                            'text-xs w-full rounded border px-1.5 py-1 transition-colors',
                            isOff && 'bg-muted/50 text-muted-foreground border-transparent',
                            a && 'bg-primary/10 border-primary/30 text-primary font-medium',
                            vacation && 'bg-amber-500/10 border-amber-500/30 text-amber-600'
                          )}
                          value={a?.shift_id || ''}
                          onChange={(v) => {
                            const shift = c.answers.shifts.find((s) => s.id === v.target.value);
                            const rows = summary.assignments.filter(
                              (x) => !(x.employee_id === e.id && x.date === date)
                            );
                            onChange(shift ? [...rows, makeAssignment(e.id, shift, date, c.timezone)] : rows);
                          }}
                        >
                          <option value="">{vacation ? 'Férias' : 'Folga'}</option>
                          {c.answers.shifts
                            .filter((s) => !c.answers.employee_shifts[e.id]?.length || c.answers.employee_shifts[e.id]?.includes(s.id))
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.start}–{s.end})
                              </option>
                            ))}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Alertas de Conflito */}
      {summary.issues.length > 0 && (
        <div role="alert" className="border border-destructive/40 bg-destructive/10 rounded-lg p-4">
          <h4 className="font-semibold text-destructive flex items-center gap-2 mb-2 text-sm">
            <AlertTriangle className="size-4" /> Pontos de Atenção na Escala 5x2
          </h4>
          <ul className="space-y-1 text-xs text-destructive">
            {summary.issues.map((i) => (
              <li key={i}>• {i}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Preferências de folga atendidas */}
      <div className="border border-border rounded-lg p-4 bg-muted/10 space-y-2">
        <h4 className="font-semibold text-sm">Preferências Individuais de Folga</h4>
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
      </div>

      {published && (
        <Button variant="outline" className="w-full sm:w-auto" disabled>
          Versão publicada
        </Button>
      )}
    </div>
  );
}
