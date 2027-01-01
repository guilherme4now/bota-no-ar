import { getTransitionRuleForDate } from './scale/scale-transition-rules';
import {unitRuleFindings} from './scale-unit-rules';
import { getNationalHolidaysBR } from './scale-holidays';
import { isPlanningDate, isPartialLaunchWeek } from './scale-planning-period';
import { z } from 'zod';
import { addDays, format, parseISO } from 'date-fns';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import type { SetupAnswers } from './scale-setup';
import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import { closedDate, coverageForDate, specialDateIssues, specialWorkShiftIds } from './scale-special-dates';
import { evaluatePeriodDemands, isShiftOpenOnDay, resolveEmployeeEffectiveOpenDays } from './scale-operating-engine';
import { vacationOnDate,vacationOverlaps,vacationWorkdays,type ScaleVacation } from './scale-vacations';
export const coverageSchema=z.array(z.object({day:z.number().int().min(0).max(6),shift_id:z.string().uuid(),minimum:z.number().int().min(0).max(100),ideal:z.number().int().min(0).max(100)}).refine(r=>r.ideal>=r.minimum,'O ideal deve ser maior ou igual ao mínimo.')).max(700).refine(rows=>new Set(rows.map(r=>`${r.day}:${r.shift_id}`)).size===rows.length,'Não repita dia e turno.');
export type CoverageRow=z.infer<typeof coverageSchema>[number];
export function completeCoverage(a:SetupAnswers):boolean {
 const required=new Set(a.shifts.flatMap(s=>a.operating_days.map(d=>`${d}:${s.id}`)));
 const actual=a.coverage.map(r=>`${r.day}:${r.shift_id}`);
 return actual.length===required.size&&new Set(actual).size===actual.length&&actual.every(key=>required.has(key));
}
export const assignmentSchema=z.object({employee_id:z.string().uuid(),shift_id:z.string().uuid(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),starts_at:z.string().datetime(),ends_at:z.string().datetime(),break_minutes:z.number().int().min(0).max(240)});
export type PlanAssignment=z.infer<typeof assignmentSchema>;
export interface PlanningEmployee {id:string;display_name:string;active:boolean}
export interface ExistingShift {employee_id:string;starts_at:string;ends_at:string;break_minutes:number;status:string;sector_name?:string|null}
export interface RecurringAvailability {employee_id:string;day_of_week:number;start_time:string;end_time:string;is_available:boolean}
export interface ApprovedAbsence {requester_employee_id:string;requested_starts_at:string|null;requested_ends_at:string|null;request_type:string}
export interface PlanningRules {daily:number;weekly:number;rest:number;pause:number;weeklyRest:number;restDay:string}
export interface PlanningContext {answers:SetupAnswers;employees:PlanningEmployee[];existing:ExistingShift[];availability:RecurringAvailability[];absences:ApprovedAbsence[];vacations?:ScaleVacation[];rules:PlanningRules;timezone:string;setup_version:number;planningStart?:string;launchCutoffPublicationReady?:boolean}
export interface PlanResult {assignments:PlanAssignment[];warnings?:{severity:'legal'|'operational'|'block';source:string;message:string;category?:'adicional_noturno'}[];issues:string[];coverage_issues?:string[];coverage:{date:string;shift_id:string;minimum:number;ideal:number;actual:number}[];preferences:{employee_id:string;requested:number[];off:number[];met:boolean}[];total_minutes:number;coverage_percent:number;context?:PlanningContext}
export interface StoredPlan {id:string;period_start:string;status:'draft'|'published';assignments:PlanAssignment[];version:number;setup_version:number;summary:PlanResult;created_at:string}
export function weekDates(monday:string):string[]{const date=parseISO(monday);if(Number.isNaN(date.getTime())||format(date,'yyyy-MM-dd')!==monday||date.getDay()!==1)throw new Error('Escolha uma segunda-feira válida.');return Array.from({length:7},(_,i)=>format(addDays(date,i),'yyyy-MM-dd'));}
export function makeAssignment(employee_id:string,shift:SetupAnswers['shifts'][number],date:string,timezone:string):PlanAssignment {
 const endsDate=shift.end<=shift.start?format(addDays(parseISO(date),1),'yyyy-MM-dd'):date;
 return {employee_id,shift_id:shift.id,date,starts_at:fromZonedTime(`${date}T${shift.start}:00`,timezone).toISOString(),ends_at:fromZonedTime(`${endsDate}T${shift.end}:00`,timezone).toISOString(),break_minutes:shift.pause};
}
/** Per-employee weekly limits shared by generation and review. Discounts closed dates and per-employee "off" overrides, and applies the individual regime from employees_config. */
export interface EmployeeLimits {requiredWorkdays:number;maxWeeklyMinutes:number;maxDailyMinutes:number;maxStreak:number;minRestMinutes:number;alternating:boolean;flexibleWorkdays?:boolean|undefined;historicalWeeklyMinutes?:number}
const REGIME_WORKDAYS:Partial<Record<string,number>>={scale_4x3_36h:4,scale_6x1:6,'5x2_8h48':5,'5x2_8h24':5,'5x2_8h':5,'5x2_36h':5};
function formatPlanHM(totalMinutes:number):string{const rounded=Math.max(0,Math.round(totalMinutes));const h=Math.floor(rounded/60);const m=rounded%60;return m>0?`${h}h ${String(m).padStart(2,'0')}min`:`${h}h`;}
/** Only a manager-approved full local day of time off is an excused workday.
 * Availability constraints and partial-day requests must not silently lower the weekly target.
 * The unchanged publication guard still disallows unsupported day counts.
 */
