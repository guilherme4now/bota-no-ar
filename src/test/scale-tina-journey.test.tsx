import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScaleDemoContext } from '../lib/scale-demo';
import { setupAnswersSchema, type SetupAnswers } from '../lib/scale-setup';
import ScaleSetupChatMode from '../legacy/ScaleSetupChatMode';

const ANA='11111111-1111-4111-8111-111111111111',BRUNO='22222222-2222-4222-8222-222222222222';
function mount(initial:SetupAnswers, saveOk=true){
  const save=vi.fn(async (_next:SetupAnswers,_step:number,_confirmed?:boolean)=>saveOk);
  const create=vi.fn(async (_names:string[])=>[ANA,BRUNO]);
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
    send('Sou uma padaria, abro de segunda a sexta das 6h às 18h, jornada 40h, semana a semana, equipe: Ana, Bruno');
    await waitFor(()=>expect(save).toHaveBeenCalled(),{timeout:5000});
    expect(create).toHaveBeenCalledWith(['Ana','Bruno']);
    const [saved,step,confirmed]=save.mock.calls[0]!;
    expect(saved.segment).toBe('padaria');
    expect(saved.operating_days).toEqual([0,1,2,3,4]);
    expect(saved.weekly_minutes).toBe(2400);
    expect(saved.planning_mode).toBe('week');
    expect(saved.employee_ids).toEqual([ANA,BRUNO]);
    expect(saved.employee_shifts[ANA]?.length).toBeGreaterThan(0);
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
