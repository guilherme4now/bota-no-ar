import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ScaleOperationEditor from '@/legacy/ScaleOperationEditor';
import ScalePlanningTab from '@/legacy/ScalePlanningTab';
import ScaleSetupFields from '@/legacy/ScaleSetupFields';
import ScaleSetupWizard from '@/legacy/ScaleSetupWizard';
import { BUSINESS_SEGMENTS } from '@/lib/scale-segments';
import { createScaleDemoContext } from '@/lib/scale-demo';
import { apiFetch } from '@/legacy/lib/api';
import type { SetupConfig } from '@/lib/scale-setup';

vi.mock('@/legacy/lib/api',()=>({apiFetch:vi.fn()}));
vi.mock('@/legacy/ScaleCctImporter',()=>({ScaleCctImporter:()=>null}));
const c=createScaleDemoContext();
const setup:SetupConfig={id:'setup',company_id:'company',unit_id:'unit',status:'completed',step:4,version:7,answers:c.answers};
const api=vi.mocked(apiFetch);
function client(){return new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});}
function editor(response:Response=Response.json({data:{...setup,version:8}})){
  const onClose=vi.fn(),onSaved=vi.fn();
  api.mockImplementation(async (_url,init)=>init?.method==='POST'?response:Response.json({data:setup}));
  render(<QueryClientProvider client={client()}><ScaleOperationEditor companyId="company" unitId="unit" onClose={onClose} onSaved={onSaved}/></QueryClientProvider>);
  return {onClose,onSaved};
}
afterEach(()=>{cleanup();api.mockReset();});

describe('Edição direta da operação',()=>{
  it('atualiza horário manualmente, preserva IDs, cobertura e vínculos e salva como configuração concluída',async()=>{
    const {onSaved}=editor();
    const entry=await screen.findByLabelText('Entrada do turno 1');
    expect(screen.getByRole('button',{name:'Salvar horários e setores'})).toBeDisabled();
    fireEvent.change(entry,{target:{value:'07:00'}});
    fireEvent.click(screen.getByRole('button',{name:'Salvar horários e setores'}));
    await waitFor(()=>expect(onSaved).toHaveBeenCalledOnce());
    const write=api.mock.calls.find(([,init])=>init?.method==='POST')!;
    expect(write[0]).toBe('/scale/setup');
    const payload=JSON.parse(String(write[1]?.body));
    expect(payload).toMatchObject({company_id:'company',unit_id:'unit',version:7,confirmed:true,step:4});
    expect(payload.answers.shifts[0]).toEqual({...setup.answers.shifts[0],start:'07:00'});
    expect(payload.answers.coverage).toEqual(setup.answers.coverage);
    expect(payload.answers.employee_shifts).toEqual(setup.answers.employee_shifts);
    expect(payload.answers.rest_mode).toBe(setup.answers.rest_mode);
  });
  it('permite mudar segmento sem aplicar sugestões e conserva alterações ao navegar',async()=>{
    const {onSaved}=editor();
    fireEvent.change(await screen.findByLabelText('Entrada do turno 1'),{target:{value:'07:00'}});
    fireEvent.click(screen.getByRole('button',{name:'Funcionamento'}));
    const select=screen.getByLabelText('Segmento da empresa') as HTMLSelectElement;
    const bakery=Array.from(select.options).find(o=>o.textContent?.includes('Padaria'))!;
    fireEvent.change(select,{target:{value:bakery.value}});
    fireEvent.click(screen.getByRole('button',{name:'Setores e turnos'}));
    expect(screen.getByLabelText('Entrada do turno 1')).toHaveValue('07:00');
    fireEvent.click(screen.getByRole('button',{name:'Salvar horários e setores'}));
    await waitFor(()=>expect(onSaved).toHaveBeenCalledOnce());
    const payload=JSON.parse(String(api.mock.calls.find(([,i])=>i?.method==='POST')![1]?.body));
    expect(payload.answers.segment).toBe(bakery.value);
    expect(payload.answers.shifts[0].id).toBe(setup.answers.shifts[0]!.id);
    expect(payload.answers.daily_minutes).toBe(setup.answers.daily_minutes);
  });
  it('não grava ao cancelar nem perde a edição quando outra janela alterou a versão',async()=>{
    const {onClose,onSaved}=editor(Response.json({error:'Esta configuração mudou em outra janela.'},{status:409}));
    fireEvent.change(await screen.findByLabelText('Entrada do turno 1'),{target:{value:'07:00'}});
    fireEvent.click(screen.getByRole('button',{name:'Salvar horários e setores'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('mudou em outra janela');
    expect(screen.getByLabelText('Entrada do turno 1')).toHaveValue('07:00');
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Voltar ao planejamento'}));
    fireEvent.click(screen.getByRole('button',{name:'Descartar'}));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(1);
  });
  it('abre o editor em portal a partir do planejamento sem navegar para a configuração guiada',async()=>{
    api.mockImplementation(async(url)=>url.includes('/scale/setup')?Response.json({data:setup}):Response.json({data:{context:c,plans:[]}}));
    const qc=client();qc.setQueryData(['scale-planning','company','unit'],{context:c,plans:[]});
    const onOpenSetup=vi.fn();
    const {container}=render(<QueryClientProvider client={qc}><ScalePlanningTab companyId="company" unitId="unit" onPublished={vi.fn()} onOpenSetup={onOpenSetup}/></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:'Editar horários e setores'}));
    await screen.findByLabelText('Entrada do turno 1');
    const dialog=screen.getByRole('dialog',{name:'Horários e setores'});
    expect(container.contains(dialog)).toBe(false);
    expect(onOpenSetup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Voltar ao planejamento'}));
    expect(screen.queryByRole('dialog',{name:'Horários e setores'})).not.toBeInTheDocument();
  });
  it('fecha a configuração concluída sem convertê-la em rascunho quando nada foi editado',async()=>{
    const onClose=vi.fn();
    api.mockImplementation(async(url)=>Response.json({data:url.includes('/scale/crm')?[]:setup}));
    render(<QueryClientProvider client={client()}><ScaleSetupWizard companyId="company" unitId="unit" companyName="Padaria" initialMode="visual" onComplete={vi.fn()} onClose={onClose}/></QueryClientProvider>);
    const close=await screen.findAllByRole('button',{name:'Salvar e sair'});
    fireEvent.click(close[0]!);
    await waitFor(()=>expect(onClose).toHaveBeenCalledOnce());
    expect(api.mock.calls.some(([,init])=>init?.method==='POST')).toBe(false);
  });
  it('não substitui os horários ao clicar no segmento atual e exige confirmação ao sincronizar sugestões',()=>{
    const onChange=vi.fn();
    render(<ScaleSetupFields step={0} answers={{...setup.answers, segment:'geral'}} employees={[]} onChange={onChange} onCrm={vi.fn()} onPreference={vi.fn()}/>);
    const current=screen.getByText(BUSINESS_SEGMENTS['geral']!.name,{exact:true});
    fireEvent.click(current);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:/Sincronizar Sugestões/}));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Manter minha configuração atual'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Manter minha configuração atual'}));
    expect(onChange).not.toHaveBeenCalled();
  });
});

