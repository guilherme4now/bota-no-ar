import { describe,it,expect } from 'vitest';
import { createScaleDemoContext } from '@/lib/scale-demo';
import { setupAnswersSchema } from '@/lib/scale-setup';
import { assignmentAllowed, employeeEffectiveLimits, makeAssignment,weekDates } from '@/lib/scale-planning';
import { effectiveCltMinutes } from '@/lib/scale-union-compliance';
import { suggestShiftHourExtensions, simulateCollectiveCompensation } from '@/lib/scale-hour-suggestions';
import { createHourCoverageModel } from '@/lib/scale-hour-coverage';
import { rebalanceShiftsForUnitWorkload } from '@/lib/scale-operating-engine';

const monday='2027-01-04';
const dates=weekDates(monday);
function fixture(){
  const c=createScaleDemoContext();
  const emp=c.employees[0]!;
  const shift={...c.answers.shifts[0]!,start:'08:00',end:'17:00',pause:60};
  c.employees=[emp];
  c.answers={...c.answers,employee_ids:[emp.id],employee_shifts:{[emp.id]:[shift.id]},shifts:[shift],coverage:c.answers.coverage.filter(r=>r.shift_id===shift.id)};
  const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,shift,d,c.timezone));
  return {c,emp,shift,rows};
}
describe('Jornada padrão e sugestões de ampliação',()=>{
  it('usa 42h em novos cadastros e preserva os valores explicitamente gravados de 40h',()=>{
    expect(setupAnswersSchema.parse({})).toMatchObject({daily_minutes:504,weekly_minutes:2520});
    expect(setupAnswersSchema.parse({daily_minutes:480,weekly_minutes:2400})).toMatchObject({daily_minutes:480,weekly_minutes:2400});
  });
  it('propõe 08:00–17:24, passa de 40 para 42h mantendo 5 dias e não modifica o contexto',()=>{
    const {c,shift,rows}=fixture();
    const result=suggestShiftHourExtensions(c,rows,dates);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({original:shift,proposed:{start:'08:00',end:'17:24',pause:60},addedMinutesPerDay:24});
    expect(result[0]?.people[0]).toMatchObject({currentMinutes:2400,recommendedMinutes:2520,limitMinutes:2520});
    expect(c.answers.shifts[0]!.end).toBe('17:00');
    expect(rows).toHaveLength(5);
  });
  it('não aumenta automaticamente os turnos antigos ao mudar a referência da unidade',()=>{
    const {c,shift}=fixture();
    expect(rebalanceShiftsForUnitWorkload(c.answers.shifts,480,504)).toEqual({shifts:[shift],adjustedCount:0});
  });
  it('considera um turno de portaria de 27h em cinco dias, quando a unidade autoriza funcionamento 24h',()=>{
    const {c,emp,shift}=fixture();
    const night={...shift,name:'Portaria',sector:'Portaria',start:'22:36',end:'05:00',pause:60};
    c.answers={...c.answers,sectors:['Portaria'],shifts:[night],operating_schedule:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]}))};
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,night,d,c.timezone));
    const suggestion=suggestShiftHourExtensions(c,rows,dates)[0];
    expect(suggestion?.people[0]).toMatchObject({currentMinutes:1620,limitMinutes:2520});
    expect(suggestion?.people[0]?.recommendedEquivalentMinutes).toBeLessThanOrEqual(2520);
    expect(suggestion?.people[0]?.recommendedMinutes).toBeLessThan(2520);
    expect(suggestion?.addedMinutesPerDay).toBeLessThan(180);
    expect(suggestion?.nightReview).toBe(true);
  });
  it('não ampliará turno compartilhado por um contrato de 40h',()=>{
    const {c,emp,rows}=fixture();
    c.answers.employees_config[emp.id]={sector:'Atendimento',regime:'5x2_8h',daily_hours:8,weekly_hours:40};
    expect(suggestShiftHourExtensions(c,rows,dates)).toEqual([]);
  });
  it('não fura disponibilidade, nem sugere em semana incompleta',()=>{
    const {c,emp,rows}=fixture();
    c.availability=Array.from({length:5},(_,day)=>({employee_id:emp.id,day_of_week:day+1,start_time:'08:00',end_time:'17:00',is_available:true}));
    expect(suggestShiftHourExtensions(c,rows,dates)).toEqual([]);
    expect(suggestShiftHourExtensions(c,rows,dates.slice(0,3))).toEqual([]);
  });
  it('não amplia horários além do limite inferior de uma regra da unidade',()=>{
    const {c,rows}=fixture();
    c.rules.daily=480;c.rules.weekly=2400;
    expect(suggestShiftHourExtensions(c,rows,dates)).toEqual([]);
  });
});


