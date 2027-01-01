import { addDays, format, parseISO } from 'date-fns';
import { isPlanningDate, assertPlanningWeek } from './scale-planning-period';
import { formatInTimeZone } from 'date-fns-tz';
import solver, { type Model } from 'javascript-lp-solver';
import { detectRuleConflicts, diagnoseScaleFeasibility } from './scale-feasibility';
import { buildPeriodDemandSlicesForDay, isShiftOpenOnDay, intervalCoversDatedSlice } from './scale-operating-engine';
import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import { detectUnitRuleConflicts, assignmentCovers } from './scale-unit-rules';
import { closedDate, coverageForDate, specialDateIssues, specialWorkShiftIds } from './scale-special-dates';
import { analyzePlan, assignmentAllowed, employeeEffectiveLimits, offDayRestMinutes, publicationPauseInsufficient, completeCoverage, makeAssignment, netMinutes, weekDates, type PlanAssignment, type PlanResult, type PlanningContext } from './scale-planning';
// Only coverage demand can be relaxed for an unpublishable draft; all staffing and
// scheduling constraints are identical in both modes.
class InfeasiblePlanError extends Error {}

export function generatePlan(monday:string,c:PlanningContext,variation=0,weekIndex=0):PlanResult {
 return solvePlan(monday,c,variation,weekIndex,false);
}

// Strategic and monthly previews use the same hard scheduling constraints as the server.
export function generatePlanAllowingCoverageShortfall(monday:string,c:PlanningContext,variation=0,weekIndex=0):PlanResult {
 return solvePlan(monday,c,variation,weekIndex,true);
}

export function generatePlanWithCoverageFallback(monday:string,c:PlanningContext,variation=0,weekIndex=0):PlanResult {
 try {return solvePlan(monday,c,variation,weekIndex,false);}
 catch(error){
  if(!(error instanceof InfeasiblePlanError))throw error;
  return generatePlanAllowingCoverageShortfall(monday,c,variation,weekIndex);
 }
}

/** Reoptimize all weekly deficits together, without lowering already-covered minima
 * or touching dates outside the selected planning period. */
export function optimizeExistingWeek(monday:string,c:PlanningContext,baseline:PlanResult,editableDates:string[],weekIndex=0):PlanResult {
 return solvePlan(monday,c,0,weekIndex,true,{baseline,editableDates:new Set(editableDates)});
}

