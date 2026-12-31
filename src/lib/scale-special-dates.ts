import { parseISO } from 'date-fns';
import type { SetupAnswers } from './scale-setup';
export function coverageForDate(a:SetupAnswers,date:string):{shift_id:string;minimum:number;ideal:number}[]{
 const day=(parseISO(date).getDay()+6)%7;
 const special=a.special_dates?.find(r=>r.date===date);
 if(special?.closed)return a.shifts.map(s=>({shift_id:s.id,minimum:0,ideal:0}));
 return special?.coverage||a.coverage.filter(r=>r.day===day);
}
export function closedDate(a:SetupAnswers,date:string):boolean {
 return a.special_dates?.some(r=>r.date===date&&r.closed)||false;
}
/** A dated work choice must resolve to an existing linked shift; the database
 * publishes configured shifts, not arbitrary timestamps supplied by a draft. */
export function specialWorkShiftIds(a:SetupAnswers,date:string,employeeId:string):string[]|undefined {
 const override=a.special_dates.find(r=>r.date===date)?.employee_overrides?.find(o=>o.employee_id===employeeId);
 if(override?.mode!=='work')return undefined;
 return a.shifts.filter(s=>a.employee_shifts[employeeId]?.includes(s.id)&&
  (!override.start||override.start===s.start)&&(!override.end||override.end===s.end)&&
  (override.pause===undefined||override.pause===s.pause)).map(s=>s.id);
}
export function specialDateIssues(a:SetupAnswers,dates?:readonly string[]):string[]{
 const ids=new Set(a.shifts.map(s=>s.id));
 const issues:string[]=[];
 for(const r of a.special_dates||[]){
  if(dates&&!dates.includes(r.date))continue;
  if(!r.closed&&(r.coverage.length!==ids.size||new Set(r.coverage.map(s=>s.shift_id)).size!==ids.size||r.coverage.some(s=>!ids.has(s.shift_id))))issues.push(`${r.date}: defina a cobertura de todos os turnos.`);
  const overrides=r.employee_overrides??[];
  if(new Set(overrides.map(o=>o.employee_id)).size!==overrides.length)issues.push(`${r.date}: não repita regras individuais do mesmo colaborador.`);
  for(const o of overrides.filter(o=>o.mode==='work')){
   if(r.closed||!a.operating_days.includes((parseISO(r.date).getDay()+6)%7)||!a.employee_ids.includes(o.employee_id)||!specialWorkShiftIds(a,r.date,o.employee_id)?.length)issues.push(`${r.date}: o trabalho individual exige dia de funcionamento e turno cadastrado vinculado ao colaborador. Revise o horário informado.`);
  }
 }
 return issues;
}
