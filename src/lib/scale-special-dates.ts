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
export function specialDateIssues(a:SetupAnswers):string[]{
 const ids=new Set(a.shifts.map(s=>s.id));
 return (a.special_dates||[]).filter(r=>!r.closed&&(r.coverage.length!==ids.size||new Set(r.coverage.map(s=>s.shift_id)).size!==ids.size||r.coverage.some(s=>!ids.has(s.shift_id))))
  .map(r=>`${r.date}: defina a cobertura de todos os turnos.`);
}