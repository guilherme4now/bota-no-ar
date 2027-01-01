import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { analyzePlan, assignmentAllowed, assignmentBlockReason, employeeEffectiveLimits, makeAssignment, netMinutes, sundayRotationBlocked, weekDates, type PlanAssignment, type PlanningContext, type PlanResult } from './scale-planning';

export type Cell = { date: string; shiftId: string };
export type CoverageMove = { from: PlanAssignment; to: PlanAssignment };
export type CoverageRepair = { moves: CoverageMove[]; rows: PlanAssignment[]; payrollNotices: string[] };
const weekOf = (date: string) => format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
const key = (cell: Cell) => cell.date + ':' + cell.shiftId;
const cellOf = (a: PlanAssignment): Cell => ({ date: a.date, shiftId: a.shift_id });
const count = (rows: PlanAssignment[], cell: Cell) => rows.filter(a => a.date === cell.date && a.shift_id === cell.shiftId).length;
const gap = (r: PlanResult['coverage'][number]) => Math.max(0, r.minimum - r.actual);

export function contextWithAdjacent(rows:PlanAssignment[], week:string, c:PlanningContext):PlanningContext {
  const dates=new Set(weekDates(week));
  const existing=[...c.existing];
  const keyOf=(a: {employee_id:string;starts_at:string;ends_at:string;break_minutes:number})=>JSON.stringify([a.employee_id,Date.parse(a.starts_at),Date.parse(a.ends_at),a.break_minutes]);
  const seen=new Set(existing.filter(a=>a.status!=='cancelled').map(keyOf));
  for(const a of rows)if(!dates.has(a.date)&&!seen.has(keyOf(a))){
    seen.add(keyOf(a));
    existing.push({...a,status:'published',sector_name:c.answers.shifts.find(s=>s.id===a.shift_id)?.sector??null});
  }
  return {...c,existing};
}
export function reviewCoverageWeek(rows: PlanAssignment[], week: string, c: PlanningContext, weekIndex=0) {
  const dates = new Set(weekDates(week));
  return analyzePlan(rows.filter(a => dates.has(a.date)), week, contextWithAdjacent(rows,week,c),weekIndex);
}
export function preservesExistingSundayRotation(before:PlanAssignment[],after:PlanAssignment[],c:PlanningContext){
  // A changed earlier Sunday must not invalidate an already planned/published later Sunday.
  const changedDates=new Set([...before,...after].filter(a=>parseISO(a.date).getDay()===0).map(a=>a.date));
  if(!changedDates.size)return true;
  const historicalSundays=c.existing.filter(a=>a.status!=='cancelled').map(a=>({employee_id:a.employee_id,date:formatInTimeZone(a.starts_at,c.timezone,'yyyy-MM-dd')})).filter(a=>parseISO(a.date).getDay()===0);
  const candidates=[...historicalSundays,...after.filter(a=>parseISO(a.date).getDay()===0)];
  const oldContext={...c,existing:[...c.existing,...before.map(a=>({...a,status:'published'}))]};
  const newContext={...c,existing:[...c.existing,...after.map(a=>({...a,status:'published'}))]};
  return candidates.every(a=>!sundayRotationBlocked(a.employee_id,a.date,newContext)||sundayRotationBlocked(a.employee_id,a.date,oldContext));
}
export function safeCoverageChange(before: PlanResult, after: PlanResult, c: PlanningContext) {
  const coverageMessages = (p: PlanResult) => new Set(p.coverage.filter(r=>gap(r)>0).map(r =>
    `${r.date} · ${c.answers.shifts.find(s=>s.id===r.shift_id)?.name}: faltam ${gap(r)} pessoa(s) para a cobertura mínima.`));
  const oldCoverage = coverageMessages(before), newCoverage = coverageMessages(after);
  const oldIssues = new Set(before.issues.filter(i=>!oldCoverage.has(i)));
  return !after.issues.some(i=>!newCoverage.has(i)&&!oldIssues.has(i))
    && !(after.warnings??[]).some(w=>!(w.severity==="legal"&&w.category==="adicional_noturno")&&!(before.warnings??[]).some(o=>o.message===w.message&&o.severity===w.severity))
    && after.coverage.every(r=>gap(r)<=Math.max(0, r.minimum-(before.coverage.find(o=>o.date===r.date&&o.shift_id===r.shift_id)?.actual??0)));
}

