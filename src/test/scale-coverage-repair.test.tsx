import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ScalePlanPreview from '../legacy/ScalePlanPreview';
import { setupAnswersSchema } from '../lib/scale-setup';
import { analyzePlan, makeAssignment, weekDates, type PlanningContext } from '../lib/scale-planning';
import { generatePlan } from '../lib/scale-generator';
import { findCoverageRepairs } from '../lib/scale-coverage-repair';

const ids = Array.from({length:6},(_,i)=>`00000000-0000-4000-8000-00000000000${i+1}`);
const [douglas,osvaldo,eva,p1,p2,s2] = ids as [string,string,string,string,string,string];
const week='2027-01-04', dates=weekDates(week), target={date:dates[0]!,shiftId:p2};
function fixture(): PlanningContext {
  const shifts=[{id:p1,name:'Portaria 1',sector:'Portaria'},{id:p2,name:'Portaria 2',sector:'Portaria'},{id:s2,name:'Secretaria 2',sector:'Secretaria'}].map(s=>({...s,start:'08:00',end:'17:24',pause:60}));
  return {
    answers:setupAnswersSchema.parse({model:'5x2',daily_minutes:504,weekly_minutes:2520,rest_mode:'variable',operating_days:[0,1,2,3,4,5,6],
      sectors:['Portaria','Secretaria'],shifts,employee_ids:[douglas,osvaldo,eva],employee_shifts:{[douglas]:[p1,p2],[osvaldo]:[s2,p1],[eva]:[s2]},
      coverage:dates.flatMap((_,day)=>shifts.map(s=>({day,shift_id:s.id,minimum:day===0?1:0,ideal:day===0?1:0}))),
    }),
    employees:[{id:douglas,display_name:'Douglas',active:true},{id:osvaldo,display_name:'Osvaldo',active:true},{id:eva,display_name:'Eva',active:true}],
    existing:[],availability:[],absences:[],timezone:'America/Sao_Paulo',setup_version:1,
    rules:{daily:504,weekly:2520,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'},
  };
}
function original(c:PlanningContext) {
  return dates.slice(0,5).flatMap(date=>[[douglas,p1],[osvaldo,s2],[eva,s2]].map(([id,s])=>makeAssignment(id!,c.answers.shifts.find(sh=>sh.id===s)!,date,c.timezone)));
}
describe('Cobertura encadeada',()=>{
  it('cobre Portaria 2 com Douglas e Portaria 1 com Osvaldo preservando Secretaria 2 e dias trabalhados',()=>{
    const c=fixture(), rows=original(c);
    const result=findCoverageRepairs(rows,target,c)[0];
    expect(result?.moves.map(m=>[m.to.employee_id,m.to.shift_id])).toEqual([[douglas,p2],[osvaldo,p1]]);
    expect(result?.rows).toHaveLength(rows.length);
    expect(analyzePlan(result!.rows,week,c).issues).toEqual([]);
    expect(rows.find(a=>a.employee_id===douglas&&a.date===target.date)?.shift_id).toBe(p1);
  });
  it('não cria déficit em Secretaria para encobrir outro posto',()=>{
    const c=fixture(); c.answers.coverage=c.answers.coverage.map(r=>r.day===0&&r.shift_id===s2?{...r,minimum:2,ideal:2}:r);
    expect(findCoverageRepairs(original(c),target,c)).toEqual([]);
  });
  it('não usa um colaborador sem vínculo com o turno de destino',()=>{
    const c=fixture(); c.answers.employee_shifts[osvaldo]=[s2];
    expect(findCoverageRepairs(original(c),target,c)).toEqual([]);
  });
  it('aceita a troca realista Portaria 1 16–00 para Portaria 2 00–08 quando o descanso permite',()=>{
    const c=fixture();
    c.answers.shifts=c.answers.shifts.map(s=>s.id===p1?{...s,start:'16:00',end:'00:00'}:s.id===p2?{...s,start:'00:00',end:'08:00'}:{...s,start:'09:00',end:'18:00'});
    c.answers.coverage=c.answers.coverage.map(r=>({...r,minimum:r.day===4?1:0,ideal:r.day===4?1:0}));
    const rows=[...[0,1,4,5,6].map(i=>makeAssignment(douglas,c.answers.shifts[0]!,dates[i]!,c.timezone)),
      ...dates.slice(0,5).flatMap(date=>[osvaldo,eva].map(id=>makeAssignment(id,c.answers.shifts[2]!,date,c.timezone)))];
    const proposal=findCoverageRepairs(rows,{date:dates[4]!,shiftId:p2},c)[0];
    expect(proposal?.moves.map(m=>[m.to.employee_id,m.to.shift_id])).toEqual([[douglas,p2],[osvaldo,p1]]);
    expect(analyzePlan(proposal!.rows,week,c).issues).toEqual([]);
    expect(proposal!.payrollNotices).toHaveLength(2);
  });
  it('recusa troca noturna que elimina o descanso entre jornadas',()=>{
    const c=fixture();
    c.answers.shifts=c.answers.shifts.map(s=>s.id===p2?{...s,start:'00:00',end:'08:00'}:s);
    const rows=original(c);
    // Turno do domingo anterior termina perto da meia-noite de segunda.
    const previous=makeAssignment(douglas,{...c.answers.shifts[0]!,start:'16:00',end:'00:00'},'2027-01-03',c.timezone);
    c.existing=[{...previous,status:'published'}];
    expect(findCoverageRepairs(rows,target,c)).toEqual([]);
  });
  it('mostra a cadeia no diálogo e só aplica todas as trocas após confirmação',()=>{
    const c=fixture(), rows=original(c), onChange=vi.fn();
    render(<ScalePlanPreview summary={analyzePlan(rows,week,c)} context={c} monday={week} locked={false} published={false} onChange={onChange}/>);
    fireEvent.click(within(screen.getByLabelText('Cobertura por dia e turno')).getByRole('button',{name:'Sugerir cobertura para Portaria 2 em 2027-01-04'}));
    const dialog=screen.getByRole('dialog',{name:'Tina · Sugestões de cobertura'});
    expect(dialog).toHaveTextContent('Troca encadeada · 2 colaboradores');
    expect(dialog).toHaveTextContent('Douglas');
    expect(dialog).toHaveTextContent('Osvaldo');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getAllByRole('button',{name:'Aplicar ao rascunho'})[0]!);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(analyzePlan(onChange.mock.calls[0]![0],week,c).issues).toEqual([]);
  });
  it('janeiro inteiro usa intervalos 01–07, 08–14, 15–21, 22–28, 29–31',()=>{
    const c=fixture(), rows=original(c);
    const monthDates=Array.from({length:31},(_,i)=>'2027-01-'+String(i+1).padStart(2,'0'));
    render(<ScalePlanPreview summary={analyzePlan(rows,week,c)} context={c} monday={week} datesOverride={monthDates} isMonthly locked={false} published={false} onChange={vi.fn()}/>);
    const periods=screen.getByRole('group',{name:'Selecionar semana do mês'});
    expect(within(periods).getAllByRole('button').map(b=>b.textContent)).toEqual(['01/01 – 07/01','08/01 – 14/01','15/01 – 21/01','22/01 – 28/01','29/01 – 31/01']);
    fireEvent.click(within(periods).getByRole('button',{name:'29/01 – 31/01'}));
    expect(within(screen.getByLabelText('Calendário de colaboradores')).getByLabelText('Douglas em 2027-01-31')).toBeInTheDocument();
  });
  it('o motor gera automaticamente a cobertura usando os vínculos secundários',()=>{
    const c=fixture();
    const result=generatePlan(week,c);
    expect(result.coverage_percent).toBe(100);
    expect(result.issues).toEqual([]);
    expect(result.assignments.filter(a=>a.date===target.date).map(a=>[a.employee_id,a.shift_id])).toEqual(expect.arrayContaining([[douglas,p2],[osvaldo,p1],[eva,s2]]));
  });
});
