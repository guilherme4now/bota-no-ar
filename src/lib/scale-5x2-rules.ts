import { z } from "zod";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

/**
 * Módulo centralizado de configuração, validação e cálculo auditável da Escala 5x2.
 *
 * Todos os parâmetros informados pela contadora ficam centralizados em `SCALE_5X2_DEFAULTS`
 * e no schema `scale5x2ConfigSchema` (persistido em `answers.unit_rules.scale_5x2`),
 * evitando valores fixos espalhados pelo código e distinguindo explicitamente:
 * - valores confirmados pela contadora (`confirmado_contadora`),
 * - parâmetros configuráveis (`configuravel`),
 * - definições pendentes de confirmação (`pendente_confirmacao`).
 */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe horário no formato HH:mm.");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe data no formato AAAA-MM-DD.");

export const CONFIRMATION_STATUSES = [
  "confirmado_contadora",
  "configuravel",
  "pendente_confirmacao",
] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const DSR_REFLEX_POLICIES = [
  "pendente_confirmacao",
  "sem_reflexo_dsr",
  "com_reflexo_dsr",
] as const;
export type DsrReflexPolicy = (typeof DSR_REFLEX_POLICIES)[number];

export const EXCESS_HOURS_TREATMENTS = [
  "pendente_definicao",
  "pagamento_horas_extras",
  "compensacao",
  "banco_de_horas",
] as const;
export type ExcessHoursTreatment = (typeof EXCESS_HOURS_TREATMENTS)[number];

export const COVERAGE_GAP_STATUSES = [
  "pendente_confirmacao",
  "autorizada_com_apoio",
  "coberta",
] as const;
export type CoverageGapStatus = (typeof COVERAGE_GAP_STATUSES)[number];

export const EFFECTIVE_STATUSES = ["pendente_confirmacao", "confirmada"] as const;
export type EffectiveStatus = (typeof EFFECTIVE_STATUSES)[number];

/** Valores padrão centralizados (nenhum número fixo espalhado pela lógica). */
export const SCALE_5X2_DEFAULTS = {
  workdaysPerWeek: 5,
  offDaysPerWeek: 2,
  weeklyReferenceMinutes: 42 * 60, // 2520 min (42h)
  dailyReferenceMinutes: 8 * 60 + 24, // 504 min (8h24)
  nightWindowStart: "22:00",
  nightWindowEnd: "05:00",
  nightAdditionalPercent: 20,
  nightReducedHourSeconds: 52 * 60 + 30, // 3150 s (52min30s)
  dsrReflexPolicy: "pendente_confirmacao" as DsrReflexPolicy,
  dsrReflexNote:
    'A contadora mencionou cálculo "sem repouso" na folha. Como a expressão pode indicar exclusão de reflexo no DSR ou particularidade de rubrica, o reflexo no DSR permanece pendente até confirmação formal da contadora.',
  menMaxWorkedSundaysPerMonth: 1,
  sundayCctNote:
    "Limite de domingos trabalhados no mês configurado para funcionários homens conforme convenção coletiva informada pela contadora. Não se aplica automaticamente a outros grupos e não presume atendimento a outras exigências da CCT.",
  minInterjourneyHours: 12,
  interjourneyNote:
    "Intervalo de 12h informado pela contadora como parâmetro da unidade; não representa regra legal universal e deve ser validado para o caso concreto.",
  portariaShiftStart: "18:00",
  portariaShiftEnd: "05:00",
  portariaShiftBreakMinutes: null as number | null, // Não presumir 1h automaticamente
  portariaExcessTreatment: "pendente_definicao" as ExcessHoursTreatment,
  portariaDaytimeGapStart: "15:00",
  portariaDaytimeGapEnd: "18:00",
  portariaDaytimeSupportNote:
    "Portaria sem porteiro das 15h às 18h, com apoio da secretaria e campainha/porteiro eletrônico durante o dia.",
  portariaDawnGapStart: "05:00",
  portariaDawnGapEnd: "06:00",
  portariaDawnGapStatus: "pendente_confirmacao" as CoverageGapStatus,
  portariaDawnGapNote:
    "Faixa das 05h às 06h apontada como descoberta na imagem de referência, sem esclarecimento da contadora. Permanece como pendência sem presumir autorização para descobertura.",
  effectiveStartDate: "2026-12-16",
  effectiveStatus: "pendente_confirmacao" as EffectiveStatus,
  effectiveNote:
    "A referência geral de até 42h iniciou em 16/12/2026 (EC 141/2026). Confirme o enquadramento específico e a vigência da configuração da empresa. Escalas e folhas já fechadas não podem ser alteradas retroativamente.",
} as const;

