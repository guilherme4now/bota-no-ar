import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { analyzePlan, assignmentAllowed, configuredHolidayDates, employeeEffectiveLimits, makeAssignment, netMinutes, offDayRestMinutes, publicationPauseInsufficient, weekDates, type PlanAssignment, type PlanningContext } from './scale-planning';
import { formatTimeMinutes, parseTimeMinutes, resolveSectorOperatingSchedule, shiftFitsDayOperatingHours } from './scale-operating-engine';
import { shiftMinutes, shiftDurationDetails, type SetupAnswers } from './scale-setup';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { unitRuleFindings, workRuleOn } from './scale-unit-rules';
import { createHourCoverageModel, type HourChange } from './scale-hour-coverage';
import { isPlanningDate } from './scale-planning-period';
import { effectiveCltMinutes } from './scale-union-compliance';

type Shift=SetupAnswers['shifts'][number];
export interface HourSuggestion {
  method:'later'|'earlier'|'break'|'combined';
  original:Shift;
  proposed:Shift;
  setupVersion:number;
  addedMinutesPerDay:number;
  estimatedCoverageGain:number;
  nightReview:boolean;
  people:{name:string;week:string;currentMinutes:number;recommendedMinutes:number;currentEquivalentMinutes:number;recommendedEquivalentMinutes:number;limitMinutes:number}[];
}
const weekOf=(date:string)=>format(startOfWeek(parseISO(date),{weekStartsOn:1}),'yyyy-MM-dd');
const equivalentMinutes=(c:PlanningContext,a:Pick<PlanAssignment,'starts_at'|'ends_at'|'break_minutes'>)=>
  effectiveCltMinutes(a,c.timezone,c.answers.union_cct?.apply_night_extension_sumula_60===true);


/**
 * Suggestions change only existing shift definitions. They never change a
 * contract, add days, reduce minimum staffing or write a schedule. Only
 * complete calculable weeks participate in validation.
 */
