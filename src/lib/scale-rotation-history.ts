import { differenceInCalendarDays, parseISO } from 'date-fns';
import { approvedFullDayOff, type PlanAssignment, type PlanningContext, type StoredPlan } from './scale-planning';
import { closedDate } from './scale-special-dates';
import { vacationOnDate } from './scale-vacations';
import { savedMonthResults, SCALE_RESULTS_START } from './scale-saved-results';

export type RotationDay='worked'|'off'|'leave'|'closed'|'unknown';
export interface RotationSummary {days:number;worked:number;off:number;leave:number;closed:number;unknown:number;sundays:{date:string;state:RotationDay}[]}
function summarize(dates:string[],state:(date:string)=>RotationDay):RotationSummary {
  const result:RotationSummary={days:dates.length,worked:0,off:0,leave:0,closed:0,unknown:0,sundays:[]};
  for(const date of dates){const value=state(date);result[value]++;if(parseISO(date).getDay()===0)result.sundays.push({date,state:value});}
  return result;
}
function classify(date:string,id:string,rows:PlanAssignment[],c:PlanningContext|undefined):RotationDay{
  if(rows.some(a=>a.date===date&&a.employee_id===id))return 'worked';
  if(!c||!c.answers.employee_ids.includes(id)||!c.employees.some(e=>e.id===id&&e.active))return 'unknown';
  if(vacationOnDate(c.vacations??[],id,date)||approvedFullDayOff(c,id,date))return 'leave';
  if(closedDate(c.answers,date))return 'closed';
  return 'off';
}
export function publishedRotationSummary(month:string,plans:StoredPlan[],employeeId:string):RotationSummary {
  const result=savedMonthResults(month,plans.filter(p=>p.status==='published'),SCALE_RESULTS_START);
  const byDate=new Map(result.weeks.flatMap(w=>w.dates.map(d=>[d,w.plan] as const)));
  return summarize(result.dates,date=>{
    const p=byDate.get(date);
    if(!p||plans.filter(x=>x.period_start===p.period_start&&x.status==='published').length!==1)return 'unknown';
    return classify(date,employeeId,p.assignments,p.summary?.context);
  });
}
export function proposedRotationSummary(dates:string[],rows:PlanAssignment[],c:PlanningContext,id:string,unknownDates:string[]=[],historicalDates:string[]=[]):RotationSummary {
  return summarize(dates,date=>unknownDates.includes(date)?'unknown':historicalDates.includes(date)&&!rows.some(a=>a.date===date&&a.employee_id===id)?'unknown':classify(date,id,rows,c));
}

/** Only compare adjacent Sunday records. Unknown gaps cannot establish a valid rotation. */
export function consecutiveWorkedSundays(previous:RotationSummary|null,current:RotationSummary,limit:number):string[] {
  if(limit<0)return [];
  const byDate=new Map((previous?.sundays??[]).map(d=>[d.date,d]));
  for(const day of current.sundays)if(!byDate.has(day.date)||byDate.get(day.date)?.state==='unknown')byDate.set(day.date,day);
  const days=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const warnings:string[]=[];let streak=0,last='';
  for(const day of days){
    if(day.state!=='worked'){streak=0;last='';continue;}
    streak=last&&differenceInCalendarDays(parseISO(day.date),parseISO(last))===7?streak+1:1;
    last=day.date;
    if(streak>limit&&current.sundays.some(s=>s.date===day.date))warnings.push(day.date);
  }
  return warnings;
}
