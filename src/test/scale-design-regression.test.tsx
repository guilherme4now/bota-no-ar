import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScaleCoverageEditor from '../legacy/ScaleCoverageEditor';
import ScalePrintReport from '../legacy/ScalePrintReport';
import { setupAnswersSchema } from '../lib/scale-setup';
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
});
