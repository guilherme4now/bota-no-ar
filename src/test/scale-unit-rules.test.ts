import {describe,it,expect} from 'vitest';
import {suggestRestDays,unitRuleIssues,sundayRuleIssues,unitRulesSchema} from '../lib/scale-unit-rules';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [cl,ct,dv,al,ou,dg,th,lc]=[1,2,3,4,5,6,7,8].map(id);
const names=new Map([[cl!,'Claudio'],[ct!,'Claudete'],[dv!,'Devanir'],[al!,'Alcione'],[ou!,'Ouvander'],[dg!,'Douglas'],[th!,'Thiago']]);
const rules=unitRulesSchema.parse({
 min_present:[{name:'Limpeza',employee_ids:[cl,ct,dv],minimum:2}],
 never_off_together:[{name:'Piscina',employee_ids:[al,ou]},{name:'Portaria',employee_ids:[dg,th]}],
 preferred_off_days:{[lc!]:[0,4]},
 sex:{[ct!]:'F',[cl!]:'M'},
});
describe('regras da unidade 5x2',()=>{
 it('sugere folgas 5x2 que respeitam todos os grupos e a preferência da sauna',()=>{
  const r=suggestRestDays([cl!,ct!,dv!,al!,ou!,dg!,th!,lc!],rules)!;
  expect(r).toBeTruthy();
  for(const k of Object.keys(r))expect(r[k]).toHaveLength(2);
  const overlap=(a:string,b:string)=>r[a]!.some(d=>r[b]!.includes(d));
  expect(overlap(al!,ou!)).toBe(false);expect(overlap(dg!,th!)).toBe(false);
  expect(overlap(cl!,ct!)||overlap(cl!,dv!)||overlap(ct!,dv!)).toBe(false);
  expect(r[lc!]).toEqual([0,4]);
 });
 it('detecta folga conjunta e falta de cobertura',()=>{
  const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
  const a=(e:string,d:string,s:string,en:string)=>({employee_id:e,date:d,starts_at:`${d}T${s}:00.000Z`,ends_at:`${d}T${en}:00.000Z`});
  const bad=unitRuleIssues([a(dg!,dates[0]!,'15:00','23:59')],dates,rules,names,'UTC',[0]);
  expect(bad.some(i=>i.includes('Piscina'))).toBe(true);
  expect(bad.some(i=>i.includes('Limpeza'))).toBe(true);
  const rc=unitRulesSchema.parse({cover_for:[{employee_ids:[dg,th],cover_start:'18:00',cover_end:'05:00'}]});
  const o=unitRuleIssues([{employee_id:dg!,date:dates[0]!,starts_at:'2026-12-07T15:00:00.000Z',ends_at:'2026-12-08T00:00:00.000Z'}],dates,rc,names,'UTC',[0]);
  expect(o.some(i=>i.includes('deve cobrir'))).toBe(true);
 });
 it('mulher não trabalha dois domingos seguidos; homem precisa de um domingo no mês',()=>{
  const w:Record<string,string[]>={[ct!]:['2026-12-06','2026-12-13'],[cl!]:['2026-12-06','2026-12-13','2026-12-20','2026-12-27']};
  const r=sundayRuleIssues(w,'2026-12-01','2026-12-31',rules,names);
  expect(r).toHaveLength(2);
 });
});
import {detectUnitRuleConflicts,unitRuleFindings,workRuleOn} from '../lib/scale-unit-rules';
describe('hierarquia, vigência e conflitos',()=>{
 it('aponta conflito de 12 h de descanso com turno 18h–05h seguido de 15h–00h',()=>{
  const r=unitRulesSchema.parse({min_interjourney_hours:12});
  const s1=id(101),s2=id(102);
  const out=detectUnitRuleConflicts(r,[{id:s1,name:'Noite',start:'18:00',end:'05:00'},{id:s2,name:'Tarde',start:'15:00',end:'00:00'}],{[dg!]:[s1,s2]},names);
  expect(out.some(m=>m.includes('Conflito')&&m.includes('Douglas'))).toBe(true);
 });
 it('usa a jornada vigente por data e classifica hora extra como alerta legal',()=>{
  const r=unitRulesSchema.parse({work_periods:[{valid_from:'2026-01-01',valid_until:'2026-12-15',daily_minutes:528,weekly_minutes:2640},{valid_from:'2026-12-16',daily_minutes:504,weekly_minutes:2520}]});
  expect(workRuleOn(r,'2026-12-10')?.daily_minutes).toBe(528);
  expect(workRuleOn(r,'2026-12-16')?.daily_minutes).toBe(504);
  const dates=['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20'];
  const f=unitRuleFindings([{employee_id:dg!,date:'2026-12-16',starts_at:'2026-12-16T08:00:00.000Z',ends_at:'2026-12-16T18:00:00.000Z',break_minutes:60}],dates,r,names,'UTC');
  expect(f.some(x=>x.severity==='legal')).toBe(true);
 });
 it('regra fora da vigência não se aplica',()=>{
  const r=unitRulesSchema.parse({never_off_together:[{employee_ids:[al,ou],valid_from:'2027-01-01'}]});
  expect(unitRuleFindings([],['2026-12-07'],r,names,'UTC')).toEqual([]);
 });
});
import {generatePlan} from '../lib/scale-generator';
import {setupAnswersSchema} from '../lib/scale-setup';
describe('gerador respeita regras da unidade',()=>{
 it('3 da limpeza com mínimo 2 presentes e Alcione/Ouvander nunca juntos de folga',()=>{
  const sh=id(201);const emps=[cl!,ct!,dv!,al!,ou!];
  const answers=setupAnswersSchema.parse({sectors:['Geral'],operating_days:[0,1,2,3,4,5,6],shifts:[{id:sh,name:'Dia',sector:'Geral',start:'08:00',end:'17:00',pause:60}],employee_ids:emps,employee_shifts:Object.fromEntries(emps.map(e=>[e,[sh]])),
   coverage:[0,1,2,3,4,5,6].map(day=>({day,shift_id:sh,minimum:1,ideal:1})),
   unit_rules:{min_present:[{name:'Limpeza',employee_ids:[cl,ct,dv],minimum:2}],never_off_together:[{name:'Piscina',employee_ids:[al,ou]}]}});
  const c={answers,employees:emps.map(e=>({id:e,display_name:names.get(e)||'x',active:true})),existing:[],availability:[],absences:[],rules:{daily:528,weekly:2640,rest:660,pause:60,weeklyRest:1,restDay:'nenhum'},timezone:'UTC',setup_version:1};
  const r=generatePlan('2026-12-07',c as never);
  expect(r.issues).toEqual([]);
  for(const d of r.coverage)expect(d.actual).toBeGreaterThanOrEqual(1);
 });
});
import {sundayRuleFindings} from '../lib/scale-unit-rules';
describe('findings de domingo',()=>{
 it('mulher: alerta legal; homem: aviso operacional',()=>{
  const f=sundayRuleFindings({[ct!]:['2026-12-06','2026-12-13'],[cl!]:['2026-12-06','2026-12-13','2026-12-20','2026-12-27']},'2026-12-01','2026-12-31',rules,names);
  expect(f.map(x=>x.severity).sort()).toEqual(['legal','operational']);
 });
});
describe('hora extra, feriado e noturno',()=>{
 const dates=['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20'];
 const wp=[{valid_from:'2026-01-01',daily_minutes:480,weekly_minutes:2400}];
 it('hora extra proibida bloqueia; dentro do limite vira alerta legal',()=>{
  const row={employee_id:dg!,date:'2026-12-16',starts_at:'2026-12-16T08:00:00.000Z',ends_at:'2026-12-16T17:30:00.000Z',break_minutes:60};
  const ok=unitRuleFindings([row],dates,unitRulesSchema.parse({work_periods:wp}),names,'UTC');
  expect(ok.find(x=>x.message.includes('banco de horas'))?.severity).toBe('legal');
  const no=unitRuleFindings([row],dates,unitRulesSchema.parse({work_periods:wp,overtime:{policy:'proibido'}}),names,'UTC');
  expect(no.some(x=>x.severity==='block')).toBe(true);
 });
 it('feriado proibido bloqueia e noturno avisa',()=>{
  const night={employee_id:th!,date:'2026-12-16',starts_at:'2026-12-16T18:00:00.000Z',ends_at:'2026-12-17T05:00:00.000Z',break_minutes:60};
  const f=unitRuleFindings([night],dates,unitRulesSchema.parse({holiday_policy:'proibido'}),names,'UTC',undefined,['2026-12-16']);
  expect(f.some(x=>x.severity==='block'&&x.message.includes('feriado'))).toBe(true);
  expect(f.some(x=>x.message.includes('adicional noturno'))).toBe(true);
 });
});
import {evaluateWeeklyHoursForPeriod} from '../lib/scale/scale-transition-rules';
describe('CLT Art. 386 rígido no gerador, sincronia e virada 16/12/2026',()=>{
 it('gerador nunca escala mulher em dois domingos seguidos quando trabalhou no domingo anterior',()=>{
  const sh=id(301);const emps=[ct!,cl!,dv!];
  const answers=setupAnswersSchema.parse({
   sectors:['Geral'],
   operating_days:[0,1,2,3,4,5,6],
   shifts:[{id:sh,name:'Dia',sector:'Geral',start:'08:00',end:'17:00',pause:60}],
   employee_ids:emps,
   employee_shifts:Object.fromEntries(emps.map(e=>[e,[sh]])),
   coverage:[0,1,2,3,4,5,6].map(day=>({day,shift_id:sh,minimum:1,ideal:1})),
   unit_rules:{sex:{[ct!]:'F'}},
  });
  const c={
   answers,
   employees:emps.map(e=>({id:e,display_name:names.get(e)||'x',active:true})),
   existing:[{employee_id:ct!,starts_at:'2026-12-06T08:00:00.000Z',ends_at:'2026-12-06T17:00:00.000Z',break_minutes:60,status:'confirmed'}],
   availability:[],absences:[],
   rules:{daily:528,weekly:2640,rest:660,pause:60,weeklyRest:1,restDay:'nenhum'},
   timezone:'UTC',setup_version:1,
  };
  const r=generatePlan('2026-12-07',c as never);
  expect(r.issues).toEqual([]);
  expect(r.assignments.some(a=>a.employee_id===ct&&a.date==='2026-12-13')).toBe(false);
 });
 it('sundayRuleFindings sincroniza sunday_rotation_1x1 sem sex e respeita women_every_days',()=>{
  const synced=sundayRuleFindings({[ct!]:['2026-12-06','2026-12-13']},'2026-12-01','2026-12-31',undefined,names,[ct!]);
  expect(synced).toHaveLength(1);
  expect(synced[0]?.severity).toBe('legal');
  const every21=unitRulesSchema.parse({sex:{[ct!]:'F'},sunday_off:{women_every_days:21,men_per_month:1}});
  expect(sundayRuleFindings({[ct!]:['2026-12-06','2026-12-13']},'2026-12-01','2026-12-31',every21,names)).toHaveLength(0);
  expect(sundayRuleFindings({[ct!]:['2026-12-06','2026-12-13','2026-12-20']},'2026-12-01','2026-12-31',every21,names)).toHaveLength(1);
 });
 it('evaluateWeeklyHoursForPeriod alerta virada de 16/12/2026 em dezembro inteiro',()=>{
  const ev=evaluateWeeklyHoursForPeriod(44,['2026-12-01','2026-12-15','2026-12-16','2026-12-31']);
  expect(ev.severity).toBe('legal_review');
  expect(ev.message).toContain('16/12/2026');
  expect(ev.message).toContain('42h');
 });
});