export function suggestShiftHourExtensions(c:PlanningContext, assignments:PlanAssignment[], dates:string[],sector?:string):HourSuggestion[]{
  if(c.answers.model!=='5x2'||c.answers.rest_mode==='alternating_6x1_4x3'||c.answers.weekly_minutes!==2520||c.rules.weekly<2520||c.rules.daily<504)return [];
  const scope=new Set(dates);
  const weeks=[...new Set(dates.map(weekOf))].filter(w=>weekDates(w).filter(d=>isPlanningDate(d,c.planningStart)).every(d=>scope.has(d)));
  const active=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
  const byWeek=weeks.map(w=>({week:w,dates:weekDates(w),rows:assignments.filter(a=>weekOf(a.date)===w)}));
  const candidates:HourSuggestion[]=[];
  const model=createHourCoverageModel(c,assignments,dates);
  const baselines=new Map(byWeek.map(w=>[w.week,analyzePlan(w.rows,w.week,c)]));
  let shiftsSuggested=0;
  for(const original of c.answers.shifts){
    if(sector&&original.sector!==sector)continue;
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
    // A template suggestion cannot safely reinterpret manually altered
    // timestamps or stand-alone shifts that are not part of this draft.
    if(assignments.some(a=>{
      if(a.shift_id!==original.id)return false;
      const expected=makeAssignment(a.employee_id,original,a.date,c.timezone);
      return a.starts_at!==expected.starts_at||a.ends_at!==expected.ends_at||a.break_minutes!==expected.break_minutes;
    }))continue;
    if(c.existing.some(a=>a.status!=='cancelled'&&affected.some(e=>e.id===a.employee_id)&&scope.has(formatInTimeZone(a.starts_at,c.timezone,'yyyy-MM-dd'))))continue;
    let cap=504-oldNet;
    const rowsByPerson:{id:string;name:string;week:string;currentMinutes:number;currentEquivalentMinutes:number;limitMinutes:number;dailyLimit:number;count:number}[]=[];
    for(const w of byWeek){
      for(const e of affected){
        const rows=w.rows.filter(a=>a.employee_id===e.id);
        const count=rows.filter(a=>a.shift_id===original.id).length;
        if(!count)continue;
        const limits=employeeEffectiveLimits(e.id,w.dates,c);
        const currentMinutes=rows.reduce((n,a)=>n+netMinutes(a),0)+(limits.historicalWeeklyMinutes??0);
        cap=Math.min(cap,limits.maxDailyMinutes-oldNet,Math.floor((limits.maxWeeklyMinutes-currentMinutes)/count));
        const historical=c.existing.filter(a=>a.employee_id===e.id&&a.status!=='cancelled'&&w.dates.includes(formatInTimeZone(a.starts_at,c.timezone,'yyyy-MM-dd'))&&!isPlanningDate(formatInTimeZone(a.starts_at,c.timezone,'yyyy-MM-dd'),c.planningStart));
        const currentEquivalentMinutes=rows.reduce((n,a)=>n+equivalentMinutes(c,a),0)+historical.reduce((n,a)=>n+equivalentMinutes(c,a),0);
        rowsByPerson.push({id:e.id,name:e.display_name,week:w.week,currentMinutes,currentEquivalentMinutes,limitMinutes:limits.maxWeeklyMinutes,dailyLimit:limits.maxDailyMinutes,count});
      }
    }
    if(!rowsByPerson.length||cap<=0||rowsByPerson.some(p=>p.currentEquivalentMinutes>=p.limitMinutes))continue;
    const sectorSchedule=resolveSectorOperatingSchedule(c.answers,original.sector).schedule;
    // Try every minute of the allowable balance, not just 15/24/60 minute presets.
    const gains=Array.from({length:Math.floor(cap)},(_,i)=>Math.floor(cap)-i);
    const found=new Map<HourSuggestion['method'],HourSuggestion>();
    const start=parseTimeMinutes(original.start,false),end=parseTimeMinutes(original.end,false);
    const targetMethods=original.pause>Math.max(60,c.rules.pause)?4:3;
    // Candidate splits include actual operating/availability boundaries,
    // not only equal halves. Avoid quadratic minute-by-minute split enumeration.
    const startBounds=[...sectorSchedule.flatMap(d=>d.intervals.map(x=>parseTimeMinutes(x.start,false))),...c.availability.filter(x=>affected.some(e=>e.id===x.employee_id)).map(x=>parseTimeMinutes(x.start_time.slice(0,5),false))];
    const endBounds=[...sectorSchedule.flatMap(d=>d.intervals.map(x=>parseTimeMinutes(x.end,true))),...c.availability.filter(x=>affected.some(e=>e.id===x.employee_id)).map(x=>parseTimeMinutes(x.end_time.slice(0,5),true))];
    for(const gain of gains){
      const floor=Math.max(60,c.rules.pause);
      const keepPause=Math.max(original.pause,floor);
      const reduction=Math.min(gain,Math.max(0,original.pause-floor));
      const fullSpan=gain+keepPause-original.pause;
      const splitCandidates=[...new Set([Math.floor(fullSpan/2),Math.round(fullSpan/4),Math.round(3*fullSpan/4),...startBounds.map(min=>start-min),...endBounds.flatMap(min=>[end+fullSpan-min,end+fullSpan-min-1440])])].filter(before=>before>0&&before<fullSpan);
      const options:{method:HourSuggestion['method'];pause:number;before:number;span:number}[]=[
        {method:'later',pause:keepPause,before:0,span:gain+keepPause-original.pause},
        {method:'earlier',pause:keepPause,before:gain+keepPause-original.pause,span:gain+keepPause-original.pause},
        ...splitCandidates.map(before=>({method:'combined' as const,pause:keepPause,before,span:fullSpan})),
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
        const changes=assignments.filter(a=>a.shift_id===original.id).map(old=>({old,next:makeAssignment(old.employee_id,proposed,old.date,c.timezone)}));
        // Use the very same dated, timezone-aware calculation as the monthly audit.
        // Check every affected week and employee, including partial-launch history.
        const people=rowsByPerson.map(p=>{
          const changed=changes.filter(x=>x.old.employee_id===p.id&&weekOf(x.old.date)===p.week);
          const recommendedEquivalentMinutes=p.currentEquivalentMinutes+changed.reduce((n,x)=>n+equivalentMinutes(c,x.next)-equivalentMinutes(c,x.old),0);
          return {name:p.name,week:p.week,currentMinutes:p.currentMinutes,recommendedMinutes:p.currentMinutes+changed.reduce((n,x)=>n+netMinutes(x.next)-netMinutes(x.old),0),currentEquivalentMinutes:p.currentEquivalentMinutes,recommendedEquivalentMinutes,limitMinutes:p.limitMinutes,
            safe:recommendedEquivalentMinutes<=p.limitMinutes&&recommendedEquivalentMinutes>p.currentEquivalentMinutes&&changed.every(x=>equivalentMinutes(c,x.next)<=p.dailyLimit)};
        });
        if(people.some(p=>!p.safe)||changes.some(x=>!weeks.includes(weekOf(x.next.date))))continue;
        if(changes.some(x=>publicationPauseInsufficient(x.next,c.rules)||!assignmentAllowed(x.next,c)))continue;
        const impact=model.score(changes);
        if(impact.loss>0)continue;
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
            const limits=employeeEffectiveLimits(e.id,weekDates(weekOf(a.date)),ctx);
            const limit=limits.minRestMinutes;
            const days=(Date.parse(a.date+'T12:00:00Z')-Date.parse(prev.date+'T12:00:00Z'))/86400000;
            const needed=days>=2?offDayRestMinutes(ctx,e.id,limits):limit;
            return gap>=needed||gap>=oldGap;
          });
        });
        if(!crossWeekSafe)continue;
        const safe=byWeek.every(w=>{
          if(!w.rows.some(a=>a.shift_id===original.id))return true;
          const baseline=baselines.get(w.week)!;
          const updated=w.rows.map(a=>a.shift_id===original.id?makeAssignment(a.employee_id,proposed,a.date,c.timezone):a);
          const review=analyzePlan(updated,w.week,ctx);
          // A suggestion is not a promise of coverage. Reject any new block,
          // any new issue, and any regression in minimum coverage.
          const existingIssues=new Set(baseline.issues.filter(i=>!baseline.coverage_issues?.includes(i)));
          return review.coverage_percent>=baseline.coverage_percent&&review.issues.filter(i=>!review.coverage_issues?.includes(i)).every(i=>existingIssues.has(i))&&!(review.warnings??[]).some(w=>w.severity==='block');
        });
        if(!safe)continue;
        found.set(method,{method,original,proposed,setupVersion:c.setup_version,addedMinutesPerDay:gain,estimatedCoverageGain:impact.gain,nightReview:shiftDurationDetails(proposed.start,proposed.end,proposed.pause).isNight,people:people.map(({safe:_,...p})=>p)});
      }
      if(found.size===targetMethods)break;
    }
    if(found.size){candidates.push(...found.values());shiftsSuggested++;}
    if(shiftsSuggested>=6)break;
  }
  return candidates.sort((a,b)=>b.estimatedCoverageGain-a.estimatedCoverageGain||b.addedMinutesPerDay-a.addedMinutesPerDay);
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
  currentEquivalentMinutes:number;
  proposedEquivalentMinutes:number;
  estimatedCoverageGain:number;
  nightReview:boolean;
  days:{date:string;original:Shift;proposed:Shift;minutes:number;equivalentMinutes:number;shortage:boolean}[];
}
const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;

