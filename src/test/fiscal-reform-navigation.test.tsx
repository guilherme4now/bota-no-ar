import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FiscalReformView from '@/legacy/FiscalReformView';
import AgentModule from '@/legacy/AgentModule';
import ScaleWorkspaceRoute from '@/legacy/ScaleWorkspaceRoute';
import { isFiscalReformQuestion } from '@/server/edge/shared/fiscal-reform-context';

const { mirror, reload, fetchStub, scaleMount } = vi.hoisted(() => ({
  mirror: vi.fn(async () => ({ connected: true, phone: 'test', messages: [] })),
  reload: vi.fn(),
  fetchStub: vi.fn(),
  scaleMount: vi.fn(),
}));

vi.mock('@/legacy/ScaleModule', () => ({
  default: ({ initialSection, onOpenFiscal }: { initialSection?: string; onOpenFiscal?: () => void }) => {
    scaleMount(initialSection);
    return <><h2>Escala 5x2</h2><button onClick={onOpenFiscal}>Abrir orientação tributária</button></>;
  },
}));
vi.mock('@tanstack/react-start', () => ({ useServerFn: () => mirror }));
vi.mock('@/lib/whatsapp/whatsapp-mirror.functions', () => ({ getMirroredWhatsAppMessages: vi.fn() }));
vi.mock('@/legacy/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) } },
}));
vi.mock('@/legacy/TokenBalanceModule', () => ({
  useTokenBalance: () => ({ balance: { balance_tokens: 100 }, loading: false, reload }),
}));

