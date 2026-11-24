/**
 * Módulo de Cálculo de Horas Extras e Conformidade com Convenção Coletiva / CLT.
 */

import { parseISO, format, addDays } from 'date-fns';
import { netMinutes, type PlanAssignment, type PlanningRules } from './scale-planning';

export interface EmployeeContractRegime {
  sector?: string;
  regime: '5x2_8h48' | '5x2_8h' | 'scale_6h' | 'scale_12x36' | 'custom';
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
  '5x2_8h48': { regime: '5x2_8h48', dailyHours: 8.8, weeklyHours: 44 }, // 8h48min = 528 min
  '5x2_8h': { regime: '5x2_8h', dailyHours: 8.0, weeklyHours: 40 },   // 8h = 480 min
  'scale_6h': { regime: 'scale_6h', dailyHours: 6.0, weeklyHours: 30 }, // 6h = 360 min
  'scale_12x36': { regime: 'scale_12x36', dailyHours: 12.0, weeklyHours: 42 },
  'custom': { regime: 'custom', dailyHours: 8.0, weeklyHours: 44 },
};

/**
 * Calcula horas normais e horas extras (50% e 100%) para os colaboradores com base nas escalas e perfis.
 */
export function calculateOvertime(
  assignments: PlanAssignment[],
  employees: { id: string; display_name: string }[],
  employeeRegimes: Record<string, EmployeeContractRegime> = {},
  rules?: PlanningRules
): Record<string, OvertimeDetail> {
  const result: Record<string, OvertimeDetail> = {};

  for (const emp of employees) {
    const regime = employeeRegimes[emp.id] ?? DEFAULT_REGIMES['5x2_8h48']!;
    const contractDailyMin = Math.round(regime.dailyHours * 60);
    const contractWeeklyMin = Math.round(regime.weeklyHours * 60);

    const empAssignments = assignments.filter((a) => a.employee_id === emp.id);

    let regularMinutes = 0;
    let overtimeWeekdayMinutes = 0;
    let overtimeSundayMinutes = 0;
    let excessDailyMinutes = 0;

    // Agrupa por dia da semana
    for (const a of empAssignments) {
      const workedMin = netMinutes(a);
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

    const totalWorked = regularMinutes + overtimeWeekdayMinutes + overtimeSundayMinutes;
    const weeklyExcess = Math.max(0, totalWorked - contractWeeklyMin);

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
  rules?: PlanningRules
): UnionAuditReport {
  const checks: UnionComplianceCheck[] = [];
  const overtimeMap = calculateOvertime(assignments, employees, employeeRegimes, rules);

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
    const durationMin = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000;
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
    const regime = employeeRegimes[emp.id] ?? DEFAULT_REGIMES['5x2_8h48']!;
    const maxAllowedDailyMin = Math.round((regime.dailyHours + 2) * 60);

    const empRows = assignments.filter((a) => a.employee_id === emp.id);
    for (const a of empRows) {
      if (netMinutes(a) > maxAllowedDailyMin) {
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

  // 4. Sequência Máxima de Dias de Trabalho no Modelo 5x2 (Máximo 5 dias seguidos)
  const streakViolators: string[] = [];
  for (const emp of employees) {
    const empDates = new Set(assignments.filter((a) => a.employee_id === emp.id).map((a) => a.date));
    let streak = 0;
    for (const d of dates) {
      if (empDates.has(d)) {
        streak++;
        if (streak > 5) {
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

  // 5. Revezamento e Descanso aos Domingos (Lei 10.101/2000 e Portarias CCT)
  const sundayCheckViolators: string[] = [];
  // Verifica se na semana/período alguém trabalhou no domingo sem folga prevista
  for (const emp of employees) {
    const empSundayWork = assignments.some(
      (a) => a.employee_id === emp.id && (parseISO(a.date).getDay() + 6) % 7 === 6
    );
    if (empSundayWork) {
      // Se trabalhou domingo, conferir se teve ao menos 2 folgas na semana
      const empWorkDays = assignments.filter((a) => a.employee_id === emp.id).length;
      if (empWorkDays > 5) {
        sundayCheckViolators.push(emp.display_name);
      }
    }
  }

  checks.push({
    id: 'sunday_rotation',
    category: 'domingo',
    title: 'Repouso Semanal e Escala de Domingo (DSR)',
    status: sundayCheckViolators.length > 0 ? 'warning' : 'passed',
    lawArticle: 'Lei 10.101/00 / CLT Art. 67',
    description: sundayCheckViolators.length > 0
      ? `Trabalho aos domingos sem compensação de folga integral detectado para: ${sundayCheckViolators.join(', ')}.`
      : 'Folgas semanais e revezamento dominical em conformidade.',
    affectedEmployees: sundayCheckViolators,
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
  const isCompliant = errors === 0;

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
      ? 'A escala está 100% alinhada com as normas sindicais e a CLT.'
      : `Atenção: foram identificadas ${errors} pendência(s) trabalhista(s) crítica(s) e ${warnings} aviso(s).`,
  };
}
