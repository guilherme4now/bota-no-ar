import { format, parseISO, startOfWeek } from 'date-fns';
import {
  computeOperatingScheduleStats,
  evaluatePeriodDemands,
  findUncoveredOperatingWindows,
  formatDayIntervals,
  intervalDurationMinutes,
  isShiftOpenOnDay,
  resolveEmployeeEffectiveOpenDays,
  resolveOperatingSchedule,
  resolveSectorOperatingSchedule,
  shiftFitsDayOperatingHours,
} from './scale-operating-engine';
import type { PlanAssignment } from './scale-planning';
import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import {
  resolveEmployeeShiftIds,
  shiftDurationDetails,
  WEEK_DAYS,
  type SetupAnswers,
} from './scale-setup';

export interface FeasibilityEmployee {
  id: string;
  display_name: string;
  active: boolean;
}

export type FeasibilityAlternativeAction =
  | { type: 'link_employee_shift'; employeeId: string; shiftId: string }
  | { type: 'enable_sector_24h'; sector: string }
  | { type: 'reduce_shift_minimum'; shiftId: string; days: number[] };

export interface FeasibilityAlternative {
  id: string;
  label: string;
  impact: string;
  action: FeasibilityAlternativeAction;
}

export interface FeasibilityFinding {
  code: string;
  severity: 'error' | 'warning';
  layer?: 'operating_hours' | 'coverage' | 'employee_rules' | undefined;
  message: string;
  alternatives?: FeasibilityAlternative[] | undefined;
}

export interface FeasibilityReport {
  isLikelyFeasible: boolean;
  weeklyDemandSlots: number;
  weeklyCapacitySlots: number;
  weeklyOperatingMinutes: number;
  activeSelectedCount: number;
  findings: FeasibilityFinding[];
}

export interface FeasibilityOptions {
  dailyLimitMinutes?: number | undefined;
  weeklyLimitMinutes?: number | undefined;
  minBreakAbove6h?: number | undefined;
  /** When true, reads answers.employee_shifts strictly without fallback to default primary shift. */
  strictShiftLinks?: boolean | undefined;
  assignments?: PlanAssignment[] | undefined;
  dates?: string[] | undefined;
  timezone?: string | undefined;
}

function formatHM(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
}

function expectedWorkdaysForEmployee(a: SetupAnswers, employeeId: string, openCountOverride?: number): number {
  const openCount = openCountOverride ?? a.operating_days.length;
  const cfg = a.employees_config?.[employeeId];
  const alternating = cfg ? cfg.regime === 'alternating_6x1_4x3' : a.rest_mode === 'alternating_6x1_4x3';
  if (alternating) return Math.min(openCount, 5);
  if (cfg?.regime === 'scale_6x1' || (!cfg && a.model === '6x1')) return Math.min(openCount, 6);
  if (cfg?.regime === 'scale_4x3_36h' || (!cfg && a.model === '4x3')) return Math.min(openCount, 4);
  if (cfg?.regime === 'scale_12x36' || (!cfg && a.model === '12x36')) return Math.min(openCount, 4);
  return Math.min(openCount, 5);
}

function dailyLimitForEmployee(a: SetupAnswers, employeeId: string, unitDailyLimit: number): number {
  const cfg = a.employees_config?.[employeeId];
  if (cfg && Number.isFinite(cfg.daily_hours) && cfg.daily_hours > 0) {
    return Math.round(cfg.daily_hours * 60);
  }
  return unitDailyLimit;
}

function weeklyLimitForEmployee(a: SetupAnswers, employeeId: string, unitWeeklyLimit: number): number {
  const cfg = a.employees_config?.[employeeId];
  if (cfg && Number.isFinite(cfg.weekly_hours) && cfg.weekly_hours > 0) {
    return Math.round(cfg.weekly_hours * 60);
  }
  return unitWeeklyLimit;
}

function scaleModelLabel(model: SetupAnswers['model']): string {
  if (model === '6x1') return '6x1';
  if (model === '12x36') return '12x36';
  if (model === '4x3') return '4x3';
  if (model === 'flexible') return 'flexível';
  return '5x2';
}

/**
 * Diagnóstico matemático prévio em 3 camadas independentes:
 * 1) Funcionamento da unidade (dias + intervalos),
 * 2) Cobertura por turno, dia e faixa horária,
 * 3) Jornada contratual e regras legais por colaborador.
 */