const org = { company_id: 'company-a', role: 'owner' };
const questions = ['Diagnóstico da minha empresa', 'Prazos e mudanças', 'Notas e cadastros', 'Simular cenários', 'Consultar reforma tributária'];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchStub);
  fetchStub.mockImplementation(async (url: string) => {
    if (url.endsWith('/agents')) return new Response(JSON.stringify({ data: [{ slug: 'test', category: 'support', display_name: 'Agente' }] }), { status: 200 });
    if (url.endsWith('/run-agent')) return new Response(JSON.stringify({ reply: 'Resposta de teste', tokens_used: 1 }), { status: 200 });
    if (url.endsWith('/me/usage')) return new Response(JSON.stringify({ summary: {} }), { status: 200 });
    if (url.endsWith('/me/subscription')) return new Response(JSON.stringify({ data: null }), { status: 200 });
    if (url.endsWith('/plans')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    throw new Error('Unexpected endpoint: ' + url);
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Reforma tributária independente da gestão da Escala', () => {
  it('abre a rota fiscal diretamente, sem montar a Escala, e permite retornar ao planejamento', async () => {
    const props = { activeOrg: org, canAccessTax: true, onSectionChange: vi.fn(), userId: 'test' };
    const { rerender } = render(<ScaleWorkspaceRoute {...props} initialSection="fiscal" />);
    expect(await screen.findByRole('heading', { name: 'Reforma tributária' })).toBeVisible();
    expect(scaleMount).not.toHaveBeenCalled();
    rerender(<ScaleWorkspaceRoute {...props} initialSection="planning" />);
    expect(await screen.findByRole('heading', { name: 'Escala 5x2' })).toBeVisible();
    expect(scaleMount).toHaveBeenLastCalledWith('planning');
    expect(screen.queryByRole('heading', { name: 'Reforma tributária' })).toBeNull();
  });

  it('não permite abrir a área fiscal pela URL para um colaborador ou sem acesso', async () => {
    const { rerender } = render(<ScaleWorkspaceRoute activeOrg={{ ...org, role: 'employee' }} canAccessTax={true} initialSection="fiscal" />);
    expect(await screen.findByRole('heading', { name: 'Escala 5x2' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Reforma tributária' })).toBeNull();
    rerender(<ScaleWorkspaceRoute activeOrg={org} canAccessTax={false} initialSection="fiscal" />);
    expect(screen.getByRole('heading', { name: 'Escala 5x2' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Reforma tributária' })).toBeNull();
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('abre sem unidade, sem carregar escala e sem executar consultas automaticamente', () => {
    const section = vi.fn();
    render(<FiscalReformView activeOrg={org} onSectionChange={section} />);
    expect(section).toHaveBeenCalledWith('fiscal');
    expect(screen.getByRole('heading', { name: 'Reforma tributária' })).toBeVisible();
    expect(screen.getByText('Inclusa no plano Escala 5x2')).toBeVisible();
    expect(screen.queryByLabelText('Selecionar empresa ou unidade')).toBeNull();
    expect(screen.getByRole('link', { name: 'Notícias oficiais do IBS' })).toHaveAttribute('href', 'https://www.cgibs.gov.br/noticias');
    expect(fetchStub).not.toHaveBeenCalled();
    expect(mirror).not.toHaveBeenCalled();
  });

  it.each(questions)('abre %s na própria página sem mudanças em escalas', async (label) => {
    render(<FiscalReformView activeOrg={org} onSectionChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(label) }));
    const input = await screen.findByRole('textbox', { name: 'Mensagem ao assistente' });
    expect(input).not.toHaveValue('');
    expect(screen.getByText('Tina · Reforma tributária')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Reforma tributária' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Resumo da escala 5x2' })).toBeNull();
    expect(screen.queryByTitle('Sincronizar mensagens do WhatsApp')).toBeNull();
    expect(mirror).not.toHaveBeenCalled();
    expect(fetchStub.mock.calls.every(([url]) => String(url).endsWith('/agents'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar consulta' }));
    expect(screen.queryByRole('textbox', { name: 'Mensagem ao assistente' })).toBeNull();
  });

  it('mantém até perguntas de continuação na rota de orientação fiscal sem unit_id', async () => {
    render(<FiscalReformView activeOrg={org} onSectionChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Consultar reforma tributária' }));
    const input = await screen.findByRole('textbox', { name: 'Mensagem ao assistente' });
    for (const question of ['Minha empresa é MEI', 'E quanto custa?', 'Altere minha escala']) {
      fireEvent.change(input, { target: { value: question } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar mensagem' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar mensagem' })).toBeDisabled());
      await waitFor(() => expect(screen.getAllByText('Resposta de teste').length).toBeGreaterThan(0));
      await waitFor(() => expect(input).toBeEnabled());
    }
    const requests = fetchStub.mock.calls.filter(([url]) => String(url).endsWith('/run-agent'))
      .map(([, options]) => JSON.parse(options.body));
    expect(requests).toHaveLength(3);
    for (const req of requests) {
      expect(req.module_context).toBe('escala');
      expect(req.unit_id).toBeUndefined();
      expect(req.message).toMatch(/^Reforma tributária:/);
      expect(isFiscalReformQuestion(req.message)).toBe(true);
    }
    expect(requests[1].message).toBe('Reforma tributária: E quanto custa?');
    expect(mirror).not.toHaveBeenCalled();
  });

  it('preserva os botões e a mensagem original do assistente normal da Escala', async () => {
    render(<AgentModule activeOrg={org} scaleOnly compact initialContext="escala" unitId="unit-a" initialInput="Organize as folgas" />);
    await screen.findByRole('button', { name: 'Resumo da escala 5x2' });
    expect(screen.queryByRole('button', { name: 'IBS e CBS' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar mensagem' }));
    await waitFor(() => expect(screen.getByText('Resposta de teste')).toBeVisible());
    const request = fetchStub.mock.calls.find(([url]) => String(url).endsWith('/run-agent'));
    expect(JSON.parse(request![1].body)).toMatchObject({ module_context: 'escala', unit_id: 'unit-a', message: 'Organize as folgas' });
    expect(mirror).toHaveBeenCalled();
  });
});