/** Time changes stay on the same calendar start date and preserve the meal minimum. */
function variants(original:Shift,gain:number,pauseFloor:number):Shift[]{
  const start=parseTimeMinutes(original.start,false),end=parseTimeMinutes(original.end,false);
  const keep=Math.max(original.pause,pauseFloor);
  const pauses=gain>0?[Math.max(pauseFloor,original.pause-gain),keep]:[keep];
  const result:Shift[]=[];
  for(const pause of new Set(pauses)){
    const span=gain+pause-original.pause;
    for(const before of new Set([0,span,Math.floor(span/2),Math.round(span/4),Math.round(3*span/4)])){
      if(start-before<0||start-before>=1440)continue;
      const proposed={...original,start:formatTimeMinutes(start-before),end:formatTimeMinutes((end+span-before+1440)%1440),pause};
      if(shiftMinutes(proposed.start,proposed.end,pause)===shiftMinutes(original.start,original.end,original.pause)+gain&&shiftMinutes(proposed.start,proposed.end,pause)>0)result.push(proposed);
    }
  }
  return result;
}

export function simulateCollectiveCompensation(c:PlanningContext,assignments:PlanAssignment[],dates:string[],input:CollectiveSimulationInput):CollectiveSimulation[]{
  if(!input.confirmed||!input.instrument.trim()||!validDate(input.validFrom)||!validDate(input.validUntil)||input.validFrom>input.validUntil||
     !Number.isInteger(input.dailyMaxMinutes)||input.dailyMaxMinutes<=504||input.dailyMaxMinutes>600||
     c.answers.model!=='5x2'||c.answers.rest_mode==='alternating_6x1_4x3'||c.answers.weekly_minutes!==2520||c.rules.weekly<2520||c.rules.daily<504)return [];
  const e=c.employees.find(e=>e.active&&e.id===input.employeeId&&c.answers.employee_ids.includes(e.id));
  if(!e)return [];
  const cfg=c.answers.employees_config[e.id];
  if(cfg&&(cfg.regime!=='5x2_8h24'||Math.round(cfg.weekly_hours*60)!==2520||Math.round(cfg.daily_hours*60)!==504))return [];
  const scope=new Set(dates);
  const model=createHourCoverageModel(c,assignments,dates);
  const result:CollectiveSimulation[]=[];
  const accumulated:HourChange[]=[];
  for(const week of [...new Set(dates.map(weekOf))].sort()){
    const wd=weekDates(week);
    if(wd.some(d=>!scope.has(d)||!isPlanningDate(d,c.planningStart)||d<input.validFrom||d>input.validUntil||(workRuleOn(c.answers.unit_rules,d)?.weekly_minutes??2520)<2520))continue;
    const limits=employeeEffectiveLimits(e.id,wd,c);
    if(limits.requiredWorkdays!==5||limits.maxWeeklyMinutes!==2520||limits.maxDailyMinutes<504||limits.historicalWeeklyMinutes)continue;
    const all=assignments.filter(a=>a.employee_id===e.id);
    const rows=all.filter(a=>wd.includes(a.date));
    if(rows.length!==5||new Set(rows.map(a=>a.date)).size!==5)continue;
    const weekRows=assignments.filter(a=>wd.includes(a.date));
    const baseline=analyzePlan(weekRows,week,c);
    const names=new Map(c.employees.map(x=>[x.id,x.display_name]));
    const blockers=(rs:PlanAssignment[])=>unitRuleFindings(rs,wd,c.answers.unit_rules,names,c.timezone,c.answers.operating_days,configuredHolidayDates(c,wd)).filter(f=>f.severity==='block').map(f=>f.message);
    const originalBlocks=new Set(blockers(weekRows));
    if(baseline.issues.some(issue=>issue.startsWith(e.display_name+':')&&!baseline.coverage_issues?.includes(issue)))continue;
    const current=rows.reduce((n,a)=>n+netMinutes(a),0);
    const currentEquivalent=rows.reduce((n,a)=>n+equivalentMinutes(c,a),0);
    if(current>2520||currentEquivalent>2520)continue;
    const days:CollectiveSimulation['days']=[];
    for(const a of rows){
      const original=c.answers.shifts.find(s=>s.id===a.shift_id);
      if(!original||!c.answers.employee_shifts[e.id]?.includes(original.id)||!assignmentAllowed(a,c,limits)||
         c.answers.special_dates.some(d=>d.date===a.date&&d.employee_overrides?.some(o=>o.employee_id===e.id&&o.mode!=='default')))break;
      const expected=makeAssignment(e.id,original,a.date,c.timezone);
      if(expected.starts_at!==a.starts_at||expected.ends_at!==a.ends_at||expected.break_minutes!==a.break_minutes)break;
      days.push({date:a.date,original,proposed:original,minutes:netMinutes(a),equivalentMinutes:equivalentMinutes(c,a),shortage:false});
    }
    if(days.length!==5)continue;
    const allChanges=(trial:Map<string,Shift>)=>[...accumulated,...rows.flatMap(old=>{
      const s=trial.get(old.date);
      return s?[{old,next:makeAssignment(e.id,s,old.date,c.timezone)}]:[];
    })];
    const allowed=(date:string,s:Shift)=>{
      const a=makeAssignment(e.id,s,date,c.timezone);
      if(formatInTimeZone(Date.parse(a.ends_at)-1,c.timezone,'yyyy-MM-dd')>input.validUntil)return false;
      const day=wd.indexOf(date);
      const period=workRuleOn(c.answers.unit_rules,date);
      const overtime=c.answers.unit_rules?.overtime;
      const unitCap=(period?.daily_minutes??504)+(overtime?.policy==='proibido'?0:overtime?.max_daily_extra_minutes??120);
      return netMinutes(a)<=Math.min(unitCap,input.dailyMaxMinutes)&&equivalentMinutes(c,a)<=Math.min(unitCap,input.dailyMaxMinutes)&&!publicationPauseInsufficient(a,c.rules)&&
        shiftFitsDayOperatingHours(s,day,resolveSectorOperatingSchedule(c.answers,s.sector).schedule).fits&&
        assignmentAllowed(a,c,{...limits,maxDailyMinutes:input.dailyMaxMinutes});
    };
    const safe=(trial:Map<string,Shift>)=>{
      const changes=allChanges(trial);
      const altered=new Map(changes.map(x=>[x.old.date,x.next]));
      const people=all.map(r=>altered.get(r.date)??r);
      const weekly=people.filter(a=>wd.includes(a.date)).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
      if(weekly.reduce((n,a)=>n+netMinutes(a),0)>2520||weekly.reduce((n,a)=>n+equivalentMinutes(c,a),0)>2520)return false;
      const revised=weekRows.map(r=>r.employee_id===e.id?altered.get(r.date)??r:r);
      if(blockers(revised).some(x=>!originalBlocks.has(x)))return false;
      const history=[...people,...c.existing.filter(r=>r.employee_id===e.id&&r.status!=='cancelled').map(r=>({...r,date:formatInTimeZone(r.starts_at,c.timezone,'yyyy-MM-dd')}))].sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
      for(let i=1;i<history.length;i++){
        const prev=history[i-1]!,next=history[i]!;
        if(!wd.includes(prev.date)&&!wd.includes(next.date))continue;
        const distance=Math.abs(Date.parse(next.date+'T12:00:00Z')-Date.parse(prev.date+'T12:00:00Z'))/86400000;
        if((Date.parse(next.starts_at)-Date.parse(prev.ends_at))/60000<(distance>=2?offDayRestMinutes(c,e.id,limits):limits.minRestMinutes))return false;
      }
      const boundary=+fromZonedTime(week+'T00:00:00',c.timezone);
      const endBoundary=+fromZonedTime(format(addDays(parseISO(week),7),'yyyy-MM-dd')+'T00:00:00',c.timezone);
      const gaps=[(Date.parse(weekly[0]!.starts_at)-boundary)/60000,...weekly.slice(1).map((r,i)=>(Date.parse(r.starts_at)-Date.parse(weekly[i]!.ends_at))/60000),(endBoundary-Date.parse(weekly.at(-1)!.ends_at))/60000];
      return Math.max(...gaps)>=c.rules.weeklyRest;
    };
    // Search extensions that actually reduce a dated staffing deficit. If
    // weekly slack is exhausted, a shorter day may donate time only when no
    // new deficit is created. Never alter dates or the underlying plan.
    let trial=new Map<string,Shift>();
    const startingGain=model.score(accumulated).gain;
    const equivalentTotal=(trial:Map<string,Shift>)=>rows.reduce((n,a)=>n+(trial.has(a.date)?equivalentMinutes(c,makeAssignment(e.id,trial.get(a.date)!,a.date,c.timezone)):equivalentMinutes(c,a)),0);
    let balance=2520-currentEquivalent;
    for(let pass=0;pass<5;pass++){
      let best:{trial:Map<string,Shift>;gain:number;balance:number;recipient:string}|undefined;
      const originalGain=model.score(allChanges(trial)).gain;
      for(const d of days.filter(d=>!trial.has(d.date))){
        const cap=input.dailyMaxMinutes-d.minutes;
        for(let gain=cap;gain>0;gain--){
          for(const proposed of variants(d.original,gain,Math.max(60,c.rules.pause))){
            if(!allowed(d.date,proposed)||equivalentMinutes(c,makeAssignment(e.id,proposed,d.date,c.timezone))<=504)continue;
            const extended=new Map(trial).set(d.date,proposed);
            const impact=model.score(allChanges(extended));
            if(impact.gain<=originalGain||impact.loss>0)continue;
            const need=Math.max(0,equivalentTotal(extended)-2520);
            const choices:Map<string,Shift>[]=[];
            if(!need)choices.push(extended);
            else for(const donor of days.filter(x=>x.date!==d.date&&!trial.has(x.date)&&x.minutes>need)){
              for(const shorter of variants(donor.original,-need,Math.max(60,c.rules.pause))){
                if(!allowed(donor.date,shorter))continue;
                choices.push(new Map(extended).set(donor.date,shorter));
              }
            }
            for(const choice of choices){
              const score=model.score(allChanges(choice));
              if(score.loss>0||score.gain<=originalGain||!safe(choice))continue;
              // Prefer minutes of actual deficit repaired, then more of
              // the available contractual balance.
              const nextBalance=Math.max(0,2520-equivalentTotal(choice));
              if(!best||score.gain>best.gain||(score.gain===best.gain&&nextBalance<best.balance))best={trial:choice,gain:score.gain,balance:nextBalance,recipient:d.date};
            }
          }
          // This date cannot gain more coverage with a smaller extension
          // once all candidate orientations at the largest feasible gain
          // were tested; continue only if no feasible candidate yet.
          if(best?.recipient===d.date)break;
        }
      }
      if(!best)break;
      trial=best.trial;balance=best.balance;
      const recipient=days.find(d=>d.date===best!.recipient);if(recipient)recipient.shortage=true;
    }
    if(!trial.size)continue;
    // Use remaining slack on ordinary days without undoing coverage gains.
    for(const d of days.filter(d=>!trial.has(d.date))){
      outer:for(let gain=Math.min(balance,504-d.minutes);gain>0;gain--){
        for(const proposed of variants(d.original,gain,Math.max(60,c.rules.pause))){
          if(!allowed(d.date,proposed)||equivalentMinutes(c,makeAssignment(e.id,proposed,d.date,c.timezone))>504)continue;
          const next=new Map(trial).set(d.date,proposed);
          if(model.score(allChanges(next)).loss>0||!safe(next))continue;
          trial=next;balance=2520-equivalentTotal(next);break outer;
        }
      }
    }
    const finalChanges=allChanges(trial),score=model.score(finalChanges);
    for(const d of days){d.proposed=trial.get(d.date)??d.original;d.minutes=shiftMinutes(d.proposed.start,d.proposed.end,d.proposed.pause);d.equivalentMinutes=equivalentMinutes(c,makeAssignment(e.id,d.proposed,d.date,c.timezone));}
    if(days.some(d=>d.equivalentMinutes>504)&&score.gain>startingGain){
      result.push({week,employee:e.display_name,currentMinutes:current,proposedMinutes:days.reduce((n,d)=>n+d.minutes,0),currentEquivalentMinutes:currentEquivalent,proposedEquivalentMinutes:days.reduce((n,d)=>n+d.equivalentMinutes,0),estimatedCoverageGain:score.gain-startingGain,nightReview:days.some(d=>shiftDurationDetails(d.proposed.start,d.proposed.end,d.proposed.pause).isNight),days:days.sort((a,b)=>a.date.localeCompare(b.date))});
      accumulated.splice(0,accumulated.length,...finalChanges);
    }
  }
  return result;
}
