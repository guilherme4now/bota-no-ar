import { describe,it,expect } from 'vitest';
import { createScaleDemoContext } from '@/lib/scale-demo';
import { setupAnswersSchema } from '@/lib/scale-setup';
import { makeAssignment,weekDates } from '@/lib/scale-planning';
import { suggestShiftHourExtensions, simulateCollectiveCompensation } from '@/lib/scale-hour-suggestions';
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
    expect(suggestion?.people[0]).toMatchObject({currentMinutes:1620,recommendedMinutes:2520,limitMinutes:2520});
    expect(suggestion?.addedMinutesPerDay).toBe(180);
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
    c.answers={...c.answers,operating_schedule:[0,1,2,3,4].map(day=>({day,enabled:true,intervals:[{start:'06:00',end:'21:00'}]})),coverage:c.answers.coverage.map(r=>r.day===2?{...r,minimum:2,ideal:2}:r)};
    const agreement={employeeId:emp.id,instrument:'ACT exemplo',validFrom:dates[0]!,validUntil:dates[6]!,dailyMaxMinutes:600,confirmed:true};
    return {c,emp,shift,rows,agreement};
  }
  it('prioriza dia com falta no setor, 10h + quatro dias de 8h, sem modificar a proposta',()=>{
    const {c,rows,shift,agreement}=collectiveFixture();
    const frozen=JSON.stringify({c,rows});
    const result=simulateCollectiveCompensation(c,rows,dates,agreement);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({currentMinutes:2400,proposedMinutes:2520});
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
