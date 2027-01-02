import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ScaleModule from '../legacy/ScaleModule';
import ScaleWorkspaceRoute from '../legacy/ScaleWorkspaceRoute';
import { isFiscalReformQuestion } from '../server/edge/shared/fiscal-reform-context';

const mockApiFetch = vi.fn();
vi.mock('../legacy/lib/api', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('../legacy/ScaleSetupEntry', () => ({
  default: () => null,
}));

vi.mock('@/components/WhatsAppPhoneSimulator', () => ({
  WhatsAppPhoneSimulator: () => null,
}));

vi.mock('../legacy/AgentModule', () => ({
  default: ({ initialInput, initialContext, unitId, fiscalOnly }: { initialInput: string; initialContext: string; unitId?: string; fiscalOnly?: boolean }) =>
    <div data-testid="assistant-draft" data-context={initialContext} data-unit={unitId} data-fiscal-only={fiscalOnly}>{initialInput}</div>,
}));

const companyId = '11111111-1111-4111-8111-111111111111';
const unitA = { id: '22222222-2222-4222-8222-222222222221', company_id: companyId, name: 'Matriz Centro' };
const unitB = { id: '22222222-2222-4222-8222-222222222222', company_id: companyId, name: 'Filial Sul' };

function jsonRes(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(body),
  });
}