export function approvedFullDayOff(c:PlanningContext,employeeId:string,date:string):boolean {
 if(!c.absences.some(r=>r.request_type==='time_off'&&r.requester_employee_id===employeeId&&r.requested_starts_at&&r.requested_ends_at))return false;
 const start=+fromZonedTime(date+'T00:00:00',c.timezone);
 const end=+fromZonedTime(format(addDays(parseISO(date),1),'yyyy-MM-dd')+'T00:00:00',c.timezone);
 return c.absences.some(r=>r.request_type==='time_off'&&r.requester_employee_id===employeeId&&r.requested_starts_at&&r.requested_ends_at&&Date.parse(r.requested_starts_at)<=start&&Date.parse(r.requested_ends_at)>=end);
}
export function employeeEffectiveLimits(employeeId:string,dates:string[],c:PlanningContext,weekIndex=0):EmployeeLimits {
 const a=c.answers;const cfg=a.employees_config?.[employeeId];
 const alternating=cfg?cfg.regime==='alternating_6x1_4x3':a.rest_mode==='alternating_6x1_4x3';
 const empOpenDays=resolveEmployeeEffectiveOpenDays(a,employeeId,true);
 const openDays=empOpenDays.filter(day=>{const date=dates[day];if(!date)return false;if(closedDate(a,date))return false;const o=a.special_dates?.find(r=>r.date===date)?.employee_overrides?.find(x=>x.employee_id===employeeId);return o?.mode!=='off';});
 const base=vacationWorkdays(c.vacations||[],employeeId,dates,openDays);
 const available=Math.min(7,dates.filter((date,day)=>openDays.includes(day)&&!vacationOnDate(c.vacations||[],employeeId,date)).length);
 const regimeDaily=cfg&&Number.isFinite(cfg.daily_hours)&&cfg.daily_hours>0?Math.round(cfg.daily_hours*60):null;
 const regimeWeekly=cfg&&Number.isFinite(cfg.weekly_hours)&&cfg.weekly_hours>0?Math.round(cfg.weekly_hours*60):null;
 const isCompensableRegime=cfg?(cfg.regime.startsWith('5x2_')||cfg.regime==='scale_6x1'):false;
 let maxDailyMinutes=regimeDaily!==null
  ?(isCompensableRegime?Math.max(regimeDaily,Math.min(a.daily_minutes,c.rules.daily)):regimeDaily)
  :(!cfg&&a.model==='12x36'?Math.max(c.rules.daily,720):c.rules.daily);
 let maxWeeklyMinutes=regimeWeekly??c.rules.weekly;
 let requiredWorkdays=base;let maxStreak=5;let minRestMinutes=Math.max(c.rules.rest,(a.unit_rules?.min_interjourney_hours??0)*60,(a.unit_rules?.scale_5x2?.interjourney.min_hours??0)*60);let flexibleWorkdays=false;
 if(alternating){const longWeek=weekIndex%2===0;requiredWorkdays=longWeek?Math.min(6,available,base+1):Math.min(4,base);maxStreak=longWeek?6:5;if(longWeek)maxWeeklyMinutes=Math.max(maxWeeklyMinutes,maxDailyMinutes*6);}
 else if(cfg?.regime==='scale_12x36'||(!cfg&&a.model==='12x36')){
  const myPrimaryShift=a.employee_shifts?.[employeeId]?.[0]??'';
  const peers12x36=a.employee_ids.filter(id=>{
   const pCfg=a.employees_config?.[id];
   const is12x36=pCfg?.regime==='scale_12x36'||(!pCfg&&a.model==='12x36');
   if(!is12x36)return false;
   return !myPrimaryShift||(a.employee_shifts?.[id]?.[0]??'')===myPrimaryShift;
  });
  const peerIdx=peers12x36.indexOf(employeeId);
  const phase=peerIdx>=0?peerIdx%2:0;
  requiredWorkdays=Math.min(available,(weekIndex+phase)%2===0?4:3);
  minRestMinutes=Math.max(minRestMinutes,2160);
  maxWeeklyMinutes=Math.max(maxWeeklyMinutes,maxDailyMinutes*requiredWorkdays);
 }
 else if(cfg?.regime==='scale_6x1'||(!cfg&&a.model==='6x1')){requiredWorkdays=Math.min(6,available);maxStreak=6;}
 else if(cfg?.regime==='scale_4x3_36h'||(!cfg&&a.model==='4x3')){requiredWorkdays=Math.min(base,4);}
 else if(cfg?.regime==='custom'||(!cfg&&a.model==='flexible')){flexibleWorkdays=true;requiredWorkdays=Math.min(available,6);maxStreak=6;}
 else if(cfg){const days=REGIME_WORKDAYS[cfg.regime];if(days!==undefined)requiredWorkdays=Math.min(base,days);}
 // Apply the date-dependent general cap only to ordinary 5x2 regimes, never rewrite historic configuration.
 // Weeks spanning a change use the stricter reference as a conservative planning constraint.
 if(!alternating && (cfg?.regime.startsWith('5x2_') || (!cfg && a.model==='5x2')) && dates.length){
  // Preserve explicit shorter contracts and historic compensated 44h regimes.
  const contractedDaily=regimeWeekly!==null&&regimeWeekly<=2400?regimeDaily??Infinity:Infinity;
  const finalStageDaily=dates.some(date=>getTransitionRuleForDate(date).reference_weekly_hours===40)?480:Infinity;
  maxDailyMinutes=Math.min(maxDailyMinutes,c.rules.daily,contractedDaily,finalStageDaily);
  maxWeeklyMinutes=Math.min(maxWeeklyMinutes,c.rules.weekly,...dates.map(date=>getTransitionRuleForDate(date).reference_weekly_hours*60));
  const excusedDays=openDays.filter(day=>{const date=dates[day];return !!date&&!vacationOnDate(c.vacations||[],employeeId,date)&&!fixedRestDays(a,employeeId).includes(day)&&!((c.rules.restDay==='sabado_domingo'&&(day===5||day===6))||(c.rules.restDay==='domingo'&&day===6)||(c.rules.restDay==='segunda'&&day===0))&&approvedFullDayOff(c,employeeId,date);}).length;
  requiredWorkdays=Math.min(available-excusedDays,Math.max(0,requiredWorkdays-excusedDays));
 }
 // The first operational week starts midweek. Earlier dates are not days
 // to allocate or demand coverage. Existing real shifts still consume the
 // week's workdays/hours and are used for rest checks; never invent them.
 let historicalWeeklyMinutes=0;
 if(isPartialLaunchWeek(dates,c.planningStart)){
  const prior=c.existing.filter(s=>s.employee_id===employeeId&&s.status!=='cancelled'&&dates.includes(formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd'))&&!isPlanningDate(formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd'),c.planningStart));
  const priorDays=new Set(prior.map(s=>formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd'))).size;
  historicalWeeklyMinutes=prior.reduce((n,s)=>n+netMinutes(s),0);
  const remaining=openDays.filter(day=>{const date=dates[day];return !!date&&isPlanningDate(date,c.planningStart)&&!vacationOnDate(c.vacations||[],employeeId,date)&&!approvedFullDayOff(c,employeeId,date)&&!fixedRestDays(a,employeeId).includes(day)&&!((c.rules.restDay==='sabado_domingo'&&(day===5||day===6))||(c.rules.restDay==='domingo'&&day===6)||(c.rules.restDay==='segunda'&&day===0));}).length;
  requiredWorkdays=Math.min(remaining,Math.max(0,requiredWorkdays-priorDays));
 }
 return {requiredWorkdays:Math.max(0,requiredWorkdays),maxWeeklyMinutes,maxDailyMinutes,maxStreak,minRestMinutes,alternating,flexibleWorkdays,...(historicalWeeklyMinutes ? {historicalWeeklyMinutes} : {})};
}
/** A day off in ordinary 5x2 combines 24h rest with the effective interjourney rule. */
export function offDayRestMinutes(c:PlanningContext,employeeId:string,limits:EmployeeLimits):number {
 const regime=c.answers.employees_config[employeeId]?.regime;
 const ordinary5x2=!limits.alternating&&(regime?regime.startsWith('5x2_'):c.answers.model==='5x2');
 return ordinary5x2?Math.max(2100,1440+limits.minRestMinutes):2100;
}
export function netMinutes(a:Pick<PlanAssignment,'starts_at'|'ends_at'|'break_minutes'>):number{return (Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000-a.break_minutes;}
const overlap=(a:{starts_at:string;ends_at:string},b:{starts_at:string;ends_at:string})=>Date.parse(a.starts_at)<Date.parse(b.ends_at)&&Date.parse(b.starts_at)<Date.parse(a.ends_at);
/** Apply the configured rotation also when a manager edits a generated schedule. */
export function sundayRotationBlocked(employeeId:string,date:string,c:PlanningContext):boolean {
 if(parseISO(date).getDay()!==0)return false;
 const explicit=c.answers.employees_config?.[employeeId]?.sunday_rotation_1x1===true;
 if(!explicit&&c.answers.unit_rules?.sex?.[employeeId]!=='F')return false;
 const max=explicit?1:Math.max(0,Math.floor((c.answers.unit_rules?.sunday_off?.women_every_days??15)/7)-1);
 const history=new Set(c.existing.filter(s=>s.employee_id===employeeId&&s.status!=='cancelled').map(s=>formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')));
 for(let i=1;i<=max;i++)if(!history.has(format(addDays(parseISO(date),-7*i),'yyyy-MM-dd')))return false;
 return true;
}
/** Use the same gross-duration threshold as the transactional guard. */
export function publicationPauseInsufficient(a:Pick<PlanAssignment,'starts_at'|'ends_at'|'break_minutes'>,rules:PlanningRules):boolean {
 return (Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000>360&&a.break_minutes<rules.pause;
}
export function configuredHolidayDates(c:PlanningContext,dates:string[]):string[] {
 const national=new Set(dates.flatMap(d=>getNationalHolidaysBR(Number(d.slice(0,4))).map(h=>h.date)));
 return dates.filter(d=>national.has(d)||c.answers.special_dates?.some(r=>r.date===d&&r.scope!=='empresa'&&r.scope!=='comemorativa'));
}
export function assignmentBlockReason(a:PlanAssignment,c:PlanningContext,preparedLimits?:EmployeeLimits):string|null {
 const day=(parseISO(a.date).getDay()+6)%7;
 if(!isPlanningDate(a.date,c.planningStart)||closedDate(c.answers,a.date))return "Data fora do planejamento ou unidade fechada.";
 if(sundayRotationBlocked(a.employee_id,a.date,c))return "Rodízio de domingos exige descanso nesta data.";
 if(c.answers.unit_rules?.holiday_policy==='proibido'){
  const end=Date.parse(a.ends_at);
  if(!Number.isFinite(end)||configuredHolidayDates(c,[a.date,formatInTimeZone(end-1,c.timezone,'yyyy-MM-dd')]).length)return "Trabalho no feriado não autorizado pela configuração.";
 }
 const specialOverride=c.answers.special_dates?.find(r=>r.date===a.date)?.employee_overrides?.find(o=>o.employee_id===a.employee_id);
 if(specialOverride?.mode==='off')return "Folga aprovada em data especial.";
 const requiredShifts=specialWorkShiftIds(c.answers,a.date,a.employee_id);
 if(requiredShifts&&!requiredShifts.includes(a.shift_id))return "Outro turno é obrigatório nesta data.";
 if(vacationOverlaps(c.vacations||[],a.employee_id,a.starts_at,a.ends_at,c.timezone))return "Férias aprovadas.";
 if(fixedRestDays(c.answers,a.employee_id).includes(day))return "Folga fixa aprovada.";
 if((c.rules.restDay==='sabado_domingo'&&(day===5||day===6))||(c.rules.restDay==='domingo'&&day===6)||(c.rules.restDay==='segunda'&&day===0))return "Dia de repouso obrigatório na unidade.";
 const limits=preparedLimits??employeeEffectiveLimits(a.employee_id,weekDates(format(addDays(parseISO(a.date),-day),'yyyy-MM-dd')),c);
 const net=netMinutes(a);if(!Number.isFinite(net)||net<=0||net>limits.maxDailyMinutes)return "Horário inválido ou limite diário excedido.";if(net>360&&a.break_minutes<c.rules.pause)return "Intervalo de refeição insuficiente.";
 if(c.absences.some(r=>r.requester_employee_id===a.employee_id&&r.requested_starts_at&&r.requested_ends_at&&overlap(a,{starts_at:r.requested_starts_at,ends_at:r.requested_ends_at})))return "Ausência ou indisponibilidade aprovada.";
 for(const s of c.existing.filter(s=>s.employee_id===a.employee_id&&s.status!=='cancelled')){if(overlap(a,s))return "Conflito com outro turno existente.";const gap=Date.parse(a.starts_at)>=Date.parse(s.ends_at)?(Date.parse(a.starts_at)-Date.parse(s.ends_at))/60000:(Date.parse(s.starts_at)-Date.parse(a.ends_at))/60000;if(gap<limits.minRestMinutes)return "Descanso entre jornadas insuficiente.";}
 // Availability uses Sunday=0. Split an overnight shift across both local dates.
 // No recurring restrictions means there is nothing to check in local time.
 const availability=c.availability.filter(r=>r.employee_id===a.employee_id);
 if(!availability.length)return null;
 const endDate=formatInTimeZone(a.ends_at,c.timezone,'yyyy-MM-dd');
 const startTime=formatInTimeZone(a.starts_at,c.timezone,'HH:mm');
 const endTime=formatInTimeZone(a.ends_at,c.timezone,'HH:mm');
 for(let offset=0;offset<2;offset++){
  const start=offset===0?startTime:'00:00';const end=offset===0&&endDate!==a.date?'24:00':endTime;
  if(offset===1&&endDate===a.date)continue;
  for(const r of availability.filter(r=>r.day_of_week===(day+1+offset)%7)){
   const rs=r.start_time.slice(0,5),re=r.end_time.slice(0,5)==='23:59'?'24:00':r.end_time.slice(0,5);
   if(!/^\d{2}:\d{2}$/.test(rs)||!/^\d{2}:\d{2}$/.test(re)||rs>=re)return "Cadastro de disponibilidade inválido.";
   if(r.is_available?(start<rs||end>re):(start<re&&rs<end))return "Horário fora da disponibilidade cadastrada.";
  }
 }
 return null;
}
export function assignmentAllowed(a:PlanAssignment,c:PlanningContext,preparedLimits?:EmployeeLimits):boolean {
 return assignmentBlockReason(a,c,preparedLimits)===null;
}
export function analyzePlan(assignments:PlanAssignment[],monday:string,c:PlanningContext,weekIndex=0):PlanResult {
 const dates=weekDates(monday);const issues:string[]=[];
 if(c.planningStart&&assignments.some(a=>!isPlanningDate(a.date,c.planningStart)))issues.push('Não são permitidos turnos anteriores a 16/12/2026.');if(!completeCoverage(c.answers))issues.push('Complete a cobertura de todos os dias e turnos.');
 const employees=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
 const limitsByEmp=new Map(employees.map(e=>[e.id,employeeEffectiveLimits(e.id,dates,c,weekIndex)]));
 issues.push(...restConfigurationIssues(c.answers,employees.map(e=>e.id),new Map(employees.map(e=>[e.id,e.display_name]))));
 issues.push(...specialDateIssues(c.answers,dates));
 for(const a of assignments){const shift=c.answers.shifts.find(s=>s.id===a.shift_id);const aDay=dates.indexOf(a.date);if(!shift||aDay<0||!employees.some(e=>e.id===a.employee_id)||!c.answers.employee_shifts[a.employee_id]?.includes(a.shift_id)||!isShiftOpenOnDay(c.answers,shift,aDay)){issues.push('Turno, data ou colaborador não pertence à configuração.');continue;}const expected=makeAssignment(a.employee_id,shift,a.date,c.timezone);if(expected.starts_at!==a.starts_at||expected.ends_at!==a.ends_at||expected.break_minutes!==a.break_minutes)issues.push('Horários diferentes do turno configurado.');if(!assignmentAllowed(a,c,limitsByEmp.get(a.employee_id)))issues.push(`${employees.find(e=>e.id===a.employee_id)?.display_name}: conflito de disponibilidade, jornada ou descanso.`);}
 const preferences:PlanResult['preferences']=[];
 for(const e of employees){const rows=assignments.filter(a=>a.employee_id===e.id).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));const days=new Set(rows.map(a=>a.date));const limits=limitsByEmp.get(e.id)!;const required=limits.requiredWorkdays;const maxWeekly=limits.maxWeeklyMinutes;const maxStreak=limits.maxStreak;
  if(limits.flexibleWorkdays){if(days.size>required||rows.length!==days.size)issues.push(`${e.display_name}: o modelo permite no máximo ${required} dia(s) de trabalho nesta semana.`);}
  else if(days.size!==required||rows.length!==required)issues.push(`${e.display_name}: o modelo exige ${required} dia(s) de trabalho nesta semana, considerando férias, ausências aprovadas, datas fechadas e o regime do colaborador.`);
  // Standalone live shifts cannot be silently merged into this weekly snapshot.
  // Count their hours for diagnostic purposes, but require reconciliation before publishing.
  const existing=c.existing.filter(s=>s.employee_id===e.id&&s.status!=='cancelled');
  const existingWeek=existing.filter(s=>dates.includes(formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')));
  if(existingWeek.some(s=>isPlanningDate(formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd'),c.planningStart)))issues.push(`${e.display_name}: há turno existente nesta semana. Resolva os turnos avulsos antes de confirmar o planejamento.`);
  const workedWeekly=[...rows,...existingWeek].reduce((n,a)=>n+netMinutes(a),0);
  if(workedWeekly>maxWeekly)issues.push(`${e.display_name}: está escalado(a) para ${formatPlanHM(workedWeekly)}, mas sua jornada é de ${formatPlanHM(maxWeekly)} (carga semanal excedida).`);
  for(let i=1;i<rows.length;i++){const prev=rows[i-1];if(prev&&(Date.parse(rows[i]?.starts_at || prev.ends_at)-Date.parse(prev.ends_at))/60000<limits.minRestMinutes)issues.push(`${e.display_name}: descanso entre jornadas insuficiente.`);}
  const history=[...rows,...existing].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
  const proposed=new Set<ExistingShift|PlanAssignment>(rows);
  for(let i=1;i<history.length;i++){
   const previous=history[i-1]!,current=history[i]!;
   if(!proposed.has(previous)&&!proposed.has(current))continue;
   const prevDate=formatInTimeZone(previous.starts_at,c.timezone,'yyyy-MM-dd'),currDate=formatInTimeZone(current.starts_at,c.timezone,'yyyy-MM-dd');
   const dayDiff=Math.round((Date.parse(currDate+'T12:00:00Z')-Date.parse(prevDate+'T12:00:00Z'))/86400000);
   const offRest=offDayRestMinutes(c,e.id,limits);
   if(dayDiff>=2&&(Date.parse(current.starts_at)-Date.parse(previous.ends_at))/60000<offRest)issues.push(`${e.display_name}: descanso de ${formatPlanHM(offRest)} após folga insuficiente.`);
  }
let consecutive=0;let last='';let intersectsWeek=false;for(const s of history){const d=formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd');if(d===last)continue;const adjacent=last&&d===format(addDays(parseISO(last),1),'yyyy-MM-dd');consecutive=adjacent?consecutive+1:1;intersectsWeek=Boolean(adjacent&&intersectsWeek)||dates.includes(d);if(consecutive>maxStreak&&intersectsWeek)issues.push(`${e.display_name}: sequência superior a ${maxStreak} dias consecutivos.`);last=d;}
  const off=dates.map((d,i)=>!isPlanningDate(d,c.planningStart)||days.has(d)||vacationOnDate(c.vacations||[],e.id,d)||approvedFullDayOff(c,e.id,d)?-1:i).filter(i=>i>=0);const p=c.answers.preferences[e.id];const requested=p&&(!p.start||(!p.end?false:p.start<=(dates[6]||monday)&&p.end>=(dates[0]||monday)))?p.days.filter(day=>isPlanningDate(dates[day]||monday,c.planningStart)):[];preferences.push({employee_id:e.id,requested,off,met:!requested.length||(p?.mode==='pair'?requested.every(d=>off.includes(d)):requested.some(d=>off.includes(d)))});
  for(const date of dates.filter(d=>isPlanningDate(d,c.planningStart))){
   const requiredShifts=specialWorkShiftIds(c.answers,date,e.id);
   if(requiredShifts&&!rows.some(r=>r.date===date&&requiredShifts.includes(r.shift_id)))issues.push(`${e.display_name}: turno obrigatório de ${date} não atendido.`);
  }
  if(fixedRestDays(c.answers,e.id).some(d=>days.has(dates[d]||'')))issues.push(`${e.display_name}: folga fixa aprovada não respeitada.`);
  // Require at least one configured continuous weekly rest inside/between the local week boundaries.
  const boundary=+fromZonedTime(`${monday}T00:00:00`,c.timezone);
  const end=+fromZonedTime(`${format(addDays(parseISO(monday),7),'yyyy-MM-dd')}T00:00:00`,c.timezone);
  // Include overnight shifts crossing either boundary; do not count their
  // working minutes as uninterrupted rest just because the start date is outside.
  let cursor=boundary,maxGap=0;
  for(const row of history){
   const start=Math.max(boundary,Date.parse(row.starts_at)),finish=Math.min(end,Date.parse(row.ends_at));
   if(finish<=start)continue;
   maxGap=Math.max(maxGap,start-cursor);cursor=Math.max(cursor,finish);
  }
  maxGap=Math.max(maxGap,end-cursor);
  if(maxGap/60000<c.rules.weeklyRest)issues.push(`${e.display_name}: repouso semanal contínuo insuficiente.`);
  if(c.rules.restDay==='sabado_domingo'&&(days.has(dates[5]||'')||days.has(dates[6]||'')))issues.push(`${e.display_name}: folgas configuradas para sábado e domingo.`);if(c.rules.restDay==='domingo'&&days.has(dates[6]||''))issues.push(`${e.display_name}: repouso de domingo configurado.`);if(c.rules.restDay==='segunda'&&days.has(dates[0]||''))issues.push(`${e.display_name}: repouso de segunda configurado.`);
 }
 const ruleFindings=unitRuleFindings(assignments,dates,c.answers.unit_rules,new Map(employees.map(e=>[e.id,e.display_name])),c.timezone,c.answers.operating_days.filter(day=>isPlanningDate(dates[day]||monday,c.planningStart)),configuredHolidayDates(c,dates.filter(date=>isPlanningDate(date,c.planningStart))));issues.push(...ruleFindings.filter(f=>f.severity==='block').map(f=>f.message));const warnings=ruleFindings.filter(f=>f.severity!=='block');
 const shiftById=new Map(c.answers.shifts.map(s=>[s.id,s]));
 const coverage=dates.flatMap((date,day)=>isPlanningDate(date,c.planningStart)&&c.answers.operating_days.includes(day)?coverageForDate(c.answers,date).filter(r=>{const sh=shiftById.get(r.shift_id);return Boolean(sh&&isShiftOpenOnDay(c.answers,sh,day));}).map(r=>({...r,date,actual:assignments.filter(a=>a.date===date&&a.shift_id===r.shift_id).length})):[]);
 const coverageIssues:string[]=[];
 for(const r of coverage)if(r.actual<r.minimum)coverageIssues.push(`${r.date} · ${c.answers.shifts.find(s=>s.id===r.shift_id)?.name}: faltam ${r.minimum-r.actual} pessoa(s) para a cobertura mínima.`);
 if((c.answers.period_demands?.length??0)>0){
  const openDaysToCheck=dates.map((date,day)=>({date,day})).filter(({date,day})=>isPlanningDate(date,c.planningStart)&&c.answers.operating_days.includes(day)&&!closedDate(c.answers,date)).map(({day})=>day);
  const periodDeficits=evaluatePeriodDemands(c.answers,employees,{assignments,dates,timezone:c.timezone,daysToCheck:openDaysToCheck,existing:c.existing.filter(s=>s.status!=='cancelled'&&formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')<monday)});
  for(const d of periodDeficits)coverageIssues.push(d.message);
 }
 return {assignments,warnings,issues:[...new Set([...issues,...coverageIssues])],...(coverageIssues.length?{coverage_issues:[...new Set(coverageIssues)]}:{}),coverage,preferences,total_minutes:assignments.reduce((n,a)=>n+netMinutes(a),0),coverage_percent:minimumCoveragePercent(coverage)};
}

/** Never round an incomplete minimum coverage up to a publishable-looking 100%. */
export function minimumCoveragePercent(coverage: PlanResult['coverage']): number {
 const minimum=coverage.reduce((n,r)=>n+r.minimum,0);
 const filled=coverage.reduce((n,r)=>n+Math.min(r.actual,r.minimum),0);
 return !minimum||filled>=minimum?100:Math.min(99,Math.round(100*filled/minimum));
}

