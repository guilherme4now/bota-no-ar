/**
 * Módulo de Cálculo de Horas Extras e Conformidade com Convenção Coletiva / CLT.
 */

import { parseISO, format, startOfWeek, addDays } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { netMinutes, type PlanAssignment, type PlanningRules } from './scale-planning';
import type { SetupAnswers } from './scale-setup';
import { getNationalHolidaysBR } from './scale-holidays';

export interface EmployeeContractRegime {
  sector?: string;
  regime:
    | '5x2_8h48'
    | '5x2_8h24'
    | '5x2_8h'
    | '5x2_36h'
    | 'scale_6x1'
    | 'alternating_6x1_4x3'
    | 'scale_6h'
    | 'part_time_26h'
    | 'part_time_30h'
    | 'scale_4x3_36h'
    | 'scale_12x36'
    | 'custom';
  dailyHours: number;
  weeklyHours: number;
  sundayRotation1x1?: boolean | undefined;
}

export interface OvertimeDetail {
  employeeId: string;
  regularMinutes: number;
  overtimeWeekdayMinutes: number; // 50%
  overtimeSundayMinutes: number;  // 100% (domingos sem folga compensatória + feriados sem folga)
  totalOvertimeMinutes: number;
  totalWorkedMinutes: number;
  contractWeeklyMinutes: number;
  excessDailyMinutes: number;
  excessWeeklyMinutes: number;
  rawNightMinutes: number;
  reducedNightMinutes: number;
  nightExtensionRawMinutes: number;
  nightExtensionReducedMinutes: number;
  holidayWorkedMinutes: number;
  holidayCount: number;
  sundayCount: number;
}

export interface OvertimeOptions {
  specialDates?: SetupAnswers['special_dates'] | undefined;
  includeNightExtension?: boolean | undefined;
  alternating?: boolean | undefined;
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
  'scale_6x1': { regime: 'scale_6x1', dailyHours: 8.0, weeklyHours: 44 }, // 6 dias/sem com 1 folga semanal, até 44h/sem
  'alternating_6x1_4x3': { regime: 'alternating_6x1_4x3', dailyHours: 8.0, weeklyHours: 40 }, // 1 semana 6x1 + 1 semana 4x3 (média 5x2)
  'scale_6h': { regime: 'scale_6h', dailyHours: 6.0, weeklyHours: 30 }, // 6h = 360 min
  'part_time_26h': { regime: 'part_time_26h', dailyHours: 5.2, weeklyHours: 26 }, // Art. 58-A CLT
  'part_time_30h': { regime: 'part_time_30h', dailyHours: 6.0, weeklyHours: 30 }, // Art. 58-A CLT (sem HE)
  'scale_4x3_36h': { regime: 'scale_4x3_36h', dailyHours: 9.0, weeklyHours: 36 }, // 4x3 (36h)
  'scale_12x36': { regime: 'scale_12x36', dailyHours: 12.0, weeklyHours: 42 },
  'custom': { regime: 'custom', dailyHours: 8.0, weeklyHours: 44 },
};

// The result depends only on the exact interval, unit timezone and break, not
// the employee or the remaining schedule. A bounded cache avoids repeating
// thousands of identical minute-by-minute timezone conversions across audits.
type NightMinutes = {
  rawNightMinutes: number;
  reducedNightMinutes: number;
  nightExtensionRawMinutes: number;
  nightExtensionReducedMinutes: number;
};
const nightMinutesCache = new Map<string, NightMinutes>();
// Candidate shifts often differ by a single minute. Reuse unit-local
// classification for the same absolute minute without approximating DST.
const localMinuteCache = new Map<string, {hour:number;date:string}>();
const LOCAL_MINUTE_CACHE_LIMIT = 50000;
const localFormatters = new Map<string, Intl.DateTimeFormat>();
function localMinuteInfo(t:number,timezone:string){
  const minute=Math.floor(t/60000);
  const key=timezone+'|'+minute;
  const cached=localMinuteCache.get(key);
  if(cached)return cached;
  let formatter=localFormatters.get(timezone);
  if(!formatter){
    formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
    localFormatters.set(timezone,formatter);
  }
  const parts=formatter.formatToParts(minute*60000);
  const get=(type:string)=>parts.find(p=>p.type===type)?.value??'';
  const value={hour:Number(get('hour')),date:get('year')+'-'+get('month')+'-'+get('day')};
  if(localMinuteCache.size>=LOCAL_MINUTE_CACHE_LIMIT)localMinuteCache.delete(localMinuteCache.keys().next().value!);
  localMinuteCache.set(key,value);
  return value;
}

