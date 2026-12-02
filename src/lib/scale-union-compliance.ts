/**
 * Módulo de Cálculo de Horas Extras e Conformidade com Convenção Coletiva / CLT.
 */

import { parseISO, format, addDays, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { netMinutes, type PlanAssignment, type PlanningRules } from './scale-planning';

export interface EmployeeContractRegime {
  sector?: string;
  regime:
    | '5x2_8h48'
    | '5x2_8h24'
    | '5x2_8h'
    | '5x2_36h'
    | 'alternating_6x1_4x3'
    | 'scale_6h'
    | 'part_time_26h'
    | 'part_time_30h'
    | 'scale_4x3_36h'
    | 'scale_12x36'
    | 'custom';
  dailyHours: number;
  weeklyHours: number;
}

export interface OvertimeDetail {
  employeeId: string;
  regularMinutes: number;
  overtimeWeekdayMinutes: number; // 50%
  overtimeSundayMinutes: number;  // 100%
  totalOvertimeMinutes: number;
  totalWorkedMinutes: number;
  contractWeeklyMinutes: number;
  excessDailyMinutes: number;
  excessWeeklyMinutes: number;
}

export interface UnionComplianceCheck {
  id: string;
  category: 'jornada' | 'descanso' | 'domingo' | 'hora_extra' | 'intervalo';
  title: string;
  status: 'passed' | 'warning' | 'error';
  lawArticle: string;
  description: string;
  affectedEmployees: string[];
}

export interface UnionAuditReport {
  isCompliant: boolean;
  score: number; // 0 a 100
  totalRegularHours: number;
  totalOvertime50Hours: number;
  totalOvertime100Hours: number;
  totalOvertimeHours: number;
  overtimeByEmployee: Record<string, OvertimeDetail>;
  checks: UnionComplianceCheck[];
  summaryMessage: string;
}

export const DEFAULT_REGIMES: Record<string, EmployeeContractRegime> = {
  '5x2_8h48': { regime: '5x2_8h48', dailyHours: 8.8, weeklyHours: 44 }, // 8h48min = 528 min (até 15/12/2026)
  '5x2_8h24': { regime: '5x2_8h24', dailyHours: 8.4, weeklyHours: 42 }, // 8h24min = 504 min (16/12/2026 a 15/12/2027)
  '5x2_8h': { regime: '5x2_8h', dailyHours: 8.0, weeklyHours: 40 },   // 8h = 480 min (etapa final 40h)
  '5x2_36h': { regime: '5x2_36h', dailyHours: 7.2, weeklyHours: 36 }, // 7h12min (36h)
  'alternating_6x1_4x3': { regime: 'alternating_6x1_4x3', dailyHours: 8.0, weeklyHours: 40 }, // 1 semana 6x1 + 1 semana 4x3 (média 5x2)
  'scale_6h': { regime: 'scale_6h', dailyHours: 6.0, weeklyHours: 30 }, // 6h = 360 min
  'part_time_26h': { regime: 'part_time_26h', dailyHours: 5.2, weeklyHours: 26 }, // Art. 58-A CLT
  'part_time_30h': { regime: 'part_time_30h', dailyHours: 6.0, weeklyHours: 30 }, // Art. 58-A CLT (sem HE)
  'scale_4x3_36h': { regime: 'scale_4x3_36h', dailyHours: 9.0, weeklyHours: 36 }, // 4x3 (36h)
  'scale_12x36': { regime: 'scale_12x36', dailyHours: 12.0, weeklyHours: 42 },
  'custom': { regime: 'custom', dailyHours: 8.0, weeklyHours: 44 },
};

/**
 * Calcula minutos trabalhados em janela noturna urbana (22h às 05h) e aplica a hora noturna reduzida CLT Art. 73 §1º (52m30s = fator 60/52.5),
 * descontando o intervalo intrajornada (breakMinutes) centralizado no turno.
 */
export function calculateNightReducedMinutes(
  startsAtIso: string,
  endsAtIso: string,
  timezone = 'America/Sao_Paulo',
  breakMinutes = 0,
): { rawNightMinutes: number; reducedNightMinutes: number } {
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { rawNightMinutes: 0, reducedNightMinutes: 0 };
  }
  const totalGrossMinutes = (endMs - startMs) / 60_000;
  const safeBreakMinutes = Math.max(0, Math.min(breakMinutes, totalGrossMinutes));
  const breakStartMs = startMs + ((totalGrossMinutes - safeBreakMinutes) / 2) * 60_000;
  const breakEndMs = breakStartMs + safeBreakMinutes * 60_000;

  let rawNightMinutes = 0;
  // Split at exact minute boundaries and break boundaries, including partial first/last minutes.
  // Local night-window boundaries are whole minutes; never classify a bucket crossing them.
  for (let t = startMs; t < endMs;) {
    let next = Math.min(endMs, (Math.floor(t / 60_000) + 1) * 60_000);
    if (safeBreakMinutes > 0) {
      if (t < breakStartMs && breakStartMs < next) next = breakStartMs;
      else if (t < breakEndMs && breakEndMs < next) next = breakEndMs;
    }
    const isBreakSlice = safeBreakMinutes > 0 && t >= breakStartMs && next <= breakEndMs;
    if (!isBreakSlice) {
      // Unit-local hour, independent of the server or browser timezone.
      const h = Number(formatInTimeZone(t, timezone, 'H'));
      if (h >= 22 || h < 5) {
        rawNightMinutes += (next - t) / 60_000;
      }
    }
    t = next;
  }
  const reducedNightMinutes = Math.round(rawNightMinutes * (60 / 52.5));
  return { rawNightMinutes: Math.round(rawNightMinutes), reducedNightMinutes };
}

