import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { readScaleDraft, scaleDraftKey } from '../lib/scale/draft-recovery';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { createScaleDemoContext } from '../lib/scale-demo';
import { analyzePlan, type StoredPlan } from '../lib/scale-planning';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import { optimizeScaleStrategically } from '../lib/scale-strategy';
import { calculateStrategicInWorker } from '../lib/scale-monthly-client';
import ScalePlanningTab from '../legacy/ScalePlanningTab';
import { apiFetch } from '../legacy/lib/api';

vi.mock('../legacy/lib/api', () => ({ apiFetch: vi.fn(() => { throw new Error('A prévia não deve chamar a API'); }) }));
vi.mock('../legacy/ScaleCctImporter', () => ({ ScaleCctImporter: () => null }));
vi.mock('../lib/scale-monthly-client', () => ({
  calculateMonthlyInWorker: vi.fn(async (month: string, context: ReturnType<typeof createScaleDemoContext>, variation: number, _signal: AbortSignal, progress: (week: number, total: number) => void, storedPlans: StoredPlan[] = []) =>
    generateMonthlyPlan(month, context, variation, progress, storedPlans)),
  calculateStrategicInWorker: vi.fn(async (monday: string, context: ReturnType<typeof createScaleDemoContext>, variation: number) => optimizeScaleStrategically(monday, context, {variation})),
}));