export const scale5x2ConfigSchema = z.object({
  // Legacy configurations retain their explicit portaria section; new unit configurations opt in.
  portaria_enabled: z.boolean().default(true),
  journey: z
    .object({
      workdays_per_week: z.number().int().min(1).max(6).default(SCALE_5X2_DEFAULTS.workdaysPerWeek),
      off_days_per_week: z.number().int().min(1).max(6).default(SCALE_5X2_DEFAULTS.offDaysPerWeek),
      weekly_reference_minutes: z
        .number()
        .int()
        .min(60)
        .max(3600)
        .default(SCALE_5X2_DEFAULTS.weeklyReferenceMinutes),
      distribution_mode: z.enum(["uniforme", "personalizada"]).default("uniforme"),
      daily_reference_minutes: z
        .number()
        .int()
        .min(60)
        .max(720)
        .default(SCALE_5X2_DEFAULTS.dailyReferenceMinutes),
      /** Distribuição personalizada por dia trabalhado (índices 0..6 ou lista de minutos por dia). */
      custom_daily_minutes: z.array(z.number().int().min(60).max(720)).max(7).default([]),
    })
    .default({}),

  night_additional: z
    .object({
      enabled: z.boolean().default(true),
      window_start: hhmm.default(SCALE_5X2_DEFAULTS.nightWindowStart),
      window_end: hhmm.default(SCALE_5X2_DEFAULTS.nightWindowEnd),
      percentage: z.number().min(0).max(100).default(SCALE_5X2_DEFAULTS.nightAdditionalPercent),
      /** Duração da hora noturna reduzida em segundos (padrão: 3150 s = 52min30s). */
      reduced_hour_seconds: z
        .number()
        .int()
        .min(1800)
        .max(3600)
        .default(SCALE_5X2_DEFAULTS.nightReducedHourSeconds),
      /** Tratamento explícito dos reflexos no repouso/DSR — inicia pendente até confirmação. */
      dsr_reflex_policy: z.enum(DSR_REFLEX_POLICIES).default(SCALE_5X2_DEFAULTS.dsrReflexPolicy),
      dsr_reflex_note: z.string().max(400).default(SCALE_5X2_DEFAULTS.dsrReflexNote),
    })
    .default({}),

  sunday_work: z
    .object({
      /** Máximo de domingos trabalhados no mês para funcionários homens (conforme CCT informada). */
      men_max_worked_per_month: z
        .number()
        .int()
        .min(0)
        .max(5)
        .default(SCALE_5X2_DEFAULTS.menMaxWorkedSundaysPerMonth),
      /** Nunca aplicar automaticamente a outros grupos (mulheres ou sexo não informado). */
      apply_only_to_men: z.literal(true).default(true),
      cct_validation_note: z.string().max(400).default(SCALE_5X2_DEFAULTS.sundayCctNote),
    })
    .default({}),

  interjourney: z
    .object({
      min_hours: z.number().min(1).max(24).default(SCALE_5X2_DEFAULTS.minInterjourneyHours),
      source_note: z.string().max(400).default(SCALE_5X2_DEFAULTS.interjourneyNote),
    })
    .default({}),

  portaria_night_shift: z
    .object({
      start: hhmm.default(SCALE_5X2_DEFAULTS.portariaShiftStart),
      end: hhmm.default(SCALE_5X2_DEFAULTS.portariaShiftEnd),
      /** Intervalo efetivo em minutos. `null` indica que não foi informado — não presumir 60 min. */
      break_minutes: z
        .number()
        .int()
        .min(0)
        .max(240)
        .nullable()
        .default(SCALE_5X2_DEFAULTS.portariaShiftBreakMinutes),
      /** Tratamento das horas excedentes à referência diária — inicia pendente de definição. */
      excess_treatment: z
        .enum(EXCESS_HOURS_TREATMENTS)
        .default(SCALE_5X2_DEFAULTS.portariaExcessTreatment),
    })
    .default({}),

  portaria_coverage: z
    .object({
      daytime_unmanned_enabled: z.boolean().default(true),
      daytime_unmanned_start: hhmm.default(SCALE_5X2_DEFAULTS.portariaDaytimeGapStart),
      daytime_unmanned_end: hhmm.default(SCALE_5X2_DEFAULTS.portariaDaytimeGapEnd),
      daytime_support_note: z
        .string()
        .max(400)
        .default(SCALE_5X2_DEFAULTS.portariaDaytimeSupportNote),
      dawn_gap_start: hhmm.default(SCALE_5X2_DEFAULTS.portariaDawnGapStart),
      dawn_gap_end: hhmm.default(SCALE_5X2_DEFAULTS.portariaDawnGapEnd),
      dawn_gap_status: z
        .enum(COVERAGE_GAP_STATUSES)
        .default(SCALE_5X2_DEFAULTS.portariaDawnGapStatus),
      dawn_gap_note: z.string().max(400).default(SCALE_5X2_DEFAULTS.portariaDawnGapNote),
    })
    .default({}),

  effective_period: z
    .object({
      start_date: isoDate.default(SCALE_5X2_DEFAULTS.effectiveStartDate),
      status: z.enum(EFFECTIVE_STATUSES).default(SCALE_5X2_DEFAULTS.effectiveStatus),
      prevent_retroactive_changes: z.boolean().default(true),
      closed_until_date: isoDate.optional(),
      note: z.string().max(400).default(SCALE_5X2_DEFAULTS.effectiveNote),
    })
    .default({}),
});

export type Scale5x2Config = z.infer<typeof scale5x2ConfigSchema>;

export function createDefaultScale5x2Config(): Scale5x2Config {
  return scale5x2ConfigSchema.parse({});
}

/** Blank unit-specific parameters: a case study is not a default for every company. */
export function createUnitScale5x2Config(weeklyMinutes=2520,dailyMinutes=504,minRestHours=11):Scale5x2Config {
 return scale5x2ConfigSchema.parse({
  portaria_enabled:false,
  journey:{weekly_reference_minutes:weeklyMinutes,daily_reference_minutes:dailyMinutes},
  interjourney:{min_hours:minRestHours,source_note:'Parâmetro desta unidade; revise a convenção e as regras aplicáveis.'},
  sunday_work:{men_max_worked_per_month:5,cct_validation_note:'Nenhum limite coletivo específico informado. Configure conforme a CCT desta unidade.'},
  night_additional:{dsr_reflex_note:'Confirme o tratamento do adicional noturno com o RH ou a contabilidade desta unidade.'},
  portaria_coverage:{daytime_unmanned_enabled:false,daytime_support_note:'',dawn_gap_note:'Confirme se esta faixa necessita de cobertura nesta unidade.'},
 });
}
export interface Scale5x2ParameterMeta {
  key: string;
  title: string;
  status: ConfirmationStatus;
  valueSummary: string;
  note: string;
  decisionNeeded?: string | undefined;
}

export interface Scale5x2ValidationIssue {
  field: string;
  severity: "block" | "pending" | "warning";
  message: string;
}

export interface AuditableShiftInput {
  start: string; // HH:mm
  end: string; // HH:mm
  breakMinutes: number | null | undefined;
  date?: string | undefined;
  label?: string | undefined;
}

export interface AuditableShiftCalculation {
  label: string;
  date?: string | undefined;
  start: string;
  end: string;
  crossesMidnight: boolean;
  grossMinutes: number;
  breakMinutes: number | null;
  breakInformed: boolean;
  netClockMinutes: number | null;
  rawNightMinutes: number;
  reducedNightMinutes: number;
  nightFactor: number;
  nightAdditionalPercent: number;
  nightAdditionalEquivalentMinutes: number;
  dsrReflexPolicy: DsrReflexPolicy;
  equivalentTotalMinutes: number | null;
  dailyReferenceMinutes: number;
  differenceClockMinutes: number | null;
  differenceEquivalentMinutes: number | null;
  exceedsDailyReference: boolean;
  excessTreatment: ExcessHoursTreatment;
  pendingDecisions: string[];
  auditSteps: string[];
}

export interface InterjourneyGapAudit {
  employeeId: string;
  employeeName: string;
  previousDate: string;
  previousEnd: string;
  nextDate: string;
  nextStart: string;
  gapMinutes: number;
  minRequiredMinutes: number;
  compliant: boolean;
  message: string;
}

