import { z } from 'zod';
import { unitRulesSchema } from './scale-unit-rules';
export const WEEK_DAYS = ['Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado','Domingo'] as const;
const days = z.array(z.number().int().min(0).max(6)).max(7).refine(v => new Set(v).size === v.length, 'Não repita dias.');
export const employeeDateOverrideSchema = z.object({
 employee_id: z.string().uuid(),
 mode: z.enum(['default', 'work', 'off']).default('default'),
 start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
 end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
 pause: z.number().int().min(0).max(240).optional(),
 compensatory_off: z.boolean().optional(),
});
export const specialDatesSchema=z.array(z.object({
 date:z.string().date(),name:z.string().trim().min(1).max(80),closed:z.boolean(),
 scope:z.enum(['nacional','estadual','municipal','comemorativa','empresa']).optional(),
 coverage:z.array(z.object({shift_id:z.string().uuid(),minimum:z.number().int().min(0).max(100),ideal:z.number().int().min(0).max(100)}).refine(r=>r.ideal>=r.minimum,'Ideal menor que mínimo.')).max(100),
 employee_overrides:z.array(employeeDateOverrideSchema).max(200).optional(),
})).max(100).refine(rows=>new Set(rows.map(r=>r.date)).size===rows.length,'Não repita datas.');
export const preferenceSchema = z.object({ days, mode: z.enum(['alternatives','pair']).default('alternatives'), start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null) }).refine(p => p.mode !== 'pair' || p.days.length <= 2, 'Uma dupla tem no máximo duas folgas.').refine(p => (!p.start && !p.end) || (!!p.start && !!p.end && p.end >= p.start), 'Confira o período.');
export function shiftMinutes(start: string, end: string, pause: number): number {
 const minute = (t: string) => Number(t.slice(0,2))*60 + Number(t.slice(3));
 const duration = (minute(end)-minute(start)+1440)%1440;
 return duration-pause;
}
export interface ShiftDurationDetails {
 grossMinutes: number;
 clockMinutes: number;
 rawNightMinutes: number;
 reducedNightMinutes: number;
 cltEquivalentMinutes: number;
 crossesMidnight: boolean;
 isNight: boolean;
}
/**
 * Calcula duração líquida no relógio e equivalente CLT Art. 73 §1º (hora noturna urbana 22h–05h de 52m30s),
 * descontando o intervalo intrajornada (pause) centralizado no turno.
 */