const NIGHT_CACHE_LIMIT = 2048;

function contractRegime(employeeId: string, regimes: Record<string, EmployeeContractRegime>, rules?: PlanningRules): EmployeeContractRegime {
  const explicit = regimes[employeeId];
  if (explicit) return explicit;
  const fallback = DEFAULT_REGIMES['5x2_8h48']!;
  return {
    ...fallback,
    dailyHours: rules && Number.isFinite(rules.daily) && rules.daily > 0 ? rules.daily / 60 : fallback.dailyHours,
    weeklyHours: rules && Number.isFinite(rules.weekly) && rules.weekly > 0 ? rules.weekly / 60 : fallback.weeklyHours,
  };
}

/**
 * Calcula minutos trabalhados em janela noturna urbana (22h às 05h) e aplica a hora noturna reduzida CLT Art. 73 §1º (52m30s = fator 60/52.5),
 * descontando o intervalo intrajornada (breakMinutes) centralizado no turno.
 * Também apura os minutos em prorrogação após as 05h (Súmula 60, II do TST) quando a jornada atravessa a madrugada com >= 4h noturnas.
 */
export function calculateNightReducedMinutes(
  startsAtIso: string,
  endsAtIso: string,
  timezone = 'America/Sao_Paulo',
  breakMinutes = 0,
): NightMinutes {
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { rawNightMinutes: 0, reducedNightMinutes: 0, nightExtensionRawMinutes: 0, nightExtensionReducedMinutes: 0 };
  }
  const totalGrossMinutes = (endMs - startMs) / 60_000;
  const safeBreakMinutes = Math.max(0, Math.min(breakMinutes, totalGrossMinutes));
  const cacheKey = JSON.stringify([startMs, endMs, timezone, safeBreakMinutes]);
  const cached = nightMinutesCache.get(cacheKey);
  if (cached) return { ...cached };
  const breakStartMs = startMs + ((totalGrossMinutes - safeBreakMinutes) / 2) * 60_000;
  const breakEndMs = breakStartMs + safeBreakMinutes * 60_000;
  const startDateLocal = formatInTimeZone(startMs, timezone, 'yyyy-MM-dd');

  let rawNightMinutes = 0;
  let post5amMinutes = 0;
  // Split at exact minute boundaries and break boundaries, including partial first/last minutes.
  for (let t = startMs; t < endMs;) {
    let next = Math.min(endMs, (Math.floor(t / 60_000) + 1) * 60_000);
    if (safeBreakMinutes > 0) {
      if (t < breakStartMs && breakStartMs < next) next = breakStartMs;
      else if (t < breakEndMs && breakEndMs < next) next = breakEndMs;
    }
    const isBreakSlice = safeBreakMinutes > 0 && t >= breakStartMs && next <= breakEndMs;
    if (!isBreakSlice) {
      // Unit-local hour, independent of the server or browser timezone.
      const {hour:h,date:curDateLocal} = localMinuteInfo(t,timezone);
      const sliceMin = (next - t) / 60_000;
      if (h >= 22 || h < 5) {
        rawNightMinutes += sliceMin;
      } else if (h >= 5 && h < 12) {
        if (curDateLocal !== startDateLocal) {
          post5amMinutes += sliceMin;
        }
      }
    }
    t = next;
  }

  const rawNightRounded = Math.round(rawNightMinutes);
  const reducedNightMinutes = Math.round(rawNightMinutes * (60 / 52.5));
  // Súmula 60, II TST: prorrogação após 05h somente quando houve jornada noturna relevante (>= 4h entre 22h e 05h).
  const qualifiesExtension = rawNightRounded >= 240 && post5amMinutes > 0;
  const nightExtensionRawMinutes = qualifiesExtension ? Math.round(post5amMinutes) : 0;
  const nightExtensionReducedMinutes = qualifiesExtension ? Math.round(post5amMinutes * (60 / 52.5)) : 0;

  const result = { rawNightMinutes: rawNightRounded, reducedNightMinutes, nightExtensionRawMinutes, nightExtensionReducedMinutes };
  if (nightMinutesCache.size >= NIGHT_CACHE_LIMIT) nightMinutesCache.delete(nightMinutesCache.keys().next().value!);
  nightMinutesCache.set(cacheKey, result);
  return { ...result };
}

