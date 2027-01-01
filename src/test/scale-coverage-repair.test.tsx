import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ScalePlanPreview from '../legacy/ScalePlanPreview';
import { setupAnswersSchema } from '../lib/scale-setup';
import { analyzePlan, makeAssignment, weekDates, type PlanningContext } from '../lib/scale-planning';
import { generatePlan } from '../lib/scale-generator';
import { explainCoverageCandidates, findCoverageRepairs, preservesExistingSundayRotation } from '../lib/scale-coverage-repair';
import { optimizeCoveragePeriod } from '../lib/scale-coverage-optimize';
import { optimizeCoverageInWorker } from '../lib/scale-monthly-client';
import { publishedRotationSummary, proposedRotationSummary, consecutiveWorkedSundays } from '../lib/scale-rotation-history';
import { useState } from 'react';
import { fingerprint } from '../lib/scale-publication';
vi.mock('../lib/scale-monthly-client',async importOriginal=>({...await importOriginal<typeof import('../lib/scale-monthly-client')>(),optimizeCoverageInWorker:vi.fn()}));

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

describe('Otimização em lote da Tina',()=>{
  function twoGaps(c:PlanningContext){c.answers.coverage=c.answers.coverage.map(r=>({...r,minimum:r.day<=1?1:0,ideal:r.day<=1?1:0}));return original(c);}
  it('resolve duas faltas no mesmo cálculo, conserva 42h e mede horas de cobertura sem criar horas novas',()=>{
    const c=fixture(),rows=twoGaps(c),progress=vi.fn();
    const result=optimizeCoveragePeriod(rows,dates,c,progress);
    expect(result.missingBefore).toBe(2);expect(result.missingAfter).toBe(0);
    expect(result.coverageMinutesRecovered).toBe(1008);
    expect(result.scheduledMinutesBefore).toBe(result.scheduledMinutesAfter);
    expect(analyzePlan(result.rows,week,c).issues).toEqual([]);
    expect(result.changes).toHaveLength(4);
    expect(progress).toHaveBeenCalledWith(1,1);
    expect(rows.filter(a=>a.shift_id===p2)).toHaveLength(0);
  });
  it('congela datas fora do período e não desloca uma falta para outro posto',()=>{
    const c=fixture(),rows=twoGaps(c);
    const exact=optimizeCoveragePeriod(rows,[dates[0]!],c);
    expect(exact.missingAfter).toBe(0);
    expect(fingerprint(exact.rows.filter(a=>a.date!==dates[0]))).toBe(fingerprint(rows.filter(a=>a.date!==dates[0])));
    c.answers.coverage=c.answers.coverage.map(r=>r.shift_id===s2&&r.day<=1?{...r,minimum:2,ideal:2}:r);
    const impossible=optimizeCoveragePeriod(rows,dates,c);
    expect(impossible.missingAfter).toBe(2);
    expect(fingerprint(impossible.rows)).toBe(fingerprint(rows));
  });
  it('explica vínculo ausente, descanso e solução encontrada',()=>{
    const c=fixture(),rows=original(c),repairs=findCoverageRepairs(rows,target,c);
    const candidates=explainCoverageCandidates(rows,target,c,repairs);
    expect(candidates.find(e=>e.id===douglas)).toMatchObject({eligible:true});
    expect(candidates.find(e=>e.id===eva)?.reason).toContain('Sem vínculo');
    c.answers.employee_shifts[eva]=[s2,p2];
    c.absences=[{requester_employee_id:eva,request_type:'time_off',requested_starts_at:'2027-01-04T03:00:00Z',requested_ends_at:'2027-01-05T03:00:00Z'}];
    expect(explainCoverageCandidates(rows,target,c,[]).find(e=>e.id===eva)?.reason).toContain('Ausência');
  });
  it('preserva o próximo domingo já publicado quando a alteração anterior quebraria o rodízio',()=>{
    const c=fixture();
    c.answers.employees_config[douglas]={sector:'Portaria',regime:'5x2_8h24',daily_hours:8.4,weekly_hours:42,sunday_rotation_1x1:true};
    const sunday=makeAssignment(douglas,c.answers.shifts[0]!,'2027-01-17',c.timezone);
    c.existing=[{...sunday,status:'published'}];
    const added=makeAssignment(douglas,c.answers.shifts[0]!,'2027-01-10',c.timezone);
    expect(preservesExistingSundayRotation([], [added],c)).toBe(false);
  });
  it('mostra comparação antes de aplicar e permite desfazer sem novo cálculo',async()=>{
    const c=fixture(),initial=twoGaps(c), result=optimizeCoveragePeriod(initial,dates,c);
    vi.mocked(optimizeCoverageInWorker).mockResolvedValueOnce(result);
    const onChange=vi.fn();
    function Harness(){const [rows,setRows]=useState(initial);return <ScalePlanPreview summary={analyzePlan(rows,week,c)} context={c} monday={week} locked={false} published={false} onChange={next=>{onChange(next);setRows(next);}}/>}
    render(<Harness/>);
    fireEvent.click(screen.getByRole('button',{name:'Otimizar todas as faltas'}));
    const apply=await screen.findByRole('button',{name:'Aplicar melhorias ao rascunho'});
    expect(screen.getByLabelText('Comparação antes e depois')).toHaveTextContent('Faltas resolvidas');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(apply);
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole('button',{name:'Desfazer última sugestão'}));
    expect(onChange).toHaveBeenLastCalledWith(initial);
    expect(optimizeCoverageInWorker).toHaveBeenCalledTimes(1);
  });
  it('otimiza todas as semanas de um mês sem modificar os dias adjacentes fora da seleção',()=>{
    const c=fixture(),first=twoGaps(c), second=first.map(a=>makeAssignment(a.employee_id,c.answers.shifts.find(s=>s.id===a.shift_id)!, '2027-01-'+String(Number(a.date.slice(8))+7).padStart(2,'0'), c.timezone));
    const secondDates=weekDates('2027-01-11');
    const originalRows=[...first,...second];
    const result=optimizeCoveragePeriod(originalRows,[...dates,...secondDates],c);
    expect(result.missingBefore).toBe(4);
    expect(result.missingAfter).toBe(0);
    expect(result.coverageMinutesRecovered).toBe(2016);
  });
  it('detecta domingos trabalhados consecutivos entre dois meses e não inventa informação',()=>{
    const c=fixture(), shift=c.answers.shifts[0]!;
    const prevDates=weekDates('2027-01-25'),nextDates=weekDates('2027-02-01');
    const previous=proposedRotationSummary(prevDates,[makeAssignment(douglas,shift,'2027-01-31',c.timezone)],c,douglas);
    const next=proposedRotationSummary(nextDates,[makeAssignment(douglas,shift,'2027-02-07',c.timezone)],c,douglas);
    expect(consecutiveWorkedSundays(previous,next,1)).toEqual(['2027-02-07']);
    expect(consecutiveWorkedSundays({...previous,sundays:[{date:'2027-01-31',state:'unknown'}]},next,1)).toEqual([]);
  });
  it('não conta proposta, ausência ou semana sem publicação como folga histórica',()=>{
    const c=fixture(), rows=original(c);
    const summary={...analyzePlan(rows,week,c),context:c};
    const plan={id:'week',period_start:week,status:'published' as const,version:1,setup_version:1,summary,assignments:rows,created_at:'2027-01-01'};
    const draft={...plan,id:'draft',status:'draft' as const,period_start:'2027-01-11'};
    const history=publishedRotationSummary('2027-01',[plan,draft],douglas);
    expect(history.worked).toBe(5);expect(history.off).toBe(2);expect(history.unknown).toBe(24);
    expect(history.sundays.find(d=>d.date==='2027-01-17')?.state).toBe('unknown');
    expect(proposedRotationSummary(dates,rows,c,douglas,[dates[6]!]).unknown).toBe(1);
  });
});