export interface SundayMenAudit {
  employeeId: string;
  employeeName: string;
  workedSundays: string[];
  maxAllowedWorkedSundays: number;
  compliant: boolean;
  message: string;
}

export interface Scale5x2Finding {
  severity: "block" | "legal" | "operational";
  source: "lei" | "convencao" | "contrato" | "politica" | "preferencia";
  category:
    | "jornada"
    | "adicional_noturno"
    | "domingos"
    | "interjornada"
    | "portaria_turno"
    | "portaria_cobertura"
    | "vigencia";
  pendingConfirmation?: boolean;
  message: string;
}

export interface Scale5x2Assignment {
  employee_id: string;
  date: string;
  starts_at: string;
  ends_at: string;
  break_minutes?: number | null;
}

export interface Scale5x2AuditReport {
  dailyReferenceMinutes: number;
  weeklyReferenceMinutes: number;
  portariaShiftAudit: AuditableShiftCalculation;
  shiftAudits: Array<AuditableShiftCalculation & { employeeId: string; employeeName: string }>;
  interjourneyAudits: InterjourneyGapAudit[];
  sundayMenAudits: SundayMenAudit[];
  findings: Scale5x2Finding[];
  pendingDecisions: string[];
  parameterCatalog: Scale5x2ParameterMeta[];
}

/** Formata minutos em `XhYYmin` (ou `Xh` quando exato), com sinal opcional. */
export function formatMinutesHM(minutes: number, showSign = false): string {
  const sign = minutes < 0 ? "-" : showSign && minutes > 0 ? "+" : "";
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0 ? `${sign}${h}h${String(m).padStart(2, "0")}min` : `${sign}${h}h`;
}