describe('ScaleModule — unit deletion & Próximas decisões overview', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    mockApiFetch.mockReset();
  });

  it('opens the tax reform bonus directly without invoking AI', async () => {
    mockApiFetch.mockImplementation((path: string) => jsonRes({ data: path.startsWith('/org/units') ? [unitA] : [] }));
    render(<ScaleWorkspaceRoute canAccessTax activeOrg={{ company_id: companyId, role: 'owner' }} initialSection='fiscal' />);
    expect(await screen.findByRole('region', { name: 'Orientação tributária' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Consultar reforma tributária' })).toBeTruthy();
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it.each([
    'Diagnóstico da minha empresa', 'Prazos e mudanças', 'Notas e cadastros',
    'Simular cenários', 'Consultar reforma tributária',
  ])('opens %s with a fiscal read-only draft, without invoking AI', async (label) => {
    mockApiFetch.mockImplementation((path: string) => jsonRes({ data: path.startsWith('/org/units') ? [unitA] : [] }));
    render(<ScaleWorkspaceRoute canAccessTax activeOrg={{ company_id: companyId, role: 'owner' }} initialSection="fiscal" />);
    const section = await screen.findByRole('region', { name: 'Orientação tributária' });
    const card = Array.from(section.querySelectorAll('button')).find(el => el.textContent?.startsWith(label));
    expect(card).toBeDefined();
    fireEvent.click(card!);
    const draft = await screen.findByTestId('assistant-draft');
    expect(draft).toHaveAttribute('data-context', 'escala');
    expect(draft).not.toHaveAttribute('data-unit');
    expect(draft).toHaveAttribute('data-fiscal-only', 'true');
    expect(isFiscalReformQuestion(draft.textContent || '')).toBe(true);
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('reports the active tab and honors repeated sidebar navigation', async () => {
    mockApiFetch.mockImplementation((path: string) => jsonRes({ data: path.startsWith('/org/units') ? [unitA] : [] }));
    const org = { company_id: companyId, role: 'owner' };
    const onSectionChange = vi.fn();
    const onOpenFiscal = vi.fn();
    const { rerender } = render(<ScaleWorkspaceRoute canAccessTax activeOrg={org} initialSection="fiscal" navigationRequest={1} onSectionChange={onSectionChange} onOpenFiscal={onOpenFiscal} />);
    await screen.findByRole('region', { name: 'Orientação tributária' });
    expect(onSectionChange).toHaveBeenLastCalledWith('fiscal');
    expect(screen.queryByLabelText('Selecionar empresa ou unidade')).toBeNull();
    rerender(<ScaleWorkspaceRoute canAccessTax activeOrg={org} initialSection="overview" navigationRequest={2} onSectionChange={onSectionChange} onOpenFiscal={onOpenFiscal} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir orientação tributária' }));
    expect(onOpenFiscal).toHaveBeenCalledOnce();
    await waitFor(() => expect(onSectionChange).toHaveBeenLastCalledWith('overview'));
    rerender(<ScaleWorkspaceRoute canAccessTax activeOrg={org} initialSection="fiscal" navigationRequest={3} onSectionChange={onSectionChange} onOpenFiscal={onOpenFiscal} />);
    await screen.findByRole('region', { name: 'Orientação tributária' });
    expect(onSectionChange).toHaveBeenLastCalledWith('fiscal');
    expect(screen.queryByLabelText('Selecionar empresa ou unidade')).toBeNull();
  });

  it('deletes the selected unit after confirmation and switches to the remaining unit', async () => {
    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith('/org/units') && (!init?.method || init.method === 'GET')) {
        return jsonRes({ data: [unitA, unitB] });
      }
      if (path.startsWith('/org/units') && init?.method === 'DELETE') {
        return jsonRes({ success: true, deleted_id: unitA.id });
      }
      return jsonRes({ data: [] });
    });

    render(
      <ScaleModule
        activeOrg={{ company_id: companyId, role: 'owner', companies: { id: companyId, name: 'Grupo Demo' } }}
      />,
    );

    const deleteBtn = await screen.findByRole('button', { name: /Excluir empresa\/unidade Matriz Centro/i });
    fireEvent.click(deleteBtn);

    expect(await screen.findByText('Excluir empresa/unidade?')).toBeTruthy();

    const confirmBtn = screen.getByRole('button', { name: /Excluir permanentemente/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        `/org/units?id=${encodeURIComponent(unitA.id)}&company_id=${encodeURIComponent(companyId)}`,
        { method: 'DELETE' },
      );
    });

    await waitFor(() => {
      const select = screen.getByLabelText('Selecionar empresa ou unidade') as HTMLSelectElement;
      expect(select.value).toBe(unitB.id);
    });
  });

  it('restores only the last authorized unit for this user and company after remount',async()=>{
    let currentUnits=[unitA,unitB];
    mockApiFetch.mockImplementation((path:string)=>jsonRes({data:path.startsWith('/org/units')?currentUnits:[]}));
    const org={company_id:companyId,role:'owner'};
    const first=render(<ScaleModule activeOrg={org} userId="manager-1"/>);
    const selector=await screen.findByLabelText('Selecionar empresa ou unidade');
    fireEvent.change(selector,{target:{value:unitB.id}});
    await waitFor(()=>expect((selector as HTMLSelectElement).value).toBe(unitB.id));
    first.unmount();
    const restored=render(<ScaleModule activeOrg={org} userId="manager-1"/>);
    await waitFor(()=>expect((screen.getByLabelText('Selecionar empresa ou unidade') as HTMLSelectElement).value).toBe(unitB.id));
    restored.unmount();
    const another=render(<ScaleModule activeOrg={org} userId="manager-2"/>);
    await waitFor(()=>expect((screen.getByLabelText('Selecionar empresa ou unidade') as HTMLSelectElement).value).toBe(unitA.id));
    another.unmount();
    currentUnits=[unitA];
    render(<ScaleModule activeOrg={org} userId="manager-1"/>);
    await waitFor(()=>expect((screen.getByLabelText('Selecionar empresa ou unidade') as HTMLSelectElement).value).toBe(unitA.id));
  });
  it('renders a clear daily overview and indicates the absence of returned pending items', async () => {
    mockApiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/org/units')) return jsonRes({ data: [unitA] });
      if (path.startsWith('/scale/employees')) {
        return jsonRes({ data: [{ id: 'emp-1', display_name: 'Maria Silva', active: true }] });
      }
      return jsonRes({ data: [] });
    });

    render(
      <ScaleModule
        activeOrg={{ company_id: companyId, role: 'manager', companies: { id: companyId, name: 'Grupo Demo' } }}
      />,
    );

    expect(await screen.findByText('Sua equipe hoje')).toBeTruthy();
    expect(screen.getByText('Equipe ativa')).toBeTruthy();
    expect(screen.getByText('Escalados hoje')).toBeTruthy();
    expect(screen.getByText('Nenhum pedido pendente ou alerta crítico retornado nesta consulta.')).toBeTruthy();
    expect(screen.getByRole('button', {name:'Gerar primeira escala'})).toBeTruthy();
  });
  it('does not report zero when an overview endpoint fails and allows retry', async () => {
    let failed = true;
    mockApiFetch.mockImplementation((path: string) => {
      if(path.startsWith('/org/units')) return jsonRes({data:[unitA]});
      if(path.startsWith('/scale/conflicts') && failed) return jsonRes({error:'offline'}, false, 503);
      return jsonRes({data:[]});
    });
    render(<ScaleModule activeOrg={{company_id:companyId,role:'manager',companies:{id:companyId,name:'Demo'}}}/>);
    expect(await screen.findByText('Não foi possível atualizar a visão da equipe. Nenhum indicador foi confirmado.')).toBeTruthy();
    expect(screen.queryByText('Alertas críticos')).toBeNull();
    failed = false;
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}));
    expect(await screen.findByText('Alertas críticos')).toBeTruthy();
  });
  it('shows a real agenda error instead of empty shifts and retries', async () => {
    let failed = true;
    mockApiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/org/units')) return jsonRes({data:[unitA]});
      if (path.startsWith('/scale/shifts') && failed) return jsonRes({error:'offline'},false,503);
      return jsonRes({data:[]});
    });
    render(<ScaleModule activeOrg={{company_id:companyId,role:'manager',companies:{id:companyId,name:'Demo'}}} initialSection="agenda" />);
    expect(await screen.findByText('Não foi possível confirmar os turnos da agenda. Tente novamente.')).toBeTruthy();
    expect(screen.queryByText('Nenhum turno registrado')).toBeNull();
    failed=false;
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}));
    await waitFor(()=>expect(screen.getAllByText('Nenhum turno registrado')).toHaveLength(7));
  });
  it('reports a conflict-query failure and retries instead of claiming the schedule is clear', async () => {
    let failed=true;
    mockApiFetch.mockImplementation((path:string) => {
      if(path.startsWith('/org/units'))return jsonRes({data:[unitA]});
      if(path.startsWith('/scale/conflicts'))return failed?jsonRes({error:'offline'},false,503):jsonRes({data:[],has_rules:true});
      return jsonRes({data:[]});
    });
    render(<ScaleModule activeOrg={{company_id:companyId,role:'manager',companies:{id:companyId,name:'Demo'}}} initialSection="conflicts" />);
    expect(await screen.findByText('Não foi possível verificar os conflitos.')).toBeTruthy();
    expect(screen.queryByText(/Nenhum conflito detectado/)).toBeNull();
    failed=false;
    fireEvent.click(screen.getByRole('button',{name:'Tentar novamente'}));
    expect(await screen.findByText(/Nenhum conflito detectado nesta consulta/)).toBeTruthy();
  });
  it('opens a read-only swap review and never posts a substitution', async () => {
    mockApiFetch.mockImplementation((path: string) => {
      if(path.startsWith('/org/units')) return jsonRes({data:[unitA]});
      if(path.startsWith('/scale/requests')) return jsonRes({data:[{id:'req',requester_employee_id:'1',target_shift_id:'a',request_type:'swap',status:'pending',scale_employees:{display_name:'João'}}]});
      if(path.startsWith('/scale/employees')) return jsonRes({data:[{id:'1',active:true,display_name:'João'},{id:'2',active:true,display_name:'Maria'}]});
      if(path.startsWith('/scale/shifts')) return jsonRes({data:[{id:'a',employee_id:'1',status:'published',starts_at:'2026-12-18T22:00:00Z',ends_at:'2026-12-19T05:00:00Z'}]});
      return jsonRes({data:[]});
    });
    render(<ScaleModule activeOrg={{company_id:companyId,role:'manager',companies:{id:companyId,name:'Demo'}}} initialSection="requests" />);
    fireEvent.click(await screen.findByRole('button',{name:'Revisar troca e possíveis substitutos'}));
    expect(await screen.findByText('Maria')).toBeTruthy();
    expect(screen.getByText(/troca direta da escala publicada está pausada/i)).toBeTruthy();
    expect(mockApiFetch.mock.calls.some((args)=>args[0]==='/scale/execute-swap')).toBe(false);
  });
});