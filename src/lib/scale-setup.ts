import { z } from 'zod';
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
export const setupAnswersSchema = z.object({
 model: z.enum(['5x2','unsure','other']).default('5x2'), operating_days: days.default([0,1,2,3,4]), holidays: z.boolean().default(false),
 planning_mode: z.enum(['month','week']).default('month'),
 planning_month: z.string().default(''),
 planning_week: z.string().default(''),
 rest_mode: z.enum(['fixed','variable','mixed','suggest','alternating_6x1_4x3']).default('suggest'), daily_minutes: z.number().int().min(60).max(720).default(480), weekly_minutes: z.number().int().min(60).max(3600).default(2400),
 sectors: z.array(z.string().trim().min(1).max(80)).max(50).default([]), jobs: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
 shifts: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(80), sector: z.string().max(80), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), pause: z.number().int().min(0).max(240) }).refine(s => shiftMinutes(s.start,s.end,s.pause)>0,'Intervalo deve ser menor que o turno.')).max(100).default([]),
 employee_ids: z.array(z.string().uuid()).max(1000).default([]), preferences: z.record(z.string().uuid(),preferenceSchema).default({}),
 coverage: z.array(z.object({day:z.number().int().min(0).max(6),shift_id:z.string().uuid(),minimum:z.number().int().min(0).max(100),ideal:z.number().int().min(0).max(100)}).refine(r=>r.ideal>=r.minimum,'Ideal menor que mínimo.')).max(700).default([]),
 employee_shifts: z.record(z.string().uuid(),z.array(z.string().uuid()).max(100)).default({}),
 fixed_rest_days: z.record(z.string().uuid(),days.refine(v=>v.length<=2,'No máximo duas folgas fixas.')).default({}),
 special_dates:specialDatesSchema.default([]),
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
  regime: z.enum(['5x2_8h48', '5x2_8h24', '5x2_8h', '5x2_36h', 'alternating_6x1_4x3', 'scale_6h', 'part_time_26h', 'part_time_30h', 'scale_4x3_36h', 'scale_12x36', 'custom']).default('5x2_8h48'),
  daily_hours: z.number().default(8.8),
  weekly_hours: z.number().default(44),
 })).default({}),
 union_cct: z.object({
  union_name: z.string().default('Convenção Coletiva Geral'),
  max_overtime_daily_hours: z.number().default(2),
  overtime_rate_weekday: z.number().default(50),
  overtime_rate_sunday: z.number().default(100),
  sunday_rotation_max_weeks: z.number().default(3),
  min_interjourney_hours: z.number().default(11),
  min_intrajourney_minutes: z.number().default(60),
 }).default({}),
});
export type SetupAnswers = z.infer<typeof setupAnswersSchema>;
export interface SetupConfig { id: string; company_id: string; unit_id: string; status: 'draft'|'completed'; step: number; answers: SetupAnswers; version: number }
export const SETUP_QUESTIONS = ['Empresa','Modelo','Funcionamento','Folgas','Jornada diária','Jornada semanal','Setores','Cargos','Turnos','Equipe','Preferências'] as const;
export function completionIssues(a: SetupAnswers): string[] {
 const issues: string[]=[];
 if(a.model!=='5x2') issues.push('Confirme o modelo 5x2 antes de concluir.');
 if(!a.operating_days.length) issues.push('Selecione os dias de funcionamento.');
 if(!a.sectors.length) issues.push('Inclua pelo menos um setor.');
 if(!a.shifts.length) issues.push('Inclua pelo menos um turno.');
 if(a.shifts.some(s=>!a.sectors.includes(s.sector))) issues.push('Vincule cada turno a um setor selecionado.');
 return issues;
}