const readOnlyMock = async (url: string, init?: RequestInit) => {
  if (!init?.method && url.includes('planning_month=')) return new Response(JSON.stringify({data:{context:{...createScaleDemoContext(),launchCutoffPublicationReady:true},plans:[]}}));
  throw new Error('A prévia não deve gravar na API');
};
vi.mocked(apiFetch).mockImplementation(readOnlyMock);
afterEach(() => { cleanup(); vi.mocked(apiFetch).mockReset(); vi.mocked(apiFetch).mockImplementation(readOnlyMock); });
describe('Geração mensal e teste sem publicação', () => {
  it('gera dezembro com os dois horários, intervalos, 5 dias de trabalho e 2 folgas por semana', () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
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
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    expect(await screen.findByRole('button', { name: 'Salvar Proposta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar Escala' })).toBeTruthy();
    expect(published).not.toHaveBeenCalled();
    expect(screen.getAllByRole('columnheader').some(header => header.textContent?.includes('Colaborador / Resumo'))).toBe(true);
    client.clear();
  }, 30_000);
  it('orienta a conclusão e só salva/publica após confirmação explícita', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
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
  it('notifica somente depois de confirmar todas as semanas e mantém a publicação se o envio falhar', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['scale-planning','company-test','unit-test'],{context,plans:[]});
    const order:string[]=[];
    const published=vi.fn();
    vi.mocked(apiFetch).mockImplementation(async (url,init)=>{
      if(init?.method==='POST'){
        const body=JSON.parse(String(init.body));
        if(url==='/scale/notify-published'){
          expect(body.confirmed).toBe(true);
          expect(body.pending_only).toBe(false);
          order.push('notify');
          return new Response(JSON.stringify({error:'Conecte o WhatsApp'}),{status:400});
        }
        order.push(body.action);
        return new Response(JSON.stringify({data:{}}));
      }
      return new Response(JSON.stringify({data:{context,plans:[]}}));
    });
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published}/></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:/Gerar Escala 5x2 de/}));
    fireEvent.click(await screen.findByRole('button',{name:'Publicar Escala'}));
    expect(order).toEqual([]);
    fireEvent.click(screen.getByRole('button',{name:'Publicar e notificar equipe'}));
    expect(await screen.findByText(/Escala publicada. Envio ao WhatsApp não confirmado: Conecte o WhatsApp/)).toBeTruthy();
    expect(order.at(-1)).toBe('notify');
    expect(order.slice(0,-1).length).toBeGreaterThan(0);
    expect(order.slice(0,-1).every(action=>action==='publish')).toBe(true);
    expect(screen.getByText('Escala publicada com sucesso')).toBeTruthy();
    expect(published).toHaveBeenCalledTimes(1);
    client.clear();
  }, 30_000);
  it('não notifica se a publicação falhar e identifica a semana recusada', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['scale-planning','company-test','unit-test'],{context,plans:[]});
    const published=vi.fn();
    const posts:string[]=[];
    vi.mocked(apiFetch).mockImplementation(async (url,init)=>{
      if(init?.method==='POST'){
        posts.push(url);
        return new Response(JSON.stringify({error:'Banco recusou a operação'}),{status:400});
      }
      return new Response(JSON.stringify({data:{context,plans:[]}}));
    });
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published}/></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:/Gerar Escala 5x2 de/}));
    fireEvent.click(await screen.findByRole('button',{name:'Publicar Escala'}));
    fireEvent.click(screen.getByRole('button',{name:'Publicar e notificar equipe'}));
    expect((await screen.findAllByText(/Semana de .*Banco recusou a operação/)).length).toBeGreaterThan(0);
    expect(posts).toEqual(['/scale/planning']);
    expect(published).not.toHaveBeenCalled();
    client.clear();
  }, 30_000);
  it('does not publish when the manager leaves before confirming publication', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: /Gerar Escala 5x2 de/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar Escala' }));
    expect(screen.getByRole('button', { name: 'Confirmar Publicação' })).toBeTruthy();
    expect(vi.mocked(apiFetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    cleanup();
    expect(published).not.toHaveBeenCalled();
    expect(vi.mocked(apiFetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    client.clear();
  }, 30_000);
  it('allows the manager to resume a saved week instead of creating another draft', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    context.answers.planning_mode = 'week';
    context.answers.planning_week = '2026-12-21';
    const month = generateMonthlyPlan('2026-12', context, 0);
    const summary = month.weeklySummaries['2026-12-21']!;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [{
      id: 'draft-1', period_start: '2026-12-21', status: 'draft', version: 3, setup_version: context.setup_version,
      assignments: summary.assignments, summary, created_at: '',
    }] });
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={vi.fn()} /></QueryClientProvider>);
    expect((await screen.findByRole('button', { name: 'Gerar Sugestão Semanal' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retomar rascunho salvo' }));
    expect(await screen.findByRole('button', { name: 'Salvar Proposta' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Gerar outra sugestão' }) as HTMLButtonElement).disabled).toBe(false);
    expect(vi.mocked(apiFetch).mock.calls.some(([,init])=>init?.method==='POST')).toBe(false);
    client.clear();
  }, 30_000);
  it('shows the understaffed weekly proposal, allows saving and blocks publication', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    context.answers.planning_mode = 'week';
    context.answers.planning_week = '2026-12-21';
    const complete = generateMonthlyPlan('2026-12', context, 0).weeklySummaries['2026-12-21']!;
    context.answers.coverage = context.answers.coverage.map(row => ({...row, minimum: 20, ideal: 20}));
    const summary = analyzePlan(complete.assignments, '2026-12-21', context);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    vi.mocked(apiFetch).mockImplementation(async (_url, init) => new Response(JSON.stringify({
      data: init?.method === 'POST' ? { summary, context, setup_version: context.setup_version } : { context, plans: [] },
    }), {status: 200}));
    const published = vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Sugestão Semanal' }));
    expect(await screen.findByText('Proposta com cobertura pendente.')).toBeTruthy();
    expect((screen.getByRole('button', {name: 'Salvar Proposta'}) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', {name: 'Publicar Escala'}) as HTMLButtonElement).disabled).toBe(true);
    const actions=screen.getByRole('region',{name:'Ações da proposta'});
    expect(actions).toHaveTextContent('Publicação bloqueada');
    expect(actions.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
    const quickLink=screen.getByRole('button',{name:'Ver pendências'});
    fireEvent.click(quickLink);
    expect(screen.getByText(/Ver \d+ pendência\(s\)/).closest('details')).toHaveAttribute('open');

    expect(published).not.toHaveBeenCalled();
    client.clear();
  }, 30_000);
  it('preserva a data escolhida e mantém a semana de referência para cálculo', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    context.answers.planning_mode = 'week';
    context.answers.planning_week = '2026-12-23';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['scale-planning', 'company-test', 'unit-test'], { context, plans: [] });
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={vi.fn()} /></QueryClientProvider>);
    const date = await screen.findByLabelText('Data de referência da semana') as HTMLInputElement;
    expect(date.value).toBe('2026-12-23');
    fireEvent.change(date, { target: { value: '2027-01-01' } });
    expect(date.value).toBe('2027-01-01');
    expect(screen.getByText(/28\/12 a 03\/01\/2027/)).toBeTruthy();
    fireEvent.change(date, { target: { value: '' } });
    expect(date.value).toBe('2027-01-01');
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: '2026-12-15' } });
    expect(date.value).toBe('2027-01-01');
    fireEvent.click(screen.getByRole('button', {name:'Mês inteiro'}));
    expect(screen.getByLabelText('Escolher mês da escala')).toHaveValue('2027-01');
    client.clear();
  });
  it('permite testar pelo botão com dados fictícios sem mostrar controles de publicação', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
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
  it('executa otimização estratégica com a interface responsiva e cancelamento sem publicação', async () => {
    const context=createScaleDemoContext();
    const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['scale-planning','company-test','unit-test'],{context,plans:[]});
    vi.mocked(calculateStrategicInWorker).mockImplementationOnce((_monday,_context,_variation,signal)=>new Promise((_resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(new DOMException('Cancelado','AbortError')),{once:true});
    }));
    const published=vi.fn();
    render(<QueryClientProvider client={client}><ScalePlanningTab companyId="company-test" unitId="unit-test" onPublished={published}/></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:'Otimizar com a equipe atual'}));
    expect(await screen.findByText('Simulando alternativas com a equipe atual…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Cancelar cálculo'}));
    expect(await screen.findByRole('button',{name:'Otimizar com a equipe atual'})).toBeTruthy();
    expect(published).not.toHaveBeenCalled();
    expect(vi.mocked(apiFetch).mock.calls.some(([,init])=>init?.method==='POST')).toBe(false);
    client.clear();
  });
});