export function diagnoseScaleFeasibility(
  answers: SetupAnswers,
  employees: FeasibilityEmployee[],
  options: FeasibilityOptions = {},
): FeasibilityReport {
  const findings: FeasibilityFinding[] = [];
  const activeSelected = employees.filter((e) => e.active && answers.employee_ids.includes(e.id));
  const empNames = new Map(activeSelected.map((e) => [e.id, e.display_name]));
  const openDays = answers.operating_days;
  const unitDailyLimit = options.dailyLimitMinutes ?? answers.daily_minutes;
  const unitWeeklyLimit = options.weeklyLimitMinutes ?? answers.weekly_minutes;
  const minBreakAbove6h = options.minBreakAbove6h ?? 60;

  const schedule = resolveOperatingSchedule(answers);
  const scheduleStats = computeOperatingScheduleStats(schedule);
  const hasExplicitSchedule = (answers.operating_schedule?.length ?? 0) > 0;

  // =========================================================================
  // CAMADA 1: Funcionamento da unidade (dias + horários com múltiplos intervalos)
  // =========================================================================
  for (const row of answers.operating_schedule || []) {
    if (!row.enabled) continue;
    for (const iv of row.intervals) {
      if (iv.start === iv.end && iv.start !== '00:00') {
        findings.push({
          code: `invalid_operating_interval_${row.day}`,
          severity: 'error',
          layer: 'operating_hours',
          message: `${WEEK_DAYS[row.day]}: o intervalo ${iv.start}–${iv.end} tem início e fim iguais.`,
        });
      }
    }
  }

  for (const shift of answers.shifts) {
    const { schedule: shiftSchedule, isCustom: hasCustomSectorSchedule } = resolveSectorOperatingSchedule(
      answers,
      shift.sector,
    );
    const scopeLabel = hasCustomSectorSchedule ? `do setor "${shift.sector}"` : 'da unidade';

    const usedDays = options.assignments
      ? Array.from(
          new Set(
            options.assignments
              .filter((a) => a.shift_id === shift.id)
              .map((a) => (parseISO(a.date).getDay() + 6) % 7),
          ),
        )
      : answers.coverage.length > 0
        ? Array.from(
            new Set(
              answers.coverage
                .filter((r) => r.shift_id === shift.id && (r.minimum > 0 || r.ideal > 0))
                .map((r) => r.day),
            ),
          )
        : openDays;

    const startsOutsideDays: number[] = [];
    const endsOutsideDays: number[] = [];
    const uncoveredMiddleDays: number[] = [];

    for (const d of usedDays) {
      const dayRow = shiftSchedule.find((x) => x.day === d);
      if (!dayRow?.enabled) {
        const isRequiredOrAssigned =
          Boolean(options.assignments?.some((a) => a.shift_id === shift.id && (parseISO(a.date).getDay() + 6) % 7 === d)) ||
          answers.coverage.some((r) => r.shift_id === shift.id && r.day === d && r.minimum > 0);
        if (isRequiredOrAssigned) {
          findings.push({
            code: `shift_on_closed_day_${shift.id}_${d}`,
            severity: 'error',
            layer: 'operating_hours',
            message: `${hasCustomSectorSchedule ? `O setor "${shift.sector}"` : 'A unidade'} não funciona em ${WEEK_DAYS[d]}, mas o turno "${shift.name}" está escalado ou exigido nesse dia.`,
          });
        }
        continue;
      }

      if ((hasExplicitSchedule || hasCustomSectorSchedule || Boolean(options.assignments)) && !answers.allow_prep_outside_operating_hours) {
        const fit = shiftFitsDayOperatingHours(shift, d, shiftSchedule);
        if (fit.reason === 'starts_outside') startsOutsideDays.push(d);
        else if (fit.reason === 'ends_outside') endsOutsideDays.push(d);
        else if (fit.reason === 'uncovered_middle') uncoveredMiddleDays.push(d);
      }
    }

    if (startsOutsideDays.length > 0) {
      const sampleDay = startsOutsideDays[0]!;
      const daySchedule = shiftSchedule.find((x) => x.day === sampleDay);
      const dayLabels = startsOutsideDays.map((x) => WEEK_DAYS[x]?.slice(0, 3) ?? '').join(', ');
      findings.push({
        code: `shift_starts_outside_${shift.id}`,
        severity: 'warning',
        layer: 'operating_hours',
        message: `O turno "${shift.name}" (${shift.start}–${shift.end}) começa fora do horário de funcionamento ${scopeLabel} (${daySchedule ? formatDayIntervals(daySchedule) : ''} em ${dayLabels}).`,
      });
    }
    if (endsOutsideDays.length > 0) {
      const sampleDay = endsOutsideDays[0]!;
      const daySchedule = shiftSchedule.find((x) => x.day === sampleDay);
      const dayLabels = endsOutsideDays.map((x) => WEEK_DAYS[x]?.slice(0, 3) ?? '').join(', ');
      findings.push({
        code: `shift_ends_outside_${shift.id}`,
        severity: 'warning',
        layer: 'operating_hours',
        message: `O turno "${shift.name}" (${shift.start}–${shift.end}) termina fora do horário de funcionamento ${scopeLabel} (${daySchedule ? formatDayIntervals(daySchedule) : ''} em ${dayLabels}).`,
      });
    }
    if (uncoveredMiddleDays.length > 0) {
      findings.push({
        code: `shift_uncovered_middle_${shift.id}`,
        severity: 'warning',
        layer: 'operating_hours',
        message: `O turno "${shift.name}" (${shift.start}–${shift.end}) atravessa período em que ${hasCustomSectorSchedule ? `o setor "${shift.sector}"` : 'a unidade'} está fechado(a) além do intervalo de ${shift.pause} min.`,
      });
    }
  }

  if (hasExplicitSchedule && answers.shifts.length > 0) {
    const uncoveredWindows = findUncoveredOperatingWindows(answers, schedule);
    for (const w of uncoveredWindows.slice(0, 4)) {
      findings.push({
        code: `uncovered_operating_window_${w.day}_${w.start}`,
        severity: 'warning',
        layer: 'operating_hours',
        message: `${WEEK_DAYS[w.day]}: a faixa de funcionamento ${w.start}–${w.end} está sem turno cadastrado cobrindo.`,
      });
    }

    // Alerta de intervalo de almoço sem rendição POR SETOR (setor não fecha para almoço + apenas 1 pessoa com pausa >= 30min)
    const sectorsWithShifts = Array.from(new Set(answers.shifts.map((s) => s.sector)));
    for (const sector of sectorsWithShifts) {
      const { schedule: sectorSched } = resolveSectorOperatingSchedule(answers, sector);
      const sectorShiftIds = new Set(answers.shifts.filter((s) => s.sector === sector).map((s) => s.id));
      const continuousDaysWithoutRelief: number[] = [];
      let samplePause = 60;

      for (const dayRow of sectorSched) {
        if (!dayRow.enabled) continue;
        const hasContinuousLongBlock =
          dayRow.intervals.length === 1 && intervalDurationMinutes(dayRow.intervals[0]!) >= 420;
        if (!hasContinuousLongBlock) continue;
        const dayCov = answers.coverage.filter(
          (r) => r.day === dayRow.day && r.minimum > 0 && sectorShiftIds.has(r.shift_id),
        );
        const totalMinStaff = dayCov.reduce((acc, r) => acc + r.minimum, 0);
        if (totalMinStaff !== 1) continue;
        const soleRow = dayCov[0];
        const soleShift = soleRow ? answers.shifts.find((s) => s.id === soleRow.shift_id) : undefined;
        if (soleShift && soleShift.pause >= 30) {
          samplePause = soleShift.pause;
          continuousDaysWithoutRelief.push(dayRow.day);
        }
      }
      if (continuousDaysWithoutRelief.length > 0) {
        const dayLabels = continuousDaysWithoutRelief.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ');
        const scopeLabel = sectorsWithShifts.length <= 1 ? 'A unidade' : `O setor "${sector}"`;
        findings.push({
          code: sectorsWithShifts.length <= 1 ? 'single_staff_lunch_gap' : `single_staff_lunch_gap_${sector}`,
          severity: 'warning',
          layer: 'coverage',
          message: `${scopeLabel} funciona sem fechar para almoço (${dayLabels}), mas há apenas 1 pessoa escalada com intervalo de ${samplePause} min — durante o almoço o posto ficará sem cobertura (avalie rendição ou intervalo de fechamento).`,
        });
      }
    }
  }

  // Alerta de incompatibilidade: setor configurado como NÃO 24h (ex.: 08:00–17:00), mas com turnos exigindo cobertura de ~24h
  if (answers.shifts.length > 0) {
    const sectorsWithShifts = Array.from(new Set(answers.shifts.map((s) => s.sector)));
    for (const sector of sectorsWithShifts) {
      const { schedule: sectorSched, isCustom } = resolveSectorOperatingSchedule(answers, sector);
      if (!hasExplicitSchedule && !isCustom) continue;
      const openRows = sectorSched.filter((d) => d.enabled);
      if (openRows.length === 0) continue;
      const maxOperatingMin = Math.max(
        ...openRows.map((d) => d.intervals.reduce((sum, iv) => sum + intervalDurationMinutes(iv), 0)),
      );
      if (maxOperatingMin >= 1200) continue; // Setor realmente configurado como 24h (ou >= 20h/dia)

      const sectorShifts = answers.shifts.filter((s) => s.sector === sector);
      let maxRequiredShiftSpan = 0;
      for (const dayRow of openRows) {
        const requiredShiftsToday = sectorShifts.filter((s) =>
          answers.coverage.some((r) => r.shift_id === s.id && r.day === dayRow.day && r.minimum > 0),
        );
        const totalGrossSpan = requiredShiftsToday.reduce((sum, s) => {
          const det = shiftDurationDetails(s.start, s.end, s.pause);
          return sum + det.clockMinutes + s.pause;
        }, 0);
        if (totalGrossSpan > maxRequiredShiftSpan) maxRequiredShiftSpan = totalGrossSpan;
      }

      if (maxRequiredShiftSpan >= 1200) {
        findings.push({
          code: `sector_24h_mismatch_${sector}`,
          severity: 'warning',
          layer: 'operating_hours',
          message: `Incompatibilidade no setor "${sector}": configurado para operar até ${formatHM(maxOperatingMin)}/dia (não 24h), mas os turnos exigidos somam ${formatHM(maxRequiredShiftSpan)}/dia (cobertura equivalente a 24h). Revise os turnos ou ative o modo 24h para este setor.`,
          alternatives: [
            {
              id: `enable_24h_${sector}`,
              label: `Ativar modo 24h apenas no setor "${sector}"`,
              impact: `Habilita cobertura contínua (00h–24h) somente em "${sector}" sem alterar os horários dos demais setores.`,
              action: { type: 'enable_sector_24h', sector },
            },
          ],
        });
      }
    }
  }

  // =========================================================================
  // CAMADA 2 & 3: Equipe, folgas, cobertura por faixa e jornada individual
  // =========================================================================
  const shiftLookup = new Map(answers.shifts.map((s) => [s.id, s]));
  const activeCoverage = answers.coverage.filter((r) => {
    const sh = shiftLookup.get(r.shift_id);
    return Boolean(sh && isShiftOpenOnDay(answers, sh, r.day));
  });
  const weeklyDemandSlots = activeCoverage.reduce((acc, r) => acc + r.minimum, 0);

  if (answers.employee_ids.length === 0) {
    findings.push({
      code: 'no_employees_selected',
      severity: 'error',
      layer: 'employee_rules',
      message: 'Nenhum colaborador selecionado. Volte à Etapa 4 e selecione sua equipe.',
    });
  } else if (employees.length > 0 && activeSelected.length === 0) {
    findings.push({
      code: 'no_active_employees',
      severity: 'error',
      layer: 'employee_rules',
      message: 'Nenhum dos colaboradores selecionados está ativo nesta unidade.',
    });
  }

  if (activeSelected.length > 40) {
    findings.push({
      code: 'too_many_employees',
      severity: 'error',
      layer: 'employee_rules',
      message: `A geração automática aceita até 40 colaboradores por unidade (você selecionou ${activeSelected.length}).`,
    });
  }
  if (answers.shifts.length > 16) {
    findings.push({
      code: 'too_many_shifts',
      severity: 'error',
      layer: 'coverage',
      message: `A geração automática aceita até 16 turnos por unidade (você cadastrou ${answers.shifts.length}).`,
    });
  }

  // Folgas fixas pendentes (com nome real do colaborador)
  for (const msg of restConfigurationIssues(
    answers,
    activeSelected.map((e) => e.id),
    empNames,
  )) {
    findings.push({ code: 'fixed_rest_missing', severity: 'error', layer: 'employee_rules', message: msg });
  }

  // Capacidade por colaborador (considerando dias de funcionamento do setor e folgas fixas)
  const capacityByEmployee = new Map<string, number>();
  const openDaysByEmployee = new Map<string, number[]>();
  let weeklyCapacitySlots = 0;

  for (const emp of activeSelected) {
    const empOpenDays = resolveEmployeeEffectiveOpenDays(answers, emp.id, Boolean(options.strictShiftLinks));
    openDaysByEmployee.set(emp.id, empOpenDays);
    const target = expectedWorkdaysForEmployee(answers, emp.id, empOpenDays.length);
    const fixed = fixedRestDays(answers, emp.id);
    const availableOpenDays = empOpenDays.filter((d) => !fixed.includes(d)).length;
    const cap = Math.min(target, availableOpenDays);
    capacityByEmployee.set(emp.id, cap);
    weeklyCapacitySlots += cap;

    if (fixed.length > 0 && availableOpenDays < target) {
      findings.push({
        code: `fixed_rest_reduces_workdays_${emp.id}`,
        severity: 'error',
        layer: 'employee_rules',
        message: `${emp.display_name}: as folgas fixas coincidem com dias de funcionamento e deixam apenas ${availableOpenDays} dia(s) disponível(is), abaixo dos ${target} dias do regime.`,
      });
    }

    const linkedShifts = options.strictShiftLinks
      ? (answers.employee_shifts[emp.id] || []).filter((id) => answers.shifts.some((s) => s.id === id))
      : resolveEmployeeShiftIds(answers, emp.id);
    if (answers.shifts.length > 0 && linkedShifts.length === 0) {
      findings.push({
        code: `no_shift_linked_${emp.id}`,
        severity: 'error',
        layer: 'employee_rules',
        message: `${emp.display_name}: vincule pelo menos um turno na Etapa 4.`,
      });
    }
  }

  // Camada 2: Demanda explícita por período / faixa horária (sweep-line)
  if (activeSelected.length > 0 && (answers.period_demands?.length ?? 0) > 0) {
    const periodDeficits = evaluatePeriodDemands(answers, activeSelected, {
      assignments: options.assignments,
      dates: options.dates,
      timezone: options.timezone,
      strictShiftLinks: options.strictShiftLinks,
    });
    periodDeficits.forEach((deficit, idx) => {
      findings.push({
        code: `period_coverage_deficit_${deficit.day}_${idx}`,
        severity: 'error',
        layer: 'coverage',
        message: deficit.message,
      });
    });
  }

  // Camada 2: Capacidade por dia da semana (considerando funcionamento do setor e folgas fixas)
  if (activeSelected.length > 0) {
    for (const day of openDays) {
      const dayDemand = activeCoverage
        .filter((r) => r.day === day)
        .reduce((acc, r) => acc + r.minimum, 0);
      if (dayDemand <= 0) continue;
      const availableOnDay = activeSelected.filter((emp) => {
        const empDays = openDaysByEmployee.get(emp.id) ?? openDays;
        return empDays.includes(day) && !fixedRestDays(answers, emp.id).includes(day);
      }).length;
      if (dayDemand > availableOnDay) {
        findings.push({
          code: `day_capacity_${day}`,
          severity: 'error',
          layer: 'coverage',
          message: `${WEEK_DAYS[day]} exige no mínimo ${dayDemand} pessoa(s), mas apenas ${availableOnDay} colaborador(es) estão disponíveis (considerando folgas fixas).`,
        });
      }
    }
  }

  // Camada 2: Capacidade global vs demanda mínima semanal (distingue falta de pessoas no dia vs falta de folgas do modelo)
  if (activeSelected.length > 0 && weeklyDemandSlots > weeklyCapacitySlots) {
    const deficit = weeklyDemandSlots - weeklyCapacitySlots;
    const hasSingleDayDeficit = findings.some(
      (f) => f.code.startsWith('day_capacity_') || f.code.startsWith('period_coverage_deficit_'),
    );
    const modelLabel = scaleModelLabel(answers.model);
    const baseMsg = `Cobertura mínima exige ${weeklyDemandSlots} posto(s)/semana (turnos × dias, não confundir com quantidade de pessoas), mas a equipe selecionada (${activeSelected.length} colaborador(es)) cobre no máximo ${weeklyCapacitySlots} posto(s)/semana dentro do limite de folgas. Diferença de ${deficit} posto(s)/semana — revise primeiro os horários de cada setor (ex.: apenas setores 24h precisam de madrugada), vínculos da equipe cadastrada ou mínimos por turno antes de pensar em novas contratações.`;
    findings.push({
      code: 'global_capacity_shortfall',
      severity: 'error',
      layer: 'coverage',
      message: hasSingleDayDeficit
        ? baseMsg
        : `O horário de funcionamento está coberto nos dias individuais, mas faltam folgas compatíveis com a escala ${modelLabel}. ${baseMsg}`,
    });
  }

  // Camada 2 & 3: Capacidade por turno + regras de intervalo/jornada
  for (const shift of answers.shifts) {
    const shiftDemand = activeCoverage
      .filter((r) => r.shift_id === shift.id)
      .reduce((acc, r) => acc + r.minimum, 0);

    const linkedEmployees = activeSelected.filter((emp) => {
      const list = options.strictShiftLinks
        ? answers.employee_shifts[emp.id] || []
        : resolveEmployeeShiftIds(answers, emp.id);
      return list.includes(shift.id);
    });
    const shiftCapacity = linkedEmployees.reduce(
      (acc, emp) => acc + (capacityByEmployee.get(emp.id) ?? 0),
      0,
    );

    if (shiftDemand > 0 && shiftDemand > shiftCapacity) {
      const linkedNames =
        linkedEmployees.length > 0 && linkedEmployees.length <= 4
          ? ` (${linkedEmployees.map((e) => e.display_name).join(', ')})`
          : '';
      const linkedIds = new Set(linkedEmployees.map((e) => e.id));
      const sameSectorUnlinked = activeSelected.filter(
        (emp) => !linkedIds.has(emp.id) && (answers.employees_config?.[emp.id]?.sector || '') === shift.sector,
      );
      const otherUnlinked = sameSectorUnlinked.length === 0
        ? activeSelected.filter((emp) => !linkedIds.has(emp.id))
        : [];
      const candidateEmployees = (sameSectorUnlinked.length > 0 ? sameSectorUnlinked : otherUnlinked).slice(0, 2);
      const alternatives: FeasibilityAlternative[] = candidateEmployees.map((emp) => {
        const empCap = capacityByEmployee.get(emp.id) ?? 5;
        return {
          id: `link_${emp.id}_${shift.id}`,
          label: `Vincular ${emp.display_name} ao turno "${shift.name}"`,
          impact: `Eleva a capacidade do turno de ${shiftCapacity} para ${shiftCapacity + empCap} posto(s)/semana usando a equipe já cadastrada.`,
          action: { type: 'link_employee_shift', employeeId: emp.id, shiftId: shift.id },
        };
      });

      const shiftDeficit = shiftDemand - shiftCapacity;
      const nonZeroDays = activeCoverage
        .filter((r) => r.shift_id === shift.id && r.minimum > 0)
        .map((r) => r.day)
        .sort((a, b) => {
          // Prioriza fim de semana (domingo=0, sábado=6) antes de dias úteis
          const rank = (d: number) => (d === 0 ? 0 : d === 6 ? 1 : 10 - d);
          return rank(a) - rank(b);
        });
      if (shiftDeficit > 0 && nonZeroDays.length > 0) {
        const daysToTrim = nonZeroDays.slice(0, Math.min(shiftDeficit, nonZeroDays.length));
        const dayLabels = daysToTrim.map((d) => WEEK_DAYS[d] || String(d)).join(', ');
        alternatives.push({
          id: `trim_min_${shift.id}`,
          label: `Reduzir mínimo em ${daysToTrim.length} dia(s) (${dayLabels})`,
          impact: `Diminui a demanda do turno de ${shiftDemand} para ${shiftDemand - daysToTrim.length} posto(s)/semana.`,
          action: { type: 'reduce_shift_minimum', shiftId: shift.id, days: daysToTrim },
        });
      }

      const alternativeHint = sameSectorUnlinked.length > 0
        ? ` Há ${sameSectorUnlinked.length} colaborador(es) ativo(s) no setor "${shift.sector}" ainda não vinculado(s) a este turno (${sameSectorUnlinked.slice(0, 3).map((e) => e.display_name).join(', ')}) — verifique se podem alternar cobertura antes de contratar.`
        : ' Verifique a configuração completa do setor (dias/turnos realmente necessários), vincule colaboradores compatíveis da equipe atual na Etapa 4 ou ajuste a cobertura antes de concluir que faltam contratações.';
      findings.push({
        code: `shift_capacity_${shift.id}`,
        severity: 'error',
        layer: 'coverage',
        message: `Turno "${shift.name}" exige ${shiftDemand} posto(s)/semana, mas apenas ${linkedEmployees.length} colaborador(es)${linkedNames} estão vinculados (limite de ${shiftCapacity} posto(s)/semana).${alternativeHint}`,
        alternatives: alternatives.length > 0 ? alternatives : undefined,
      });
    }

    const details = shiftDurationDetails(shift.start, shift.end, shift.pause);
    if (details.clockMinutes > 360 && shift.pause < minBreakAbove6h) {
      findings.push({
        code: `shift_break_clt_${shift.id}`,
        severity: 'error',
        layer: 'employee_rules',
        message: `Turno "${shift.name}" tem ${formatHM(details.clockMinutes)} líquidas com ${shift.pause} min de intervalo (mínimo de ${minBreakAbove6h} min para jornadas acima de 6h · CLT Art. 71).`,
      });
    }

    if (shiftDemand > 0 && linkedEmployees.length > 0) {
      const compatibleCount = linkedEmployees.filter(
        (emp) => details.clockMinutes <= dailyLimitForEmployee(answers, emp.id, unitDailyLimit),
      ).length;
      if (compatibleCount === 0) {
        findings.push({
          code: `shift_exceeds_daily_${shift.id}`,
          severity: 'error',
          layer: 'employee_rules',
          message: `Turno "${shift.name}" tem ${formatHM(details.clockMinutes)} de trabalho, acima do limite diário dos colaboradores vinculados (${formatHM(unitDailyLimit)}). Ajuste o turno ou a jornada diária.`,
        });
      }
    }
  }

  // Camada 3: Soma de horas trabalhadas na semana vs jornada contratada de cada colaborador
  const shiftMap = new Map(answers.shifts.map((s) => [s.id, s]));
  for (const emp of activeSelected) {
    const cfg = answers.employees_config?.[emp.id];
    const empWeeklyLimit = weeklyLimitForEmployee(answers, emp.id, unitWeeklyLimit);
    const cap = capacityByEmployee.get(emp.id) ?? 0;

    if (options.assignments) {
      const empRows = options.assignments.filter((a) => a.employee_id === emp.id);
      const minutesByWeek = new Map<string, number>();
      for (const a of empRows) {
        const wk = format(startOfWeek(parseISO(a.date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
        const net = Math.max(0, Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000 - a.break_minutes));
        minutesByWeek.set(wk, (minutesByWeek.get(wk) ?? 0) + net);
      }
      const maxWeekWorked = Math.max(0, ...minutesByWeek.values());
      const effectiveLimit =
        cfg?.regime === 'scale_12x36' || answers.model === '12x36'
          ? Math.max(empWeeklyLimit, Math.round((cfg?.daily_hours ?? 12) * 60 * cap))
          : empWeeklyLimit;
      if (maxWeekWorked > effectiveLimit) {
        findings.push({
          code: `employee_weekly_hours_exceeded_${emp.id}`,
          severity: 'error',
          layer: 'employee_rules',
          message: `${emp.display_name} está escalado(a) para ${formatHM(maxWeekWorked)}, mas sua jornada é de ${formatHM(effectiveLimit)}.`,
        });
      }
      continue;
    }

    if (answers.model === 'flexible' || cfg?.regime === 'custom') continue;
    if (cfg?.regime === 'scale_12x36' || answers.model === '12x36') continue;
    if (cfg?.regime === 'alternating_6x1_4x3' || answers.rest_mode === 'alternating_6x1_4x3') continue;

    const linkedIds = options.strictShiftLinks
      ? (answers.employee_shifts[emp.id] || []).filter((id) => shiftMap.has(id))
      : resolveEmployeeShiftIds(answers, emp.id);
    const linkedShiftObjs = linkedIds
      .map((id) => shiftMap.get(id))
      .filter((s): s is SetupAnswers['shifts'][number] => Boolean(s));

    if (cap > 0 && linkedShiftObjs.length > 0) {
      const minShiftClock = Math.min(
        ...linkedShiftObjs.map((s) => shiftDurationDetails(s.start, s.end, s.pause).clockMinutes),
      );
      const minWeeklyProjected = minShiftClock * cap;
      if (minWeeklyProjected > empWeeklyLimit) {
        findings.push({
          code: `employee_weekly_hours_exceeded_${emp.id}`,
          severity: 'error',
          layer: 'employee_rules',
          message: `${emp.display_name} está escalado(a) para ${formatHM(minWeeklyProjected)} na semana (${cap}× ${formatHM(minShiftClock)}), mas sua jornada é de ${formatHM(empWeeklyLimit)}.`,
        });
      }
    }
  }

  return {
    isLikelyFeasible: !findings.some((f) => f.severity === 'error'),
    weeklyDemandSlots,
    weeklyCapacitySlots,
    weeklyOperatingMinutes: scheduleStats.weeklyOperatingMinutes,
    activeSelectedCount: activeSelected.length,
    findings,
  };
}

export interface UnitRuleLimits {
  daily: number;
  weekly: number;
  restDay: string;
}

/**
 * Detecta divergências entre as regras legadas da unidade (aba Regras / scale_rules)
 * e a configuração feita no Wizard da Escala 5x2.
 */
export function detectRuleConflicts(answers: SetupAnswers, rules: UnitRuleLimits): string[] {
  const conflicts: string[] = [];
  if (rules.daily < answers.daily_minutes) {
    conflicts.push(
      `A aba Regras da unidade limita a jornada diária a ${formatHM(rules.daily)}, abaixo dos ${formatHM(answers.daily_minutes)} definidos no Wizard. Ajuste em Planejar → Regras se quiser liberar ${formatHM(answers.daily_minutes)}/dia.`,
    );
  }
  if (rules.weekly < answers.weekly_minutes) {
    conflicts.push(
      `A aba Regras da unidade limita a jornada semanal a ${formatHM(rules.weekly)}, abaixo dos ${formatHM(answers.weekly_minutes)} definidos no Wizard. Ajuste em Planejar → Regras.`,
    );
  }
  if (rules.restDay === 'domingo' && answers.operating_days.includes(6)) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho aos domingos (repouso fixo no domingo), mas o Wizard marcou Domingo como dia de funcionamento.',
    );
  } else if (
    rules.restDay === 'sabado_domingo' &&
    (answers.operating_days.includes(5) || answers.operating_days.includes(6))
  ) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho em Sábado e Domingo, mas o Wizard marcou fim de semana como dia de funcionamento.',
    );
  } else if (rules.restDay === 'segunda' && answers.operating_days.includes(0)) {
    conflicts.push(
      'A aba Regras da unidade bloqueia trabalho às segundas-feiras, mas o Wizard marcou Segunda-feira como dia de funcionamento.',
    );
  }
  return conflicts;
}