function solvePlan(monday:string,c:PlanningContext,variation:number,weekIndex:number,allowCoverageShortfall:boolean,repair?:{baseline:PlanResult;editableDates:Set<string>}):PlanResult {
 if(c.planningStart)assertPlanningWeek(monday,c.planningStart);
 const dates=weekDates(monday);const employees=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
 if(!employees.length)throw new Error('Selecione colaboradores ativos na configuração.');
 if(employees.length>40||c.answers.shifts.length>16)throw new Error('Gere por unidade com até 40 colaboradores e 16 turnos.');
 const restIssues=restConfigurationIssues(c.answers,employees.map(e=>e.id),new Map(employees.map(e=>[e.id,e.display_name])));
 if(restIssues.length)throw new Error(`Confirme as folgas fixas de cada colaborador (${restIssues[0]}).`);
 const model:Model={optimize:'score',opType:'max',constraints:{},variables:{},binaries:{},options:{timeout:allowCoverageShortfall?3000:1800,tolerance:allowCoverageShortfall?0.001:0.01,presolve:true}};
 // Missing minimum seats take priority over convenience and smoothing; the
 // bounded smoothing term then spreads shortages instead of concentrating days.
 const shortagePenalty=2_000_000;
 const baselineByCell=new Map(repair?.baseline.coverage.map(r=>[`${r.date}:${r.shift_id}`,Math.min(r.actual,r.minimum)]));
 const baselineAssignments=new Set(repair?.baseline.assignments.map(a=>`${a.employee_id}:${a.date}:${a.shift_id}`));
 const frozenAssignments=repair?.baseline.assignments.filter(a=>!repair.editableDates.has(a.date))??[];
 const dailyShortfalls=new Map<number,{minimum:number;keys:string[]}>();
 if(!completeCoverage(c.answers))throw new Error('Complete a cobertura de todos os dias e turnos.');
 const specialIssues=specialDateIssues(c.answers,dates);if(specialIssues.length)throw new Error(specialIssues.join(' '));
 const sundayMaxWeeks=c.answers.union_cct?.sunday_rotation_max_weeks??3;
 const candidates=new Map<string,PlanAssignment>();
 const shiftById=new Map(c.answers.shifts.map(s=>[s.id,s]));
 // Convert historical timestamps to the unit's local date once per solve. Reuse
 // those dates for Sunday rotation, week-boundary rest, and rolling windows.
 const existingByEmp=new Map<string,typeof c.existing>();
 const historicalDatesByEmp=new Map<string,Set<string>>();
 const existingByEmpDate=new Map<string,typeof c.existing>();
 for(const shift of c.existing){
  if(shift.status==='cancelled')continue;
  const date=formatInTimeZone(shift.starts_at,c.timezone,'yyyy-MM-dd');
  const shifts=existingByEmp.get(shift.employee_id)||[];
  shifts.push(shift);existingByEmp.set(shift.employee_id,shifts);
  const worked=historicalDatesByEmp.get(shift.employee_id)||new Set<string>();
  worked.add(date);historicalDatesByEmp.set(shift.employee_id,worked);
  const key=`${shift.employee_id}_${date}`;
  const dayShifts=existingByEmpDate.get(key)||[];
  dayShifts.push(shift);existingByEmpDate.set(key,dayShifts);
 }
 const prevSatDate=format(addDays(parseISO(monday),-2),'yyyy-MM-dd');
 const prevSunDate=format(addDays(parseISO(monday),-1),'yyyy-MM-dd');
 const priorSundays=Array.from({length:6},(_,i)=>format(addDays(parseISO(monday),-1-i*7),'yyyy-MM-dd'));
 const limitsByEmp=new Map(employees.map(e=>[e.id,employeeEffectiveLimits(e.id,dates,c,weekIndex)]));
 for(const [day,date]of dates.entries())if(isPlanningDate(date,c.planningStart)&&c.answers.operating_days.includes(day))for(const r of coverageForDate(c.answers,date)){const sh=shiftById.get(r.shift_id);if(!sh||!isShiftOpenOnDay(c.answers,sh,day))continue;const key=`c_${day}_${r.shift_id}`;model.constraints[key]={min:r.minimum};if(repair){model.constraints[`floor_${key}`]={min:baselineByCell.get(`${date}:${r.shift_id}`)??0};}if(allowCoverageShortfall&&r.minimum>0){const shortKey=`short_${key}`;model.variables[shortKey]={[key]:1,score:-shortagePenalty};const daily=dailyShortfalls.get(day)||{minimum:0,keys:[]};daily.minimum+=r.minimum;daily.keys.push(shortKey);dailyShortfalls.set(day,daily);}model.constraints[`ideal_${key}`]={max:r.ideal};model.variables[`bonus_${key}`]={[key]:0,[`ideal_${key}`]:1,score:100,[`linked_${key}`]:1};model.constraints[`linked_${key}`]={max:0};}
 // Convex incremental cost for avoidable daily shortage. A fixed baseline
 // (demand above all active staff) needs no slack variables. This changes
 // only the objective of an unpublishable best-effort draft, never the rules.
 if(allowCoverageShortfall)for(const [day,daily] of dailyShortfalls){
  const baseline=Math.max(0,daily.minimum-employees.length);
  const balance=`daily_short_balance_${day}`;
  model.constraints[balance]={max:baseline};
  for(const key of daily.keys)model.variables[key]![balance]=1;
  for(let index=0;index<Math.min(daily.minimum,employees.length);index++){
   const cap=`daily_short_cap_${day}_${index}`;
   model.constraints[cap]={max:1};
   model.variables[`daily_short_level_${day}_${index}`]={[balance]:-1,[cap]:1,score:-(index+1)*100};
  }
 }
 for(const e of employees){
  const limits=limitsByEmp.get(e.id)!;const targetWorkdays=limits.requiredWorkdays;const maxWeeklyMinutes=Math.max(0,limits.maxWeeklyMinutes-(limits.historicalWeeklyMinutes??0));
  model.constraints[`week_${e.id}`]=limits.flexibleWorkdays?{max:targetWorkdays}:{equal:targetWorkdays};model.constraints[`hours_${e.id}`]={max:maxWeeklyMinutes};
  for(const date of dates){model.constraints[`day_${e.id}_${date}`]=isPlanningDate(date,c.planningStart)&&specialWorkShiftIds(c.answers,date,e.id)?{equal:1}:{max:1};}
  const allowed=c.answers.employee_shifts[e.id];if(!allowed?.length)throw new Error(`Vincule ${e.display_name} a pelo menos um turno.`);
  // Histórico de domingos trabalhados nas semanas anteriores para aplicar rodízio justo (Lei 10.101/00 / CLT Art. 386).
  const workedPriorDates=historicalDatesByEmp.get(e.id)||new Set<string>();
  let consecutiveSundays=0;
  for(const prevSun of priorSundays){if(workedPriorDates.has(prevSun))consecutiveSundays++;else break;}
  const recentSundays=priorSundays.slice(0,4).filter(date=>workedPriorDates.has(date)).length;
  const isArt386=c.answers.employees_config?.[e.id]?.sunday_rotation_1x1===true||c.answers.unit_rules?.sex?.[e.id]==='F';
  const womenEveryDays=c.answers.unit_rules?.sunday_off?.women_every_days??15;
  const maxConsecutiveWomenSundays=Math.max(0,Math.floor(womenEveryDays/7)-1);
  const empSundayMaxWeeks=isArt386?Math.max(2,maxConsecutiveWomenSundays+1):sundayMaxWeeks;
  const sundayPenalty=empSundayMaxWeeks>0?((empSundayMaxWeeks>=2&&consecutiveSundays>=empSundayMaxWeeks-1?220:0)+recentSundays*30):0;
  const priorNonCancelled=existingByEmp.get(e.id)||[];
  const employeeContext={...c,existing:priorNonCancelled};
  const prevSatShifts=existingByEmpDate.get(`${e.id}_${prevSatDate}`)||[];
  const prevSunShifts=existingByEmpDate.get(`${e.id}_${prevSunDate}`)||[];
  for(let d=0;d<7;d++){const date=dates[d];if(!date||!isPlanningDate(date,c.planningStart))continue;if(!c.answers.operating_days.includes(d))continue;
   // The shared assignment validator below handles mandatory Sunday rotation.
   if(fixedRestDays(c.answers,e.id).includes(d))continue;
   if((c.rules.restDay==='sabado_domingo'&&(d===5||d===6))||(c.rules.restDay==='domingo'&&d===6)||(c.rules.restDay==='segunda'&&d===0))continue;
   for(const shift of c.answers.shifts.filter(s=>allowed.includes(s.id))){if(!isShiftOpenOnDay(c.answers,shift,d))continue;const a=makeAssignment(e.id,shift,date,c.timezone);if(!assignmentAllowed(a,employeeContext,limits))continue;
    const sameAssignment=baselineAssignments.has(`${e.id}:${date}:${shift.id}`);
    if(repair&&(!repair.editableDates.has(date)&&!sameAssignment||publicationPauseInsufficient(a,c.rules)))continue;
    // Virada de semana (Súmula 110 TST): se trabalhou sábado e folgou domingo, segunda precisa respeitar >= 35h de descanso.
    if(d===0&&prevSatShifts.length>0&&prevSunShifts.length===0&&prevSatShifts.some(prev=>(Date.parse(a.starts_at)-Date.parse(prev.ends_at))/60000<offDayRestMinutes(c,e.id,limits)))continue;
    const key=`x_${e.id}_${d}_${shift.id}`;const cov=`c_${d}_${shift.id}`;const pref=c.answers.preferences[e.id];const rank=pref?.days.indexOf(d)??-1;const applicable=!pref?.start||(pref.start<=date&&(!pref.end||pref.end>=date));
    const shiftRank=allowed.indexOf(shift.id);
    const primaryShiftBonus=shiftRank===0?12:Math.max(0,4-shiftRank*2);
    const score=(repair&&sameAssignment?1000:0)+10-(publicationPauseInsufficient(a,c.rules)?100000:0)+primaryShiftBonus+(limits.flexibleWorkdays?40:0)+(coverageForDate(c.answers,date).find(r=>r.shift_id===shift.id)?.minimum||0)*20-(applicable&&rank>=0?20*(pref?.days.length||1)-rank*4:0)-(d===6?sundayPenalty:0)-(c.answers.unit_rules?.preferred_off_days?.[e.id]?.includes(d)?15:0)+((d+variation+employees.indexOf(e))%7)*0.01;
    model.variables[key]={score,[`week_${e.id}`]:1,[`hours_${e.id}`]:netMinutes(a),[`day_${e.id}_${date}`]:1};
    const variable=model.variables[key];if(variable&&model.constraints[cov]){variable[cov]=1;variable[`linked_${cov}`]=-1;if(repair)variable[`floor_${cov}`]=1;}
    if(model.binaries)model.binaries[key]=1;candidates.set(key,a);
   }
  }
 }
 if(repair)for(const a of frozenAssignments){
  const key=[...candidates].find(([,r])=>r.employee_id===a.employee_id&&r.date===a.date&&r.shift_id===a.shift_id&&r.starts_at===a.starts_at&&r.ends_at===a.ends_at&&r.break_minutes===a.break_minutes)?.[0];
  if(!key)throw new Error('Um turno fora do período selecionado não pode ser preservado.');
  const fixed=`frozen_${key}`;model.constraints[fixed]={equal:1};model.variables[key]![fixed]=1;
 }
 // Restrições de cobertura por faixa horária (period_demands via sweep-line)
 const entries=[...candidates];
 if((c.answers.period_demands?.length??0)>0){
  const shiftMap=new Map(c.answers.shifts.map(s=>[s.id,s]));
  for(let day=0;day<7;day++){
   const date=dates[day];if(!date||!isPlanningDate(date,c.planningStart)||!c.answers.operating_days.includes(day)||closedDate(c.answers,date))continue;
   const slices=buildPeriodDemandSlicesForDay(c.answers,day);
   for(const [idx,slice]of slices.entries()){
    if(slice.minimum<=0&&slice.ideal<=0)continue;
    const pKey=`pslot_${day}_${idx}`;
    const historicalCount=new Set(c.existing.filter(a=>a.status!=='cancelled'&&employees.some(e=>e.id===a.employee_id)&&formatInTimeZone(a.starts_at,c.timezone,'yyyy-MM-dd')<monday&&(!slice.sector||a.sector_name?.toLocaleLowerCase('pt-BR')===slice.sector.toLocaleLowerCase('pt-BR'))&&intervalCoversDatedSlice(a,date,slice.startMin,slice.endMin,c.timezone)).map(a=>a.employee_id)).size;
    if(slice.minimum>0){model.constraints[pKey]={min:Math.max(0,slice.minimum-historicalCount)};if(allowCoverageShortfall)model.variables[`short_${pKey}`]={[pKey]:1,score:-shortagePenalty};}
    if(slice.ideal>slice.minimum){
     model.constraints[`ideal_${pKey}`]={max:Math.max(0,slice.ideal-historicalCount)};
     model.constraints[`linked_${pKey}`]={max:0};
     model.variables[`bonus_${pKey}`]={[`ideal_${pKey}`]:1,score:60,[`linked_${pKey}`]:1};
    }
    for(const [candKey,a]of entries){
     const shiftDay=dates.indexOf(a.date);if(shiftDay<0)continue;
     const sh=shiftMap.get(a.shift_id);if(!sh)continue;
     if(slice.sector){
      const empSector=c.answers.employees_config?.[a.employee_id]?.sector;
      const shiftSector=sh.sector||empSector||'';
      if(shiftSector.toLocaleLowerCase('pt-BR')!==slice.sector.toLocaleLowerCase('pt-BR'))continue;
     }
     if(!intervalCoversDatedSlice(a,date,slice.startMin,slice.endMin,c.timezone))continue;
     const v=model.variables[candKey];
     if(v){if(slice.minimum>0)v[pKey]=1;if(slice.ideal>slice.minimum)v[`linked_${pKey}`]=-1;}
    }
   }
  }
 }
 // Pairwise incompatibility for overlaps, minimum 11h interjourney rest, and 35h DSR+interjourney rest (Súmula 110 TST).
 let pair=0;let dsrPair=0;const unitRules=c.answers.unit_rules;const unitInterjourneyHours=unitRules?.min_interjourney_hours??unitRules?.scale_5x2?.interjourney.min_hours??0;const restBy=new Map(employees.map(e=>[e.id,Math.max(limitsByEmp.get(e.id)!.minRestMinutes,unitInterjourneyHours*60)]));
 const candidatesByEmpDate=new Map<string,string[]>();
 const entriesByEmp=new Map<string,typeof entries>();
 for(const entry of entries){const [k,a]=entry;const mapKey=`${a.employee_id}_${a.date}`;const list=candidatesByEmpDate.get(mapKey)||[];list.push(k);candidatesByEmpDate.set(mapKey,list);const empEntries=entriesByEmp.get(a.employee_id)||[];empEntries.push(entry);entriesByEmp.set(a.employee_id,empEntries);}
 for(const empEntries of entriesByEmp.values())for(let i=0;i<empEntries.length;i++)for(let j=i+1;j<empEntries.length;j++){const first=empEntries[i],second=empEntries[j];if(!first||!second)continue;const [ki,a]=first;const [kj,b]=second;if(a.employee_id!==b.employee_id||a.date===b.date)continue;
  const [earlierKey,earlier,laterKey,later]=Date.parse(a.starts_at)<=Date.parse(b.starts_at)?[ki,a,kj,b]:[kj,b,ki,a];
  const gap=(Date.parse(later.starts_at)-Date.parse(earlier.ends_at))/60000;
  if(gap<(restBy.get(earlier.employee_id)??c.rules.rest)){const k=`rest_${pair++}`;model.constraints[k]={max:1};const vi=model.variables[earlierKey],vj=model.variables[laterKey];if(vi)vi[k]=1;if(vj)vj[k]=1;}
  const dayDiff=Math.round((Date.parse(`${later.date}T12:00:00Z`)-Date.parse(`${earlier.date}T12:00:00Z`))/86_400_000);
  if(dayDiff===2&&gap<offDayRestMinutes(c,earlier.employee_id,limitsByEmp.get(earlier.employee_id)!)){
   // x_{d,s1} + x_{d+2,s2} - sum_s x_{d+1,s} <= 1: se folgar no dia intermediário, exige >= 35h (24h DSR + 11h interjornada).
   const midDate=format(addDays(parseISO(earlier.date),1),'yyyy-MM-dd');
   const midKeys=candidatesByEmpDate.get(`${earlier.employee_id}_${midDate}`)||[];
   const k=`dsr35_${dsrPair++}`;model.constraints[k]={max:1};
   const vi=model.variables[earlierKey],vj=model.variables[laterKey];
   if(vi)vi[k]=1;if(vj)vj[k]=1;
   for(const mk of midKeys){const vm=model.variables[mk];if(vm)vm[k]=-1;}
  }
 }
 // Regras da unidade (bloqueios): presença mínima, folgas que não coincidem e cobertura de revezamento.
 {const ruleKeys=(id:string,date:string,only?:(a:PlanAssignment)=>boolean)=>(candidatesByEmpDate.get(`${id}_${date}`)||[]).filter(k=>{const a=candidates.get(k);return !!a&&(!only||only(a));});
  const inForce=(m:{valid_from?:string|undefined;valid_until?:string|undefined},d:string)=>(!m.valid_from||m.valid_from<=d)&&(!m.valid_until||m.valid_until>=d);
  let ur=0;const link=(keys:string[],coef:number,k:string)=>{for(const key of keys){const v=model.variables[key];if(v)v[k]=(v[k]||0)+coef;}};
  dates.forEach((date,d)=>{if(!isPlanningDate(date,c.planningStart)||!c.answers.operating_days.includes(d)||!unitRules)return;
   for(const g of unitRules.never_off_together.filter(x=>x.severity==='block'&&inForce(x,date))){const k=`ur_${ur++}`;model.constraints[k]={min:1};for(const id of g.employee_ids)link(ruleKeys(id,date),1,k);}
   for(const g of unitRules.min_present.filter(x=>x.severity==='block'&&inForce(x,date))){const k=`ur_${ur++}`;model.constraints[k]={min:g.minimum};for(const id of g.employee_ids)link(ruleKeys(id,date),1,k);}
   for(const g of unitRules.cover_for.filter(x=>x.severity==='block'&&inForce(x,date))){const [a,b]=g.employee_ids;const covers=(x:PlanAssignment)=>assignmentCovers(x,g.cover_start,g.cover_end,c.timezone);
    const k0=`ur_${ur++}`;model.constraints[k0]={min:1};link(ruleKeys(a,date),1,k0);link(ruleKeys(b,date),1,k0);
    for(const [who,other] of [[a,b],[b,a]] as const){const k=`ur_${ur++}`;model.constraints[k]={max:0};link(ruleKeys(who,date,x=>!covers(x)),1,k);link(ruleKeys(other,date),-1,k);}}
  });}
 // Virada de semana para terça-feira (d=1): se trabalhou domingo e folgar segunda, terça precisa respeitar >= 35h.
 const monDate=dates[0],tueDate=dates[1];
 if(monDate&&tueDate){
  for(const e of employees){
   const prevSun=existingByEmpDate.get(`${e.id}_${prevSunDate}`)||[];
   if(!prevSun.length)continue;
   const monKeys=candidatesByEmpDate.get(`${e.id}_${monDate}`)||[];
   const tueKeys=candidatesByEmpDate.get(`${e.id}_${tueDate}`)||[];
   for(const tk of tueKeys){
    const ta=candidates.get(tk);if(!ta)continue;
    if(prevSun.some(ps=>(Date.parse(ta.starts_at)-Date.parse(ps.ends_at))/60000<offDayRestMinutes(c,e.id,limitsByEmp.get(e.id)!))){
     const k=`dsr35_cross_${dsrPair++}`;model.constraints[k]={max:0};
     const vt=model.variables[tk];if(vt)vt[k]=1;
     for(const mk of monKeys){const vm=model.variables[mk];if(vm)vm[k]=-1;}
    }
   }
  }
 }
 // Future published shifts also constrain the last proposed days, so the solver
 // can choose another valid shift instead of returning a proposal rejected by review.
 for(const e of employees){
  const requiredRest=offDayRestMinutes(c,e.id,limitsByEmp.get(e.id)!);
  const future=(existingByEmp.get(e.id)||[]).filter(s=>formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')>dates[6]!);
  for(const [key,a] of entriesByEmp.get(e.id)||[])for(const next of future){
   const nextDate=formatInTimeZone(next.starts_at,c.timezone,'yyyy-MM-dd');
   const dayDiff=Math.round((Date.parse(nextDate+'T12:00:00Z')-Date.parse(a.date+'T12:00:00Z'))/86400000);
   if(dayDiff!==2||(Date.parse(next.starts_at)-Date.parse(a.ends_at))/60000>=requiredRest)continue;
   const middle=format(addDays(parseISO(a.date),1),'yyyy-MM-dd');
   if(historicalDatesByEmp.get(e.id)?.has(middle))continue;
   const k=`dsr_future_${dsrPair++}`;model.constraints[k]={max:0};
   model.variables[key]![k]=1;
   for(const mid of candidatesByEmpDate.get(`${e.id}_${middle}`)||[])model.variables[mid]![k]=-1;
  }
 }
 // Rolling six-day windows (or seven-day for 6x1 alternating week), including known adjacent shifts.
 for(const e of employees){const maxStreak=limitsByEmp.get(e.id)!.maxStreak;const win=maxStreak+1;for(let start=-maxStreak;start<=6;start++){const key=`rolling_${e.id}_${start}`;const left=format(addDays(parseISO(monday),start),'yyyy-MM-dd'),right=format(addDays(parseISO(monday),start+win),'yyyy-MM-dd');const known=[...(historicalDatesByEmp.get(e.id)||[])].filter(d=>d>=left&&d<right).length;model.constraints[key]={max:maxStreak-known};for(const [k,a]of entriesByEmp.get(e.id)||[])if(a.date>=left&&a.date<right){const v=model.variables[k];if(v)v[key]=1;}}}
 const raw=solver.Solve(model);const solved=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
 if(!solved['feasible']){
  const ruleConflicts=[...detectRuleConflicts(c.answers,c.rules),...detectUnitRuleConflicts(c.answers.unit_rules,c.answers.shifts,c.answers.employee_shifts,new Map(employees.map(e=>[e.id,e.display_name])))];
  const diagnosis=diagnoseScaleFeasibility(c.answers,employees,{dailyLimitMinutes:c.rules.daily,weeklyLimitMinutes:c.rules.weekly,minBreakAbove6h:c.rules.pause,strictShiftLinks:true});
  const detail=[...ruleConflicts,...diagnosis.findings.filter(f=>f.severity==='error').map(f=>f.message)].slice(0,2).join(' ');
  throw new InfeasiblePlanError(detail?`Não há uma solução 5x2 com estas regras. ${detail} Nenhum turno foi criado.`:'Não há uma solução 5x2 com estas regras. Revise cobertura, equipe, turnos, folgas e indisponibilidades. Nenhum turno foi criado.');
 }
 const rows=entries.filter(([key])=>Number(solved[key])>0.5).map(([,a])=>a);const summary=analyzePlan(rows,monday,c,weekIndex);
 const coverageIssues=new Set(summary.coverage_issues??[]);
 const nonCoverageIssues=summary.issues.filter(issue=>!coverageIssues.has(issue));
 if(nonCoverageIssues.length)throw new Error(`Não foi possível gerar uma escala válida: ${summary.issues.join(' ')}`);
 if(!allowCoverageShortfall&&summary.issues.length)throw new InfeasiblePlanError(`Não foi possível gerar uma escala válida: ${summary.issues.join(' ')}`);
 return summary;
}