export function shiftDurationDetails(start: string, end: string, pause: number): ShiftDurationDetails {
 const parse = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
 const startMin = parse(start);
 const endMin = parse(end);
 if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) {
  return { grossMinutes: 0, clockMinutes: 0, rawNightMinutes: 0, reducedNightMinutes: 0, cltEquivalentMinutes: 0, crossesMidnight: false, isNight: false };
 }
 const crossesMidnight = endMin < startMin;
 const grossMinutes = (endMin - startMin + 1440) % 1440;
 const safePause = Math.max(0, pause);
 const clockMinutes = grossMinutes - safePause;
 if (grossMinutes <= 0 || clockMinutes <= 0) {
  return { grossMinutes, clockMinutes, rawNightMinutes: 0, reducedNightMinutes: 0, cltEquivalentMinutes: Math.max(0, clockMinutes), crossesMidnight, isNight: false };
 }
 const breakStart = startMin + (grossMinutes - safePause) / 2;
 const breakEnd = breakStart + safePause;
 const workedSegments: Array<[number, number]> = safePause > 0
  ? [[startMin, breakStart], [breakEnd, startMin + grossMinutes]]
  : [[startMin, startMin + grossMinutes]];
 // Janelas noturnas urbanas (22h–05h) ao longo de 48h para cobrir turnos que atravessam a meia-noite.
 const nightWindows: Array<[number, number]> = [[0, 300], [1320, 1740], [2760, 3180]];
 let rawNightExact = 0;
 for (const [segStart, segEnd] of workedSegments) {
  for (const [winStart, winEnd] of nightWindows) {
   const overlapStart = Math.max(segStart, winStart);
   const overlapEnd = Math.min(segEnd, winEnd);
   if (overlapEnd > overlapStart) rawNightExact += overlapEnd - overlapStart;
  }
 }
 const rawNightMinutes = Math.round(rawNightExact);
 const reducedNightMinutes = Math.round(rawNightExact * (60 / 52.5));
 const cltEquivalentMinutes = (clockMinutes - rawNightMinutes) + reducedNightMinutes;
 return { grossMinutes, clockMinutes, rawNightMinutes, reducedNightMinutes, cltEquivalentMinutes, crossesMidnight, isNight: rawNightMinutes > 0 };
}
export const timeIntervalSchema = z.object({
 start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inicial inválido.'),
 end: z.string().regex(/^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Horário final inválido.'),
});
export type TimeInterval = z.infer<typeof timeIntervalSchema>;

export const dayOperatingScheduleSchema = z.object({
 day: z.number().int().min(0).max(6),
 enabled: z.boolean().default(true),
 intervals: z.array(timeIntervalSchema).min(1).max(6),
});
export type DayOperatingSchedule = z.infer<typeof dayOperatingScheduleSchema>;

export const periodDemandSchema = z.object({
 id: z.string().min(1).max(80).optional(),
 day: z.number().int().min(0).max(6),
 start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inicial inválido.'),
 end: z.string().regex(/^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Horário final inválido.'),
 minimum: z.number().int().min(0).max(100),
 ideal: z.number().int().min(0).max(100).optional(),
 sector: z.string().max(80).optional(),
 label: z.string().max(80).optional(),
}).refine(r => r.ideal === undefined || r.ideal >= r.minimum, 'Ideal menor que mínimo.');
export type PeriodDemand = z.infer<typeof periodDemandSchema>;

export const setupAnswersSchema = z.object({
 model: z.enum(['5x2','6x1','12x36','4x3','flexible','unsure','other']).default('5x2'), operating_days: days.default([0,1,2,3,4]), holidays: z.boolean().default(false),
 operating_schedule: z.array(dayOperatingScheduleSchema).max(7).default([]),
 sector_schedules: z.record(z.string().min(1).max(80), z.array(dayOperatingScheduleSchema).max(7)).default({}),
 period_demands: z.array(periodDemandSchema).max(200).default([]),
 allow_prep_outside_operating_hours: z.boolean().default(false),
 planning_mode: z.enum(['month','week']).default('month'),
 planning_month: z.string().default(''),
 planning_week: z.string().default(''),
 rest_mode: z.enum(['fixed','variable','mixed','suggest','alternating_6x1_4x3']).default('suggest'), daily_minutes: z.number().int().min(60).max(720).default(504), weekly_minutes: z.number().int().min(60).max(3600).default(2520),
 sectors: z.array(z.string().trim().min(1).max(80)).max(50).default([]), jobs: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
 shifts: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), sector: z.string().max(80), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), pause: z.number().int().min(0).max(240) }).refine(s => shiftMinutes(s.start,s.end,s.pause)>0,'Intervalo deve ser menor que o turno.')).max(100).default([]),
 employee_ids: z.array(z.string().uuid()).max(1000).default([]), preferences: z.record(z.string().uuid(),preferenceSchema).default({}),
 coverage: z.array(z.object({day:z.number().int().min(0).max(6),shift_id:z.string().uuid(),minimum:z.number().int().min(0).max(100),ideal:z.number().int().min(0).max(100)}).refine(r=>r.ideal>=r.minimum,'Ideal menor que mínimo.')).max(700).default([]),
 employee_shifts: z.record(z.string().uuid(),z.array(z.string().uuid()).max(100)).default({}),
 fixed_rest_days: z.record(z.string().uuid(),days.refine(v=>v.length<=2,'No máximo duas folgas fixas.')).default({}),
 special_dates:specialDatesSchema.default([]),
 unit_rules: unitRulesSchema.default({}),
 segment: z.string().default('geral'),
 segment_custom: z.string().default(''),
 opening_time: z.string().default('08:00'),
 closing_time: z.string().default('18:00'),
 lunch_break_enabled: z.boolean().default(false),
 lunch_break_start: z.string().default('12:00'),
 lunch_break_end: z.string().default('13:30'),
 peak_hours_start: z.string().default('11:30'),
 peak_hours_end: z.string().default('14:30'),
 peak_extra_staff: z.number().int().min(0).max(50).default(2),
 employees_config: z.record(z.string().uuid(), z.object({
  sector: z.string().default('Geral'),
  regime: z.enum(['5x2_8h48', '5x2_8h24', '5x2_8h', '5x2_36h', 'scale_6x1', 'alternating_6x1_4x3', 'scale_6h', 'part_time_26h', 'part_time_30h', 'scale_4x3_36h', 'scale_12x36', 'custom']).default('5x2_8h24'),
  daily_hours: z.number().default(8.4),
  weekly_hours: z.number().default(42),
  sunday_rotation_1x1: z.boolean().optional(),
 })).default({}),
 union_cct: z.object({
  union_name: z.string().default('Convenção Coletiva Geral'),
  max_overtime_daily_hours: z.number().default(2),
  overtime_rate_weekday: z.number().default(50),
  overtime_rate_sunday: z.number().default(100),
  sunday_rotation_max_weeks: z.number().default(3),
  min_interjourney_hours: z.number().default(11),
  min_intrajourney_minutes: z.number().default(60),
  apply_night_extension_sumula_60: z.boolean().default(false),
 }).default({}),
});
export type SetupAnswers = z.infer<typeof setupAnswersSchema>;
/** All employee references in a setup, not only the selected team. */
export function scaleSetupEmployeeIds(a: SetupAnswers): string[] {
 const rules=a.unit_rules;
 return [...new Set([
  ...a.employee_ids, ...Object.keys(a.preferences), ...Object.keys(a.employee_shifts),
  ...Object.keys(a.employees_config), ...Object.keys(a.fixed_rest_days),
  ...Object.keys(rules.preferred_off_days), ...Object.keys(rules.sex),
  ...rules.never_off_together.flatMap(g=>g.employee_ids),
  ...rules.min_present.flatMap(g=>g.employee_ids),
  ...rules.cover_for.flatMap(g=>g.employee_ids),
  ...a.special_dates.flatMap(d=>(d.employee_overrides??[]).map(o=>o.employee_id)),
 ])];
}
/** Preset replacement is destructive even before employees have been linked. */
export function hasConfiguredScaleOperation(a: SetupAnswers): boolean {
 return Boolean(a.sectors.length || a.jobs.length || a.shifts.length || a.coverage.length ||
  a.employee_ids.length || Object.keys(a.employee_shifts).length || Object.keys(a.employees_config).length ||
  a.operating_schedule.length || Object.keys(a.sector_schedules).length || a.period_demands.length ||
  a.special_dates.length || Object.keys(a.fixed_rest_days).length || Object.keys(a.preferences).length);
}
export interface SetupConfig { id: string; company_id: string; unit_id: string; status: 'draft'|'completed'; step: number; answers: SetupAnswers; version: number }
export const SETUP_QUESTIONS = ['Empresa','Modelo','Funcionamento','Folgas','Jornada diária','Jornada semanal','Setores','Cargos','Turnos','Equipe','Preferências'] as const;
export function completionIssues(a: SetupAnswers): string[] {
 const issues: string[]=[];
 if(a.model==='unsure'||a.model==='other') issues.push('Confirme o modelo 5x2 antes de concluir.');
 if(!a.operating_days.length) issues.push('Selecione os dias de funcionamento.');
 if(!a.sectors.length) issues.push('Inclua pelo menos um setor.');
 if(!a.shifts.length) issues.push('Inclua pelo menos um turno.');
 if(a.shifts.some(s=>!a.sectors.includes(s.sector))) issues.push('Vincule cada turno a um setor selecionado.');
 return issues;
}
export function defaultPrimaryShiftId(a: Pick<SetupAnswers, 'shifts' | 'sectors' | 'employees_config'>, employeeId: string): string | null {
 if (!a.shifts.length) return null;
 const explicitSector = a.employees_config?.[employeeId]?.sector;
 if (explicitSector) {
  const exact = a.shifts.find((s) => s.sector === explicitSector);
  if (exact) return exact.id;
  if (a.shifts.some((s) => s.sector && s.sector !== explicitSector)) return null;
 }
 const sector = explicitSector || a.sectors[0] || '';
 const match = a.shifts.find((s) => s.sector === sector);
 return match?.id ?? a.shifts[0]?.id ?? null;
}
export function resolveEmployeeShiftIds(a: Pick<SetupAnswers, 'shifts' | 'sectors' | 'employees_config' | 'employee_shifts'>, employeeId: string): string[] {
 const validIds = new Set(a.shifts.map((s) => s.id));
 const seen = new Set<string>();
 const existing = (a.employee_shifts?.[employeeId] || []).filter((id) => {
  if (!validIds.has(id) || seen.has(id)) return false;
  seen.add(id);
  return true;
 });
 if (existing.length > 0) return existing;
 const fallback = defaultPrimaryShiftId(a, employeeId);
 return fallback ? [fallback] : [];
}

