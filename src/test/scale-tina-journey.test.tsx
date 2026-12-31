import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScaleDemoContext } from '../lib/scale-demo';
import { generatePlanWithCoverageFallback } from '../lib/scale-generator';
import { setupAnswersSchema, type SetupAnswers } from '../lib/scale-setup';
import ScaleSetupChatMode from '../legacy/ScaleSetupChatMode';

const ANA='11111111-1111-4111-8111-111111111111',BRUNO='22222222-2222-4222-8222-222222222222',CARLOS='33333333-3333-4333-8333-333333333333',DIANA='44444444-4444-4444-8444-444444444444';
function mount(initial:SetupAnswers, saveOk=true){
  const save=vi.fn(async (_next:SetupAnswers,_step:number,_confirmed?:boolean)=>saveOk);
  const create=vi.fn(async (names:string[])=>[ANA,BRUNO,CARLOS,DIANA].slice(0,names.length));
  const complete=vi.fn();
  function Harness(){
    const [answers,setAnswers]=useState(initial);
    return <ScaleSetupChatMode companyName="Empresa fictícia" answers={answers} employees={[]} saving={false}
      onChange={setAnswers} onSaveNow={save} onCreateEmployees={create} onOpenCrmModal={()=>{}} onSwitchToVisual={()=>{}} onComplete={complete}/>;
  }
  render(<Harness/>);
  return {save,create,complete};
}
function send(text:string) {
  fireEvent.change(screen.getByRole('textbox'),{target:{value:text}});
  fireEvent.click(screen.getByRole('button',{name:'Responder'}));
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

describe('Tina: texto e ditado no fluxo de configuração',()=>{
  it('interpreta uma configuração em português, salva e confirma antes de solicitar geração',async()=>{
    const {save,create,complete}=mount(setupAnswersSchema.parse({}));
    send('Sou um escritório, abro de segunda a sexta das 8h às 17h, jornada 40h, planejamento semanal, equipe: Ana, Bruno, Carlos, Diana');
    await waitFor(()=>expect(save).toHaveBeenCalled(),{timeout:5000});
    expect(create).toHaveBeenCalledWith(['Ana','Bruno','Carlos','Diana']);
    const [saved,step,confirmed]=save.mock.calls[0]!;
    expect(saved.segment_custom).toBe('Escritório');
    expect(saved.operating_days).toEqual([0,1,2,3,4]);
    expect(saved.weekly_minutes).toBe(2400);
    expect(saved.planning_mode).toBe('week');
    expect(saved.employee_ids).toEqual([ANA,BRUNO,CARLOS,DIANA]);
    expect(saved.employee_shifts[ANA]?.length).toBeGreaterThan(0);
    expect(saved.employee_shifts[BRUNO]).not.toEqual(saved.employee_shifts[ANA]);
    expect(saved.shifts.every(s=>saved.employee_ids.some(id=>saved.employee_shifts[id]?.includes(s.id)))).toBe(true);
    expect(await screen.findByText(/Sugestão inicial de setores/)).toBeTruthy();
    const ctx=createScaleDemoContext();
    const employees=saved.employee_ids.map((id,i)=>({id,display_name:['Ana','Bruno','Carlos','Diana'][i]!,active:true}));
    const result=generatePlanWithCoverageFallback('2026-12-28',{...ctx,answers:saved,employees,rules:{...ctx.rules,daily:480,weekly:2400}});
    expect(result.assignments).toHaveLength(20);
    expect(result.coverage_percent).toBe(100);
    expect(result.issues).toEqual([]);
    expect(step).toBe(3);expect(confirmed).toBeUndefined();
    expect(complete).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button',{name:'Confirmar e gerar escala 5x2'}));
    await waitFor(()=>expect(complete).toHaveBeenCalledWith(true));
    expect(save).toHaveBeenLastCalledWith(saved,4,true);
  });
  it('não inicia cálculo se a confirmação falhar',async()=>{
    const {save,create,complete}=mount(createScaleDemoContext().answers,false);
    send('Gerar escala semanal');
    await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.anything(),4,true));
    expect(await screen.findByText(/Não consegui confirmar a configuração/)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
  it('dita em pt-BR, espera revisão e só gera após envio e confirmação',async()=>{
    class FakeRecognition{
      static current:FakeRecognition;
      lang='';interimResults=true;
      onresult:((e:{results:Array<Array<{transcript:string}>>})=>void)|null=null;
      onerror:(()=>void)|null=null;
      onend:(()=>void)|null=null;
      constructor(){FakeRecognition.current=this;}
      start(){}
      stop(){this.onend?.();}
      abort(){}
    }
    vi.stubGlobal('SpeechRecognition',FakeRecognition);
    const {save,create,complete}=mount(createScaleDemoContext().answers);
    fireEvent.click(await screen.findByRole('button',{name:'Ditar resposta'}));
    const mic=FakeRecognition.current;
    expect(mic.lang).toBe('pt-BR');
    expect(mic.interimResults).toBe(false);
    act(()=>mic.onresult?.({results:[[{transcript:'Gerar escala semanal'}]]}));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Gerar escala semanal');
    expect((screen.getByRole('button',{name:'Responder'}) as HTMLButtonElement).disabled).toBe(true);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Parar ditado'}));
    fireEvent.click(screen.getByRole('button',{name:'Responder'}));
    await waitFor(()=>expect(complete).toHaveBeenCalledWith(true));
    expect(save).toHaveBeenCalledWith(expect.anything(),4,true);
    expect(create).not.toHaveBeenCalled();
    // Um erro de permissão não impede o uso por texto.
    fireEvent.click(await screen.findByRole('button',{name:'Ditar resposta'}));
    act(()=>{FakeRecognition.current.onerror?.();FakeRecognition.current.onend?.();});
    expect(await screen.findByRole('alert')).toHaveTextContent('Confira a permissão do microfone');
    expect((screen.getByRole('textbox') as HTMLInputElement).disabled).toBe(false);
  });
});


it('não substitui os turnos existentes ao selecionar outro segmento no chat', async () => {
  const { save } = mount(createScaleDemoContext().answers);
  fireEvent.click(screen.getByRole('button', { name: /1\. Segmento/ }));
  fireEvent.click(screen.getByRole('button', { name: /Padaria/ }));
  expect(await screen.findByText(/Mantive todos os setores, turnos e horários/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('não mistura setores explícitos de uma nova unidade com o exemplo de padaria', async () => {
  const { save } = mount(setupAnswersSchema.parse({}));
  send('Sou uma padaria. Setores: Portaria e Limpeza.');
  await waitFor(() => expect(save).toHaveBeenCalled());
  const [saved] = save.mock.calls[0]!;
  expect(saved.sectors).toEqual(['Portaria', 'Limpeza']);
  expect(saved.shifts.every((shift) => saved.sectors.includes(shift.sector))).toBe(true);
  expect(saved.coverage.every((row) => saved.shifts.some((shift) => shift.id === row.shift_id))).toBe(true);
});