export function applyFeasibilityAlternative(
  answers: SetupAnswers,
  alternative: FeasibilityAlternative,
): SetupAnswers {
  const { action } = alternative;
  if (action.type === 'link_employee_shift') {
    const current = answers.employee_shifts[action.employeeId]
      ? [...answers.employee_shifts[action.employeeId]!]
      : resolveEmployeeShiftIds(answers, action.employeeId);
    if (!current.includes(action.shiftId)) current.push(action.shiftId);
    return {
      ...answers,
      employee_shifts: {
        ...answers.employee_shifts,
        [action.employeeId]: current,
      },
    };
  }
  if (action.type === 'enable_sector_24h') {
    const days = [1, 2, 3, 4, 5, 6, 0];
    return {
      ...answers,
      sector_schedules: {
        ...answers.sector_schedules,
        [action.sector]: days.map((day) => ({
          day,
          enabled: true,
          intervals: [{ start: '00:00', end: '24:00' }],
        })),
      },
    };
  }
  if (action.type === 'reduce_shift_minimum') {
    const daySet = new Set(action.days);
    return {
      ...answers,
      coverage: answers.coverage.map((row) => {
        if (row.shift_id !== action.shiftId || !daySet.has(row.day)) return row;
        const nextMin = Math.max(0, row.minimum - 1);
        return {
          ...row,
          minimum: nextMin,
          ideal: Math.max(nextMin, row.ideal),
        };
      }),
    };
  }
  return answers;
}