describe('Alternativas para completar 42h em cinco dias',()=>{
  it('compara entrada, saída e intervalo, sem reduzir a refeição abaixo de 60min',()=>{
    const {c,emp,shift}=fixture();
    const original={...shift,end:'17:24',pause:84};
    c.answers={...c.answers,shifts:[original],operating_schedule:[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'21:00'}]}))};
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,original,d,c.timezone));
    const suggestions=suggestShiftHourExtensions(c,rows,dates);
    expect(suggestions.find(x=>x.method==='break')).toMatchObject({proposed:{start:'08:00',end:'17:24',pause:60},addedMinutesPerDay:24});
    expect(suggestions.find(x=>x.method==='earlier')).toMatchObject({proposed:{start:'07:36',end:'17:24',pause:84}});
    expect(suggestions.find(x=>x.method==='later')).toMatchObject({proposed:{start:'08:00',end:'17:48',pause:84}});
    expect(suggestions.every(x=>x.proposed.pause>=60&&x.people.every(p=>p.recommendedMinutes<=2520))).toBe(true);
    expect(c.answers.shifts[0]).toEqual(original);
    c.rules.pause=75;
    expect(suggestShiftHourExtensions(c,rows,dates).every(x=>x.proposed.pause>=75)).toBe(true);
  });
  function collectiveFixture(){
    const {c,emp,shift,rows}=fixture();
    c.answers={...c.answers,operating_schedule:[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'21:00'}]})),period_demands:[{day:2,start:'17:00',end:'19:00',minimum:1,sector:'Atendimento'}]};
    const agreement={employeeId:emp.id,instrument:'ACT exemplo',validFrom:dates[0]!,validUntil:dates[6]!,dailyMaxMinutes:600,confirmed:true};
    return {c,emp,shift,rows,agreement};
  }
  it('prioriza dia com falta no setor, 10h + quatro dias de 8h, sem modificar a proposta',()=>{
    const {c,rows,shift,agreement}=collectiveFixture();
    const frozen=JSON.stringify({c,rows});
    const result=simulateCollectiveCompensation(c,rows,dates,agreement);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({currentMinutes:2400,proposedMinutes:2520,estimatedCoverageGain:120});
    expect(result[0]?.days.map(d=>d.minutes)).toEqual([480,480,600,480,480]);
    expect(result[0]?.days[2]).toMatchObject({shortage:true,proposed:{start:shift.start,end:'19:00',pause:60}});
    expect(JSON.stringify({c,rows})).toBe(frozen);
  });
  it('não simula sem instrumento, fora da vigência, acima de 10h ou com semana parcial',()=>{
    const {c,rows,agreement}=collectiveFixture();
    for(const invalid of [{confirmed:false},{instrument:''},{dailyMaxMinutes:601},{validUntil:dates[5]!}]){
      expect(simulateCollectiveCompensation(c,rows,dates,{...agreement,...invalid})).toEqual([]);
    }
    expect(simulateCollectiveCompensation(c,rows,dates.slice(0,5),agreement)).toEqual([]);
  });
  it('preserva limite declarado, disponibilidade, contratos de 40h e data de implantação',()=>{
    const {c,rows,emp,agreement}=collectiveFixture();
    const results=simulateCollectiveCompensation(c,rows,dates,{...agreement,dailyMaxMinutes:540});
    expect(results).toHaveLength(1);
    expect(results[0]?.days.every(d=>d.minutes<=540)).toBe(true);
    c.availability=[{employee_id:emp.id,day_of_week:3,start_time:'08:00',end_time:'17:00',is_available:true}];
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
    c.availability=[];
    c.answers.unit_rules.overtime.policy='proibido';
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
    c.answers.unit_rules.overtime.policy='banco_de_horas';
    c.planningStart=dates[1]!;
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
    delete c.planningStart;
    c.answers.employees_config[emp.id]={sector:'Atendimento',regime:'5x2_8h',daily_hours:8,weekly_hours:40};
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
  });
});


