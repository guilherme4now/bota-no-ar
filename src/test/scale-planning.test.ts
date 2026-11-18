import {describe,it,expect} from 'vitest';
import {setupAnswersSchema} from '../lib/scale-setup';
import {analyzePlan,makeAssignment,weekDates,type PlanningContext} from '../lib/scale-planning';
import {generatePlan} from '../server/edge/shared/scale-generator';
const employee='11111111-1111-4111-8111-111111111111',shift='22222222-2222-4222-8222-222222222222';
function context():PlanningContext {return {answers:setupAnswersSchema.parse({sectors:['Operação'],shifts:[{id:shift,name:'Comercial',sector:'Operação',start:'08:00',end:'17:00',pause:60}],employee_ids:[employee],employee_shifts:{[employee]:[shift]},coverage:[0,1,2,3,4].map(day=>({day,shift_id:shift,minimum:1,ideal:1}))}),employees:[{id:employee,display_name:'Aline',active:true}],existing:[],availability:[],absences:[],timezone:'America/Sao_Paulo',setup_version:1,rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'}};}
describe('5x2 planning',()=>{
 it('generates exactly five workdays and two rest days',()=>{const result=generatePlan('2026-11-23',context());expect(result.assignments).toHaveLength(5);expect(result.preferences[0]?.off).toEqual([5,6]);expect(result.issues).toEqual([]);});
 it('does not create a sixth workday to satisfy seven-day minimum coverage',()=>{const c=context();c.answers.operating_days=[0,1,2,3,4,5,6];c.answers.coverage=weekDates('2026-11-23').map((_,day)=>({day,shift_id:shift,minimum:1,ideal:1}));expect(()=>generatePlan('2026-11-23',c)).toThrow('Não há uma solução');});
 it('does not turn three preferred alternatives into three weekly days off',()=>{const c=context();c.answers.preferences[employee]={days:[0,1,2],mode:'alternatives',start:null,end:null};const r=generatePlan('2026-11-23',c);expect(r.assignments).toHaveLength(5);expect(r.preferences[0]?.met).toBe(false);});
 it('honors approved unavailability instead of minimum coverage',()=>{const c=context();c.absences=[{requester_employee_id:employee,request_type:'unavailability',requested_starts_at:'2026-11-23T00:00:00Z',requested_ends_at:'2026-11-24T03:00:00Z'}];expect(()=>generatePlan('2026-11-23',c)).toThrow();});
 it('subtracts a stated break from the weekly hours',()=>{const r=generatePlan('2026-11-23',context());expect(r.total_minutes).toBe(2400);});
 it('overnight Sunday shift ends on Monday in the unit timezone',()=>{const s={id:shift,name:'Noite',sector:'Operação',start:'22:00',end:'06:00',pause:60};const a=makeAssignment(employee,s,'2026-11-29','America/Sao_Paulo');expect(a.starts_at).toBe('2026-11-30T01:00:00.000Z');expect(a.ends_at).toBe('2026-11-30T09:00:00.000Z');});
 it('rejects edited coverage below minimum before publication',()=>{const c=context();const r=generatePlan('2026-11-23',c);expect(analyzePlan(r.assignments.slice(1),'2026-11-23',c).issues.some(i=>i.includes('cobertura mínima'))).toBe(true);});
 it('supports two employees and ideal coverage',()=>{const c=context();const other='33333333-3333-4333-8333-333333333333';c.employees.push({id:other,display_name:'Vivian',active:true});c.answers.employee_ids.push(other);c.answers.employee_shifts[other]=[shift];c.answers.coverage=c.answers.coverage.map(r=>({...r,ideal:2}));c.rules.restDay='domingo';expect(generatePlan('2026-12-07',c).assignments).toHaveLength(10);});
 it('rejects a week that does not start Monday',()=>{expect(()=>weekDates('2026-11-24')).toThrow();});
});