/** Search bounded, atomic reassignments. Never trade one uncovered minimum for another. */
export function findCoverageRepairs(all: PlanAssignment[], target: Cell, c: PlanningContext, editableDates?:string[]): CoverageRepair[] {
  const week = weekOf(target.date), dates = new Set(weekDates(week));
  const allowedDates=editableDates?new Set(editableDates):dates;
  if(!allowedDates.has(target.date))return [];
  const periodWeeks=editableDates?[...new Set(editableDates.map(weekOf))].sort():[week];
  const index=(w:string)=>Math.max(0,periodWeeks.indexOf(w));
  const baseline = reviewCoverageWeek(all,week,c,index(week));
  const minimum = new Map(baseline.coverage.map(r=>[key({date:r.date,shiftId:r.shift_id}),r.minimum]));
  const floor = (cell: Cell) => Math.min(minimum.get(key(cell))??0,count(all,cell));
  if (count(all,target)>=(minimum.get(key(target))??0)) return [];
  const adjacent = all.filter(a=>!dates.has(a.date));
  const ctx = contextWithAdjacent(all,week,c);
  const neighbors = [-7,7].map(n=>format(addDays(parseISO(week),n),'yyyy-MM-dd')).filter(w=>adjacent.some(a=>weekOf(a.date)===w));
  const neighborBaseline = neighbors.map(w=>reviewCoverageWeek(all,w,c,index(w)));
  const results: CoverageRepair[] = [];
  const signatures = new Set<string>();
  let budget = 400;
  function search(rows: PlanAssignment[], cell: Cell, moves: CoverageMove[], used: Set<string>, visited: Set<string>) {
    if (--budget<0 || results.length>=5 || moves.length>=4 || visited.has(key(cell))) return;
    const shift = c.answers.shifts.find(s=>s.id===cell.shiftId);
    if (!shift || !minimum.has(key(cell))) return;
    const candidates = rows.filter(a=>dates.has(a.date)&&allowedDates.has(a.date)&&!used.has(a.employee_id)
      && c.answers.employee_ids.includes(a.employee_id)
      && c.employees.some(e=>e.id===a.employee_id&&e.active)
      && c.answers.employee_shifts[a.employee_id]?.includes(cell.shiftId)
      && key(cellOf(a))!==key(cell)
      && (a.date===cell.date || (!rows.some(r=>r.employee_id===a.employee_id&&r.date===cell.date)
        && count(rows,cellOf(a))>floor(cellOf(a)))))
      .sort((a,b)=>Number(b.date===cell.date)-Number(a.date===cell.date));
    for (const from of candidates) {
      if (--budget<0 || results.length>=5) return;
      const to = makeAssignment(from.employee_id,shift,cell.date,c.timezone);
      if (!assignmentAllowed(to,ctx)) continue;
      const next = [...rows.filter(a=>a!==from),to];
      const nextMoves = [...moves,{from,to}], origin = cellOf(from);
      if (count(next,origin)<floor(origin)) {
        search(next,origin,nextMoves,new Set([...used,from.employee_id]), new Set([...visited,key(cell)]));
        continue;
      }
      if (count(next,target)<=count(all,target)) continue;
      const after=reviewCoverageWeek(next,week,c,index(week));
      if (!safeCoverageChange(baseline,after,c)) continue;
      if (neighbors.some((w,i)=>!safeCoverageChange(neighborBaseline[i]!,reviewCoverageWeek(next,w,c,index(w)),c))) continue;
      if (!preservesExistingSundayRotation(all,next,c)) continue;
      const signature = nextMoves.map(m=>m.to.employee_id+':'+key(cellOf(m.to))).sort().join('|');
      if (!signatures.has(signature)) { signatures.add(signature); results.push({moves:nextMoves,rows:next,payrollNotices:(after.warnings??[]).filter(w=>w.category==="adicional_noturno"&&!(baseline.warnings??[]).some(o=>o.message===w.message)).map(w=>w.message)}); }
    }
  }
  search(all,target,[],new Set(),new Set());
  return results.sort((a,b)=>a.moves.length-b.moves.length);
}

export function explainCoverageCandidates(rows:PlanAssignment[],target:Cell,c:PlanningContext,repairs:CoverageRepair[]) {
  const shift=c.answers.shifts.find(s=>s.id===target.shiftId);
  if(!shift)return [];
  const week=weekOf(target.date), dates=weekDates(week), base=contextWithAdjacent(rows,week,c);
  return c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id)).map(e=>{
    const linked=c.answers.employee_shifts[e.id]?.includes(target.shiftId);
    if(!linked)return {id:e.id,name:e.display_name,eligible:false,reason:'Sem vínculo autorizado com este turno.'};
    if(rows.some(a=>a.employee_id===e.id&&a.date===target.date&&a.shift_id===target.shiftId))
      return {id:e.id,name:e.display_name,eligible:false,reason:'Já está escalado neste posto.'};
    if(repairs.some(p=>p.moves.some(m=>m.to.employee_id===e.id&&key(cellOf(m.to))===key(target))))
      return {id:e.id,name:e.display_name,eligible:true,reason:'Vínculo autorizado e troca validada sem abrir outra falta.'};
    const assignment=makeAssignment(e.id,shift,target.date,c.timezone);
    const limits=employeeEffectiveLimits(e.id,dates,c);
    const blocked=assignmentBlockReason(assignment,base,limits);
    if(blocked)return {id:e.id,name:e.display_name,eligible:false,reason:blocked};
    const ownRows=rows.filter(a=>a.employee_id===e.id&&dates.includes(a.date));
    const sources=ownRows.filter(a=>a.date===target.date||!ownRows.some(r=>r.date===target.date));
    const reasons=sources.map(from=>{
      const others=ownRows.filter(a=>a!==from);
      return assignmentBlockReason(assignment,{...base,existing:[...base.existing,...others.map(a=>({...a,status:'published'}))]},limits)
        ||(others.reduce((n,a)=>n+netMinutes(a),0)+netMinutes(assignment)>limits.maxWeeklyMinutes?'Limite de jornada semanal excedido.':null);
    });
    const reason=reasons.length&&reasons.every(r=>r!==null)?reasons[0]:'Vínculo autorizado, mas nenhuma troca completa e segura foi encontrada na busca.';
    return {id:e.id,name:e.display_name,eligible:false,reason:reason??'Nenhuma troca segura encontrada.'};
  }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||a.name.localeCompare(b.name,'pt-BR'));
}
