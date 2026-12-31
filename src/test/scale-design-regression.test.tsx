import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScaleCoverageEditor from '../legacy/ScaleCoverageEditor';
import ScalePrintReport from '../legacy/ScalePrintReport';
import ScalePlanPreview from '../legacy/ScalePlanPreview';
import {buildResultsCoverage} from '../legacy/ScaleResultsOverview';
import { setupAnswersSchema } from '../lib/scale-setup';
import { moveEmployeeDayOff } from '../lib/scale-substitutes';
import { analyzePlan, makeAssignment, type PlanningContext } from '../lib/scale-planning';

const emp='11111111-1111-4111-8111-111111111111';
const shift='22222222-2222-4222-8222-222222222222';
const ctx:PlanningContext={
  answers:setupAnswersSchema.parse({
    model:'5x2',rest_mode:'variable',operating_days:[0,1,2,3,4,5,6],
    shifts:[{id:shift,name:'Posto teste',sector:'Operação',start:'08:00',end:'17:00',pause:60}],
    employee_ids:[emp],employee_shifts:{[emp]:[shift]},
    coverage:[0,1,2,3,4,5,6].map(day=>({day,shift_id:shift,minimum:1,ideal:1})),
  }),
  employees:[{id:emp,display_name:'Pessoa teste',active:true}],
  existing:[],availability:[],absences:[],setup_version:1,timezone:'America/Sao_Paulo',
  rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'},
};
describe('Regressões de interface da escala',()=>{
  it('moves a day off atomically within a week and previews newly missing coverage',()=>{
    const dates=['2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08'];
    const rows=dates.map(date=>makeAssignment(emp,ctx.answers.shifts[0]!,date,ctx.timezone));
    const moved=moveEmployeeDayOff(rows,emp,'2027-01-09','2027-01-08',ctx);
    expect(moved.assignments).toHaveLength(5);
    expect(moved.assignments?.some(a=>a.date==='2027-01-09')).toBe(true);
    expect(moved.assignments?.some(a=>a.date==='2027-01-08')).toBe(false);
    expect(moved.coverageWarnings.join(' ')).toContain('2027-01-08');
    expect(moveEmployeeDayOff(rows,emp,'2027-01-09','2027-01-08',ctx,['2027-01-08']).assignments).toBeUndefined();
    expect(moveEmployeeDayOff(rows,emp,'2027-01-09','2027-01-11',ctx).assignments).toBeUndefined();
  });
  it('abre editor em portal e mantém controles de navegação fora da área rolável',()=>{
    const onClose=vi.fn();
    const {container}=render(<ScaleCoverageEditor context={ctx} saving={false} onSave={vi.fn()} onClose={onClose}/>);
    const modal=screen.getByRole('dialog',{name:'Turnos e folgas'});
    expect(container.contains(modal)).toBe(false);
    const scroll=within(modal).getByLabelText('Conteúdo da etapa');
    const next=within(modal).getByRole('button',{name:'Continuar para cobertura'});
    expect(scroll.contains(next)).toBe(false);
    fireEvent.click(next);
    expect(within(modal).getByText('Ajuste o mínimo e o ideal por turno e dia da semana.')).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button',{name:'Continuar para revisão'}));
    expect(within(modal).getByRole('button',{name:'Confirmar e salvar cobertura'})).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button',{name:'Cancelar'}));
    expect(onClose).toHaveBeenCalledOnce();
  });
  it('imprime todo o período parcial de dezembro, em semanas de até sete dias',()=>{
    const dates=Array.from({length:16},(_,i)=>'2026-12-'+(16+i));
    const a=makeAssignment(emp,ctx.answers.shifts[0]!,dates[15]!,ctx.timezone);
    const summary={...analyzePlan([], '2026-12-28',ctx),assignments:[a]};
    render(<ScalePrintReport summary={summary} context={ctx} dates={dates} title="Escala — Dezembro" published={false}/>);
    const report=screen.getByTestId('scale-print-report');
    const sections=report.querySelectorAll('.scale-print-week');
    expect(sections).toHaveLength(3);
    expect(Array.from(report.querySelectorAll('[data-print-date]')).map(e=>e.getAttribute('data-print-date'))).toEqual(dates);
    expect(Array.from(sections).map(e=>e.querySelectorAll('[data-print-date]').length)).toEqual([5,7,4]);
    expect(sections[2]).toHaveTextContent('31/12/2026');
    expect(sections[2]).toHaveTextContent('08:00–17:00');
    expect(report).toHaveTextContent('PRÉVIA NÃO PUBLICADA');
  });
  it('não compensa falta de um posto com excesso em outro e distingue dias sem dados',()=>{
    const other='33333333-3333-4333-8333-333333333333';
    const c:PlanningContext={...ctx,answers:{...ctx.answers,operating_days:[0,1,2,3,4],shifts:[...ctx.answers.shifts,{...ctx.answers.shifts[0]!,id:other,name:'Outro posto'}]}};
    const summary={...analyzePlan([], '2026-12-21',ctx),coverage:[
      {date:'2026-12-21',shift_id:shift,minimum:1,ideal:2,actual:2},
      {date:'2026-12-21',shift_id:other,minimum:1,ideal:1,actual:0},
    ]};
    const day=buildResultsCoverage(summary,c,['2026-12-21']);
    expect(day.percent).toBe(50);
    expect(day.days[0]).toMatchObject({minimum:2,fulfilled:1,missing:1,state:'gap'});
    const period=buildResultsCoverage(summary,c,['2026-12-21','2026-12-22','2026-12-26']);
    expect(period.percent).toBeNull();
    expect(period.days.map(d=>d.state)).toEqual(['gap','unknown','closed']);
  });
  it('mostra cartões com horários, turno completo e folga; edita apenas os dias da semana selecionada',()=>{
    const dates=['2026-12-16','2026-12-17','2026-12-18','2026-12-21'];
    const longName='Operacional de atendimento até 17 horas';
    const c:PlanningContext={...ctx,answers:{...ctx.answers,shifts:[{...ctx.answers.shifts[0]!,name:longName}]}};
    const a=makeAssignment(emp,c.answers.shifts[0]!,dates[0]!,c.timezone);
    const summary={...analyzePlan([a], '2026-12-14',c),assignments:[a]};
    const onChange=vi.fn();
    const {rerender}=render(<ScalePlanPreview summary={summary} context={c} monday="2026-12-14" datesOverride={dates} isMonthly locked={false} published={false} onChange={onChange}/>);
    const grid=screen.getByLabelText('Calendário de colaboradores');
    const field=within(grid).getByLabelText('Pessoa teste em 2026-12-16');
    const card=field.closest('[data-cell-state="shift"]')!;
    expect(card.querySelector('.scale-calendar-card-content')).toHaveTextContent(longName);
    expect(card.querySelector('.scale-calendar-card-heading')).toHaveTextContent('08:00–17:00');
    expect(card.querySelector('.scale-calendar-card-meta')).toHaveTextContent('Intervalo 60 min');
    const times=card.querySelector('[aria-label="Horários planejados"]');
    expect(times).toHaveTextContent('Entrada08:00');
    expect(times).toHaveTextContent('Refeição*12:00');
    expect(times).toHaveTextContent('Retorno*13:00');
    expect(times).toHaveTextContent('Saída17:00');
    const off=within(grid).getByLabelText('Pessoa teste em 2026-12-17');
    expect(off.closest('[data-cell-state="off"]')?.querySelector('.scale-calendar-card-heading')).toHaveTextContent('Folga');
    expect(within(grid).queryByLabelText('Pessoa teste em 2026-12-21')).not.toBeInTheDocument();
    fireEvent.change(off,{target:{value:shift}});
    expect(onChange).toHaveBeenCalledWith([a, expect.objectContaining({employee_id:emp,date:'2026-12-17',shift_id:shift})]);
    fireEvent.click(screen.getByRole('button',{name:'21/12 – 21/12'}));
    expect(within(grid).queryByLabelText('Pessoa teste em 2026-12-16')).not.toBeInTheDocument();
    expect(within(grid).getByLabelText('Pessoa teste em 2026-12-21')).toBeInTheDocument();
    rerender(<ScalePlanPreview summary={summary} context={c} monday="2026-12-14" datesOverride={dates} isMonthly locked={false} published={true} onChange={onChange}/>);
    expect(within(grid).getByLabelText('Pessoa teste em 2026-12-21')).toBeDisabled();
    expect(grid).toHaveTextContent('Somente leitura');
  });
  it('abre o dia correto no Kanban e oferece solução sem editar automaticamente',()=>{
    const dates=['2026-12-21','2026-12-22'];
    const summary={...analyzePlan([], '2026-12-21',ctx),coverage:dates.map(date=>({date,shift_id:shift,minimum:1,ideal:1,actual:0}))};
    const onChange=vi.fn();
    render(<ScalePlanPreview summary={summary} context={ctx} monday="2026-12-21" datesOverride={dates} isMonthly monthLabel="Dezembro" locked={false} published={false} onChange={onChange}/>);
    const map=screen.getByLabelText('Mapa de cobertura diária');
    expect(within(map).getByRole('button',{name:/21\/12\/2026 · Faltam 1/})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Domingos'}));
    fireEvent.click(within(map).getByRole('button',{name:/22\/12\/2026 · Faltam 1/}));
    expect(screen.getByRole('button',{name:'Kanban'})).toHaveAttribute('aria-pressed','true');
    expect(screen.getByRole('button',{name:'Todos os dias'})).toHaveAttribute('aria-pressed','true');
    expect(screen.getByLabelText('Kanban de cobertura')).toHaveTextContent('22/12/2026');
    fireEvent.click(within(screen.getByLabelText('Postos prioritários')).getAllByRole('button',{name:'Buscar solução'})[0]!);
    expect(screen.getByRole('dialog',{name:'Tina · Sugestões de cobertura'})).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});


it('não transforma uma semana que falhou em folga no calendário ou no PDF',()=>{
  const dates=['2026-12-16','2026-12-17','2026-12-18'];
  const summary=analyzePlan([], '2026-12-14',ctx);
  render(<ScalePlanPreview summary={summary} context={ctx} monday="2026-12-14" datesOverride={dates} isMonthly locked={false} lockedDates={['2026-12-16']} unknownDates={['2026-12-17']} published={false} onChange={vi.fn()}/>);
  const grid=screen.getByLabelText('Calendário de colaboradores');
  expect(within(grid).getByLabelText('Pessoa teste em 2026-12-16')).toBeDisabled();
  const unknown=within(grid).getByLabelText('Pessoa teste em 2026-12-17');
  expect(unknown).toBeDisabled();
  expect(unknown.closest('[data-cell-state="unknown"]')).toHaveTextContent('Sem cálculo');
  expect(within(grid).getByLabelText('Pessoa teste em 2026-12-18')).not.toBeDisabled();
  expect(screen.getByTestId('scale-print-report')).toHaveTextContent('Sem cálculo');
});


it('alinha turnos na cobertura, distingue registros ausentes e mantém a ação de sugerir solução',()=>{
  const dates=['2026-12-21','2026-12-22','2026-12-23'];
  const other='33333333-3333-4333-8333-333333333333';
  const c:PlanningContext={...ctx,answers:{...ctx.answers,shifts:[...ctx.answers.shifts,{...ctx.answers.shifts[0]!,id:other,name:'Portaria da noite',start:'17:00',end:'00:00'}]}};
  const summary={...analyzePlan([],dates[0]!,c),coverage:[
    {date:dates[0]!,shift_id:shift,minimum:2,ideal:2,actual:1},
    {date:dates[1]!,shift_id:other,minimum:1,ideal:1,actual:1},
    {date:dates[2]!,shift_id:shift,minimum:0,ideal:0,actual:0},
  ]};
  const onChange=vi.fn();
  const {rerender}=render(<ScalePlanPreview summary={summary} context={c} monday={dates[0]!} datesOverride={dates} locked={false} published={false} onChange={onChange}/>);
  const footer=screen.getByLabelText('Cobertura por dia e turno');
  const row=within(footer).getByRole('rowheader',{name:/Posto teste/}).closest('tr')!;
  const cells=within(row).getAllByRole('cell');
  expect(cells).toHaveLength(3);
  expect(cells[0]).toHaveTextContent('Faltam 1');
  expect(cells[1]).toHaveTextContent('Sem registro');
  expect(cells[2]).toHaveTextContent('Sem mínimo');
  expect(within(footer).getByRole('rowheader',{name:/Portaria da noite/})).toHaveTextContent('17:00–00:00');
  fireEvent.click(within(cells[0]!).getByRole('button',{name:'Sugerir cobertura para Posto teste em 2026-12-21'}));
  expect(screen.getByRole('dialog',{name:'Tina · Sugestões de cobertura'})).toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Close'}));
  rerender(<ScalePlanPreview summary={summary} context={c} monday={dates[0]!} datesOverride={dates} unknownDates={[dates[2]!]} locked={false} published={true} onChange={onChange}/>);
  expect(within(footer).queryByRole('button',{name:/Sugerir cobertura/})).not.toBeInTheDocument();
  expect(within(row).getAllByRole('cell')[2]).toHaveTextContent('Sem cálculo');
});

it('mantém cobertura visível mesmo quando o filtro de turno não tem colaborador escalado',()=>{
  const date='2026-12-21';
  const summary=analyzePlan([],date,ctx);
  render(<ScalePlanPreview summary={summary} context={ctx} monday={date} datesOverride={[date]} locked={false} published={false} onChange={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Filtrar por turno'),{target:{value:shift}});
  const grid=screen.getByLabelText('Calendário de colaboradores');
  expect(grid).toHaveTextContent('Nenhum colaborador escalado neste filtro');
  const footer=within(grid).getByLabelText('Cobertura por dia e turno');
  expect(within(footer).getByRole('button',{name:'Sugerir cobertura para Posto teste em 2026-12-21'})).toBeInTheDocument();
});

it('não mostra 100% com registro de cobertura faltando ou data sem cálculo, inclusive em dia fechado',()=>{
  const date='2026-12-21',saturday='2026-12-26';
  const other='33333333-3333-4333-8333-333333333333';
  const c:PlanningContext={...ctx,answers:{...ctx.answers,operating_days:[0,1,2,3,4],shifts:[...ctx.answers.shifts,{...ctx.answers.shifts[0]!,id:other,name:'Outro posto'}],coverage:[...ctx.answers.coverage,{day:0,shift_id:other,minimum:1,ideal:1}]}};
  const summary={...analyzePlan([],date,c),coverage:[{date,shift_id:shift,minimum:1,ideal:1,actual:1}]};
  expect(buildResultsCoverage(summary,c,[date])).toMatchObject({percent:null,incomplete:true,days:[{state:'unknown'}]});
  // Do not compare a published result to a subsequently edited schedule template.
  expect(buildResultsCoverage(summary,c,[date],[],[date])).toMatchObject({percent:100,incomplete:false});
  expect(buildResultsCoverage(summary,c,[date,saturday],[saturday])).toMatchObject({percent:null,incomplete:true});
  render(<ScalePlanPreview summary={summary} context={c} monday={date} datesOverride={[date,saturday]} unknownDates={[saturday]} locked={false} published={false} onChange={vi.fn()}/>);
  const overview=screen.getByLabelText('Resumo de resultados da escala');
  expect(within(overview).queryByRole('progressbar')).not.toBeInTheDocument();
  expect(screen.getByTestId('scale-print-report')).toHaveTextContent('Cobertura mínima: Dados incompletos');
  fireEvent.click(screen.getByRole('button',{name:'Kanban'}));
  const board=screen.getByLabelText('Kanban de cobertura');
  fireEvent.click(within(board).getByRole('button',{name:/26\/12.*Sem cálculo/}));
  expect(board).toHaveTextContent('Sem cálculo · 26/12/2026');
});

it('exibe o intervalo realmente gravado na alocação, não o intervalo do turno cadastrado',()=>{
  const date='2026-12-21';
  const assignment={...makeAssignment(emp,ctx.answers.shifts[0]!,date,ctx.timezone),break_minutes:90};
  const summary=analyzePlan([assignment],date,ctx);
  render(<ScalePlanPreview summary={summary} context={ctx} monday={date} datesOverride={[date]} locked={false} published={true} onChange={vi.fn()}/>);
  const card=within(screen.getByLabelText('Calendário de colaboradores')).getByLabelText('Pessoa teste em 2026-12-21').closest('[data-cell-state="shift"]');
  expect(card).toHaveTextContent('Intervalo 90 min');
});

it('mostra somente faltas de cobertura sem alterar os indicadores ou editar a escala',()=>{
  const dates=['2026-12-21','2026-12-22','2026-12-23'];
  const summary={...analyzePlan([],dates[0]!,ctx),coverage:[
    {date:dates[0]!,shift_id:shift,minimum:1,ideal:1,actual:1},
    {date:dates[1]!,shift_id:shift,minimum:1,ideal:1,actual:0},
    {date:dates[2]!,shift_id:shift,minimum:1,ideal:1,actual:1},
  ]};
  const onChange=vi.fn();
  render(<ScalePlanPreview summary={summary} context={ctx} monday={dates[0]!} datesOverride={dates} locked={false} published={false} onChange={onChange}/>);
  const overview=screen.getByLabelText('Resumo de resultados da escala');
  const before=within(overview).getByRole('progressbar').getAttribute('aria-valuenow');
  fireEvent.click(within(overview).getByRole('button',{name:'Ver todas as faltas'}));
  expect(screen.getByRole('button',{name:'Somente faltas de cobertura'})).toHaveAttribute('aria-pressed','true');
  const board=screen.getByLabelText('Kanban de cobertura');
  expect(within(board).getByRole('button',{name:/22\/12.*Faltam 1/})).toBeInTheDocument();
  expect(within(board).queryByRole('button',{name:/21\/12.*Atendido/})).not.toBeInTheDocument();
  expect(within(board).queryByText('Cobertura mínima atendida')).not.toBeInTheDocument();
  expect(within(overview).getByRole('progressbar')).toHaveAttribute('aria-valuenow',before!);
  fireEvent.click(screen.getByRole('button',{name:'Limpar filtros'}));
  expect(within(board).getByRole('button',{name:/21\/12.*Atendido/})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Somente faltas de cobertura'})).toHaveAttribute('aria-pressed','false');
  expect(onChange).not.toHaveBeenCalled();
});

it('compara horários atuais e sugeridos sem aplicar a mudança automaticamente',async()=>{
  const {createScaleDemoContext}=await import('../lib/scale-demo');
  const {default:ScaleHourSuggestions}=await import('../legacy/ScaleHourSuggestions');
  const c=createScaleDemoContext(),emp=c.employees[0]!;
  const original={...c.answers.shifts[0]!,start:'08:00',end:'17:00',pause:60};
  c.employees=[emp];
  c.answers={...c.answers,employee_ids:[emp.id],employee_shifts:{[emp.id]:[original.id]},shifts:[original],coverage:c.answers.coverage.filter(r=>r.shift_id===original.id)};
  const dates=['2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08','2027-01-09','2027-01-10'];
  const assignments=dates.slice(0,5).map(date=>makeAssignment(emp.id,original,date,c.timezone));
  const onReview=vi.fn();
  render(<ScaleHourSuggestions context={c} assignments={assignments} dates={dates} onReview={onReview}/>);
  fireEvent.click(screen.getByRole('button',{name:'Buscar sugestões de horários'}));
  expect(screen.getByText('Horário atual').parentElement).toHaveTextContent('08:00–17:00');
  expect(screen.getByText('Horário sugerido').parentElement).toHaveTextContent('08:00–17:24');
  expect(onReview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Revisar sugestão'}));
  expect(onReview).toHaveBeenCalledWith(expect.objectContaining({original,proposed:expect.objectContaining({end:'17:24'})}));
  expect(c.answers.shifts[0]?.end).toBe('17:00');
});