/**
 * Retorna a duração líquida equivalente CLT da jornada (em minutos), aplicando a hora noturna reduzida
 * (CLT Art. 73 §1º, 52m30s) sobre os minutos trabalhados entre 22h e 05h após desconto do intervalo.
 */
export function effectiveCltMinutes(
  a: Pick<PlanAssignment, 'starts_at' | 'ends_at' | 'break_minutes'>,
  timezone = 'America/Sao_Paulo',
): number {
  const clock = Math.max(0, Math.round(netMinutes(a)));
  if (clock === 0) return 0;
  const night = calculateNightReducedMinutes(a.starts_at, a.ends_at, timezone, a.break_minutes);
  if (night.rawNightMinutes <= 0) return clock;
  return (clock - night.rawNightMinutes) + night.reducedNightMinutes;
}

/**
 * Detecta prorrogação de jornada integralmente noturna após as 05h (Súmula 60, II do TST):
 * turno com pelo menos 4h trabalhadas na janela 22h–05h que atravessa a madrugada e termina depois das 05h00.
 */
export function hasNightExtensionAfter5am(
  startsAtIso: string,
  endsAtIso: string,
  timezone = 'America/Sao_Paulo',
  breakMinutes = 0,
): boolean {
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false;
  const startDateLocal = formatInTimeZone(startMs, timezone, 'yyyy-MM-dd');
  const endDateLocal = formatInTimeZone(endMs, timezone, 'yyyy-MM-dd');
  if (startDateLocal === endDateLocal) return false;
  const endHour = Number(formatInTimeZone(endMs, timezone, 'H'));
  const endMin = Number(formatInTimeZone(endMs, timezone, 'm'));
  const endLocalMinutes = endHour * 60 + endMin;
  if (endLocalMinutes <= 300 || endLocalMinutes > 720) return false;
  const night = calculateNightReducedMinutes(startsAtIso, endsAtIso, timezone, breakMinutes);
  return night.rawNightMinutes >= 240;
}

/**
 * Calcula horas normais e horas extras (50% e 100%) para os colaboradores com base nas escalas e perfis,
 * considerando a hora noturna reduzida (CLT Art. 73 §1º).
 */