describe('Auditoria de cobertura horária e contratos',()=>{
  it('encontra margem de 23 minutos e prioriza a janela realmente descoberta',()=>{
    const {c,emp,rows}=fixture();
    c.answers.operating_schedule=[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'17:23'}]}));
    c.answers.period_demands=[{day:2,start:'17:00',end:'17:23',minimum:1,sector:'Atendimento'}];
    const result=suggestShiftHourExtensions(c,rows,dates);
    expect(result[0]).toMatchObject({method:'later',addedMinutesPerDay:23,estimatedCoverageGain:23,proposed:{end:'17:23'}});
    c.availability=[{employee_id:emp.id,day_of_week:3,start_time:'08:00',end_time:'17:00',is_available:true}];
    expect(suggestShiftHourExtensions(c,rows,dates).every(x=>x.estimatedCoverageGain===0)).toBe(true);
  });
  it('combina uma entrada oito minutos antes e saída dezesseis depois quando as margens são assimétricas',()=>{
    const {c,rows}=fixture();
    c.answers.operating_schedule=[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'07:52',end:'17:16'}]}));
    expect(suggestShiftHourExtensions(c,rows,dates).find(x=>x.method==='combined')).toMatchObject({addedMinutesPerDay:24,proposed:{start:'07:52',end:'17:16'}});
  });
  it('não confunde falta de uma pessoa simultânea com uma extensão fora da janela',()=>{
    const {c,emp,rows}=fixture();
    c.answers.operating_schedule=[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'21:00'}]}));
    c.answers.coverage=c.answers.coverage.map(r=>r.day===2?{...r,minimum:2,ideal:2}:r);
    const agreement={employeeId:emp.id,instrument:'ACT exemplo',validFrom:dates[0]!,validUntil:dates[6]!,dailyMaxMinutes:600,confirmed:true};
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
  });
  it('redistribui 42h já completas somente quando a redução do outro dia não cria falta',()=>{
    const {c,emp,shift}=fixture();
    const original={...shift,end:'17:24'};
    c.answers.shifts=[original];
    c.answers.operating_schedule=[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'21:00'}]}));
    c.answers.period_demands=[{day:2,start:'17:24',end:'19:00',minimum:1,sector:'Atendimento'}];
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,original,d,c.timezone));
    const agreement={employeeId:emp.id,instrument:'ACT exemplo',validFrom:dates[0]!,validUntil:dates[6]!,dailyMaxMinutes:600,confirmed:true};
    expect(simulateCollectiveCompensation(c,rows,dates,agreement)).toEqual([]);
    c.answers.coverage=c.answers.coverage.map(r=>r.day===0?{...r,minimum:0,ideal:0}:r);
    const result=simulateCollectiveCompensation(c,rows,dates,agreement);
    expect(result[0]).toMatchObject({currentMinutes:2520,proposedMinutes:2520,estimatedCoverageGain:96});
    expect(result[0]?.days.map(d=>d.minutes)).toEqual([408,504,600,504,504]);
    expect(rows.every(r=>r.break_minutes===60)).toBe(true);
  });
  it('mede a lacuna real depois da meia-noite, sem envolvê-la no dia errado',()=>{
    const {c,emp,shift}=fixture();
    const night={...shift,start:'22:00',end:'04:00',pause:60};
    c.answers.shifts=[night];
    c.answers.operating_days=[0,1,2,3,4,5,6];
    c.answers.operating_schedule=c.answers.operating_days.map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]}));
    c.answers.coverage=c.answers.operating_days.map(day=>({day,shift_id:night.id,minimum:0,ideal:0}));
    c.answers.period_demands=[{day:1,start:'04:00',end:'05:00',minimum:1,sector:'Atendimento'}];
    const old=makeAssignment(emp.id,night,dates[0]!,c.timezone);
    const next=makeAssignment(emp.id,{...night,end:'05:00'},dates[0]!,c.timezone);
    const wrong=makeAssignment(emp.id,{...night,end:'05:00'},dates[1]!,c.timezone);
    const model=createHourCoverageModel(c,[old],dates);
    expect(model.score([{old,next}])).toEqual({gain:60,loss:0});
    expect(model.score([{old,next:wrong}]).gain).toBe(0);
  });
  it('não calcula saldo artificial quando a prévia diverge do turno ou existe turno avulso na semana',()=>{
    const {c,rows,emp,shift}=fixture();
    const edited=[...rows];edited[0]=makeAssignment(emp.id,{...shift,end:'17:10'},dates[0]!,c.timezone);
    expect(suggestShiftHourExtensions(c,edited,dates)).toEqual([]);
    c.existing=[{...makeAssignment(emp.id,shift,dates[5]!,c.timezone),status:'published'}];
    expect(suggestShiftHourExtensions(c,rows,dates)).toEqual([]);
  });
  it('restringe a busca de horários ao setor escolhido',()=>{
    const {c,rows}=fixture();
    expect(suggestShiftHourExtensions(c,rows,dates,'Portaria')).toEqual([]);
    expect(suggestShiftHourExtensions(c,rows,dates,'Atendimento').length).toBeGreaterThan(0);
  });
  it('mantém o limite diário individual de 8h em unidade de 42h e a etapa final de 40h',()=>{
    const {c,emp,shift}=fixture();
    c.answers.employees_config[emp.id]={sector:'Atendimento',regime:'5x2_8h',daily_hours:8,weekly_hours:40};
    expect(employeeEffectiveLimits(emp.id,dates,c)).toMatchObject({maxDailyMinutes:480,maxWeeklyMinutes:2400});
    expect(assignmentAllowed(makeAssignment(emp.id,{...shift,end:'17:24'},dates[0]!,c.timezone),c)).toBe(false);
    delete c.answers.employees_config[emp.id];
    expect(employeeEffectiveLimits(emp.id,weekDates('2027-12-20'),c)).toMatchObject({maxDailyMinutes:480,maxWeeklyMinutes:2400});
  });
});

