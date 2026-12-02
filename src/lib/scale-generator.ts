import { addDays, format, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import solver, { type Model } from 'javascript-lp-solver';
import { detectRuleConflicts, diagnoseScaleFeasibility } from './scale-feasibility';
import { fixedRestDays, restConfigurationIssues } from './scale-rest';
import { coverageForDate, specialDateIssues } from './scale-special-dates';
import { analyzePlan, assignmentAllowed, employeeEffectiveLimits, completeCoverage, makeAssignment, netMinutes, weekDates, type PlanAssignment, type PlanResult, type PlanningContext } from './scale-planning';
export function generatePlan(monday:string,c:PlanningContext,variation=0,weekIndex=0):PlanResult {
 const dates=weekDates(monday);const employees=c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id));
 if(!employees.length)throw new Error('Selecione colaboradores ativos na configuração.');
 if(employees.length>40||c.answers.shifts.length>8)throw new Error('Gere por unidade com até 40 colaboradores e oito turnos.');
 const restIssues=restConfigurationIssues(c.answers,employees.map(e=>e.id),new Map(employees.map(e=>[e.id,e.display_name])));
 if(restIssues.length)throw new Error(`Confirme as folgas fixas de cada colaborador (${restIssues[0]}).`);
 const model:Model={optimize:'score',opType:'max',constraints:{},variables:{},binaries:{},options:{timeout:1800,tolerance:0.01,presolve:true}};
 if(!completeCoverage(c.answers))throw new Error('Complete a cobertura de todos os dias e turnos.');
 if(specialDateIssues(c.answers).length)throw new Error('Confira a cobertura das datas especiais.');
 const sundayMaxWeeks=c.answers.union_cct?.sunday_rotation_max_weeks??3;
 const candidates=new Map<string,PlanAssignment>();
 for(const [day,date]of dates.entries())if(c.answers.operating_days.includes(day))for(const r of coverageForDate(c.answers,date)){const key=`c_${day}_${r.shift_id}`;model.constraints[key]={min:r.minimum};model.constraints[`ideal_${key}`]={max:r.ideal};model.variables[`bonus_${key}`]={[key]:0,[`ideal_${key}`]:1,score:100,[`linked_${key}`]:1};model.constraints[`linked_${key}`]={max:0};}
 for(const e of employees){
  const limits=employeeEffectiveLimits(e.id,dates,c,weekIndex);const targetWorkdays=limits.requiredWorkdays;const maxWeeklyMinutes=limits.maxWeeklyMinutes;
  model.constraints[`week_${e.id}`]={equal:targetWorkdays};model.constraints[`hours_${e.id}`]={max:maxWeeklyMinutes};
  for(const date of dates){model.constraints[`day_${e.id}_${date}`]={max:1};}
  const allowed=c.answers.employee_shifts[e.id];if(!allowed?.length)throw new Error(`Vincule ${e.display_name} a pelo menos um turno.`);
  // Histórico de domingos trabalhados nas semanas anteriores para aplicar rodízio justo (Lei 10.101/00 / CLT Art. 386).
  const workedPriorDates=new Set(c.existing.filter(s=>s.employee_id===e.id&&s.status!=='cancelled').map(s=>formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')));
  let consecutiveSundays=0;
  for(let w=1;w<=6;w++){const prevSun=format(addDays(parseISO(monday),-1-(w-1)*7),'yyyy-MM-dd');if(workedPriorDates.has(prevSun))consecutiveSundays++;else break;}
  let recentSundays=0;
  for(let w=1;w<=4;w++){const prevSun=format(addDays(parseISO(monday),-1-(w-1)*7),'yyyy-MM-dd');if(workedPriorDates.has(prevSun))recentSundays++;}
  const sundayPenalty=sundayMaxWeeks>0?((sundayMaxWeeks>=2&&consecutiveSundays>=sundayMaxWeeks-1?80:0)+recentSundays*25):0;
  for(let d=0;d<7;d++){const date=dates[d];if(!date)continue;if(!c.answers.operating_days.includes(d))continue;
   if(fixedRestDays(c.answers,e.id).includes(d))continue;
   if((c.rules.restDay==='sabado_domingo'&&(d===5||d===6))||(c.rules.restDay==='domingo'&&d===6)||(c.rules.restDay==='segunda'&&d===0))continue;
   for(const shift of c.answers.shifts.filter(s=>allowed.includes(s.id))){const a=makeAssignment(e.id,shift,date,c.timezone);if(!assignmentAllowed(a,c))continue;const key=`x_${e.id}_${d}_${shift.id}`;const cov=`c_${d}_${shift.id}`;const pref=c.answers.preferences[e.id];const rank=pref?.days.indexOf(d)??-1;const applicable=!pref?.start||(pref.start<=date&&(!pref.end||pref.end>=date));
    const shiftRank=allowed.indexOf(shift.id);
    const primaryShiftBonus=shiftRank===0?12:Math.max(0,4-shiftRank*2);
    const score=10+primaryShiftBonus+(coverageForDate(c.answers,date).find(r=>r.shift_id===shift.id)?.minimum||0)*20-(applicable&&rank>=0?20*(pref?.days.length||1)-rank*4:0)-(d===6?sundayPenalty:0)+((d+variation+employees.indexOf(e))%7)*0.01;
    model.variables[key]={score,[`week_${e.id}`]:1,[`hours_${e.id}`]:netMinutes(a),[`day_${e.id}_${date}`]:1};
    const variable=model.variables[key];if(variable&&model.constraints[cov]){variable[cov]=1;variable[`linked_${cov}`]=-1;}
    if(model.binaries)model.binaries[key]=1;candidates.set(key,a);
   }
  }
 }
 // Pairwise incompatibility for overlaps and minimum interjourney rest.
 const entries=[...candidates];let pair=0;const restBy=new Map(employees.map(e=>[e.id,employeeEffectiveLimits(e.id,dates,c,weekIndex).minRestMinutes]));
 for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){const first=entries[i],second=entries[j];if(!first||!second)continue;const [ki,a]=first;const [kj,b]=second;if(a.employee_id!==b.employee_id||a.date===b.date)continue;const gap=(Date.parse(b.starts_at)-Date.parse(a.ends_at))/60000;if(gap<(restBy.get(a.employee_id)??c.rules.rest)){const k=`rest_${pair++}`;model.constraints[k]={max:1};const vi=model.variables[ki],vj=model.variables[kj];if(vi)vi[k]=1;if(vj)vj[k]=1;}}
 // Rolling six-day windows (or seven-day for 6x1 alternating week), including known adjacent shifts.
 for(const e of employees){const maxStreak=employeeEffectiveLimits(e.id,dates,c,weekIndex).maxStreak;const win=maxStreak+1;for(let start=-maxStreak;start<=6;start++){const key=`rolling_${e.id}_${start}`;const left=format(addDays(parseISO(monday),start),'yyyy-MM-dd'),right=format(addDays(parseISO(monday),start+win),'yyyy-MM-dd');const known=new Set(c.existing.filter(s=>s.employee_id===e.id&&s.status!=='cancelled').map(s=>formatInTimeZone(s.starts_at,c.timezone,'yyyy-MM-dd')).filter(d=>d>=left&&d<right)).size;model.constraints[key]={max:maxStreak-known};for(const [k,a]of entries)if(a.employee_id===e.id&&a.date>=left&&a.date<right){const v=model.variables[k];if(v)v[key]=1;}}}
 const raw=solver.Solve(model);const solved=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
 if(!solved['feasible']){
  const ruleConflicts=detectRuleConflicts(c.answers,c.rules);
  const diagnosis=diagnoseScaleFeasibility(c.answers,employees,{dailyLimitMinutes:c.rules.daily,minBreakAbove6h:c.rules.pause,strictShiftLinks:true});
  const detail=[...ruleConflicts,...diagnosis.findings.filter(f=>f.severity==='error').map(f=>f.message)].slice(0,2).join(' ');
  throw new Error(detail?`Não há uma solução 5x2 com estas regras. ${detail} Nenhum turno foi criado.`:'Não há uma solução 5x2 com estas regras. Revise cobertura, equipe, turnos, folgas e indisponibilidades. Nenhum turno foi criado.');
 }
 const rows=entries.filter(([key])=>Number(solved[key])>0.5).map(([,a])=>a);const summary=analyzePlan(rows,monday,c,weekIndex);if(summary.issues.length)throw new Error(`Não foi possível gerar uma escala válida: ${summary.issues.join(' ')}`);return summary;
}
