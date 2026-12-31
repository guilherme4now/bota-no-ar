import { describe,it,expect } from 'vitest';
import { setupAnswersSchema,specialDatesSchema } from '../lib/scale-setup';
import { coverageForDate,specialDateIssues } from '../lib/scale-special-dates';
import { analyzePlan,makeAssignment,type PlanningContext } from '../lib/scale-planning';
import { generatePlan } from '../lib/scale-generator';
const employee='11111111-1111-4111-8111-111111111111',shift='22222222-2222-4222-8222-222222222222';
function context():PlanningContext {return {answers:setupAnswersSchema.parse({sectors:['Operação'],operating_days:[0,1,2,3,4,5,6],shifts:[{id:shift,name:'Manhã',sector:'Operação',start:'08:00',end:'17:00',pause:60}],employee_ids:[employee],employee_shifts:{[employee]:[shift]},coverage:Array.from({length:7},(_,day)=>({day,shift_id:shift,minimum:0,ideal:0}))}),employees:[{id:employee,display_name:'Aline',active:true}],existing:[],availability:[],absences:[],timezone:'America/Sao_Paulo',setup_version:1,rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'}};}
describe('Dated coverage and closures',()=>{
 it('changes only the specified date, not later weeks',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Evento',closed:false,coverage:[{shift_id:shift,minimum:1,ideal:2}]}];expect(coverageForDate(c.answers,'2027-04-07')[0]?.minimum).toBe(1);expect(coverageForDate(c.answers,'2027-04-14')[0]?.minimum).toBe(0);});
 it('keeps five workdays while excluding a closed Wednesday',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Fechamento',closed:true,coverage:[]}];const r=generatePlan('2027-04-05',c);expect(r.assignments).toHaveLength(5);expect(r.assignments.some(a=>a.date==='2027-04-07')).toBe(false);expect(r.issues).toEqual([]);});
 it('rejects manual work on a closed date',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Fechamento',closed:true,coverage:[]}];const s=c.answers.shifts[0];if(!s)throw new Error('Fixture missing');expect(analyzePlan([makeAssignment(employee,s,'2027-04-07',c.timezone)],'2027-04-05',c).issues.some(i=>i.includes('conflito'))).toBe(true);});
 it('fails instead of reducing minimum coverage on a special date',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Evento',closed:false,coverage:[{shift_id:shift,minimum:2,ideal:2}]}];expect(()=>generatePlan('2027-04-05',c)).toThrow('Não há uma solução');});
 it('reports shortage using the dated minimum',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Evento',closed:false,coverage:[{shift_id:shift,minimum:2,ideal:2}]}];expect(analyzePlan([],'2027-04-05',c).coverage.find(r=>r.date==='2027-04-07')?.minimum).toBe(2);});
 it('rejects impossible calendar dates',()=>{expect(specialDatesSchema.safeParse([{date:'2027-02-30',name:'Evento',closed:true,coverage:[]}]).success).toBe(false);});
 it('rejects duplicate dates',()=>{const r={date:'2027-04-07',name:'Evento',closed:true,coverage:[]};expect(specialDatesSchema.safeParse([r,r]).success).toBe(false);});
 it('requires coverage for every shift when open',()=>{const c=context();c.answers.special_dates=[{date:'2027-04-07',name:'Evento',closed:false,coverage:[]}];expect(specialDateIssues(c.answers)).toEqual(['2027-04-07: defina a cobertura de todos os turnos.']);});
});

it('não ignora a obrigação de trabalhar em turno vinculado numa data especial',()=>{
 const c=context();
 c.answers.special_dates=[{date:'2027-04-07',name:'Evento',closed:false,coverage:[{shift_id:shift,minimum:0,ideal:0}],employee_overrides:[{employee_id:employee,mode:'work',start:'08:00',end:'17:00',pause:60}]}];
 const r=generatePlan('2027-04-05',c);
 expect(r.assignments.some(a=>a.date==='2027-04-07'&&a.shift_id===shift)).toBe(true);
 expect(analyzePlan(r.assignments.filter(a=>a.date!=='2027-04-07'),'2027-04-05',c).issues).toContain('Aline: turno obrigatório de 2027-04-07 não atendido.');
 c.answers.special_dates[0]!.employee_overrides![0]!.start='09:30';
 expect(()=>generatePlan('2027-04-05',c)).toThrow('turno cadastrado');
 // An outdated special-date reference must not block an unrelated week.
 expect(generatePlan('2027-04-19',c).issues).toEqual([]);
});
