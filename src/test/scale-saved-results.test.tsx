import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createScaleDemoContext } from '../lib/scale-demo';
import { makeAssignment, type StoredPlan } from '../lib/scale-planning';
import { savedMonthResults, SCALE_RESULTS_START } from '../lib/scale-saved-results';
import { handleScalePlanning } from '../server/edge/shared/scale-planning-api';
import type { SupabaseClient } from '@supabase/supabase-js';
import ScaleSavedResults from '../legacy/ScaleSavedResults';
import { apiFetch } from '../legacy/lib/api';
import { workspaceAreas } from '../lib/module-destinations';
import { searchWorkspace } from '../lib/workspace-search';

vi.mock('../legacy/lib/api', () => ({ apiFetch: vi.fn(() => { throw new Error('Use cached history'); }) }));
afterEach(cleanup);

const context = createScaleDemoContext();
function saved(monday: string, status: StoredPlan['status'], version: number, assignmentDate = monday): StoredPlan {
  const assignments = [makeAssignment(context.employees[0]!.id, context.answers.shifts[0]!, assignmentDate, context.timezone)];
  return { id: `${monday}-${version}`, period_start: monday, status, assignments, version, setup_version: 1, created_at: `${monday}T12:00:00Z`, summary: { assignments, coverage: [], preferences: [], issues: [], total_minutes: 504, coverage_percent: 100, context } };
}

describe('Resultados mensais já salvos', () => {
  it('prioriza publicação, inclui semanas de borda e não inventa folgas para semanas ausentes', () => {
    const result = savedMonthResults('2026-12', [saved('2026-11-30', 'published', 1), saved('2026-12-07', 'draft', 3), saved('2026-12-07', 'published', 2)]);
    expect(result.dates).toHaveLength(31);
    expect(result.weeks[0]?.monday).toBe('2026-11-30');
    expect(result.weeks[0]?.dates[0]).toBe('2026-12-01');
    expect(result.published).toBe(2);
    expect(result.drafts).toBe(0);
    expect(result.missing).toBe(3);
    expect(result.weeks[1]?.plan?.status).toBe('published');
  });
  it('recorta a consulta a partir de 16/12 sem excluir a semana de transição nem alterar os registros', () => {
    const historical = saved('2026-12-07', 'published', 1);
    const transition = saved('2026-12-14', 'published', 1, '2026-12-16');
    const plans = [historical, transition];
    const result = savedMonthResults('2026-12', plans, SCALE_RESULTS_START);
    expect(result.dates[0]).toBe('2026-12-16');
    expect(result.dates.at(-1)).toBe('2026-12-31');
    expect(result.dates).toHaveLength(16);
    expect(result.weeks.map(w => w.monday)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
    expect(result.published).toBe(1);
    expect(result.missing).toBe(2);
    expect(plans).toHaveLength(2);
    expect(savedMonthResults('2027-01', [], SCALE_RESULTS_START).dates).toHaveLength(31);
  });
  it('mostra horários e folgas da versão salva e informa quando ainda não existe escala', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-results', 'company', 'unit', '2026-12'], [saved('2026-12-14', 'published', 2, '2026-12-16'), saved('2026-12-21', 'draft', 1)]);
    render(<QueryClientProvider client={client}><ScaleSavedResults companyId="company" unitId="unit" timezone="America/Sao_Paulo" initialMonth="2026-12" onPlan={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByText('Minhas escalas')).toBeTruthy();
    expect(screen.getByLabelText('Tabela mensal de horários e folgas').closest('.scale-saved-print-area')).toBeTruthy();
    expect(screen.getByText('16/12/2026 a 31/12/2026 · 16 dias')).toBeTruthy();
    expect(screen.queryByText(/Semana 14\/12/)).toBeNull();
    expect(screen.getByLabelText('Mês das escalas salvas').getAttribute('min')).toBe('2026-12');
    expect(screen.getAllByText('08:00–17:24').length).toBe(2);
    expect(screen.getAllByText('Sem escala').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Folga').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Somente publicadas'));
    expect(screen.getAllByText('08:00–17:24')).toHaveLength(1);
    expect(screen.getAllByText('Proposta oculta')).toHaveLength(7);
    client.clear();
  });
  it('permite notificar a escala salva somente após confirmação e usa o período recortado',async()=>{
    const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['scale-results','company','unit','2026-12'],[saved('2026-12-14','published',2,'2026-12-16')]);
    vi.mocked(apiFetch).mockResolvedValueOnce(new Response(JSON.stringify({data:{message:'Escala enviada para 1 colaborador.'}})));
    render(<QueryClientProvider client={client}><ScaleSavedResults companyId="company" unitId="unit" timezone="America/Sao_Paulo" initialMonth="2026-12" onPlan={vi.fn()}/></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:'Notificar equipe no WhatsApp'}));
    expect(vi.mocked(apiFetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button',{name:'Confirmar envio pelo WhatsApp'}));
    expect(await screen.findByText('Escala enviada para 1 colaborador.')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith('/scale/notify-published',expect.objectContaining({method:'POST',body:JSON.stringify({company_id:'company',unit_id:'unit',period_start:'2026-12-16',period_end:'2026-12-31',confirmed:true,pending_only:false})}));
    client.clear();
  });
  it('consulta histórico do mês sem exigir configuração atual e permite apenas gestores', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const url = `https://app.test/scale/planning?company_id=${id}&unit_id=${id}&result_month=2026-12`;
    const denied = { rpc: async () => ({ data: false }), from: () => { throw new Error('Não deve consultar histórico'); } } as unknown as SupabaseClient;
    expect((await handleScalePlanning(new Request(url), denied, id)).status).toBe(403);
    const eq = vi.fn(() => chain), gte = vi.fn(() => chain), lte = vi.fn(() => chain);
    const chain = { select: () => chain, eq, is: () => chain, gte, lte, order: async () => ({ data: [saved('2026-12-07', 'published', 1)] }) };
    const client = { rpc: async () => ({ data: true }), from: vi.fn(() => chain) } as unknown as SupabaseClient;
    const response = await handleScalePlanning(new Request(url), client, id);
    expect(response.status).toBe(200);
    expect((await response.json()).data.plans).toHaveLength(1);
    expect(eq).toHaveBeenCalledWith('company_id', id); expect(eq).toHaveBeenCalledWith('unit_id', id);
    expect(gte).toHaveBeenCalledWith('period_start', '2026-11-30');
    expect(lte).toHaveBeenCalledWith('period_start', '2026-12-28');
  });
  it('permite localizar a escala pronta pela busca global', () => {
    const items = workspaceAreas([{ view: 'scale', label: 'Escala' }], true);
    expect(searchWorkspace(items, 'escala pronta').some(item => item.section === 'results')).toBe(true);
    expect(workspaceAreas([{ view: 'scale', label: 'Escala' }], false).some(item => item.section === 'results')).toBe(false);
  });
});
