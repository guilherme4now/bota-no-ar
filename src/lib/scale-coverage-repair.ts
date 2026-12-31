import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { analyzePlan, assignmentAllowed, makeAssignment, weekDates, type PlanAssignment, type PlanningContext, type PlanResult } from './scale-planning';

type Cell = { date: string; shiftId: string };
export type CoverageMove = { from: PlanAssignment; to: PlanAssignment };
export type CoverageRepair = { moves: CoverageMove[]; rows: PlanAssignment[]; payrollNotices: string[] };
const weekOf = (date: string) => format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), 'yyyy-MM-dd');
const key = (cell: Cell) => cell.date + ':' + cell.shiftId;
const cellOf = (a: PlanAssignment): Cell => ({ date: a.date, shiftId: a.shift_id });
const count = (rows: PlanAssignment[], cell: Cell) => rows.filter(a => a.date === cell.date && a.shift_id === cell.shiftId).length;
const gap = (r: PlanResult['coverage'][number]) => Math.max(0, r.minimum - r.actual);

function review(rows: PlanAssignment[], week: string, c: PlanningContext) {
  const dates = new Set(weekDates(week));
  return analyzePlan(rows.filter(a => dates.has(a.date)), week, {
    ...c, existing: [...c.existing, ...rows.filter(a => !dates.has(a.date)).map(a => ({...a, status: 'published'}))],
  });
}
function safeChange(before: PlanResult, after: PlanResult, c: PlanningContext) {
  const coverageMessages = (p: PlanResult) => new Set(p.coverage.filter(r=>gap(r)>0).map(r =>
    `${r.date} · ${c.answers.shifts.find(s=>s.id===r.shift_id)?.name}: faltam ${gap(r)} pessoa(s) para a cobertura mínima.`));
  const oldCoverage = coverageMessages(before), newCoverage = coverageMessages(after);
  const oldIssues = new Set(before.issues.filter(i=>!oldCoverage.has(i)));
  return !after.issues.some(i=>!newCoverage.has(i)&&!oldIssues.has(i))
    && !(after.warnings??[]).some(w=>!(w.severity==="legal"&&w.category==="adicional_noturno")&&!(before.warnings??[]).some(o=>o.message===w.message&&o.severity===w.severity))
    && after.coverage.every(r=>gap(r)<=Math.max(0, r.minimum-(before.coverage.find(o=>o.date===r.date&&o.shift_id===r.shift_id)?.actual??0)));
}

/** Search bounded, atomic reassignments. Never trade one uncovered minimum for another. */
export function findCoverageRepairs(all: PlanAssignment[], target: Cell, c: PlanningContext): CoverageRepair[] {
  const week = weekOf(target.date), dates = new Set(weekDates(week));
  const baseline = review(all,week,c);
  const minimum = new Map(baseline.coverage.map(r=>[key({date:r.date,shiftId:r.shift_id}),r.minimum]));
  const floor = (cell: Cell) => Math.min(minimum.get(key(cell))??0,count(all,cell));
  if (count(all,target)>=(minimum.get(key(target))??0)) return [];
  const adjacent = all.filter(a=>!dates.has(a.date));
  const ctx = {...c,existing:[...c.existing,...adjacent.map(a=>({...a,status:'published'}))]};
  const neighbors = [-7,7].map(n=>format(addDays(parseISO(week),n),'yyyy-MM-dd')).filter(w=>adjacent.some(a=>weekOf(a.date)===w));
  const neighborBaseline = neighbors.map(w=>review(all,w,c));
  const results: CoverageRepair[] = [];
  const signatures = new Set<string>();
  let budget = 400;
  function search(rows: PlanAssignment[], cell: Cell, moves: CoverageMove[], used: Set<string>, visited: Set<string>) {
    if (--budget<0 || results.length>=5 || moves.length>=4 || visited.has(key(cell))) return;
    const shift = c.answers.shifts.find(s=>s.id===cell.shiftId);
    if (!shift || !minimum.has(key(cell))) return;
    const candidates = rows.filter(a=>dates.has(a.date)&&!used.has(a.employee_id)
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
      const after=review(next,week,c);
      if (!safeChange(baseline,after,c)) continue;
      if (neighbors.some((w,i)=>!safeChange(neighborBaseline[i]!,review(next,w,c),c))) continue;
      const signature = nextMoves.map(m=>m.to.employee_id+':'+key(cellOf(m.to))).sort().join('|');
      if (!signatures.has(signature)) { signatures.add(signature); results.push({moves:nextMoves,rows:next,payrollNotices:(after.warnings??[]).filter(w=>w.category==="adicional_noturno"&&!(baseline.warnings??[]).some(o=>o.message===w.message)).map(w=>w.message)}); }
    }
  }
  search(all,target,[],new Set(),new Set());
  return results.sort((a,b)=>a.moves.length-b.moves.length);
}