/**
 * Retorna a duração líquida equivalente CLT da jornada (em minutos), aplicando a hora noturna reduzida
 * (CLT Art. 73 §1º, 52m30s) sobre os minutos trabalhados entre 22h e 05h após desconto do intervalo.
 * Quando includeNightExtension=true, aplica também o fator reduzido sobre a prorrogação após 05h (Súmula 60, II TST).
 */
export function effectiveCltMinutes(
  a: Pick<PlanAssignment, 'starts_at' | 'ends_at' | 'break_minutes'>,
  timezone = 'America/Sao_Paulo',
  includeNightExtension = false,
): number {
  const clock = Math.max(0, Math.round(netMinutes(a)));
  if (clock === 0) return 0;
  const night = calculateNightReducedMinutes(a.starts_at, a.ends_at, timezone, a.break_minutes);
  if (night.rawNightMinutes <= 0) return clock;
  const base = (clock - night.rawNightMinutes) + night.reducedNightMinutes;
  if (includeNightExtension && night.nightExtensionRawMinutes > 0) {
    return (base - night.nightExtensionRawMinutes) + night.nightExtensionReducedMinutes;
  }
  return base;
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
  const night = calculateNightReducedMinutes(startsAtIso, endsAtIso, timezone, breakMinutes);
  return night.nightExtensionRawMinutes > 0;
}

/**
 * Verifica se a data é feriado trabalhado sem folga compensatória registrada para o colaborador.
 */
function holidayStatusForAssignment(
  date: string,
  employeeId: string,
  specialDates?: SetupAnswers['special_dates'],
): { isHoliday: boolean; compensated: boolean; name?: string } {
  const match = specialDates?.find((sd) => sd.date === date);
  // Fixed national holidays exist independently of optional operational overrides.
  const national = getNationalHolidaysBR(Number(date.slice(0, 4))).find(h => h.date === date);
  if (!national && (!match || match.scope === 'empresa' || match.scope === 'comemorativa')) {
    return { isHoliday: false, compensated: false };
  }
  const override = match?.employee_overrides?.find((ov) => ov.employee_id === employeeId);
  return {
    isHoliday: true,
    compensated: override?.compensatory_off === true,
    name: national?.name ?? match!.name,
  };
}

/** Split holiday exposure by actual local calendar date, preserving the same
 * estimated midpoint break and reduced-hour total as the shift calculation. */
export function estimatedWorkedMinutesByDate(a:PlanAssignment,timezone:string,includeExt=false):Array<{date:string;minutes:number}> {
 const start=Date.parse(a.starts_at),end=Date.parse(a.ends_at);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
 const total=effectiveCltMinutes(a,timezone,includeExt);
 const first=formatInTimeZone(start,timezone,'yyyy-MM-dd');
 const last=formatInTimeZone(end-1,timezone,'yyyy-MM-dd');
 if(first===last)return [{date:first,minutes:total}];
 const pause=Math.max(0,Math.min(a.break_minutes,(end-start)/60000))*60000;
 const breakStart=start+(end-start-pause)/2,breakEnd=breakStart+pause;
 const at=(date:string,time:string)=>+fromZonedTime(date+'T'+time+':00',timezone);
 const net=(lo:number,hi:number)=>{
  lo=Math.max(lo,start);hi=Math.min(hi,end);
  return Math.max(0,hi-lo-Math.max(0,Math.min(hi,breakEnd)-Math.max(lo,breakStart)))/60000;
 };
 const reducedExtension=includeExt&&calculateNightReducedMinutes(a.starts_at,a.ends_at,timezone,a.break_minutes).nightExtensionRawMinutes>0;
 const parts:Array<{date:string;minutes:number}>=[];
 for(let d=first;d<=last;d=format(addDays(parseISO(d),1),'yyyy-MM-dd')){
  const next=format(addDays(parseISO(d),1),'yyyy-MM-dd');
  const midnight=at(d,'00:00'),five=at(d,'05:00'),twelve=at(d,'12:00'),night=at(d,'22:00'),endDay=at(next,'00:00');
  const clock=net(midnight,endDay);
  const reduced=net(midnight,five)+net(night,endDay)+(reducedExtension&&d!==first?net(five,twelve):0);
  if(clock>0)parts.push({date:d,minutes:clock+reduced/7});
 }
 // Round cumulatively so the components always sum to the existing shift total.
 let cumulative=0,allocated=0;
 return parts.map((part,i)=>{
  cumulative+=part.minutes;
  const next=i===parts.length-1?total:Math.min(total,Math.round(cumulative));
  const minutes=Math.max(0,next-allocated);allocated=next;
  return {date:part.date,minutes};
 });
}

