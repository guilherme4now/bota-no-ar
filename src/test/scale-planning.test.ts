import {describe,it,expect} from 'vitest';
import {setupAnswersSchema} from '../lib/scale-setup';
import {analyzePlan,employeeEffectiveLimits,makeAssignment,weekDates,type PlanningContext} from '../lib/scale-planning';
import {generatePlan,generatePlanWithCoverageFallback} from '../lib/scale-generator';
const employee='11111111-1111-4111-8111-111111111111',shift='22222222-2222-4222-8222-222222222222';
function context():PlanningContext {return {answers:setupAnswersSchema.parse({sectors:['Operação'],shifts:[{id:shift,name:'Comercial',sector:'Operação',start:'08:00',end:'17:00',pause:60}],employee_ids:[employee],employee_shifts:{[employee]:[shift]},coverage:[0,1,2,3,4].map(day=>({day,shift_id:shift,minimum:1,ideal:1}))}),employees:[{id:employee,display_name:'Aline',active:true}],existing:[],availability:[],absences:[],timezone:'America/Sao_Paulo',setup_version:1,rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'}};}
describe('5x2 planning',()=>{
 it('generates exactly five workdays and two rest days',()=>{const result=generatePlan('2026-11-23',context());expect(result.assignments).toHaveLength(5);expect(result.preferences[0]?.off).toEqual([5,6]);expect(result.issues).toEqual([]);});
 it('keeps an explicit 5x2 regime even when the unit has a flexible model',()=>{
  const c=context();c.answers.model='flexible';c.answers.operating_days=[0,1,2,3,4,5,6];c.answers.rest_mode='mixed';c.answers.fixed_rest_days[employee]=[6];
  c.answers.shifts[0]={...c.answers.shifts[0]!,start:'08:00',end:'15:00',pause:60};
  c.answers.coverage=c.answers.operating_days.map(day=>({day,shift_id:shift,minimum:1,ideal:1}));
  c.answers.employees_config[employee]={sector:'Operação',regime:'5x2_8h24',daily_hours:8.4,weekly_hours:42};
  const monday='2027-01-04', dates=weekDates(monday);
  expect(employeeEffectiveLimits(employee,dates,c)).toMatchObject({requiredWorkdays:5,maxStreak:5,flexibleWorkdays:false});
  const result=generatePlanWithCoverageFallback(monday,c);
  expect(result.assignments).toHaveLength(5);
  expect(result.preferences[0]?.off).toContain(6);
  const edited=dates.slice(0,6).map(date=>makeAssignment(employee,c.answers.shifts[0]!,date,c.timezone));
  expect(analyzePlan(edited,monday,c).issues.some(issue=>issue.includes('exige 5 dia'))).toBe(true);
  delete c.answers.employees_config[employee];
  expect(employeeEffectiveLimits(employee,dates,c)).toMatchObject({requiredWorkdays:6,maxStreak:6,flexibleWorkdays:true});
 });
 it('does not create a sixth workday to satisfy seven-day minimum coverage',()=>{const c=context();c.answers.operating_days=[0,1,2,3,4,5,6];c.answers.coverage=weekDates('2026-11-23').map((_,day)=>({day,shift_id:shift,minimum:1,ideal:1}));expect(()=>generatePlan('2026-11-23',c)).toThrow('Não há uma solução');});
 it('returns an unpublishable coverage proposal without sacrificing the 5x2 or fixed days off',()=>{
  const c=context();c.answers.operating_days=[0,1,2,3,4,5,6];c.answers.coverage=weekDates('2026-11-23').map((_,day)=>({day,shift_id:shift,minimum:1,ideal:1}));c.answers.rest_mode='fixed';c.answers.fixed_rest_days[employee]=[5,6];
  const r=generatePlanWithCoverageFallback('2026-11-23',c);
  expect(r.assignments).toHaveLength(5);expect(r.total_minutes).toBe(2400);expect(r.preferences[0]?.off).toEqual([5,6]);
  expect(r.coverage_percent).toBe(71);expect(r.coverage_issues).toHaveLength(2);expect(r.issues).toEqual(r.coverage_issues);
  expect(r.coverage.filter(row=>row.actual<row.minimum).map(row=>row.date)).toEqual(['2026-11-28','2026-11-29']);
  expect(c.answers.coverage.every(row=>row.minimum===1)).toBe(true);
 });
 it('reports unmet hourly coverage even when every shift meets its headcount',()=>{
  const c=context();c.answers.period_demands=[{day:0,start:'08:00',end:'10:00',minimum:2,ideal:2,sector:'Operação'}];
  expect(()=>generatePlan('2026-11-23',c)).toThrow();
  const r=generatePlanWithCoverageFallback('2026-11-23',c);
  expect(r.assignments).toHaveLength(5);expect(r.coverage_percent).toBe(100);
  expect(r.coverage_issues?.length).toBeGreaterThan(0);expect(r.issues).toEqual(r.coverage_issues);
 });
 it('retains all mandatory rules even for the coverage fallback',()=>{
  const c=context();c.rules.weekly=60;
  expect(()=>generatePlanWithCoverageFallback('2026-11-23',c)).toThrow();
  const missing=context();missing.answers.employee_shifts[employee]=[];
  expect(()=>generatePlanWithCoverageFallback('2026-11-23',missing)).toThrow('Vincule');
  const rest=context();rest.answers.rest_mode='fixed';rest.answers.fixed_rest_days[employee]=[5];
  expect(()=>generatePlanWithCoverageFallback('2026-11-23',rest)).toThrow('Confirme as folgas fixas');
 });
 it('uses the ordinary strict result whenever coverage is feasible',()=>{
  const r=generatePlanWithCoverageFallback('2026-11-23',context());
  expect(r).toEqual(generatePlan('2026-11-23',context()));
  expect(r.coverage_issues).toBeUndefined();
 });
 it('does not turn three preferred alternatives into three weekly days off',()=>{const c=context();c.answers.preferences[employee]={days:[0,1,2],mode:'alternatives',start:null,end:null};const r=generatePlan('2026-11-23',c);expect(r.assignments).toHaveLength(5);expect(r.preferences[0]?.met).toBe(false);});
 it('honors approved unavailability instead of minimum coverage',()=>{const c=context();c.absences=[{requester_employee_id:employee,request_type:'unavailability',requested_starts_at:'2026-11-23T00:00:00Z',requested_ends_at:'2026-11-24T03:00:00Z'}];expect(()=>generatePlan('2026-11-23',c)).toThrow();});
 it('subtracts a stated break from the weekly hours',()=>{const r=generatePlan('2026-11-23',context());expect(r.total_minutes).toBe(2400);});
 it('overnight Sunday shift ends on Monday in the unit timezone',()=>{const s={id:shift,name:'Noite',sector:'Operação',start:'22:00',end:'06:00',pause:60};const a=makeAssignment(employee,s,'2026-11-29','America/Sao_Paulo');expect(a.starts_at).toBe('2026-11-30T01:00:00.000Z');expect(a.ends_at).toBe('2026-11-30T09:00:00.000Z');});
 it('rejects edited coverage below minimum before publication',()=>{const c=context();const r=generatePlan('2026-11-23',c);expect(analyzePlan(r.assignments.slice(1),'2026-11-23',c).issues.some(i=>i.includes('cobertura mínima'))).toBe(true);});
 it('supports two employees and ideal coverage',()=>{const c=context();const other='33333333-3333-4333-8333-333333333333';c.employees.push({id:other,display_name:'Vivian',active:true});c.answers.employee_ids.push(other);c.answers.employee_shifts[other]=[shift];c.answers.coverage=c.answers.coverage.map(r=>({...r,ideal:2}));c.rules.restDay='domingo';expect(generatePlan('2026-12-07',c).assignments).toHaveLength(10);});
 it('rejects a week that does not start Monday',()=>{expect(()=>weekDates('2026-11-24')).toThrow();});
 it('requires two approved days for fixed rest',()=>{const c=context();c.answers.rest_mode='fixed';c.answers.fixed_rest_days[employee]=[5];expect(()=>generatePlan('2026-11-23',c)).toThrow('Confirme as folgas fixas');});
 it('generates exactly the approved pair of fixed days off',()=>{const c=context();c.answers.rest_mode='fixed';c.answers.fixed_rest_days[employee]=[5,6];expect(generatePlan('2026-11-23',c).preferences[0]?.off).toEqual([5,6]);});
 it('keeps one fixed and one variable day in mixed mode',()=>{const c=context();c.answers.rest_mode='mixed';c.answers.fixed_rest_days[employee]=[5];const r=generatePlan('2026-11-23',c);expect(r.preferences[0]?.off).toContain(5);expect(r.assignments).toHaveLength(5);});
 it('does not override an approved fixed day to fill minimum coverage',()=>{const c=context();c.answers.rest_mode='fixed';c.answers.fixed_rest_days[employee]=[0,6];expect(()=>generatePlan('2026-11-23',c)).toThrow('Não há uma solução');});
 it('rejects a manual assignment on an approved fixed rest day',()=>{const c=context();const r=generatePlan('2026-11-23',c);c.answers.rest_mode='mixed';c.answers.fixed_rest_days[employee]=[0];expect(analyzePlan(r.assignments,'2026-11-23',c).issues).toContain('Aline: folga fixa aprovada não respeitada.');});
 it('ignores stored fixed days in variable mode',()=>{const c=context();c.answers.rest_mode='variable';c.answers.fixed_rest_days[employee]=[0,1];expect(generatePlan('2026-11-23',c).assignments).toHaveLength(5);});
 it('rejects duplicate coverage replacing a required day',()=>{const c=context();const first=c.answers.coverage[0];if(!first)throw new Error('Fixture missing');c.answers.coverage[4]={...first};expect(()=>generatePlan('2026-11-23',c)).toThrow('Complete a cobertura');expect(analyzePlan([],'2026-11-23',c).issues).toContain('Complete a cobertura de todos os dias e turnos.');});
});

describe('Limites por vigência da escala 5x2',()=>{
 it('mantém o histórico e aplica 42h e 40h nas respectivas etapas',()=>{
  const c=context();c.answers.model='5x2';c.rules.weekly=2640;c.rules.daily=528;
  c.answers.employees_config[employee]={sector:'Operação',regime:'5x2_8h48',daily_hours:8.8,weekly_hours:44};
  expect(employeeEffectiveLimits(employee,weekDates('2026-12-07'),c).maxWeeklyMinutes).toBe(2640);
  expect(employeeEffectiveLimits(employee,weekDates('2026-12-14'),c).maxWeeklyMinutes).toBe(2520);
  expect(employeeEffectiveLimits(employee,weekDates('2027-12-13'),c).maxWeeklyMinutes).toBe(2400);
  expect(c.answers.employees_config[employee]?.weekly_hours).toBe(44);
 });
 it('bloqueia proposta editada de 44h em semana posterior à transição',()=>{
  const c=context();c.answers.model='5x2';c.rules.weekly=2640;c.rules.daily=528;
  c.answers.employees_config[employee]={sector:'Operação',regime:'5x2_8h48',daily_hours:8.8,weekly_hours:44};
  const s=c.answers.shifts[0]!;s.end='17:48';
  const monday='2026-12-21';const rows=weekDates(monday).slice(0,5).map(d=>makeAssignment(employee,s,d,c.timezone));
  expect(analyzePlan(rows,monday,c).issues.some(i=>i.includes('carga semanal excedida'))).toBe(true);
  expect(()=>generatePlan(monday,c)).toThrow();
 });
});
