import { z } from 'zod';
import { addDays, format, parseISO } from 'date-fns';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import type { SetupAnswers } from './scale-setup';
import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import { closedDate, coverageForDate, specialDateIssues } from './scale-special-dates';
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
export interface ExistingShift {employee_id:string;starts_at:string;ends_at:string;break_minutes:number;status:string}
export interface RecurringAvailability {employee_id:string;day_of_week:number;start_time:string;end_time:string;is_available:boolean}
export interface ApprovedAbsence {requester_employee_id:string;requested_starts_at:string|null;requested_ends_at:string|null;request_type:string}
export interface PlanningRules {daily:number;weekly:number;rest:number;pause:number;weeklyRest:number;restDay:string}
export interface PlanningContext {answers:SetupAnswers;employees:PlanningEmployee[];existing:ExistingShift[];availability:RecurringAvailability[];absences:ApprovedAbsence[];vacations?:ScaleVacation[];rules:PlanningRules;timezone:string;setup_version:number}
export interface PlanResult {assignments:PlanAssignment[];issues:string[];coverage:{date:string;shift_id:string;minimum:number;ideal:number;actual:number}[];preferences:{employee_id:string;requested:number[];off:number[];met:boolean}[];total_minutes:number;coverage_percent:number;context?:PlanningContext}
export interface StoredPlan {id:string;period_start:string;status:'draft'|'published';assignments:PlanAssignment[];version:number;setup_version:number;summary:PlanResult;created_at:string}
export function weekDates(monday:string):string[]{const date=parseISO(monday);if(Number.isNaN(date.getTime())||format(date,'yyyy-MM-dd')!==monday||date.getDay()!==1)throw new Error('Escolha uma segunda-feira válida.');return Array.from({length:7},(_,i)=>format(addDays(date,i),'yyyy-MM-dd'));}
export function makeAssignment(employee_id:string,shift:SetupAnswers['shifts'][number],date:string,timezone:string):PlanAssignment {
 const endsDate=shift.end<=shift.start?format(addDays(parseISO(date),1),'yyyy-MM-dd'):date;
 return {employee_id,shift_id:shift.id,date,starts_at:fromZonedTime(`${date}T${shift.start}:00`,timezone).toISOString(),ends_at:fromZonedTime(`${endsDate}T${shift.end}:00`,timezone).toISOString(),break_minutes:shift.pause};
}
export function netMinutes(a:Pick<PlanAssignment,'starts_at'|'ends_at'|'break_minutes'>):number{return (Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000-a.break_minutes;}
const overlap=(a:{starts_at:string;ends_at:string},b:{starts_at:string;ends_at:string})=>Date.parse(a.starts_at)<Date.parse(b.ends_at)&&Date.parse(b.starts_at)<Date.parse(a.ends_at);
export function assignmentAllowed(a:PlanAssignment,c:PlanningContext):boolean {
 const day=(parseISO(a.date).getDay()+6)%7;
 if(closedDate(c.answers,a.date))return false;
 const specialOverride=c.answers.special_dates?.find(r=>r.date===a.date)?.employee_overrides?.find(o=>o.employee_id===a.employee_id);
 if(specialOverride?.mode==='off')return false;
 if(vacationOverlaps(c.vacations||[],a.employee_id,a.starts_at,a.ends_at,c.timezone))return false;
 if(fixedRestDays(c.answers,a.employee_id).includes(day))return false;
 if((c.rules.restDay==='sabado_domingo'&&(day===5||day===6))||(c.rules.restDay==='domingo'&&day===6)||(c.rules.restDay==='segunda'&&day===0))return false;
 if(netMinutes(a)<=0||netMinutes(a)>c.rules.daily||((Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000>360&&a.break_minutes<c.rules.pause))return false;
 if(c.absences.some(r=>r.requester_employee_id===a.employee_id&&r.requested_starts_at&&r.requested_ends_at&&overlap(a,{starts_at:r.requested_starts_at,ends_at:r.requested_ends_at})))return false;
 for(const s of c.existing.filter(s=>s.employee_id===a.employee_id&&s.status!=='cancelled')){if(overlap(a,s))return false;const gap=Date.parse(a.starts_at)>=Date.parse(s.ends_at)?(Date.parse(a.starts_at)-Date.parse(s.ends_at))/60000:(Date.parse(s.starts_at)-Date.parse(a.ends_at))/60000;if(gap<c.rules.rest)return false;}
 // Availability uses Sunday=0. Split an overnight shift across both local dates.
 for(let offset=0;offset<2;offset++){
  const date=format(addDays(parseISO(a.date),offset),'yyyy-MM-dd');const start=offset===0?formatInTimeZone(a.starts_at,c.timezone,'HH:mm'):'00:00';const end=offset===0&&formatInTimeZone(a.ends_at,c.timezone,'yyyy-MM-dd')!==a.date?'24:00':formatInTimeZone(a.ends_at,c.timezone,'HH:mm');
  if(offset===1&&formatInTimeZone(a.ends_at,c.timezone,'yyyy-MM-dd')===a.date)continue;
  for(const r of c.availability.filter(r=>r.employee_id===a.employee_id&&r.day_of_week===(day+1+offset)%7)){
   const rs=r.start_time.slice(0,5),re=r.end_time.slice(0,5)==='23:59'?'24:00':r.end_time.slice(0,5);
   if(!/^\d{2}:\d{2}$/.test(rs)||!/^\d{2}:\d{2}$/.test(re)||rs>=re)return false;
   if(r.is_available?(start<rs||end>re):(start<re&&rs<end))return false;
  }
  void date;
 }
 return true;
}
export function analyzePlan(assignments:PlanAssignment[],monday:string,c:PlanningContext,weekIndex=0):PlanResult {
 const dates=weekDates(monday);const issues:string[]=[];if(!completeCoverage(c.answers))issues.push('Complete a cobertura de todos os dias e turnos.');
 const employees=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
 issues.push(...restConfigurationIssues(c.answers,employees.map(e=>e.id)));
 issues.push(...specialDateIssues(c.answers));
 for(const a of assignments){const shift=c.answers.shifts.find(s=>s.id===a.shift_id);if(!shift||!dates.includes(a.date)||!employees.some(e=>e.id===a.employee_id)||!c.answers.employee_shifts[a.employee_id]?.includes(a.shift_id)||!c.answers.operating_days.includes(dates.indexOf(a.date))){issues.push('Turno, data ou colaborador não pertence à configuração.');continue;}const expected=makeAssignment(a.employee_id,shift,a.date,c.timezone);if(expected.starts_at!==a.starts_at||expected.ends_at!==a.ends_at||expected.break_minutes!==a.break_minutes)issues.push('Horários diferentes do turno configurado.');if(!assignmentAllowed(a,c))issues.push(`${employees.find(e=>e.id===a.employee_id)?.display_name}: conflito de disponibilidade, jornada ou descanso.`);}
 const preferences:PlanResult['preferences']=[];
 const isAltEmp=(empId:string)=>c.answers.rest_mode==='alternating_6x1_4x3'||c.answers.employees_config?.[empId]?.regime==='alternating_6x1_4x3';
 for(const e of employees){const rows=assignments.filter(a=>a.employee_id===e.id).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));const days=new Set(rows.map(a=>a.date));const alt=isAltEmp(e.id);const baseReq=vacationWorkdays(c.vacations||[],e.id,dates,c.answers.operating_days);const required=alt?(weekIndex%2===0?Math.min(6,c.answers.operating_days.length,baseReq+1):Math.min(4,baseReq)):baseReq;const maxWeekly=alt&&weekIndex%2===0?Math.max(c.rules.weekly,c.rules.daily*6):c.rules.weekly;const maxStreak=alt&&weekIndex%2===0?6:5;if(days.size!==required||rows.length!==required)issues.push(`${e.display_name}: o modelo exige ${required} dia(s) de trabalho nesta semana, considerando férias aprovadas.`);if(rows.reduce((n,a)=>n+netMinutes(a),0)>maxWeekly)issues.push(`${e.display_name}: carga semanal excedida.`);
  for(let i=1;i<rows.length;i++){const prev=rows[i-1];if(prev&&(Date.parse(rows[i]?.starts_at || prev.ends_at)-Date.parse(prev.ends_at))/60000<c.rules.rest)issues.push(`${e.display_name}: descanso entre jornadas insuficiente.`);}
  const history=[...rows,...c.existing.filter(s=>s.employee_id===e.id&&s.status!=='cancelled')].sort((a,b)=>a.starts_at.localeCompare(b.starts_at));let consecutive=0;let last='';for(const s of history){const d=formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd');if(d===last)continue;consecutive=last&&d===format(addDays(parseISO(last),1),'yyyy-MM-dd')?consecutive+1:1;if(consecutive>maxStreak&&dates.includes(d))issues.push(`${e.display_name}: sequência superior a ${maxStreak} dias consecutivos.`);last=d;}
  const off=dates.map((d,i)=>days.has(d)||vacationOnDate(c.vacations||[],e.id,d)?-1:i).filter(i=>i>=0);const p=c.answers.preferences[e.id];const requested=p&&(!p.start||(!p.end?false:p.start<=(dates[6]||monday)&&p.end>=(dates[0]||monday)))?p.days:[];preferences.push({employee_id:e.id,requested,off,met:!requested.length||(p?.mode==='pair'?requested.every(d=>off.includes(d)):off.includes(requested[0]??-1))});
  if(fixedRestDays(c.answers,e.id).some(d=>days.has(dates[d]||'')))issues.push(`${e.display_name}: folga fixa aprovada não respeitada.`);
  // Require at least one configured continuous weekly rest inside/between the local week boundaries.
  const first=rows.at(0),lastRow=rows.at(-1);const boundary=fromZonedTime(`${monday}T00:00:00`,c.timezone).getTime();const end=fromZonedTime(`${format(addDays(parseISO(monday),7),'yyyy-MM-dd')}T00:00:00`,c.timezone).getTime();const gaps=[first?(Date.parse(first.starts_at)-boundary)/60000:10080,...rows.slice(1).map((a,i)=>{const prev=rows[i];return prev?(Date.parse(a.starts_at)-Date.parse(prev.ends_at))/60000:0;}),lastRow?(end-Date.parse(lastRow.ends_at))/60000:10080];if(Math.max(...gaps)<c.rules.weeklyRest)issues.push(`${e.display_name}: repouso semanal contínuo insuficiente.`);
  if(c.rules.restDay==='sabado_domingo'&&(days.has(dates[5]||'')||days.has(dates[6]||'')))issues.push(`${e.display_name}: folgas configuradas para sábado e domingo.`);if(c.rules.restDay==='domingo'&&days.has(dates[6]||''))issues.push(`${e.display_name}: repouso de domingo configurado.`);if(c.rules.restDay==='segunda'&&days.has(dates[0]||''))issues.push(`${e.display_name}: repouso de segunda configurado.`);
 }
 const coverage=dates.flatMap((date,day)=>c.answers.operating_days.includes(day)?coverageForDate(c.answers,date).map(r=>({...r,date,actual:assignments.filter(a=>a.date===date&&a.shift_id===r.shift_id).length})):[]);
 for(const r of coverage)if(r.actual<r.minimum)issues.push(`${r.date} · ${c.answers.shifts.find(s=>s.id===r.shift_id)?.name}: faltam ${r.minimum-r.actual} pessoa(s) para a cobertura mínima.`);
 const minimum=coverage.reduce((n,r)=>n+r.minimum,0);return {assignments,issues:[...new Set(issues)],coverage,preferences,total_minutes:assignments.reduce((n,a)=>n+netMinutes(a),0),coverage_percent:minimum?Math.round(100*coverage.reduce((n,r)=>n+Math.min(r.actual,r.minimum),0)/minimum):100};
}