it('aumenta somente a referência da unidade para 42h sem modificar um contrato individual de 40h',async()=>{
  const emp=c.employees[0]!;
  const specific={...setup,answers:{...setup.answers,daily_minutes:480,weekly_minutes:2400,employees_config:{[emp.id]:{sector:'Atendimento',regime:'5x2_8h' as const,daily_hours:8,weekly_hours:40}}}};
  const saved=vi.fn();
  api.mockImplementation(async (_url,init)=>Response.json({data:init?.method==='POST'?{...specific,version:8}:specific}));
  render(<QueryClientProvider client={client()}><ScaleOperationEditor companyId="company" unitId="unit" onClose={vi.fn()} onSaved={saved}/></QueryClientProvider>);
  await screen.findByLabelText('Entrada do turno 1');
  fireEvent.click(screen.getByRole('button',{name:'Funcionamento'}));
  fireEvent.click(screen.getByRole('button',{name:'Usar 42h como referência'}));
  fireEvent.click(screen.getByRole('button',{name:'Salvar horários e setores'}));
  await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
  const payload=JSON.parse(String(api.mock.calls.find(([,i])=>i?.method==='POST')![1]?.body));
  expect(payload.answers).toMatchObject({daily_minutes:504,weekly_minutes:2520,employees_config:specific.answers.employees_config,shifts:specific.answers.shifts});
});


it('permite optar por 40h explicitamente no planejamento sem modificar os contratos nem turnos',async()=>{
  const emp=c.employees[0]!;
  const specific={...setup,answers:{...setup.answers,daily_minutes:504,weekly_minutes:2520,employees_config:{[emp.id]:{sector:'Atendimento',regime:'5x2_8h24' as const,daily_hours:8.4,weekly_hours:42}}}};
  const saved=vi.fn();
  api.mockImplementation(async (_url,init)=>Response.json({data:init?.method==='POST'?{...specific,version:8}:specific}));
  render(<QueryClientProvider client={client()}><ScaleOperationEditor companyId="company" unitId="unit" initialPage="hours" onClose={vi.fn()} onSaved={saved}/></QueryClientProvider>);
  const option=await screen.findByRole('button',{name:'Optar por 40h'});
  expect(option).toHaveAttribute('aria-pressed','false');
  fireEvent.click(option);
  expect(option).toHaveAttribute('aria-pressed','true');
  expect(api.mock.calls.some(([,i])=>i?.method==='POST')).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'Salvar horários e setores'}));
  await waitFor(()=>expect(saved).toHaveBeenCalledOnce());
  const payload=JSON.parse(String(api.mock.calls.find(([,i])=>i?.method==='POST')![1]?.body));
  expect(payload.answers).toMatchObject({daily_minutes:480,weekly_minutes:2400,employees_config:specific.answers.employees_config,shifts:specific.answers.shifts});
});