/** Formata segundos de hora reduzida (ex.: 3150 -> "52min30s"). */
export function formatReducedHourSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}min${String(s).padStart(2, "0")}s` : `${m}min`;
}

export function parseHHMM(time: string): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return Number.NaN;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

/**
 * Calcula a referência diária uniforme ou personalizada a partir da configuração 5x2.
 * Para 42h (2520 min) em 5 dias úteis -> 504 min (8h24).
 */
export function computeDailyReference(config: Scale5x2Config): {
  weeklyMinutes: number;
  workdaysPerWeek: number;
  offDaysPerWeek: number;
  uniformDailyMinutes: number;
  uniformRemainderMinutes: number;
  effectiveDailyMinutes: number;
  customTotalMinutes: number | null;
  formula: string;
} {
  const {
    workdays_per_week,
    off_days_per_week,
    weekly_reference_minutes,
    distribution_mode,
    daily_reference_minutes,
    custom_daily_minutes,
  } = config.journey;
  const uniformDailyMinutes = Math.floor(weekly_reference_minutes / workdays_per_week);
  const uniformRemainderMinutes = weekly_reference_minutes % workdays_per_week;

  if (distribution_mode === "personalizada" && custom_daily_minutes.length > 0) {
    const customTotal = custom_daily_minutes.reduce((sum, m) => sum + m, 0);
    const avg = Math.round(customTotal / custom_daily_minutes.length);
    return {
      weeklyMinutes: weekly_reference_minutes,
      workdaysPerWeek: workdays_per_week,
      offDaysPerWeek: off_days_per_week,
      uniformDailyMinutes,
      uniformRemainderMinutes,
      effectiveDailyMinutes: avg,
      customTotalMinutes: customTotal,
      formula: `Distribuição personalizada (${custom_daily_minutes.map((m) => formatMinutesHM(m)).join(" + ")} = ${formatMinutesHM(customTotal)} vs ref. ${formatMinutesHM(weekly_reference_minutes)}).`,
    };
  }

  const effectiveDailyMinutes =
    distribution_mode === "uniforme" ? uniformDailyMinutes : daily_reference_minutes;
  return {
    weeklyMinutes: weekly_reference_minutes,
    workdaysPerWeek: workdays_per_week,
    offDaysPerWeek: off_days_per_week,
    uniformDailyMinutes,
    uniformRemainderMinutes,
    effectiveDailyMinutes,
    customTotalMinutes: null,
    formula: `${formatMinutesHM(weekly_reference_minutes)} ÷ ${workdays_per_week} dias = ${formatMinutesHM(uniformDailyMinutes)}/dia${uniformRemainderMinutes > 0 ? ` (resto ${uniformRemainderMinutes} min)` : ""}.`,
  };
}

/**
 * Valida a coerência da configuração 5x2 (dias de trabalho/folga, horários, intervalos,
 * hora noturna reduzida, interjornada e vigência).
 */
export function validateScale5x2Config(config: Scale5x2Config): Scale5x2ValidationIssue[] {
  const issues: Scale5x2ValidationIssue[] = [];
  const { journey, night_additional, portaria_night_shift, portaria_coverage, effective_period } =
    config;

  if (journey.workdays_per_week + journey.off_days_per_week !== 7) {
    issues.push({
      field: "journey.workdays_per_week",
      severity: "block",
      message: `A soma de dias trabalhados (${journey.workdays_per_week}) e folgas (${journey.off_days_per_week}) deve ser exatamente 7 dias por semana.`,
    });
  }

  if (journey.distribution_mode === "personalizada") {
    if (journey.custom_daily_minutes.length !== journey.workdays_per_week) {
      issues.push({
        field: "journey.custom_daily_minutes",
        severity: "block",
        message: `Na distribuição personalizada, informe ${journey.workdays_per_week} jornadas diárias (atualmente: ${journey.custom_daily_minutes.length}).`,
      });
    } else {
      const sum = journey.custom_daily_minutes.reduce((a, b) => a + b, 0);
      if (sum !== journey.weekly_reference_minutes) {
        issues.push({
          field: "journey.custom_daily_minutes",
          severity: "warning",
          message: `A soma das jornadas diárias personalizadas (${formatMinutesHM(sum)}) difere da jornada semanal de referência (${formatMinutesHM(journey.weekly_reference_minutes)}).`,
        });
      }
    }
  }

  if(config.portaria_enabled){
  const portStart = parseHHMM(portaria_night_shift.start);
  const portEnd = parseHHMM(portaria_night_shift.end);
  if (!Number.isFinite(portStart) || !Number.isFinite(portEnd) || portStart === portEnd) {
    issues.push({
      field: "portaria_night_shift.start",
      severity: "block",
      message: "Informe horários válidos e distintos de início e fim para o turno da portaria.",
    });
  } else {
    const gross = (portEnd - portStart + 1440) % 1440;
    if (portaria_night_shift.break_minutes === null) {
      issues.push({
        field: "portaria_night_shift.break_minutes",
        severity: "pending",
        message: `Intervalo do turno da portaria (${portaria_night_shift.start}–${portaria_night_shift.end}) não informado; não é possível presumir 1h automaticamente para apurar horas líquidas.`,
      });
    } else if (portaria_night_shift.break_minutes >= gross) {
      issues.push({
        field: "portaria_night_shift.break_minutes",
        severity: "block",
        message: `O intervalo (${portaria_night_shift.break_minutes} min) deve ser menor que a duração bruta do turno (${gross} min).`,
      });
    }
  }

  }

  if (night_additional.dsr_reflex_policy === "pendente_confirmacao") {
    issues.push({
      field: "night_additional.dsr_reflex_policy",
      severity: "pending",
      message:
        'Reflexo do adicional noturno no repouso/DSR está pendente de confirmação pela contadora (esclarecer orientação "sem repouso" na folha).',
    });
  }

  if (config.portaria_enabled && portaria_night_shift.excess_treatment === "pendente_definicao") {
    issues.push({
      field: "portaria_night_shift.excess_treatment",
      severity: "pending",
      message:
        "Tratamento do excedente diário do turno da portaria (pagamento de horas extras, compensação ou banco de horas) aguarda definição da empresa/contadora.",
    });
  }

  if (config.portaria_enabled && portaria_coverage.dawn_gap_status === "pendente_confirmacao") {
    issues.push({
      field: "portaria_coverage.dawn_gap_status",
      severity: "pending",
      message: `Cobertura da portaria das ${portaria_coverage.dawn_gap_start} às ${portaria_coverage.dawn_gap_end} está pendente de esclarecimento pela contadora; não presumir descobertura autorizada.`,
    });
  }

  if (effective_period.status === "pendente_confirmacao") {
    issues.push({
      field: "effective_period.status",
      severity: "pending",
      message: `Vigência prevista para ${effective_period.start_date.split("-").reverse().join("/")} aguarda confirmação formal; não aplicar retroativamente a escalas ou folhas fechadas.`,
    });
  }

  if (
    effective_period.closed_until_date &&
    effective_period.prevent_retroactive_changes &&
    effective_period.start_date <= effective_period.closed_until_date
  ) {
    issues.push({
      field: "effective_period.start_date",
      severity: "block",
      message: `A data de início (${effective_period.start_date}) invade período já fechado (até ${effective_period.closed_until_date}). Não é permitido alterar retroativamente escalas ou folhas fechadas.`,
    });
  }

  return issues;
}

/**
 * Calcula quantos minutos de trabalho efetivo (após descontar o intervalo centralizado)
 * caem dentro da janela noturna configurada (suporta virada de meia-noite).
 */
export function calculateConfigurableNightMinutes(
  startHHMM: string,
  endHHMM: string,
  breakMinutes: number,
  nightWindowStart: string,
  nightWindowEnd: string,
  reducedHourSeconds: number,
): {
  rawNightMinutes: number;
  reducedNightMinutes: number;
  factor: number;
  crossesMidnight: boolean;
} {
  const s = parseHHMM(startHHMM);
  const eRaw = parseHHMM(endHHMM);
  const nwStart = parseHHMM(nightWindowStart);
  const nwEnd = parseHHMM(nightWindowEnd);
  const factor = reducedHourSeconds > 0 ? 3600 / reducedHourSeconds : 1;

  if (
    !Number.isFinite(s) ||
    !Number.isFinite(eRaw) ||
    !Number.isFinite(nwStart) ||
    !Number.isFinite(nwEnd)
  ) {
    return { rawNightMinutes: 0, reducedNightMinutes: 0, factor, crossesMidnight: false };
  }

  const crossesMidnight = eRaw <= s;
  const gross = (eRaw - s + 1440) % 1440 || 1440;
  const safeBreak = Math.max(0, Math.min(breakMinutes, gross));
  const net = gross - safeBreak;
  if (net <= 0) {
    return { rawNightMinutes: 0, reducedNightMinutes: 0, factor, crossesMidnight };
  }

  const breakStart = s + (gross - safeBreak) / 2;
  const breakEnd = breakStart + safeBreak;
  const workedSegments: Array<[number, number]> =
    safeBreak > 0
      ? [
          [s, breakStart],
          [breakEnd, s + gross],
        ]
      : [[s, s + gross]];

  // Constrói janelas noturnas ao longo de 48h (dias -1, 0 e +1) para lidar com virada da meia-noite.
  const nightWindows: Array<[number, number]> = [];
  const windowCrossesMidnight = nwEnd <= nwStart;
  for (const dayOffset of [-1440, 0, 1440, 2880]) {
    const ws = dayOffset + nwStart;
    const we = dayOffset + (windowCrossesMidnight ? nwEnd + 1440 : nwEnd);
    nightWindows.push([ws, we]);
  }

  let rawExact = 0;
  for (const [segStart, segEnd] of workedSegments) {
    for (const [winStart, winEnd] of nightWindows) {
      const ovStart = Math.max(segStart, winStart);
      const ovEnd = Math.min(segEnd, winEnd);
      if (ovEnd > ovStart) rawExact += ovEnd - ovStart;
    }
  }

  const rawNightMinutes = Math.round(rawExact);
  const reducedNightMinutes = Math.round(rawExact * factor);
  return { rawNightMinutes, reducedNightMinutes, factor, crossesMidnight };
}

/**
 * Calcula um turno de forma completamente auditável:
 * - horários considerados e virada de meia-noite;
 * - intervalo descontado (sem presumir 1h quando não informado);
 * - horas líquidas de relógio;
 * - horas noturnas (relógio e hora reduzida configurável) e adicional noturno;
 * - diferença frente à referência diária configurada (ex.: 8h24);
 * - sinalização de pendências sem assumir tratamento automático.
 */
export function calculateAuditableShift(
  input: AuditableShiftInput,
  config: Scale5x2Config,
): AuditableShiftCalculation {
  const dailyRef = computeDailyReference(config).effectiveDailyMinutes;
  const startMin = parseHHMM(input.start);
  const endMin = parseHHMM(input.end);
  const crossesMidnight =
    Number.isFinite(startMin) && Number.isFinite(endMin) ? endMin <= startMin : false;
  const grossMinutes =
    Number.isFinite(startMin) && Number.isFinite(endMin)
      ? (endMin - startMin + 1440) % 1440 || 1440
      : 0;
  const label = input.label || `Turno ${input.start}–${input.end}`;
  const breakInformed = input.breakMinutes !== null && input.breakMinutes !== undefined;
  const pendingDecisions: string[] = [];
  const auditSteps: string[] = [];

  auditSteps.push(
    `Horários considerados: ${input.start} às ${input.end}${crossesMidnight ? " (virada de meia-noite)" : ""} → duração bruta de ${formatMinutesHM(grossMinutes)}.`,
  );

  const nightCfg = config.night_additional;
  const nightFactor = 3600 / nightCfg.reduced_hour_seconds;

  if (!breakInformed) {
    pendingDecisions.push(
      `Informar o intervalo efetivo do turno ${input.start}–${input.end}: o sistema não presume 1h automaticamente.`,
    );
    auditSteps.push(
      "Intervalo intrajornada: NÃO INFORMADO (horas líquidas não calculadas para evitar presunção automática de 1h).",
    );
    return {
      label,
      date: input.date,
      start: input.start,
      end: input.end,
      crossesMidnight,
      grossMinutes,
      breakMinutes: null,
      breakInformed: false,
      netClockMinutes: null,
      rawNightMinutes: 0,
      reducedNightMinutes: 0,
      nightFactor,
      nightAdditionalPercent: nightCfg.percentage,
      nightAdditionalEquivalentMinutes: 0,
      dsrReflexPolicy: nightCfg.dsr_reflex_policy,
      equivalentTotalMinutes: null,
      dailyReferenceMinutes: dailyRef,
      differenceClockMinutes: null,
      differenceEquivalentMinutes: null,
      exceedsDailyReference: false,
      excessTreatment: config.portaria_night_shift.excess_treatment,
      pendingDecisions,
      auditSteps,
    };
  }

  const breakMinutes = Math.max(0, Math.min(input.breakMinutes!, grossMinutes));
  const netClockMinutes = grossMinutes - breakMinutes;
  auditSteps.push(
    `Intervalo descontado: ${formatMinutesHM(breakMinutes)} → jornada líquida no relógio: ${formatMinutesHM(netClockMinutes)}.`,
  );

  let rawNightMinutes = 0;
  let reducedNightMinutes = 0;
  let nightAdditionalEquivalentMinutes = 0;
  if (nightCfg.enabled) {
    const night = calculateConfigurableNightMinutes(
      input.start,
      input.end,
      breakMinutes,
      nightCfg.window_start,
      nightCfg.window_end,
      nightCfg.reduced_hour_seconds,
    );
    rawNightMinutes = night.rawNightMinutes;
    reducedNightMinutes = night.reducedNightMinutes;
    nightAdditionalEquivalentMinutes = Math.round(
      reducedNightMinutes * (nightCfg.percentage / 100),
    );
    if (rawNightMinutes > 0) {
      auditSteps.push(
        `Adicional noturno (${nightCfg.window_start}–${nightCfg.window_end}, hora reduzida de ${formatReducedHourSeconds(nightCfg.reduced_hour_seconds)}, fator ${nightFactor.toFixed(4)}): ${formatMinutesHM(rawNightMinutes)} no relógio → ${formatMinutesHM(reducedNightMinutes)} reduzidas; adicional de ${nightCfg.percentage}% equivale a ${formatMinutesHM(nightAdditionalEquivalentMinutes)} de acréscimo.`,
      );
      if (nightCfg.dsr_reflex_policy === "pendente_confirmacao") {
        pendingDecisions.push(
          'Confirmar com a contadora o tratamento do reflexo do adicional noturno no repouso/DSR ("sem repouso" na folha).',
        );
        auditSteps.push(
          'Reflexo no repouso/DSR: PENDENTE DE CONFIRMAÇÃO pela contadora ("sem repouso").',
        );
      } else {
        auditSteps.push(
          `Reflexo no repouso/DSR: ${nightCfg.dsr_reflex_policy === "sem_reflexo_dsr" ? "desativado (sem reflexo no DSR)" : "ativado (com reflexo no DSR)"}.`,
        );
      }
    }
  }

  const equivalentTotalMinutes = netClockMinutes - rawNightMinutes + reducedNightMinutes;
  const differenceClockMinutes = netClockMinutes - dailyRef;
  const differenceEquivalentMinutes = equivalentTotalMinutes - dailyRef;
  const exceedsDailyReference = differenceClockMinutes > 0 || differenceEquivalentMinutes > 0;

  auditSteps.push(
    `Apuração frente à referência diária (${formatMinutesHM(dailyRef)}): relógio ${formatMinutesHM(netClockMinutes)} (diferença ${formatMinutesHM(differenceClockMinutes, true)}); equivalente com hora reduzida ${formatMinutesHM(equivalentTotalMinutes)} (diferença ${formatMinutesHM(differenceEquivalentMinutes, true)}).`,
  );

  const excessTreatment = config.portaria_night_shift.excess_treatment;
  if (exceedsDailyReference) {
    if (excessTreatment === "pendente_definicao") {
      pendingDecisions.push(
        `Definir com a empresa/contadora o tratamento da diferença de ${formatMinutesHM(Math.max(differenceClockMinutes, differenceEquivalentMinutes), true)} acima da referência diária (${formatMinutesHM(dailyRef)}): pagamento de horas extras, compensação ou banco de horas.`,
      );
      auditSteps.push(
        "Tratamento da diferença excedente: PENDENTE DE DEFINIÇÃO (não escolhido automaticamente entre pagamento de horas extras, compensação ou banco de horas).",
      );
    } else {
      const labelMap: Record<Exclude<ExcessHoursTreatment, "pendente_definicao">, string> = {
        pagamento_horas_extras: "Pagamento de horas extras",
        compensacao: "Compensação",
        banco_de_horas: "Banco de horas",
      };
      auditSteps.push(
        `Tratamento da diferença excedente configurado: ${labelMap[excessTreatment]}.`,
      );
    }
  }

  return {
    label,
    date: input.date,
    start: input.start,
    end: input.end,
    crossesMidnight,
    grossMinutes,
    breakMinutes,
    breakInformed: true,
    netClockMinutes,
    rawNightMinutes,
    reducedNightMinutes,
    nightFactor,
    nightAdditionalPercent: nightCfg.percentage,
    nightAdditionalEquivalentMinutes,
    dsrReflexPolicy: nightCfg.dsr_reflex_policy,
    equivalentTotalMinutes,
    dailyReferenceMinutes: dailyRef,
    differenceClockMinutes,
    differenceEquivalentMinutes,
    exceedsDailyReference,
    excessTreatment,
    pendingDecisions,
    auditSteps,
  };
}

/**
 * Avalia o intervalo entre jornadas consecutivas (suportando viradas de meia-noite e de semana/mês)
 * frente ao parâmetro configurável informado pela contadora (padrão: 12h).
 */
export function evaluateInterjourneyGaps(
  assignments: Scale5x2Assignment[],
  config: Scale5x2Config,
  names: Map<string, string>,
): InterjourneyGapAudit[] {
  const minRequiredMinutes = Math.round(config.interjourney.min_hours * 60);
  const byEmp = new Map<string, Scale5x2Assignment[]>();
  for (const a of assignments) {
    const list = byEmp.get(a.employee_id) || [];
    list.push(a);
    byEmp.set(a.employee_id, list);
  }

  const audits: InterjourneyGapAudit[] = [];
  for (const [employeeId, rows] of byEmp) {
    const sorted = [...rows].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const employeeName = names.get(employeeId) || "Colaborador";
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      const next = sorted[i]!;
      const gapMinutes = Math.round(
        (Date.parse(next.starts_at) - Date.parse(prev.ends_at)) / 60000,
      );
      const compliant = gapMinutes >= minRequiredMinutes;
      audits.push({
        employeeId,
        employeeName,
        previousDate: prev.date,
        previousEnd: prev.ends_at,
        nextDate: next.date,
        nextStart: next.starts_at,
        gapMinutes,
        minRequiredMinutes,
        compliant,
        message: compliant
          ? `${employeeName}: intervalo entre ${prev.date} e ${next.date} de ${formatMinutesHM(gapMinutes)} (mínimo configurado: ${config.interjourney.min_hours}h — parâmetro informado pela contadora).`
          : `${employeeName}: intervalo entre ${prev.date} e ${next.date} de ${formatMinutesHM(gapMinutes)}, abaixo do mínimo configurado de ${config.interjourney.min_hours}h (valor informado pela contadora; validar para o caso concreto).`,
      });
    }
  }
  return audits;
}

/**
 * Avalia o limite mensal de domingos trabalhados exclusivamente para funcionários homens (`sex === 'M'`).
 * Não aplica automaticamente a mulheres (`'F'`) nem a colaboradores sem sexo informado.
 */
export function evaluateMonthlySundaysMen(
  workedDatesByEmployee: Record<string, string[]>,
  sexByEmployee: Record<string, "M" | "F">,
  monthStart: string,
  monthEnd: string,
  config: Scale5x2Config,
  names: Map<string, string>,
): SundayMenAudit[] {
  const sundaysInPeriod = new Set<string>();
  for (let d = parseISO(monthStart); format(d, "yyyy-MM-dd") <= monthEnd; d = addDays(d, 1)) {
    if (d.getDay() === 0) sundaysInPeriod.add(format(d, "yyyy-MM-dd"));
  }

  const maxAllowed = config.sunday_work.men_max_worked_per_month;
  const audits: SundayMenAudit[] = [];

  for (const [employeeId, sex] of Object.entries(sexByEmployee)) {
    // Regra exclusiva para homens conforme convenção coletiva informada pela contadora.
    if (sex !== "M") continue;
    const uniqueWorked = Array.from(new Set(workedDatesByEmployee[employeeId] || []))
      .filter((d) => sundaysInPeriod.has(d))
      .sort();
    const compliant = uniqueWorked.length <= maxAllowed;
    const employeeName = names.get(employeeId) || "Colaborador";
    audits.push({
      employeeId,
      employeeName,
      workedSundays: uniqueWorked,
      maxAllowedWorkedSundays: maxAllowed,
      compliant,
      message: compliant
        ? `${employeeName} (homem): ${uniqueWorked.length} domingo(s) trabalhado(s) no mês (limite configurado: ${maxAllowed}; validar demais cláusulas na convenção coletiva aplicável).`
        : `${employeeName} (homem): ${uniqueWorked.length} domingo(s) trabalhado(s) no mês (${uniqueWorked.join(", ")}), acima do limite configurado de ${maxAllowed} domingo/mês pela convenção coletiva informada pela contadora.`,
    });
  }

  return audits;
}

/**
 * Retorna o catálogo estruturado de parâmetros distinguindo claramente:
 * confirmados pela contadora, configuráveis e aguardando confirmação.
 */
export function buildScale5x2ParameterCatalog(config: Scale5x2Config): Scale5x2ParameterMeta[] {
  const daily = computeDailyReference(config);
  const catalog:Scale5x2ParameterMeta[] = [
    {
      key: "journey",
      title: "Jornada 5x2 e distribuição",
      status: config.portaria_enabled?"confirmado_contadora":"configuravel",
      valueSummary: `${daily.workdaysPerWeek}x${daily.offDaysPerWeek} · ${formatMinutesHM(daily.weeklyMinutes)}/sem · ${formatMinutesHM(daily.effectiveDailyMinutes)}/dia (${config.journey.distribution_mode})`,
      note: daily.formula,
    },
    {
      key: "night_additional",
      title: "Adicional noturno e hora reduzida",
      status:
        config.night_additional.dsr_reflex_policy === "pendente_confirmacao"
          ? "pendente_confirmacao"
          : "confirmado_contadora",
      valueSummary: `${config.night_additional.window_start}–${config.night_additional.window_end} · ${config.night_additional.percentage}% · hora de ${formatReducedHourSeconds(config.night_additional.reduced_hour_seconds)}`,
      note: config.night_additional.dsr_reflex_note,
      decisionNeeded:
        config.night_additional.dsr_reflex_policy === "pendente_confirmacao"
          ? 'Confirmar com a contadora se "sem repouso" na folha significa ausência de reflexo do adicional noturno no DSR.'
          : undefined,
    },
    {
      key: "sunday_work",
      title: "Trabalho aos domingos (homens · CCT)",
      status: "configuravel",
      valueSummary: `Até ${config.sunday_work.men_max_worked_per_month} domingo(s) trabalhado(s)/mês somente para homens`,
      note: config.sunday_work.cct_validation_note,
    },
    {
      key: "interjourney",
      title: "Intervalo entre jornadas",
      status: "configuravel",
      valueSummary: `Mínimo de ${config.interjourney.min_hours}h entre jornadas`,
      note: config.interjourney.source_note,
    },
    {
      key: "portaria_night_shift",
      title: `Turno da portaria (${config.portaria_night_shift.start}–${config.portaria_night_shift.end})`,
      status:
        config.portaria_night_shift.break_minutes === null ||
        config.portaria_night_shift.excess_treatment === "pendente_definicao"
          ? "pendente_confirmacao"
          : "configuravel",
      valueSummary: `Intervalo: ${config.portaria_night_shift.break_minutes !== null ? formatMinutesHM(config.portaria_night_shift.break_minutes) : "não informado"} · Excedente: ${config.portaria_night_shift.excess_treatment}`,
      note: "Horas líquidas dependem do intervalo efetivo (não presumido automaticamente).",
      decisionNeeded:
        config.portaria_night_shift.break_minutes === null
          ? "Informar o intervalo intrajornada efetivo realizado no turno da portaria e definir o tratamento das horas excedentes (hora extra paga, compensação ou banco de horas)."
          : config.portaria_night_shift.excess_treatment === "pendente_definicao"
            ? "Definir com a empresa/contadora o tratamento das horas que ultrapassam a referência diária (pagamento de horas extras, compensação ou banco de horas)."
            : undefined,
    },
    {
      key: "portaria_coverage",
      title: "Cobertura da portaria",
      status:
        config.portaria_coverage.dawn_gap_status === "pendente_confirmacao"
          ? "pendente_confirmacao"
          : "configuravel",
      valueSummary: `${config.portaria_coverage.daytime_unmanned_enabled ? `Sem porteiro ${config.portaria_coverage.daytime_unmanned_start}–${config.portaria_coverage.daytime_unmanned_end} (com apoio)` : "Cobertura diurna integral"} · Faixa ${config.portaria_coverage.dawn_gap_start}–${config.portaria_coverage.dawn_gap_end}: ${config.portaria_coverage.dawn_gap_status}`,
      note: `${config.portaria_coverage.daytime_support_note} ${config.portaria_coverage.dawn_gap_note}`,
      decisionNeeded:
        config.portaria_coverage.dawn_gap_status === "pendente_confirmacao"
          ? `Esclarecer com a contadora/gestão se a faixa das ${config.portaria_coverage.dawn_gap_start} às ${config.portaria_coverage.dawn_gap_end} pode ficar sem porteiro ou exige cobertura.`
          : undefined,
    },
    {
      key: "effective_period",
      title: `Vigência da jornada de ${formatMinutesHM(daily.weeklyMinutes)}`,
      status:
        config.effective_period.status === "pendente_confirmacao"
          ? "pendente_confirmacao"
          : "confirmado_contadora",
      valueSummary: `Início previsto: ${config.effective_period.start_date.split("-").reverse().join("/")} (${config.effective_period.status === "confirmada" ? "confirmada" : "pendente de confirmação"})`,
      note: config.effective_period.note,
      decisionNeeded:
        config.effective_period.status === "pendente_confirmacao"
          ? "Confirmar formalmente a data de início da jornada de 42h antes de aplicar definitivamente; períodos fechados permanecem preservados."
          : undefined,
    },
  ];
  return config.portaria_enabled ? catalog : catalog.filter(item=>!item.key.startsWith("portaria_"));
}

/**
 * Executa a auditoria completa (semanal ou mensal) da escala 5x2 com base na configuração centralizada.
 */
export function auditScale5x2Schedule(
  assignments: Scale5x2Assignment[],
  dates: string[],
  config: Scale5x2Config,
  names: Map<string, string>,
  timezone: string,
  sexByEmployee: Record<string, "M" | "F"> = {},
): Scale5x2AuditReport {
  const dailyInfo = computeDailyReference(config);
  const findings: Scale5x2Finding[] = [];
  const pendingDecisions = new Set<string>();

  // 1. Auditoria do turno de referência da portaria (18h–05h)
  const portariaShiftAudit = calculateAuditableShift(
    {
      start: config.portaria_night_shift.start,
      end: config.portaria_night_shift.end,
      breakMinutes: config.portaria_night_shift.break_minutes,
      label: `Portaria (${config.portaria_night_shift.start}–${config.portaria_night_shift.end})`,
    },
    config,
  );
  if(config.portaria_enabled)for (const p of portariaShiftAudit.pendingDecisions) pendingDecisions.add(p);

  // 2. Auditoria turno a turno dos lançamentos da escala
  const shiftAudits: Array<
    AuditableShiftCalculation & { employeeId: string; employeeName: string }
  > = [];
  const byEmpWeek = new Map<
    string,
    Map<string, { dates: Set<string>; netClockMinutes: number; equivalentMinutes: number }>
  >();
  const workedDatesByEmployee: Record<string, string[]> = {};

  for (const a of assignments) {
    const startHH = formatInTimeZone(a.starts_at, timezone, "HH:mm");
    const endHH = formatInTimeZone(a.ends_at, timezone, "HH:mm");
    const employeeName = names.get(a.employee_id) || "Colaborador";
    const calc = calculateAuditableShift(
      {
        start: startHH,
        end: endHH,
        breakMinutes: a.break_minutes,
        date: a.date,
        label: `${employeeName} (${a.date})`,
      },
      config,
    );
    shiftAudits.push({ ...calc, employeeId: a.employee_id, employeeName });
    for (const p of calc.pendingDecisions) pendingDecisions.add(p);

    if (!calc.breakInformed) {
      findings.push({
        severity: "legal",
        source: "politica",
        category: "portaria_turno",
        pendingConfirmation: true,
        message: `${a.date}: ${employeeName} (${startHH}–${endHH}) sem intervalo informado; não é possível presumir 1h automaticamente para apurar horas líquidas.`,
      });
    } else if (calc.exceedsDailyReference) {
      const diff = calc.differenceClockMinutes ?? 0;
      const diffEq = calc.differenceEquivalentMinutes ?? 0;
      findings.push({
        severity: "legal",
        source: "politica",
        category: "portaria_turno",
        pendingConfirmation: calc.excessTreatment === "pendente_definicao",
        message: `${a.date}: ${employeeName} (${startHH}–${endHH}, intervalo ${formatMinutesHM(calc.breakMinutes ?? 0)}) soma ${formatMinutesHM(calc.netClockMinutes ?? 0)} líquidas (${formatMinutesHM(diff, true)} no relógio / ${formatMinutesHM(diffEq, true)} com hora reduzida frente à ref. de ${formatMinutesHM(dailyInfo.effectiveDailyMinutes)}). ${
          calc.excessTreatment === "pendente_definicao"
            ? "Tratamento pendente de definição (hora extra paga, compensação ou banco de horas)."
            : `Tratamento configurado: ${calc.excessTreatment}.`
        }`,
      });
    }

    if (calc.rawNightMinutes > 0 && config.night_additional.enabled) {
      findings.push({
        severity: "legal",
        source: "lei",
        category: "adicional_noturno",
        pendingConfirmation: config.night_additional.dsr_reflex_policy === "pendente_confirmacao",
        message: `${a.date}: ${employeeName} com ${formatMinutesHM(calc.rawNightMinutes)} noturnas (${config.night_additional.window_start}–${config.night_additional.window_end}) → ${formatMinutesHM(calc.reducedNightMinutes)} reduzidas (${formatReducedHourSeconds(config.night_additional.reduced_hour_seconds)}), adicional ${config.night_additional.percentage}%. ${
          config.night_additional.dsr_reflex_policy === "pendente_confirmacao"
            ? 'Reflexo no repouso/DSR pendente de confirmação da contadora ("sem repouso").'
            : `Reflexo no DSR: ${config.night_additional.dsr_reflex_policy}.`
        }`,
      });
    }

    (workedDatesByEmployee[a.employee_id] ||= []).push(a.date);
    const wk = format(startOfWeek(parseISO(a.date), { weekStartsOn: 1 }), "yyyy-MM-dd");
    const empWeeks = byEmpWeek.get(a.employee_id) || new Map();
    const entry = empWeeks.get(wk) || {
      dates: new Set<string>(),
      netClockMinutes: 0,
      equivalentMinutes: 0,
    };
    entry.dates.add(a.date);
    entry.netClockMinutes += calc.netClockMinutes ?? 0;
    entry.equivalentMinutes += calc.equivalentTotalMinutes ?? 0;
    empWeeks.set(wk, entry);
    byEmpWeek.set(a.employee_id, empWeeks);
  }

  // 3. Fechamento semanal (dias de trabalho/folga e carga semanal de referência)
  for (const [employeeId, empWeeks] of byEmpWeek) {
    const employeeName = names.get(employeeId) || "Colaborador";
    for (const [wk, stats] of empWeeks) {
      if (stats.dates.size > dailyInfo.workdaysPerWeek) {
        findings.push({
          severity: "block",
          source: "politica",
          category: "jornada",
          message: `Semana de ${wk}: ${employeeName} escalado em ${stats.dates.size} dias (limite 5x2 configurado: ${dailyInfo.workdaysPerWeek} dias de trabalho e ${dailyInfo.offDaysPerWeek} de folga).`,
        });
      }
      if (stats.netClockMinutes > dailyInfo.weeklyMinutes) {
        const diff = stats.netClockMinutes - dailyInfo.weeklyMinutes;
        findings.push({
          severity: "legal",
          source: "politica",
          category: "jornada",
          pendingConfirmation:
            config.portaria_night_shift.excess_treatment === "pendente_definicao",
          message: `Semana de ${wk}: ${employeeName} soma ${formatMinutesHM(stats.netClockMinutes)} líquidas no relógio (+${formatMinutesHM(diff)} acima da referência semanal de ${formatMinutesHM(dailyInfo.weeklyMinutes)}).`,
        });
      }
    }
  }

  // 4. Intervalo entre jornadas (valor configurável informado pela contadora, padrão 12h)
  const interjourneyAudits = evaluateInterjourneyGaps(assignments, config, names);
  for (const gap of interjourneyAudits) {
    if (!gap.compliant) {
      findings.push({
        severity: "block",
        source: "politica",
        category: "interjornada",
        message: gap.message,
      });
    }
  }

  // 5. Trabalho aos domingos (exclusivo para funcionários homens)
  const sortedDates = [...dates].sort();
  const periodStart = sortedDates[0];
  const periodEnd = sortedDates[sortedDates.length - 1];
  const sundayMenAudits =
    periodStart && periodEnd
      ? evaluateMonthlySundaysMen(
          workedDatesByEmployee,
          sexByEmployee,
          periodStart,
          periodEnd,
          config,
          names,
        )
      : [];
  for (const sAudit of sundayMenAudits) {
    if (!sAudit.compliant) {
      findings.push({
        severity: "legal",
        source: "convencao",
        category: "domingos",
        message: sAudit.message,
      });
    }
  }

  // 6. Cobertura da portaria (faixa 05h–06h pendente)
  if (config.portaria_enabled && config.portaria_coverage.dawn_gap_status === "pendente_confirmacao") {
    const msg = `Portaria (${config.portaria_coverage.dawn_gap_start}–${config.portaria_coverage.dawn_gap_end}): faixa apontada como descoberta na imagem de referência e ainda não esclarecida pela contadora.`;
    pendingDecisions.add(msg);
    findings.push({
      severity: "operational",
      source: "politica",
      category: "portaria_cobertura",
      pendingConfirmation: true,
      message: msg,
    });
  }

  // 7. Vigência e proteção contra alteração retroativa
  if (config.effective_period.status === "pendente_confirmacao") {
    const msg = `Vigência da jornada de ${formatMinutesHM(dailyInfo.weeklyMinutes)} prevista para ${config.effective_period.start_date.split("-").reverse().join("/")} ainda aguarda confirmação formal.`;
    pendingDecisions.add(msg);
    findings.push({
      severity: "operational",
      source: "politica",
      category: "vigencia",
      pendingConfirmation: true,
      message: msg,
    });
  }
  if (
    config.effective_period.prevent_retroactive_changes &&
    config.effective_period.closed_until_date &&
    periodStart &&
    periodStart <= config.effective_period.closed_until_date
  ) {
    findings.push({
      severity: "block",
      source: "politica",
      category: "vigencia",
      message: `Período inicia em ${periodStart}, anterior ou igual à data de fechamento (${config.effective_period.closed_until_date}). Escalas e folhas fechadas não devem ser alteradas retroativamente.`,
    });
  }

  const parameterCatalog = buildScale5x2ParameterCatalog(config);
  for (const item of parameterCatalog) {
    if (item.decisionNeeded) pendingDecisions.add(item.decisionNeeded);
  }

  return {
    dailyReferenceMinutes: dailyInfo.effectiveDailyMinutes,
    weeklyReferenceMinutes: dailyInfo.weeklyMinutes,
    portariaShiftAudit,
    shiftAudits,
    interjourneyAudits,
    sundayMenAudits,
    findings,
    pendingDecisions: Array.from(pendingDecisions),
    parameterCatalog,
  };
}

