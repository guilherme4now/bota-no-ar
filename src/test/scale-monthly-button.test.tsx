import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { createScaleDemoContext } from '../lib/scale-demo';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import ScalePlanningTab from '../legacy/ScalePlanningTab';
import ScaleSavedResults from '../legacy/ScaleSavedResults';
import { type StoredPlan } from '../lib/scale-planning';
import { apiFetch } from '../legacy/lib/api';

vi.mock('../legacy/lib/api', () => ({ apiFetch: vi.fn(() => { throw new Error('A prévia não deve chamar a API'); }) }));
vi.mock('../legacy/ScaleCctImporter', () => ({ ScaleCctImporter: () => null }));
vi.mock('../lib/scale-monthly-client', () => ({
  calculateMonthlyInWorker: vi.fn(async (month: string, context: ReturnType<typeof createScaleDemoContext>, variation: number, _signal: AbortSignal, progress: (week: number, total: number) => void) =>
    generateMonthlyPlan(month, context, variation, progress)),
}));

afterEach(() => { cleanup(); vi.mocked(apiFetch).mockReset(); vi.mocked(apiFetch).mockImplementation(() => { throw new Error('A prévia não deve chamar a API'); }); });
describe('Geração mensal e teste sem publicação', () => {
  it('gera dezembro com os dois horários, intervalos, 5 dias de trabalho e 2 folgas por semana', () => {
    const context = createScaleDemoContext();
    const progress = vi.fn();
    const result = generateMonthlyPlan('2026-12', context, 0, progress);
    expect(result.dates).toHaveLength(31);
    expect(result.overallCoveragePercent).toBe(100);
    expect(result.issues).toEqual([]);
    expect(progress).toHaveBeenCalledTimes(result.mondays.length);
    for (const week of Object.values(result.weeklySummaries)) {
      for (const employee of context.employees) {
        const rows = week.assignments.filter(a => a.employee_id === employee.id);
        expect(new Set(rows.map(a => a.date)).size).toBe(5);
        expect(rows.every(a => a.break_minutes === 60)).toBe(true);
        const shift = context.answers.shifts.find(sh => sh.id === rows[0]?.shift_id)!;
        expect(rows.every(a => formatInTimeZone(a.starts_at, context.timezone, 'HH:mm') === shift.start &&
          formatInTimeZone(a.ends_at, context.timezone, 'HH:mm') === shift.end)).toBe(true);
      }
    }
  }, 30_000);
  it('aciona o botão verde e exibe a proposta da equipe sem confirmar publicação', async () => {
    const context = createScaleDemoContext();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    expect(await screen.findByRole('button', { name: 'Salvar Proposta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar Escala' })).toBeTruthy();
    expect(published).not.toHaveBeenCalled();
    client.clear();
  }, 30_000);
  it('orienta a conclusão e só salva/publica após confirmação explícita', async () => {
    const context = createScaleDemoContext();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    const openResults = vi.fn();
    const requests: Record<string, unknown>[] = [];
    vi.mocked(apiFetch).mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') {
        requests.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: { context, plans: [] } }), { status: 200 });
    });
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} onOpenResults={openResults} /></QueryClientProvider>);
    expect(screen.getByText(/Etapa 3 de 5/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    const publishButton = await screen.findByRole('button', { name: 'Publicar Escala' });
    expect(screen.getByText(/Etapa 4 de 5/)).toBeTruthy();
    expect(requests).toHaveLength(0);
    fireEvent.click(publishButton);
    expect(requests).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Publicação' }));
    expect(await screen.findByText('Escala publicada com sucesso', {}, { timeout: 10_000 })).toBeTruthy();
    expect(screen.getByText(/Etapa 5 de 5/)).toBeTruthy();
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every(request => request['confirmed'] === true && request['action'] === 'publish')).toBe(true);
    expect(published).toHaveBeenCalledTimes(1);
    expect(openResults).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}$/));
    client.clear();
  }, 30_000);
  it('percorre geração, confirmação, publicação simulada, abertura do resultado e consulta após remontagem', async () => {
    const context = createScaleDemoContext();
    const persisted: StoredPlan[] = [];
    const calls: string[] = [];
    const createClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    vi.mocked(apiFetch).mockImplementation(async (url, init) => {
      calls.push(String(url));
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        if (body.action !== 'publish' || body.confirmed !== true) throw new Error('Publicação sem confirmação');
        if (persisted.some(plan => plan.period_start === body.period_start)) throw new Error('Publicação duplicada');
        persisted.push({
          id: 'test-' + body.period_start, period_start: body.period_start, status: 'published',
          assignments: body.assignments, version: 1, setup_version: body.setup_version,
          created_at: body.period_start + 'T12:00:00Z',
          summary: { assignments: body.assignments, context, coverage: [], preferences: [], issues: [], total_minutes: 0, coverage_percent: 100 },
        });
        return Response.json({ data: {} });
      }
      return Response.json({ data: { context, plans: persisted.slice() } });
    });
    const client = createClient();
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    function Journey() {
      const [month, setMonth] = useState('');
      return month ? <ScaleSavedResults companyId="company-test" unitId="unit-test" timezone={context.timezone} initialMonth={month} onPlan={() => setMonth('')} />
        : <ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={() => {}} onOpenResults={setMonth} />;
    }
    const view = render(<QueryClientProvider client={client}><Journey /></QueryClientProvider>);
    const month = (screen.getByLabelText('Escolher mês da escala') as HTMLSelectElement).value;
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar Escala' }));
    expect(persisted).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Publicação' }));
    expect(await screen.findByRole('heading', { name: 'Minhas escalas' }, { timeout: 15000 })).toBeTruthy();
    expect(await screen.findAllByText('08:00–17:24')).not.toHaveLength(0);
    expect(screen.getAllByText('12:00–21:24')).not.toHaveLength(0);
    expect(screen.getAllByText('Folga')).not.toHaveLength(0);
    expect(screen.queryByText('Sem escala')).toBeNull();
    expect(persisted.length).toBeGreaterThanOrEqual(4);
    expect(calls.some(url => url.includes('result_month=' + month))).toBe(true);
    expect(calls.some(url => url.includes('/notify-published'))).toBe(false);
    view.unmount(); client.clear();
    const freshClient = createClient();
    render(<QueryClientProvider client={freshClient}><ScaleSavedResults companyId="company-test" unitId="unit-test" timezone={context.timezone} initialMonth={month} onPlan={() => {}} /></QueryClientProvider>);
    expect(await screen.findAllByText('08:00–17:24')).not.toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Filtrar funcionário'), { target: { value: context.employees[1]!.id } });
    expect(screen.queryByText('08:00–17:24')).toBeNull();
    expect(screen.getAllByText('12:00–21:24')).not.toHaveLength(0);
    expect(screen.getAllByText('Folga')).not.toHaveLength(0);
    freshClient.clear();
  }, 30_000);
  it('permite testar pelo botão com dados fictícios sem mostrar controles de publicação', async () => {
    const context = createScaleDemoContext();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Testar com equipe fictícia' }));
    expect(await screen.findByRole('region', { name: 'Escala de teste' })).toBeTruthy();
    expect(screen.getAllByText('08:00–17:24 · 60 min intervalo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('12:00–21:24 · 60 min intervalo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Folga').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Publicar Escala' })).toBeNull();
    expect(published).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar teste' }));
    expect(screen.queryByRole('region', { name: 'Escala de teste' })).toBeNull();
    client.clear();
  });
});
