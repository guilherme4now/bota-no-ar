import { format, parseISO, startOfWeek } from 'date-fns';
import { analyzePlan, employeeEffectiveLimits, makeAssignment, netMinutes, weekDates, type PlanAssignment, type PlanningContext } from './scale-planning';
import { formatTimeMinutes, parseTimeMinutes, resolveSectorOperatingSchedule, shiftFitsDayOperatingHours } from './scale-operating-engine';
import { shiftMinutes, type SetupAnswers } from './scale-setup';
import { isPlanningDate } from './scale-planning-period';

type Shift=SetupAnswers['shifts'][number];
export interface HourSuggestion {
  original:Shift;
  proposed:Shift;
  setupVersion:number;
  addedMinutesPerDay:number;
  people:{name:string;week:string;currentMinutes:number;recommendedMinutes:number;limitMinutes:number}[];
}
const weekOf=(date:string)=>format(startOfWeek(parseISO(date),{weekStartsOn:1}),'yyyy-MM-dd');

/**
 * Suggestions change only existing shift definitions. They never change a
 * contract, add days, reduce minimum staffing or write a schedule. Only
 * complete calculable weeks participate in validation.
 */
export function suggestShiftHourExtensions(c:PlanningContext, assignments:PlanAssignment[], dates:string[]):HourSuggestion[]{
  if(c.answers.model!=='5x2'||c.answers.rest_mode==='alternating_6x1_4x3'||c.answers.weekly_minutes!==2520||c.rules.weekly<2520||c.rules.daily<504)return [];
  const scope=new Set(dates);
  const weeks=[...new Set(dates.map(weekOf))].filter(w=>weekDates(w).filter(d=>isPlanningDate(d,c.planningStart)).every(d=>scope.has(d)));
  const active=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
  const byWeek=weeks.map(w=>({week:w,dates:weekDates(w),rows:assignments.filter(a=>weekOf(a.date)===w)}));
  const candidates:HourSuggestion[]=[];
  for(const original of c.answers.shifts){
    const oldNet=shiftMinutes(original.start,original.end,original.pause);
    if(oldNet<=0||oldNet>=504)continue;
    const affected=active.filter(e=>c.answers.employee_shifts[e.id]?.includes(original.id));
    if(!affected.length)continue;
    // Shared shifts cannot be enlarged to 42h for an employee with a
    // separately contracted 40h (or other non-42h) regime.
    if(affected.some(e=>{
      const cfg=c.answers.employees_config[e.id];
      return cfg&&(cfg.regime!=='5x2_8h24'||Math.round(cfg.weekly_hours*60)!==2520||Math.round(cfg.daily_hours*60)!==504);
    }))continue;
    let cap=504-oldNet;
    const rowsByPerson:{name:string;week:string;currentMinutes:number;limitMinutes:number;count:number}[]=[];
    for(const w of byWeek){
      for(const e of affected){
        const rows=w.rows.filter(a=>a.employee_id===e.id);
        const count=rows.filter(a=>a.shift_id===original.id).length;
        if(!count)continue;
        const limits=employeeEffectiveLimits(e.id,w.dates,c);
        const currentMinutes=rows.reduce((n,a)=>n+netMinutes(a),0)+(limits.historicalWeeklyMinutes??0);
        cap=Math.min(cap,limits.maxDailyMinutes-oldNet,Math.floor((limits.maxWeeklyMinutes-currentMinutes)/count));
        rowsByPerson.push({name:e.display_name,week:w.week,currentMinutes,limitMinutes:limits.maxWeeklyMinutes,count});
      }
    }
    if(!rowsByPerson.length||cap<=0)continue;
    const sectorSchedule=resolveSectorOperatingSchedule(c.answers,original.sector).schedule;
    // Only inspect a small bounded set of gains so this remains a fast, user-triggered diagnostic.
    const gains=[...new Set([cap,Math.min(cap,120),Math.min(cap,60),Math.min(cap,24),Math.min(cap,15)])].filter(n=>n>0);
    let found:HourSuggestion|undefined;
    const start=parseTimeMinutes(original.start,false),end=parseTimeMinutes(original.end,false);
    for(const gain of gains){
      const pause=oldNet+gain>360?Math.max(original.pause,c.rules.pause,60):oldNet+gain>240?Math.max(original.pause,15):original.pause;
      const span=gain+pause-original.pause;
      for(const before of [...new Set([0,span,Math.floor(span/2)])]){
        if(start-before<0)continue;
        const proposed={...original,start:formatTimeMinutes(start-before),end:formatTimeMinutes((end+span-before)%1440),pause};
        if(shiftMinutes(proposed.start,proposed.end,proposed.pause)!==oldNet+gain)continue;
        const openDays=c.answers.coverage.filter(r=>r.shift_id===original.id&&(r.minimum>0||r.ideal>0)).map(r=>r.day);
        if(!openDays.length||openDays.some(day=>!shiftFitsDayOperatingHours(proposed,day,sectorSchedule).fits))continue;
        const ctx={...c,answers:{...c.answers,shifts:c.answers.shifts.map(s=>s.id===original.id?proposed:s)}};
        const crossWeekSafe=affected.every(e=>{
          const oldRows=assignments.filter(a=>a.employee_id===e.id).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
          const newRows=oldRows.map(a=>a.shift_id===original.id?makeAssignment(a.employee_id,proposed,a.date,c.timezone):a).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
          return newRows.every((a,i)=>{
            if(i===0)return true;
            const prev=newRows[i-1]!;
            const gap=(Date.parse(a.starts_at)-Date.parse(prev.ends_at))/60000;
            const oldPrev=oldRows.find(r=>r.date===prev.date&&r.shift_id===prev.shift_id);
            const oldNext=oldRows.find(r=>r.date===a.date&&r.shift_id===a.shift_id);
            const oldGap=oldPrev&&oldNext?(Date.parse(oldNext.starts_at)-Date.parse(oldPrev.ends_at))/60000:Infinity;
            const limit=employeeEffectiveLimits(e.id,weekDates(weekOf(a.date)),ctx).minRestMinutes;
            return gap>=limit||gap>=oldGap;
          });
        });
        if(!crossWeekSafe)continue;
        const safe=byWeek.every(w=>{
          if(!w.rows.some(a=>a.shift_id===original.id))return true;
          const baseline=analyzePlan(w.rows,w.week,c);
          const updated=w.rows.map(a=>a.shift_id===original.id?makeAssignment(a.employee_id,proposed,a.date,c.timezone):a);
          const review=analyzePlan(updated,w.week,ctx);
          // A suggestion is not a promise of coverage. Reject any new block,
          // any new issue, and any regression in minimum coverage.
          const existingIssues=new Set(baseline.issues);
          return review.coverage_percent>=baseline.coverage_percent&&review.issues.every(i=>existingIssues.has(i))&&!(review.warnings??[]).some(w=>w.severity==='block');
        });
        if(!safe)continue;
        found={original,proposed,setupVersion:c.setup_version,addedMinutesPerDay:gain,people:rowsByPerson.map(p=>({name:p.name,week:p.week,currentMinutes:p.currentMinutes,recommendedMinutes:p.currentMinutes+p.count*gain,limitMinutes:p.limitMinutes}))};
        break;
      }
      if(found)break;
    }
    if(found)candidates.push(found);
    if(candidates.length>=6)break;
  }
  return candidates.sort((a,b)=>b.addedMinutesPerDay-a.addedMinutesPerDay);
}
