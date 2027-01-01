import { format, parseISO, startOfWeek } from 'date-fns';
import { contextWithAdjacent, preservesExistingSundayRotation, reviewCoverageWeek, safeCoverageChange } from './scale-coverage-repair';
import { optimizeExistingWeek } from './scale-generator';
import { makeAssignment, netMinutes, type PlanAssignment, type PlanningContext, type PlanResult } from './scale-planning';
import { fingerprint } from './scale-publication';

type Change = {employeeId:string;date:string;before:PlanAssignment|null;after:PlanAssignment|null};
export interface CoverageOptimization {
  rows:PlanAssignment[];
  changes:Change[];
  missingBefore:number; missingAfter:number;
  coverageMinutesRecovered:number; scheduledMinutesBefore:number; scheduledMinutesAfter:number;
  unresolved:{date:string;shiftId:string;missing:number}[];
  payrollNotices:string[];
  skippedWeeks:string[];
}
const weekOf=(d:string)=>format(startOfWeek(parseISO(d),{weekStartsOn:1}),'yyyy-MM-dd');
const cellKey=(r:PlanResult['coverage'][number])=>r.date+':'+r.shift_id;
const deficit=(r:PlanResult['coverage'][number])=>Math.max(0,r.minimum-r.actual);

export function optimizeCoveragePeriod(original:PlanAssignment[],dates:string[],c:PlanningContext,onProgress?:(done:number,total:number)=>void):CoverageOptimization {
  if(new Set(original.map(a=>a.employee_id+':'+a.date)).size!==original.length)throw new Error('Corrija turnos duplicados do mesmo colaborador antes de otimizar.');
  const visible=new Set(dates);
  const weeks=[...new Set(dates.map(weekOf))].sort();
  // Revalidate the entire visible period after each weekly candidate; no change
  // may worsen a minimum, introduce a rule finding, or change a frozen date.
  const review=(rows:PlanAssignment[])=>weeks.map((w,i)=>reviewCoverageWeek(rows,w,c,i));
  const baseline=review(original);
  let rows=original, current=baseline;
  const skippedWeeks:string[]=[];
  for(const [i,week] of weeks.entries()){
    const before=current[i]!;
    if(before.coverage.some(r=>visible.has(r.date)&&deficit(r)>0)){
      try{
        const proposed=optimizeExistingWeek(week,contextWithAdjacent(rows,week,c),before,dates,i);
        const next=[...rows.filter(a=>weekOf(a.date)!==week),...proposed.assignments];
        if(fingerprint(next.filter(a=>!visible.has(a.date)))!==fingerprint(original.filter(a=>!visible.has(a.date))))throw new Error('Datas congeladas');
        const after=review(next);
        const beforeByCell=new Map(before.coverage.map(r=>[cellKey(r),deficit(r)]));
        const improves=after[i]!.coverage.some(r=>visible.has(r.date)&&deficit(r)<(beforeByCell.get(cellKey(r))??0));
        if(improves&&after.every((p,j)=>safeCoverageChange(current[j]!,p,c))&&preservesExistingSundayRotation(rows,next,c)){rows=next;current=after;}
        else if(improves)skippedWeeks.push(week);
      }catch{skippedWeeks.push(week);}
    }
    onProgress?.(i+1,weeks.length);
  }
  const past=baseline.flatMap(p=>p.coverage).filter(r=>visible.has(r.date));
  const future=current.flatMap(p=>p.coverage).filter(r=>visible.has(r.date));
  const oldMap=new Map(past.map(r=>[cellKey(r),r]));
  const missingBefore=past.reduce((n,r)=>n+deficit(r),0),missingAfter=future.reduce((n,r)=>n+deficit(r),0);
  const rowKey=(a:PlanAssignment)=>a.employee_id+':'+a.date;
  const oldRows=new Map(original.map(a=>[rowKey(a),a])),newRows=new Map(rows.map(a=>[rowKey(a),a]));
  const changes:Change[]=[];
  for(const k of new Set([...oldRows.keys(),...newRows.keys()])){
    const before=oldRows.get(k)??null,after=newRows.get(k)??null;
    if(fingerprint(before?[before]:[])===fingerprint(after?[after]:[]))continue;
    changes.push({employeeId:(after??before)!.employee_id,date:(after??before)!.date,before,after});
  }
  const coverageMinutesRecovered=future.reduce((n,r)=>{
    const old=oldMap.get(cellKey(r)), shift=c.answers.shifts.find(s=>s.id===r.shift_id);
    return n+(old&&shift?Math.max(0,deficit(old)-deficit(r))*Math.max(0,netMinutes(makeAssignment('',shift,r.date,c.timezone))):0);
  },0);
  const scheduled=(a:PlanAssignment[])=>a.filter(r=>visible.has(r.date)).reduce((n,r)=>n+netMinutes(r),0);
  const oldWarnings=new Set(baseline.flatMap(p=>p.warnings??[]).map(w=>w.message));
  return {rows,changes,missingBefore,missingAfter,coverageMinutesRecovered,scheduledMinutesBefore:scheduled(original),scheduledMinutesAfter:scheduled(rows),
    unresolved:future.filter(r=>deficit(r)>0).map(r=>({date:r.date,shiftId:r.shift_id,missing:deficit(r)})),
    payrollNotices:[...new Set(current.flatMap(p=>p.warnings??[]).filter(w=>w.category==='adicional_noturno'&&!oldWarnings.has(w.message)).map(w=>w.message))],skippedWeeks};
}
