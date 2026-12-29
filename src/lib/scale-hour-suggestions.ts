import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { analyzePlan, assignmentAllowed, employeeEffectiveLimits, makeAssignment, netMinutes, weekDates, type PlanAssignment, type PlanningContext } from './scale-planning';
import { formatTimeMinutes, parseTimeMinutes, resolveSectorOperatingSchedule, shiftFitsDayOperatingHours } from './scale-operating-engine';
import { shiftMinutes, type SetupAnswers } from './scale-setup';
import { fromZonedTime } from 'date-fns-tz';
import { workRuleOn } from './scale-unit-rules';
import { isPlanningDate } from './scale-planning-period';

type Shift=SetupAnswers['shifts'][number];
export interface HourSuggestion {
  method:'later'|'earlier'|'break'|'combined';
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
  let shiftsSuggested=0;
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
    const gains=[...new Set([cap,Math.min(cap,Math.max(0,original.pause-Math.max(60,c.rules.pause))),Math.min(cap,120),Math.min(cap,60),Math.min(cap,24),Math.min(cap,15)])].filter(n=>n>0).sort((a,b)=>b-a);
    const found=new Map<HourSuggestion['method'],HourSuggestion>();
    const start=parseTimeMinutes(original.start,false),end=parseTimeMinutes(original.end,false);
    for(const gain of gains){
      const floor=Math.max(60,c.rules.pause);
      const keepPause=Math.max(original.pause,floor);
      const reduction=Math.min(gain,Math.max(0,original.pause-floor));
      const options:{method:HourSuggestion['method'];pause:number;before:number;span:number}[]=[
        {method:'later',pause:keepPause,before:0,span:gain+keepPause-original.pause},
        {method:'earlier',pause:keepPause,before:gain+keepPause-original.pause,span:gain+keepPause-original.pause},
        {method:'combined',pause:keepPause,before:Math.floor((gain+keepPause-original.pause)/2),span:gain+keepPause-original.pause},
      ];
      if(reduction===gain)options.push({method:'break',pause:original.pause-reduction,before:0,span:0});
      else if(reduction>0)options.push({method:'combined',pause:original.pause-reduction,before:0,span:gain-reduction},{method:'combined',pause:original.pause-reduction,before:gain-reduction,span:gain-reduction});
      for(const {method,pause,before,span} of options){
        if(found.has(method)||(method==='combined'&&(before===0||before===span)&&pause===keepPause))continue;
        if(start-before<0)continue;
        const proposed={...original,start:formatTimeMinutes(start-before),end:formatTimeMinutes((end+span-before)%1440),pause};
        if(shiftMinutes(proposed.start,proposed.end,proposed.pause)!==oldNet+gain)continue;
        const openDays=c.answers.coverage.filter(r=>r.shift_id===original.id&&(r.minimum>0||r.ideal>0)).map(r=>r.day);
        if(!openDays.length||openDays.some(day=>!shiftFitsDayOperatingHours(proposed,day,sectorSchedule).fits))continue;
        if(assignments.some(a=>a.shift_id===original.id&&c.answers.special_dates.some(d=>d.date===a.date&&d.employee_overrides?.some(o=>o.employee_id===a.employee_id&&o.mode!=='default'))))continue;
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
            const days=(Date.parse(a.date+'T12:00:00Z')-Date.parse(prev.date+'T12:00:00Z'))/86400000;
            const needed=days>=2?Math.max(limit,2100):limit;
            return gap>=needed||gap>=oldGap;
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
        found.set(method,{method,original,proposed,setupVersion:c.setup_version,addedMinutesPerDay:gain,people:rowsByPerson.map(p=>({name:p.name,week:p.week,currentMinutes:p.currentMinutes,recommendedMinutes:p.currentMinutes+p.count*gain,limitMinutes:p.limitMinutes}))});
      }
      if(found.size===4)break;
    }
    if(found.size){candidates.push(...found.values());shiftsSuggested++;}
    if(shiftsSuggested>=6)break;
  }
  return candidates.sort((a,b)=>b.addedMinutesPerDay-a.addedMinutesPerDay);
}


/** The manager's declaration is only input to a read-only simulation, not a
 * verified/persisted authorization or a change to publication rules. */
