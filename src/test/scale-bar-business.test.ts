import {describe,it,expect} from 'vitest';
import { setupAnswersSchema } from '../lib/scale-setup';
import { generatePlan } from '../lib/scale-generator';
import { analyzePlan, makeAssignment, type PlanningContext } from '../lib/scale-planning';
import { findEligibleSubstitutes } from '../lib/scale-substitutes';

const day='11111111-1111-4111-8111-111111111111', night='22222222-2222-4222-8222-222222222222';
const ids=['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666'];
const days=[0,1,2,3,4,5,6];
function bar():PlanningContext {
 const shifts=[{id:day,name:'Almoço',sector:'Salão',start:'12:00',end:'20:00',pause:60},{id:night,name:'Noite',sector:'Bar',start:'20:00',end:'04:00',pause:60}];
 const answers=setupAnswersSchema.parse({model:'5x2',operating_days:days,opening_time:'12:00',closing_time:'04:00',sectors:['Salão','Bar'],shifts,employee_ids:ids,employee_shifts:Object.fromEntries(ids.map((id,i)=>[id,[i<2?day:night]])),coverage:days.flatMap(d=>shifts.map(s=>({day:d,shift_id:s.id,minimum:1,ideal:1}))),daily_minutes:480,weekly_minutes:2400,rest_mode:'variable'});
 return {answers,employees:ids.map((id,i)=>({id,display_name:['Ana','Beto','Carla','Diego'][i]!,active:true})),existing:[],availability:[],absences:[],vacations:[],timezone:'America/Sao_Paulo',setup_version:1,rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'}};
}
describe('Bar com abertura e fechamento na madrugada',()=>{
 it('gera dois turnos em sete dias, respeitando vínculos e cinco dias por pessoa',()=>{
   const c=bar();const result=generatePlan('2026-12-21',c);
   expect(result.coverage_percent).toBe(100);
   expect(result.issues).toEqual([]);
   for(const id of ids){const rows=result.assignments.filter(a=>a.employee_id===id);expect(rows).toHaveLength(5);expect(rows.every(a=>c.answers.employee_shifts[id]?.includes(a.shift_id))).toBe(true);}
 });
 it('não ocupa o turno noturno com pessoa sem habilitação nem cobre durante férias',()=>{
   const c=bar();const target=makeAssignment(ids[2]!,c.answers.shifts[1]!,'2026-12-23',c.timezone);
   c.vacations=[{id:ids[3]!,employee_id:ids[3]!,start_date:'2026-12-23',end_date:'2026-12-24',status:'approved',note:'',version:1}];
   const candidates=findEligibleSubstitutes(target,[target],c);
   expect(candidates.every(a=>!a.eligible)).toBe(true);
 });
 it('não inventa pessoal para uma cobertura impossível no turno da noite',()=>{
   const c=bar();c.answers.coverage=c.answers.coverage.map(r=>r.shift_id===night?{...r,minimum:2,ideal:2}:r);
   expect(()=>generatePlan('2026-12-21',c)).toThrow();
   expect(analyzePlan([],'2026-12-21',c).issues.some(x=>x.includes('cobertura mínima'))).toBe(true);
 });
});