describe('Jornada noturna: saldo computado e não apenas horas de relógio',()=>{
  it.each([['Douglas','17:00','00:00'],['Thiago','00:00','06:00']])('limita todas as sugestões de %s a 8h24 e 42h computadas', (name,start,end)=>{
    const {c,emp,shift}=fixture();
    const original={...shift,name:'Portaria',sector:'Portaria',start,end,pause:60};
    c.employees=[{...emp,display_name:name}];
    c.answers={...c.answers,sectors:['Portaria'],shifts:[original],operating_schedule:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]}))};
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,original,d,c.timezone));
    const suggestions=suggestShiftHourExtensions(c,rows,dates,'Portaria');
    expect(suggestions.length).toBeGreaterThan(0);
    for (const suggestion of suggestions){
      const proposed=dates.slice(0,5).map(d=>makeAssignment(emp.id,suggestion.proposed,d,c.timezone));
      const computed=proposed.map(a=>effectiveCltMinutes(a,c.timezone));
      expect(computed.every(n=>n<=504)).toBe(true);
      expect(suggestion.people[0]?.recommendedEquivalentMinutes).toBe(computed.reduce((a,b)=>a+b,0));
      expect(suggestion.people[0]?.recommendedEquivalentMinutes).toBeLessThanOrEqual(2520);
      expect(suggestion.people[0]?.recommendedMinutes).toBeLessThan(2520);
      expect(suggestion.proposed.pause).toBeGreaterThanOrEqual(60);
    }
    expect(Math.max(...suggestions.map(s=>s.people[0]!.recommendedEquivalentMinutes))).toBeGreaterThanOrEqual(2510);
  });
  it('compensação noturna mantém os limites de 10h/dia e 42h/semana computadas',()=>{
    const {c,emp,shift}=fixture();
    const original={...shift,start:'17:00',end:'00:00',pause:60};
    c.answers={...c.answers,shifts:[original],operating_schedule:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]})),period_demands:[{day:2,start:'00:00',end:'04:00',minimum:1,sector:'Atendimento'}]};
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,original,d,c.timezone));
    const agreement={employeeId:emp.id,instrument:'ACT exemplo',validFrom:dates[0]!,validUntil:dates[6]!,dailyMaxMinutes:600,confirmed:true};
    const simulations=simulateCollectiveCompensation(c,rows,dates,agreement);
    expect(simulations.length).toBeGreaterThan(0);
    for(const s of simulations){
      const computed=s.days.map(d=>effectiveCltMinutes(makeAssignment(emp.id,d.proposed,d.date,c.timezone),c.timezone));
      expect(computed.every(n=>n<=600)).toBe(true);
      expect(s.proposedEquivalentMinutes).toBe(computed.reduce((a,b)=>a+b,0));
      expect(s.proposedEquivalentMinutes).toBeLessThanOrEqual(2520);
      expect(s.days.some(d=>d.equivalentMinutes>504)).toBe(true);
    }
  });
  it('usa a mesma configuração de prorrogação noturna da auditoria',()=>{
    const {c,emp,shift}=fixture();
    const original={...shift,start:'22:00',end:'05:00',pause:60};
    c.answers={...c.answers,shifts:[original],union_cct:{...c.answers.union_cct,apply_night_extension_sumula_60:true},operating_schedule:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]}))};
    const rows=dates.slice(0,5).map(d=>makeAssignment(emp.id,original,d,c.timezone));
    const suggestions=suggestShiftHourExtensions(c,rows,dates);
    expect(suggestions.length).toBeGreaterThan(0);
    for(const s of suggestions){
      const totals=dates.slice(0,5).map(d=>effectiveCltMinutes(makeAssignment(emp.id,s.proposed,d,c.timezone),c.timezone,true));
      expect(totals.every(n=>n<=504)).toBe(true);
      expect(s.people[0]?.recommendedEquivalentMinutes).toBe(totals.reduce((a,b)=>a+b,0));
    }
  });
});