/**
 * Calcula horas normais e horas extras (50% e 100%) para os colaboradores com base nas escalas e perfis,
 * considerando:
 * - Hora noturna reduzida (CLT Art. 73 §1º) e opcionalmente prorrogação Súmula 60 II TST;
 * - Feriados trabalhados sem folga compensatória pagos integralmente a 100% (Lei 605/49 Art. 9º / Súmula 146 TST);
 * - Domingos trabalhados sem folga compensatória na mesma semana pagos a 100% (Súmula 146 TST).
 */
export function calculateOvertime(
  assignments: PlanAssignment[],
  employees: { id: string; display_name: string }[],
  employeeRegimes: Record<string, EmployeeContractRegime> = {},
  rules?: PlanningRules,
  timezone = 'America/Sao_Paulo',
  options: OvertimeOptions = {},
): Record<string, OvertimeDetail> {
  const result: Record<string, OvertimeDetail> = {};
  const includeExt = options.includeNightExtension === true;

  for (const emp of employees) {
    const regime = contractRegime(emp.id, employeeRegimes, rules);
    const contractDailyMin = Math.round(regime.dailyHours * 60);
    const contractWeeklyMin = Math.round(regime.weeklyHours * 60);
    const empRegimeKey = employeeRegimes[emp.id]?.regime;
    const isAlt = empRegimeKey
      ? empRegimeKey === 'alternating_6x1_4x3' || empRegimeKey === 'scale_6x1'
      : options.alternating === true;
    const maxRegularDaysPerWeek = isAlt ? 6 : 5;

    const empAssignments = assignments.filter((a) => a.employee_id === emp.id);

    // Pré-agrupa dias trabalhados por semana ISO (segunda a domingo) para identificar domingos sem folga compensatória.
    const daysCountByWeek = new Map<string, Set<string>>();
    for (const a of empAssignments) {
      const wk = format(startOfWeek(parseISO(a.date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const set = daysCountByWeek.get(wk) || new Set<string>();
      set.add(a.date);
      daysCountByWeek.set(wk, set);
    }

    let regularMinutes = 0;
    let overtimeWeekdayMinutes = 0;
    let overtimeSundayMinutes = 0;
    let excessDailyMinutes = 0;
    let rawNightMinutes = 0;
    let reducedNightMinutes = 0;
    let nightExtensionRawMinutes = 0;
    let nightExtensionReducedMinutes = 0;
    let holidayWorkedMinutes = 0;
    const holidayDates = new Set<string>();
    let sundayCount = 0;

    // Rastreia minutos regulares por semana para apurar excesso semanal (50%) sem duplicar o que já entrou como 100%.
    const regularByWeek = new Map<string, number>();
    const workedByWeek = new Map<string, number>();

    for (const a of empAssignments) {
      const night = calculateNightReducedMinutes(a.starts_at, a.ends_at, timezone, a.break_minutes);
      rawNightMinutes += night.rawNightMinutes;
      reducedNightMinutes += night.reducedNightMinutes;
      nightExtensionRawMinutes += night.nightExtensionRawMinutes;
      nightExtensionReducedMinutes += night.nightExtensionReducedMinutes;

      const workedMin = effectiveCltMinutes(a, timezone, includeExt);
      const parsedDate = parseISO(a.date);
      const wk = format(startOfWeek(parsedDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const isSunday = (parsedDate.getDay() + 6) % 7 === 6;
      const dateParts=estimatedWorkedMinutesByDate(a,timezone,includeExt);
      let holidayPremium=0;
      for(const part of dateParts){
        const holiday=holidayStatusForAssignment(part.date,emp.id,options.specialDates);
        if(!holiday.isHoliday||part.minutes<=0)continue;
        holidayDates.add(part.date);
        holidayWorkedMinutes+=part.minutes;
        if(!holiday.compensated)holidayPremium+=part.minutes;
      }
      if (isSunday) sundayCount += 1;

      workedByWeek.set(wk, (workedByWeek.get(wk) || 0) + workedMin);

      const dailyExcess = Math.max(0, workedMin - contractDailyMin);
      excessDailyMinutes += dailyExcess;

      // Only the actual calendar-day holiday portion enters the 100% estimate.
      // Do not count it again as ordinary daily overtime.
      overtimeSundayMinutes+=holidayPremium;
      const remaining=workedMin-holidayPremium;
      const remainingExcess=Math.max(0,remaining-contractDailyMin);
      if(remaining<=0)continue;

      // Caso 2: Domingo trabalhado SEM folga compensatória na mesma semana (> limite semanal de dias trabalhados -> Súmula 146 TST).
      const workedDaysThisWeek = daysCountByWeek.get(wk)?.size ?? 0;
      if (isSunday && workedDaysThisWeek > maxRegularDaysPerWeek) {
        overtimeSundayMinutes += remaining;
        continue;
      }

      // Caso 3: Domingo com folga compensatória na semana -> horas normais até o limite diário + excesso a 100%.
      if (isSunday) {
        const reg = Math.min(remaining, contractDailyMin);
        regularMinutes += reg;
        regularByWeek.set(wk, (regularByWeek.get(wk) || 0) + reg);
        overtimeSundayMinutes += remainingExcess;
        continue;
      }

      // Caso 4: Dia útil (ou feriado com folga compensatória marcada) -> horas normais + excesso diário a 50%.
      const reg = Math.min(remaining, contractDailyMin);
      regularMinutes += reg;
      regularByWeek.set(wk, (regularByWeek.get(wk) || 0) + reg);
      overtimeWeekdayMinutes += remainingExcess;
    }

    // Excesso semanal sobre horas regulares que ainda não foi computado como extra diária ou 100% vira HE 50%.
    for (const weekRegular of regularByWeek.values()) {
      const extra = Math.max(0, weekRegular - contractWeeklyMin);
      regularMinutes -= extra;
      overtimeWeekdayMinutes += extra;
    }

    const totalWorked = regularMinutes + overtimeWeekdayMinutes + overtimeSundayMinutes;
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
      rawNightMinutes,
      reducedNightMinutes,
      nightExtensionRawMinutes,
      nightExtensionReducedMinutes,
      holidayWorkedMinutes,
      holidayCount:holidayDates.size,
      sundayCount,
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
  options: {
    timezone?: string;
    alternating?: boolean;
    sundayRotationMaxWeeks?: number;
    specialDates?: SetupAnswers['special_dates'];
    includeNightExtension?: boolean;
  } = {}
): UnionAuditReport {
  const timezone = options.timezone || 'America/Sao_Paulo';
  const sundayRotationMaxWeeks = options.sundayRotationMaxWeeks ?? 3;
  const includeNightExtension = options.includeNightExtension === true;
  const isAlternating = (id: string) => employeeRegimes[id]
    ? employeeRegimes[id].regime === 'alternating_6x1_4x3' || employeeRegimes[id].regime === 'scale_6x1'
    : options.alternating === true;
  const checks: UnionComplianceCheck[] = [];
  const overtimeMap = calculateOvertime(assignments, employees, employeeRegimes, rules, timezone, {
    specialDates: options.specialDates,
    includeNightExtension,
    alternating: options.alternating,
  });

  // 1. Verificação de Intervalo Interjornada (CLT Art. 66: Mínimo 11 horas)
  // + Descanso Semanal Remunerado + Interjornada = 35 horas consecutivas (CLT Art. 66 + Art. 67 / Súmula 110 TST)
  const interjourneyViolators: string[] = [];
  const dsr35Violators: string[] = [];
  for (const emp of employees) {
    const empRows = assignments
      .filter((a) => a.employee_id === emp.id)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    for (let i = 1; i < empRows.length; i++) {
      const prev = empRows[i - 1];
      const curr = empRows[i];
      if (prev && curr) {
        const restGapMinutes = (Date.parse(curr.starts_at) - Date.parse(prev.ends_at)) / 60000;
        if (restGapMinutes < 660 && !interjourneyViolators.includes(emp.display_name)) {
          interjourneyViolators.push(emp.display_name);
        }
        // Quando há pelo menos 1 dia de folga no calendário entre dois turnos (curr.date - prev.date >= 2 dias),
        // o descanso contínuo entre o fim de um turno e o início do seguinte após o DSR deve ser >= 35h (2100 min · Súmula 110 TST).
        const calendarDayDiff = Math.round(
          (Date.parse(`${curr.date}T12:00:00Z`) - Date.parse(`${prev.date}T12:00:00Z`)) / 86_400_000,
        );
        if (calendarDayDiff >= 2 && restGapMinutes < 2100 && !dsr35Violators.includes(emp.display_name)) {
          const gapH = Math.round((restGapMinutes / 60) * 10) / 10;
          dsr35Violators.push(`${emp.display_name} (${gapH}h)`);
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

  checks.push({
    id: 'dsr_35h',
    category: 'descanso',
    title: 'DSR + Interjornada (35h consecutivas)',
    status: dsr35Violators.length > 0 ? 'error' : 'passed',
    lawArticle: 'CLT Art. 66/67 · Súm. 110 TST',
    description: dsr35Violators.length > 0
      ? `Descanso contínuo inferior a 35h (24h DSR + 11h interjornada) após dia de folga para: ${dsr35Violators.join(', ')}.`
      : 'Todas as folgas entre turnos respeitam o descanso mínimo de 35 horas consecutivas (24h DSR + 11h interjornada).',
    affectedEmployees: dsr35Violators,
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
    const regime = contractRegime(emp.id, employeeRegimes, rules);
    const maxAllowedDailyMin = Math.round((regime.dailyHours + 2) * 60);

    const empRows = assignments.filter((a) => a.employee_id === emp.id);
    for (const a of empRows) {
      if (effectiveCltMinutes(a, timezone, includeNightExtension) > maxAllowedDailyMin) {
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
  let totalExtRawMin = 0;
  let totalExtReducedMin = 0;
  for (const a of assignments) {
    const night = calculateNightReducedMinutes(a.starts_at, a.ends_at, timezone, a.break_minutes);
    if (night.rawNightMinutes > 0) {
      totalRawNightMin += night.rawNightMinutes;
      totalReducedNightMin += night.reducedNightMinutes;
      const emp = employees.find((e) => e.id === a.employee_id);
      if (emp && !nightWorkers.includes(emp.display_name)) {
        nightWorkers.push(emp.display_name);
      }
      if (night.nightExtensionRawMinutes > 0) {
        totalExtRawMin += night.nightExtensionRawMinutes;
        totalExtReducedMin += night.nightExtensionReducedMinutes;
        if (emp && !nightExtensionWorkers.includes(emp.display_name)) {
          nightExtensionWorkers.push(emp.display_name);
        }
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
      description: `Prorrogação após 05h (${formatHM(totalExtRawMin)} relógio → ${formatHM(totalExtReducedMin)} equiv. CLT) para: ${nightExtensionWorkers.join(', ')}. ${
        includeNightExtension
          ? 'Fator reduzido já somado no cálculo de horas extras desta escala.'
          : 'Pela Súmula 60 II do TST, essas horas podem exigir adicional noturno e hora reduzida (ative a opção na Etapa 2 se aplicável à CCT).'
      }`,
      affectedEmployees: nightExtensionWorkers,
    });
  }

  // 3.6. Feriados Trabalhados (Lei 605/49 Art. 9º / Súmula 146 TST)
  {
    const uncompensatedHolidayWorkers: string[] = [];
    const compensatedHolidayWorkers: string[] = [];
    for (const a of assignments) {
      const emp = employees.find((e) => e.id === a.employee_id);
      if (!emp) continue;
      for(const part of estimatedWorkedMinutesByDate(a,timezone,includeNightExtension)){
        const h=holidayStatusForAssignment(part.date,a.employee_id,options.specialDates);
        if(!h.isHoliday||part.minutes<=0)continue;
        if(h.compensated){
          if(!compensatedHolidayWorkers.includes(emp.display_name))compensatedHolidayWorkers.push(emp.display_name);
        } else if(!uncompensatedHolidayWorkers.includes(emp.display_name))uncompensatedHolidayWorkers.push(emp.display_name);
      }
    }
    if (uncompensatedHolidayWorkers.length > 0 || compensatedHolidayWorkers.length > 0) {
      checks.push({
        id: 'holidays_100',
        category: 'hora_extra',
        title: 'Trabalho em Feriados (100% ou Folga Compensatória)',
        status: uncompensatedHolidayWorkers.length > 0 ? 'warning' : 'passed',
        lawArticle: 'Lei 605/49 Art. 9º · Súm. 146 TST',
        description: uncompensatedHolidayWorkers.length > 0
          ? `Feriado trabalhado sem folga compensatória (computado integralmente como HE 100%) para: ${uncompensatedHolidayWorkers.join(', ')}.${
              compensatedHolidayWorkers.length > 0 ? ` Com folga compensatória marcada: ${compensatedHolidayWorkers.join(', ')}.` : ''
            }`
          : `Trabalho em feriado com folga compensatória registrada para: ${compensatedHolidayWorkers.join(', ')}.`,
        affectedEmployees: uncompensatedHolidayWorkers,
      });
    }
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
  const art386Violators: string[] = [];
  const unitMaxConsecutiveSundays = sundayRotationMaxWeeks >= 2 ? sundayRotationMaxWeeks - 1 : Infinity;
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

    const isArt386 = employeeRegimes[emp.id]?.sundayRotation1x1 === true;
    const empMaxConsecutive = isArt386 ? 1 : unitMaxConsecutiveSundays;
    if (Number.isFinite(empMaxConsecutive) && periodSundays.length > empMaxConsecutive) {
      let sunStreak = 0;
      for (const sun of periodSundays) {
        if (empDateSet.has(sun)) {
          sunStreak++;
          if (sunStreak > empMaxConsecutive) {
            if (isArt386) art386Violators.push(emp.display_name);
            else sundayStreakViolators.push(emp.display_name);
            break;
          }
        } else {
          sunStreak = 0;
        }
      }
    }
  }

  const sundayAffected = Array.from(new Set([...sundayCompViolators, ...sundayStreakViolators, ...art386Violators]));
  const sundayDescriptions: string[] = [];
  if (sundayCompViolators.length > 0) {
    sundayDescriptions.push(`Trabalho aos domingos sem compensação de folga integral (computado como HE 100%): ${sundayCompViolators.join(', ')}.`);
  }
  if (art386Violators.length > 0) {
    sundayDescriptions.push(
      `Escala dominical 1×1 excedida (CLT Art. 386 · revezamento quinzenal — 2+ domingos seguidos): ${art386Violators.join(', ')}.`,
    );
  }
  if (sundayStreakViolators.length > 0) {
    sundayDescriptions.push(
      `Rodízio dominical excedido (mais de ${unitMaxConsecutiveSundays} domingo(s) consecutivo(s) sem folga — limite 1 a cada ${sundayRotationMaxWeeks} sem.): ${sundayStreakViolators.join(', ')}.`,
    );
  }

  checks.push({
    id: 'sunday_rotation',
    category: 'domingo',
    title: 'Repouso Semanal e Rodízio de Domingos (DSR)',
    status: sundayAffected.length > 0 ? 'warning' : 'passed',
    lawArticle: 'Lei 10.101/00 · CLT Art. 67 / 386',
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
      ? 'Nenhum conflito encontrado nas regras verificadas. Apuração de jornada prevista (escala); não substitui ponto eletrônico (Portaria 671/2021 MTP) nem revisão da CCT.'
      : `Atenção: foram identificadas ${errors} pendência(s) trabalhista(s) crítica(s) e ${warnings} aviso(s). Conferir CCT e folha.`,
  };
}