export function calculateOvertime(
  assignments: PlanAssignment[],
  employees: { id: string; display_name: string }[],
  employeeRegimes: Record<string, EmployeeContractRegime> = {},
  rules?: PlanningRules,
  timezone = 'America/Sao_Paulo',
): Record<string, OvertimeDetail> {
  const result: Record<string, OvertimeDetail> = {};

  for (const emp of employees) {
    const regime = employeeRegimes[emp.id] ?? DEFAULT_REGIMES['5x2_8h48'];
    if (!regime) throw new Error('Regime padrão não configurado.');
    const contractDailyMin = Math.round(regime.dailyHours * 60);
    const contractWeeklyMin = Math.round(regime.weeklyHours * 60);

    const empAssignments = assignments.filter((a) => a.employee_id === emp.id);

    let regularMinutes = 0;
    let overtimeWeekdayMinutes = 0;
    let overtimeSundayMinutes = 0;
    let excessDailyMinutes = 0;

    // Agrupa por dia da semana
    for (const a of empAssignments) {
      const workedMin = effectiveCltMinutes(a, timezone);
      const isSunday = (parseISO(a.date).getDay() + 6) % 7 === 6; // domingo

      // Se trabalhou além da jornada contratual diária
      const dailyExcess = Math.max(0, workedMin - contractDailyMin);
      excessDailyMinutes += dailyExcess;

      if (isSunday) {
        // Horas em domingo são apuradas separadamente (100% ou compensação)
        if (workedMin > contractDailyMin) {
          regularMinutes += contractDailyMin;
          overtimeSundayMinutes += dailyExcess;
        } else {
          regularMinutes += workedMin;
        }
      } else {
        regularMinutes += Math.min(workedMin, contractDailyMin);
        overtimeWeekdayMinutes += dailyExcess;
      }
    }

    // Weekly excess not already counted as daily excess becomes weekday overtime.
    const regularByWeek = new Map<string, number>();
    for (const a of empAssignments) {
      const wk = format(startOfWeek(parseISO(a.date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
      regularByWeek.set(wk, (regularByWeek.get(wk) || 0) + Math.min(effectiveCltMinutes(a, timezone), contractDailyMin));
    }
    for (const weekRegular of regularByWeek.values()) {
      const extra = Math.max(0, weekRegular - contractWeeklyMin);
      regularMinutes -= extra;
      overtimeWeekdayMinutes += extra;
    }

    const totalWorked = regularMinutes + overtimeWeekdayMinutes + overtimeSundayMinutes;
    // Calcula excesso semanal por semana isolada (evita comparar 30 dias do mês contra 44h de 1 semana)
    const workedByWeek = new Map<string, number>();
    for (const a of empAssignments) {
      const wk = format(startOfWeek(parseISO(a.date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
      workedByWeek.set(wk, (workedByWeek.get(wk) || 0) + effectiveCltMinutes(a, timezone));
    }
    let weeklyExcess = 0;
    for (const weekMin of workedByWeek.values()) {
      weeklyExcess += Math.max(0, weekMin - contractWeeklyMin);
    }

    result[emp.id] = {
      employeeId: emp.id,
      regularMinutes,
      overtimeWeekdayMinutes,
      overtimeSundayMinutes,
      totalOvertimeMinutes: overtimeWeekdayMinutes + overtimeSundayMinutes,
      totalWorkedMinutes: totalWorked,
      contractWeeklyMinutes: contractWeeklyMin,
      excessDailyMinutes,
      excessWeeklyMinutes: weeklyExcess,
    };
  }

  return result;
}

/**
 * Analisa a conformidade da escala com a CLT e Convenção Coletiva de Trabalho (CCT).
 */
export function auditUnionCompliance(
  assignments: PlanAssignment[],
  dates: string[],
  employees: { id: string; display_name: string }[],
  employeeRegimes: Record<string, EmployeeContractRegime> = {},
  rules?: PlanningRules,
  options: { timezone?: string; alternating?: boolean; sundayRotationMaxWeeks?: number } = {}
): UnionAuditReport {
  const timezone = options.timezone || 'America/Sao_Paulo';
  const sundayRotationMaxWeeks = options.sundayRotationMaxWeeks ?? 3;
  const isAlternating = (id: string) => employeeRegimes[id]
    ? employeeRegimes[id].regime === 'alternating_6x1_4x3'
    : options.alternating === true;
  const checks: UnionComplianceCheck[] = [];
  const overtimeMap = calculateOvertime(assignments, employees, employeeRegimes, rules, timezone);

  // 1. Verificação de Intervalo Interjornada (CLT Art. 66: Mínimo 11 horas)
  const interjourneyViolators: string[] = [];
  for (const emp of employees) {
    const empRows = assignments
      .filter((a) => a.employee_id === emp.id)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    for (let i = 1; i < empRows.length; i++) {
      const prev = empRows[i - 1];
      const curr = empRows[i];
      if (prev && curr) {
        const restGapMinutes = (Date.parse(curr.starts_at) - Date.parse(prev.ends_at)) / 60000;
        if (restGapMinutes < 660) { // 11 horas = 660 min
          interjourneyViolators.push(emp.display_name);
          break;
        }
      }
    }
  }

  checks.push({
    id: 'interjourney',
    category: 'descanso',
    title: 'Descanso Interjornada (11h)',
    status: interjourneyViolators.length > 0 ? 'error' : 'passed',
    lawArticle: 'CLT Art. 66',
    description: interjourneyViolators.length > 0
      ? `Intervalo inferior a 11 horas consecutivas detectado para: ${interjourneyViolators.join(', ')}.`
      : 'Todos os colaboradores possuem intervalo de pelo menos 11 horas entre jornadas.',
    affectedEmployees: interjourneyViolators,
  });

  // 2. Intervalo Intrajornada / Almoço (CLT Art. 71)
  const lunchViolators: string[] = [];
  for (const a of assignments) {
    // CLT Art. 71 thresholds apply to the worked (net) journey.
    const durationMin = netMinutes(a);
    const emp = employees.find((e) => e.id === a.employee_id);
    if (durationMin > 360 && a.break_minutes < 60) {
      if (emp && !lunchViolators.includes(emp.display_name)) {
        lunchViolators.push(emp.display_name);
      }
    } else if (durationMin > 240 && durationMin <= 360 && a.break_minutes < 15) {
      if (emp && !lunchViolators.includes(emp.display_name)) {
        lunchViolators.push(emp.display_name);
      }
    }
  }

  checks.push({
    id: 'intrajourney',
    category: 'intervalo',
    title: 'Intervalo Intrajornada (Almoço/Refeição)',
    status: lunchViolators.length > 0 ? 'warning' : 'passed',
    lawArticle: 'CLT Art. 71',
    description: lunchViolators.length > 0
      ? `Jornadas acima de 6h exigem no mínimo 1h de intervalo (ou 15 min para 4h a 6h). Ajustar: ${lunchViolators.join(', ')}.`
      : 'Pausas e intervalos de refeição atendem às normas da CLT.',
    affectedEmployees: lunchViolators,
  });

  // 3. Limite Diário de Horas Extras (CLT Art. 59: Máximo 2h extras/dia)
  const overtimeLimitViolators: string[] = [];
  for (const emp of employees) {
    const regime = employeeRegimes[emp.id] ?? DEFAULT_REGIMES['5x2_8h48'];
    if (!regime) throw new Error('Regime padrão não configurado.');
    const maxAllowedDailyMin = Math.round((regime.dailyHours + 2) * 60);

    const empRows = assignments.filter((a) => a.employee_id === emp.id);
    for (const a of empRows) {
      if (effectiveCltMinutes(a, timezone) > maxAllowedDailyMin) {
        overtimeLimitViolators.push(emp.display_name);
        break;
      }
    }
  }

  checks.push({
    id: 'overtime_limit',
    category: 'hora_extra',
    title: 'Limite Legal de 2h Extras por Dia',
    status: overtimeLimitViolators.length > 0 ? 'error' : 'passed',
    lawArticle: 'CLT Art. 59',
    description: overtimeLimitViolators.length > 0
      ? `Excedeu o limite legal de 2 horas extras diárias para: ${overtimeLimitViolators.join(', ')}.`
      : 'Nenhum colaborador ultrapassou o teto de 2 horas extras diárias.',
    affectedEmployees: overtimeLimitViolators,
  });

  // 3.5. Hora Noturna Reduzida (CLT Art. 73 §1º — 22h às 05h, 52m30s) e Prorrogação (Súmula 60 II TST)
  const formatHM = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
  };
  const nightWorkers: string[] = [];
  const nightExtensionWorkers: string[] = [];
  let totalRawNightMin = 0;
  let totalReducedNightMin = 0;
  for (const a of assignments) {
    const night = calculateNightReducedMinutes(a.starts_at, a.ends_at, timezone, a.break_minutes);
    if (night.rawNightMinutes > 0) {
      totalRawNightMin += night.rawNightMinutes;
      totalReducedNightMin += night.reducedNightMinutes;
      const emp = employees.find((e) => e.id === a.employee_id);
      if (emp && !nightWorkers.includes(emp.display_name)) {
        nightWorkers.push(emp.display_name);
      }
      if (
        emp &&
        !nightExtensionWorkers.includes(emp.display_name) &&
        hasNightExtensionAfter5am(a.starts_at, a.ends_at, timezone, a.break_minutes)
      ) {
        nightExtensionWorkers.push(emp.display_name);
      }
    }
  }
  if (nightWorkers.length > 0) {
    checks.push({
      id: 'night_reduced_hour',
      category: 'jornada',
      title: 'Hora Noturna Reduzida (22h–05h · 52m30s)',
      status: 'warning',
      lawArticle: 'CLT Art. 73 §1º',
      description: `${nightWorkers.length} colaborador(es) em horário noturno (${formatHM(totalRawNightMin)} no relógio → ${formatHM(totalReducedNightMin)} equiv. CLT, intervalo descontado). Aplicar adicional noturno (mín. 20% urbano) e conferir CCT.`,
      affectedEmployees: nightWorkers,
    });
  }
  if (nightExtensionWorkers.length > 0) {
    checks.push({
      id: 'night_extension_sumula_60',
      category: 'jornada',
      title: 'Prorrogação Noturna após 05h',
      status: 'warning',
      lawArticle: 'Súmula 60 II TST',
      description: `Jornada noturna estendida após as 05h para: ${nightExtensionWorkers.join(', ')}. Pela Súmula 60 II do TST, as horas em prorrogação após 05h também podem exigir adicional noturno e hora reduzida — conferir com contabilidade/CCT.`,
      affectedEmployees: nightExtensionWorkers,
    });
  }

  // 4. Sequência Máxima de Dias de Trabalho no Modelo 5x2 (Máximo 5 dias seguidos)
  const streakViolators: string[] = [];
  for (const emp of employees) {
    const empDates = new Set(assignments.filter((a) => a.employee_id === emp.id).map((a) => a.date));
    const maxStreak = isAlternating(emp.id) ? 6 : 5;
    let streak = 0;
    for (const d of dates) {
      if (empDates.has(d)) {
        streak++;
        if (streak > maxStreak) {
          streakViolators.push(emp.display_name);
          break;
        }
      } else {
        streak = 0;
      }
    }
  }

  checks.push({
    id: 'max_consecutive_days',
    category: 'jornada',
    title: 'Sequência de Trabalho no 5x2 (Máx. 5 dias)',
    status: streakViolators.length > 0 ? 'error' : 'passed',
    lawArticle: 'CCT 5x2 / CLT',
    description: streakViolators.length > 0
      ? `Colaborador trabalhando mais de 5 dias seguidos sem folga: ${streakViolators.join(', ')}.`
      : 'Escala 5x2 respeita o limite de 5 dias de trabalho seguidos por 2 folgas.',
    affectedEmployees: streakViolators,
  });

  // 5. Revezamento e Descanso aos Domingos (Lei 10.101/2000 e CLT Art. 67 / Art. 386)
  const sundayCompViolators: string[] = [];
  const sundayStreakViolators: string[] = [];
  const maxConsecutiveSundays = sundayRotationMaxWeeks >= 2 ? sundayRotationMaxWeeks - 1 : Infinity;
  const periodSundays = dates.filter((d) => (parseISO(d).getDay() + 6) % 7 === 6).sort();

  for (const emp of employees) {
    const empRows = assignments.filter((a) => a.employee_id === emp.id);
    const empDateSet = new Set(empRows.map((a) => a.date));
    const daysByWeek = new Map<string, { count: number; workedSunday: boolean }>();
    for (const a of empRows) {
      const d = parseISO(a.date);
      const wk = format(startOfWeek(d, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const cur = daysByWeek.get(wk) || { count: 0, workedSunday: false };
      cur.count += 1;
      if ((d.getDay() + 6) % 7 === 6) cur.workedSunday = true;
      daysByWeek.set(wk, cur);
    }
    const violatedComp = Array.from(daysByWeek.values()).some((w) => w.workedSunday && w.count > (isAlternating(emp.id) ? 6 : 5));
    if (violatedComp) {
      sundayCompViolators.push(emp.display_name);
    }

    if (Number.isFinite(maxConsecutiveSundays) && periodSundays.length > maxConsecutiveSundays) {
      let sunStreak = 0;
      for (const sun of periodSundays) {
        if (empDateSet.has(sun)) {
          sunStreak++;
          if (sunStreak > maxConsecutiveSundays) {
            sundayStreakViolators.push(emp.display_name);
            break;
          }
        } else {
          sunStreak = 0;
        }
      }
    }
  }

  const sundayAffected = Array.from(new Set([...sundayCompViolators, ...sundayStreakViolators]));
  const sundayDescriptions: string[] = [];
  if (sundayCompViolators.length > 0) {
    sundayDescriptions.push(`Trabalho aos domingos sem compensação de folga integral: ${sundayCompViolators.join(', ')}.`);
  }
  if (sundayStreakViolators.length > 0) {
    sundayDescriptions.push(
      `Rodízio dominical excedido (mais de ${maxConsecutiveSundays} domingo(s) consecutivo(s) sem folga — limite 1 a cada ${sundayRotationMaxWeeks} sem.): ${sundayStreakViolators.join(', ')}.`,
    );
  }

  checks.push({
    id: 'sunday_rotation',
    category: 'domingo',
    title: 'Repouso Semanal e Rodízio de Domingos (DSR)',
    status: sundayAffected.length > 0 ? 'warning' : 'passed',
    lawArticle: 'Lei 10.101/00 / CLT Art. 67',
    description: sundayDescriptions.length > 0
      ? sundayDescriptions.join(' ')
      : 'Folgas semanais e rodízio dominical em conformidade.',
    affectedEmployees: sundayAffected,
  });

  // Totais agregados
  let totalRegularMin = 0;
  let totalOt50Min = 0;
  let totalOt100Min = 0;

  for (const d of Object.values(overtimeMap)) {
    totalRegularMin += d.regularMinutes;
    totalOt50Min += d.overtimeWeekdayMinutes;
    totalOt100Min += d.overtimeSundayMinutes;
  }

  const errors = checks.filter((c) => c.status === 'error').length;
  const warnings = checks.filter((c) => c.status === 'warning').length;
  const score = Math.max(0, 100 - errors * 30 - warnings * 10);
  const isCompliant = errors === 0 && warnings === 0;

  return {
    isCompliant,
    score,
    totalRegularHours: Math.round((totalRegularMin / 60) * 10) / 10,
    totalOvertime50Hours: Math.round((totalOt50Min / 60) * 10) / 10,
    totalOvertime100Hours: Math.round((totalOt100Min / 60) * 10) / 10,
    totalOvertimeHours: Math.round(((totalOt50Min + totalOt100Min) / 60) * 10) / 10,
    overtimeByEmployee: overtimeMap,
    checks,
    summaryMessage: isCompliant
      ? 'Nenhum conflito encontrado nas regras verificadas. A conferência não substitui revisão da CCT aplicável.'
      : `Atenção: foram identificadas ${errors} pendência(s) trabalhista(s) crítica(s) e ${warnings} aviso(s).`,
  };
}
