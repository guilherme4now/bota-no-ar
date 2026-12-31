import { describe, expect, it } from 'vitest';
import { setupAnswersSchema } from '../lib/scale-setup';
import { makeAssignment, analyzePlan, assignmentAllowed, publicationPauseInsufficient, configuredHolidayDates, type PlanningContext, type StoredPlan } from '../lib/scale-planning';
import { monthlyCommitSteps } from '../lib/scale-publication';
import { intervalCoversDatedSlice, evaluatePeriodDemands } from '../lib/scale-operating-engine';
import { calculateOvertime, estimatedWorkedMinutesByDate, effectiveCltMinutes } from '../lib/scale-union-compliance';

const emp='11111111-1111-4111-8111-111111111111';
const sh='22222222-2222-4222-8222-222222222222';
const timezone='America/Sao_Paulo';
const shift={id:sh,name:'Noite',sector:'Portaria',start:'22:00',end:'06:00',pause:60};
function context():PlanningContext {
 return {answers:setupAnswersSchema.parse({employee_ids:[emp],employee_shifts:{[emp]:[sh]},shifts:[shift],sectors:['Portaria'],operating_days:[0,1,2,3,4,5,6],coverage:[0,1,2,3,4,5,6].map(day=>({day,shift_id:sh,minimum:0,ideal:1}))}),employees:[{id:emp,display_name:'Pessoa',active:true}],existing:[],availability:[],absences:[],rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'},timezone,setup_version:1};
}
describe('Auditoria de segurança operacional 5x2',()=>{
 it('não usa o domingo futuro para cobrir a segunda-feira anterior',()=>{
  const sunday=makeAssignment(emp,shift,'2026-12-27',timezone);
  expect(intervalCoversDatedSlice(sunday,'2026-12-21',0,360,timezone)).toBe(false);
  expect(intervalCoversDatedSlice(sunday,'2026-12-28',0,360,timezone)).toBe(true);
 });
 it('conta o noturno anterior somente com setor histórico conhecido',()=>{
  const c=context();
  c.answers.period_demands=[{day:0,start:'00:00',end:'06:00',minimum:1,ideal:1,sector:'Portaria'}];
  const dates=['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26','2026-12-27'];
  const previous=makeAssignment(emp,shift,'2026-12-20',timezone);
  const options={assignments:[],dates,timezone,daysToCheck:[0]};
  expect(evaluatePeriodDemands(c.answers,c.employees,{...options,existing:[previous]})).toHaveLength(1);
  expect(evaluatePeriodDemands(c.answers,c.employees,{...options,existing:[{...previous,sector_name:'Portaria'}]})).toHaveLength(0);
 });
 it('revalida domingo após trabalho no domingo anterior também em edição manual',()=>{
  const c=context();
  c.answers.unit_rules=setupAnswersSchema.parse({unit_rules:{sex:{[emp]:'F'}}}).unit_rules;
  c.existing=[{...makeAssignment(emp,shift,'2026-12-20',timezone),status:'published'}];
  const row=makeAssignment(emp,shift,'2026-12-27',timezone);
  expect(assignmentAllowed(row,c)).toBe(false);
  expect(analyzePlan([row],'2026-12-21',c).issues.some(x=>x.includes('conflito de disponibilidade'))).toBe(true);
 });
 it('aplica descanso mais longo da unidade ao histórico anterior',()=>{
  const c=context();
  c.answers.unit_rules=setupAnswersSchema.parse({unit_rules:{min_interjourney_hours:14}}).unit_rules;
  c.existing=[{...makeAssignment(emp,{...shift,start:'23:00',end:'10:00'},'2026-12-20',timezone),status:'published'}];
  expect(assignmentAllowed(makeAssignment(emp,shift,'2026-12-21',timezone),c)).toBe(false);
 });
 it('distingue pausa admissível na prévia da proteção mais restritiva de publicação',()=>{
  const c=context();
  const row=makeAssignment(emp,{...shift,start:'08:00',end:'14:15',pause:15},'2026-12-21',timezone);
  expect(assignmentAllowed(row,c)).toBe(true);
  expect(publicationPauseInsufficient(row,c.rules)).toBe(true);
 });
 it('não adota versão de rascunho concorrente com horários diferentes',()=>{
  const c=context(); const row=makeAssignment(emp,shift,'2026-12-21',timezone);
  const plan:StoredPlan={id:'saved',period_start:'2026-12-21',status:'draft',assignments:[{...row,break_minutes:30}],version:2,setup_version:1,created_at:'',summary:analyzePlan([row],'2026-12-21',c)};
  const baseline={'2026-12-21':{id:'saved',version:1}};
  expect(()=>monthlyCommitSteps(['2026-12-21'],[row],[plan],baseline)).toThrow('mudou desde a geração');
  expect(monthlyCommitSteps(['2026-12-21'],plan.assignments,[plan],baseline)[0]?.version).toBe(2);
 });
 it('separa o Natal do evento interno e mantém o feriado fixo sem cadastro',()=>{
  const c=context();
  c.answers.special_dates=[{date:'2026-12-24',name:'Evento',scope:'empresa',closed:false,coverage:[]}];
  expect(configuredHolidayDates(c,['2026-12-24','2026-12-25'])).toEqual(['2026-12-25']);
 });
 it('aplica a estimativa de feriado apenas às horas da data real, sem duplicar o total',()=>{
  const c=context();const row=makeAssignment(emp,shift,'2026-12-24',timezone);
  const parts=estimatedWorkedMinutesByDate(row,timezone);
  expect(parts).toEqual([{date:'2026-12-24',minutes:137},{date:'2026-12-25',minutes:334}]);
  const result=calculateOvertime([row],c.employees,{},c.rules,timezone)[emp]!;
  expect(result.holidayWorkedMinutes).toBe(334);
  expect(result.overtimeSundayMinutes).toBe(334);
  expect(result.totalWorkedMinutes).toBe(effectiveCltMinutes(row,timezone));
 });
});

it('respeita a proibição configurada de trabalho em feriado na virada da meia-noite',()=>{
 const c=context();
 c.answers.unit_rules=setupAnswersSchema.parse({unit_rules:{holiday_policy:'proibido'}}).unit_rules;
 expect(assignmentAllowed(makeAssignment(emp,shift,'2026-12-24',timezone),c)).toBe(false);
});


it('usa a regra de descanso mais restritiva e soma 24h ao descanso após folga em 5x2',()=>{
 const c=context();
 c.answers.unit_rules=setupAnswersSchema.parse({unit_rules:{min_interjourney_hours:12}}).unit_rules;
 const early={...shift,start:'07:00',end:'15:00'};
 const late={...shift,start:'11:30',end:'19:30'};
 // 35h30: suficiente para a referência antiga, mas não quando o descanso entre jornadas é 12h.
 c.existing=[{...makeAssignment(emp,late,'2026-12-19',timezone),status:'published'}];
 c.answers.shifts=[early];
 const row=makeAssignment(emp,early,'2026-12-21',timezone);
 expect(analyzePlan([row],'2026-12-21',c).issues.some(issue=>issue.includes('36h após folga'))).toBe(true);
});