describe('Salvamento automático da proposta', () => {
  it('recupera um rascunho após reabrir a tela e só grava no servidor por opção do gestor', async () => {
    const context = {...createScaleDemoContext(),launchCutoffPublicationReady:true};
    const client = new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['scale-planning','company-autosave','unit-autosave'],{context,plans:[]});
    const requests:Record<string,unknown>[] = [];
    vi.mocked(apiFetch).mockImplementation(async (_url,init)=>{
      if(init?.method==='POST') {
        requests.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({data:{id:"11111111-1111-4111-8111-111111111111"}}));
      }
      return new Response(JSON.stringify({data:{context,plans:[]}}));
    });
    const key=scaleDraftKey('gestor-autosave','company-autosave','unit-autosave');
    const published=vi.fn();
    localStorage.removeItem(key!);
    const page=()=> <QueryClientProvider client={client}><ScalePlanningTab companyId="company-autosave" unitId="unit-autosave" userId="gestor-autosave" onPublished={published}/></QueryClientProvider>;
    try {
      const first=render(page());
      fireEvent.click(screen.getByRole('button',{name:/Gerar Escala 5x2 de/}));
      await screen.findByRole('button',{name:'Salvar Proposta'}, {timeout:10000});
      await waitFor(()=>expect(readScaleDraft(key)?.assignments.length).toBeGreaterThan(0));
      expect(screen.getByText('Cálculo concluído')).toBeTruthy();
      expect(requests).toHaveLength(0);
      first.unmount();
      render(page());
      fireEvent.click(await screen.findByRole('button',{name:'Recuperar proposta'}));
      await screen.findByRole('button',{name:'Salvar Proposta'});
      expect(requests).toHaveLength(0);
      fireEvent.click(screen.getByLabelText('Salvar automaticamente no servidor'));
      await screen.findByText(/Salva no servidor às/,{}, {timeout:10000});
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.every(r=>r['action']==='save'&&r['confirmed']===true)).toBe(true);
      expect(published).not.toHaveBeenCalled();
      expect(readScaleDraft(key)).toBeNull();
    } finally {
      localStorage.removeItem(key!);
      client.clear();
    }
  }, 30_000);
});