export interface CollectiveSimulationInput {
  employeeId:string;
  instrument:string;
  validFrom:string;
  validUntil:string;
  dailyMaxMinutes:number;
  confirmed:boolean;
}
export interface CollectiveSimulation {
  week:string;
  employee:string;
  currentMinutes:number;
  proposedMinutes:number;
  days:{date:string;original:Shift;proposed:Shift;minutes:number;shortage:boolean}[];
}
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;

export function simulateCollectiveCompensation(c:PlanningContext,assignments:PlanAssignment[],dates:string[],input:CollectiveSimulationInput):CollectiveSimulation[]{
  if(!input.confirmed||!input.instrument.trim()||!validDate(input.validFrom)||!validDate(input.validUntil)||input.validFrom>input.validUntil||
     !Number.isInteger(input.dailyMaxMinutes)||input.dailyMaxMinutes<=504||input.dailyMaxMinutes>600||
     c.answers.model!=='5x2'||c.answers.rest_mode==='alternating_6x1_4x3'||c.answers.weekly_minutes!==2520||c.rules.weekly<2520||c.rules.daily<504)return [];
  const e=c.employees.find(e=>e.active&&e.id===input.employeeId&&c.answers.employee_ids.includes(e.id));
  if(!e)return [];
  const cfg=c.answers.employees_config[e.id];
  if(cfg&&(cfg.regime!=='5x2_8h24'||Math.round(cfg.weekly_hours*60)!==2520||Math.round(cfg.daily_hours*60)!==504))return [];
  const scope=new Set(dates);
  const result:CollectiveSimulation[]=[];
  for(const week of new Set(dates.map(weekOf))){
    const wd=weekDates(week);
    if(wd.some(d=>!scope.has(d)||!isPlanningDate(d,c.planningStart)||d<input.validFrom||d>input.validUntil||(workRuleOn(c.answers.unit_rules,d)?.weekly_minutes??2520)<2520))continue;
    const limits=employeeEffectiveLimits(e.id,wd,c);
    if(limits.requiredWorkdays!==5||limits.maxWeeklyMinutes!==2520||limits.maxDailyMinutes<504||limits.historicalWeeklyMinutes)continue;
    const all=assignments.filter(a=>a.employee_id===e.id);
    const rows=all.filter(a=>wd.includes(a.date));
    if(rows.length!==5||new Set(rows.map(a=>a.date)).size!==5)continue;
    const baseline=analyzePlan(assignments.filter(a=>wd.includes(a.date)),week,c);
    if(baseline.issues.some(issue=>issue.startsWith(e.display_name+':')&&!baseline.coverage_issues?.includes(issue)))continue;
    const current=rows.reduce((n,a)=>n+netMinutes(a),0);
    if(current>=2520)continue;
    const days:CollectiveSimulation['days']=[];
    for(const a of rows){
      const original=c.answers.shifts.find(s=>s.id===a.shift_id);
      if(!original||!c.answers.employee_shifts[e.id]?.includes(original.id)||!assignmentAllowed(a,c,limits)||
         c.answers.special_dates.some(d=>d.date===a.date&&d.employee_overrides?.some(o=>o.employee_id===e.id&&o.mode!=='default')))break;
      const expected=makeAssignment(e.id,original,a.date,c.timezone);
      if(expected.starts_at!==a.starts_at||expected.ends_at!==a.ends_at||expected.break_minutes!==a.break_minutes)break;
      const shortage=baseline.coverage.some(r=>r.date===a.date&&r.actual<r.minimum&&c.answers.shifts.some(s=>s.id===r.shift_id&&s.sector===original.sector));
      days.push({date:a.date,original,proposed:original,minutes:netMinutes(a),shortage});
    }
    if(days.length!==5||!days.some(d=>d.shortage))continue;
    let remaining=2520-current;
    // Preserve all five dates, prioritize shortage days, then use ordinary
    // daily capacity elsewhere. The hypothetical cap is never passed to a writer.
    for(const d of [...days].sort((a,b)=>Number(b.shortage)-Number(a.shortage)||a.date.localeCompare(b.date))){
      const old=d.minutes;
      const period=workRuleOn(c.answers.unit_rules,d.date);
      const overtime=c.answers.unit_rules?.overtime;
      const unitCap=(period?.daily_minutes??504)+(overtime?.policy==='proibido'?0:overtime?.max_daily_extra_minutes??120);
      const cap=Math.min(remaining,unitCap-old,(d.shortage?input.dailyMaxMinutes:504)-old);
      if(cap<=0)continue;
      const start=parseTimeMinutes(d.original.start,false),end=parseTimeMinutes(d.original.end,false);
      const schedule=resolveSectorOperatingSchedule(c.answers,d.original.sector).schedule;
      const day=wd.indexOf(d.date);
      // Evaluate minute precision, preserving actual open intervals and availability.
      outer:for(let gain=cap;gain>0;gain--){
        const keep=Math.max(60,c.rules.pause,d.original.pause);
        const reduced=Math.max(60,c.rules.pause,d.original.pause-gain);
        for(const pause of new Set([reduced,keep])){
          const span=gain+pause-d.original.pause;
          for(const before of new Set([0,span,Math.floor(span/2)])){
            if(span<0||start-before<0)continue;
            const proposed={...d.original,start:formatTimeMinutes(start-before),end:formatTimeMinutes((end+span-before)%1440),pause};
            if(shiftMinutes(proposed.start,proposed.end,pause)!==old+gain||!shiftFitsDayOperatingHours(proposed,day,schedule).fits)continue;
            const a=makeAssignment(e.id,proposed,d.date,c.timezone);
            if(!assignmentAllowed(a,c,{...limits,maxDailyMinutes:input.dailyMaxMinutes}))continue;
            const other=all.filter(r=>r.date!==d.date).map(r=>{
              const changed=days.find(x=>x.date===r.date);
              return changed?makeAssignment(e.id,changed.proposed,r.date,c.timezone):r;
            });
            const safe=other.every(r=>{
              const gap=Date.parse(a.starts_at)>=Date.parse(r.starts_at)?(Date.parse(a.starts_at)-Date.parse(r.ends_at))/60000:(Date.parse(r.starts_at)-Date.parse(a.ends_at))/60000;
              const distance=Math.abs(Date.parse(a.date+'T12:00:00Z')-Date.parse(r.date+'T12:00:00Z'))/86400000;
              return gap>=(distance>=2?Math.max(2100,limits.minRestMinutes):limits.minRestMinutes);
            });
            if(!safe)continue;
            const weekly=[a,...other.filter(r=>wd.includes(r.date))].sort((x,y)=>x.starts_at.localeCompare(y.starts_at));
            const boundary=+fromZonedTime(week+'T00:00:00',c.timezone);
            const endBoundary=+fromZonedTime(format(addDays(parseISO(week),7),'yyyy-MM-dd')+'T00:00:00',c.timezone);
            const gaps=[(Date.parse(weekly[0]!.starts_at)-boundary)/60000,...weekly.slice(1).map((r,i)=>(Date.parse(r.starts_at)-Date.parse(weekly[i]!.ends_at))/60000),(endBoundary-Date.parse(weekly.at(-1)!.ends_at))/60000];
            if(Math.max(...gaps)<c.rules.weeklyRest)continue;
            // Existing shifts are checked by assignmentAllowed; preserve the
            // 35-hour rest requirement after a day off against published history too.
            const safeHistory=c.existing.filter(r=>r.employee_id===e.id&&r.status!=='cancelled').every(r=>{
              const gap=Math.max(Date.parse(a.starts_at)-Date.parse(r.ends_at),Date.parse(r.starts_at)-Date.parse(a.ends_at))/60000;
              const priorGap=Math.max(Date.parse(makeAssignment(e.id,d.original,d.date,c.timezone).starts_at)-Date.parse(r.ends_at),Date.parse(r.starts_at)-Date.parse(makeAssignment(e.id,d.original,d.date,c.timezone).ends_at))/60000;
              return gap>=2100||gap>=priorGap;
            });
            if(!safeHistory)continue;
            d.proposed=proposed;d.minutes=old+gain;remaining-=gain;
            break outer;
          }
        }
      }
    }
    if(days.some(d=>d.minutes>504)&&remaining<2520-current)result.push({week,employee:e.display_name,currentMinutes:current,proposedMinutes:2520-remaining,days:days.sort((a,b)=>a.date.localeCompare(b.date))});
  }
  return result;
}
