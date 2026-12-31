import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ScaleCrmTab from '../legacy/ScaleCrmTab';
import { setupAnswersSchema } from '../lib/scale-setup';
import { SCALE_REGIME_HOURS } from '../legacy/lib/scaleCrm';

const mockApiFetch = vi.fn();
vi.mock('../legacy/lib/api', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }));
vi.mock('../legacy/ScaleSmartImport', () => ({ ScaleSmartImport: () => null }));
vi.mock('../legacy/PlatformWhatsAppTab', () => ({ default: () => null }));
const companyId = '11111111-1111-4111-8111-111111111111';
const unitId = '22222222-2222-4222-8222-222222222222';
const employeeId = '33333333-3333-4333-8333-333333333333';

describe('Employee tab round trip', () => {
  it('reopens the saved non-default regime, custom hours and sex even when CRM notes start stale', async () => {
    let answers = setupAnswersSchema.parse({
      sectors:['Portaria'],jobs:['Porteiro'],
      employee_ids:[employeeId],
      employees_config:{[employeeId]:{sector:'Portaria',regime:'custom',weekly_hours:24,daily_hours:8}},
      unit_rules:{sex:{[employeeId]:'F'}},
    });
    let notes = '[Setor: Geral] [Escala: 5x2_8h24] [Sexo: N]';
    let version = 1;
    const saved: Record<string, unknown>[] = [];
    mockApiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if(path.startsWith('/scale/crm?')) return Response.json({data:[{
        id:employeeId,display_name:'Pessoa QA',job_title:'Porteiro',phone:null,active:true,
        scale_crm_records:[{stage:'active',notes,follow_up_at:null}],
      }]});
      if(path.startsWith('/scale/setup?')) return Response.json({data:{id:'44444444-4444-4444-8444-444444444444',company_id:companyId,unit_id:unitId,step:4,status:'completed',version,answers}});
      if(path==='/scale/crm' && init?.method==='POST'){
        const body = JSON.parse(String(init.body));
        saved.push(body);
        notes = body.notes;
        const hours = body.regime==='custom' ? {weekly_hours:body.weekly_hours,daily_hours:body.daily_hours} : SCALE_REGIME_HOURS[body.regime]!;
        answers = setupAnswersSchema.parse({...answers, employees_config:{[employeeId]:{...hours,regime:body.regime,sector:body.sector}},unit_rules:{sex:{[employeeId]:body.sex}}});
        version++;
        return Response.json({data:employeeId});
      }
      throw new Error('Unexpected path: '+path);
    });
    const qc = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={qc}><ScaleCrmTab companyId={companyId} unitId={unitId}/></QueryClientProvider>);
    await screen.findByText('Personalizada (24h/sem · 8h/dia)');
    const edit = async () => {
      fireEvent.click(screen.getByRole('button',{name:'Editar Pessoa QA'}));
      fireEvent.click(await screen.findByRole('button',{name:'Continuar para jornada'}));
    };
    const save = async () => {
      fireEvent.click(screen.getByRole('button',{name:'Revisar alterações'}));
      fireEvent.click(screen.getByRole('button',{name:'Confirmar e salvar'}));
      await waitFor(() => expect(screen.queryByRole('dialog',{name:'Ficha do funcionário'})).not.toBeInTheDocument());
    };
    await edit();
    expect(screen.getByLabelText(/Tipo de Escala/)).toHaveValue('custom');
    expect(screen.getByLabelText('Jornada semanal (h)')).toHaveValue(24);
    expect(screen.getByLabelText('Limite diário (h)')).toHaveValue(8);
    expect(screen.getByLabelText(/Sexo \(regras/)).toHaveValue('F');
    fireEvent.change(screen.getByLabelText(/Tipo de Escala/),{target:{value:'5x2_8h'}});
    fireEvent.change(screen.getByLabelText(/Sexo \(regras/),{target:{value:'M'}});
    await save();
    await screen.findByText('5x2 (40h)');
    await edit();
    expect(screen.getByLabelText(/Tipo de Escala/)).toHaveValue('5x2_8h');
    expect(screen.getByLabelText(/Sexo \(regras/)).toHaveValue('M');
    fireEvent.change(screen.getByLabelText(/Tipo de Escala/),{target:{value:'custom'}});
    fireEvent.change(screen.getByLabelText('Jornada semanal (h)'),{target:{value:'24'}});
    fireEvent.change(screen.getByLabelText('Limite diário (h)'),{target:{value:'8'}});
    fireEvent.change(screen.getByLabelText(/Sexo \(regras/),{target:{value:'F'}});
    await save();
    await screen.findByText('Personalizada (24h/sem · 8h/dia)');
    await edit();
    expect(screen.getByLabelText(/Tipo de Escala/)).toHaveValue('custom');
    expect(screen.getByLabelText('Jornada semanal (h)')).toHaveValue(24);
    expect(screen.getByLabelText('Limite diário (h)')).toHaveValue(8);
    expect(screen.getByLabelText(/Sexo \(regras/)).toHaveValue('F');
    expect(saved[0]).toMatchObject({regime:'5x2_8h',sex:'M'});
    expect(saved[1]).toMatchObject({regime:'custom',weekly_hours:24,daily_hours:8,sex:'F'});
  });
});
