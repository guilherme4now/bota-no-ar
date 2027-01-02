import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WhatsAppConnectWizard from '../legacy/WhatsAppConnectWizard';

const api = vi.hoisted(() => vi.fn());
vi.mock('../legacy/lib/api', () => ({ evolutionApiFetch: api }));
const org = { company_id: 'org-a', role: 'owner' };
const instance = { id: 'instance-a', connection_status: 'close' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const initial = (data: unknown = null) => json({ instance: data });
const open = () => json({ id: instance.id, status: 'open', phone_number: '5511999990000', welcome_status: 'sent' });
const qr = () => json({ qrcode_base64: 'data:image/png;base64,VEVTVA==', connected: false });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const calls = () => api.mock.calls.map(([path, options]) => [path, options?.method || 'GET']);
afterEach(() => { cleanup(); vi.useRealTimers(); api.mockReset(); });

describe('WhatsApp responsive connection panel', () => {
  it('opens troubleshooting on demand without calling the WhatsApp provider', async () => {
    api.mockResolvedValueOnce(initial());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('QR Code não funcionou?');
    expect(screen.getByRole('region', { name: 'Ajuda para conectar' })).toHaveTextContent('Não compartilhe seu QR Code.');
    click('QR Code não funcionou?');
    expect(screen.queryByRole('region', { name: 'Ajuda para conectar' })).toBeNull();
    expect(api).toHaveBeenCalledOnce();
  });

  it('shows personal instructions and no QR or provider mutation before explicit action', async () => {
    api.mockResolvedValueOnce(initial());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    expect(await screen.findByRole('button', { name: 'Gerar QR Code' })).toBeEnabled();
    expect(screen.getByText('Não conectado')).toBeVisible();
    expect(screen.getByText(/No Android, toque nos três pontos/)).toHaveTextContent('No iPhone');
    expect(screen.getByRole('list')).toHaveTextContent('Use o celular do seu WhatsApp pessoal');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(calls()).toEqual([['/api/evolution/instances?company_id=org-a&module_key=wallet', 'GET']]);
  });
  it('uses the same layout and distinct wording for the team module', async () => {
    api.mockResolvedValueOnce(initial());
    render(<WhatsAppConnectWizard activeOrg={org} moduleKey="scale" />);
    expect(await screen.findByText(/número responsável pela equipe/)).toBeVisible();
    expect(api.mock.calls[0]?.[0]).toContain('module_key=scale');
  });
  it('handles a missing organization without making an API call', () => {
    render(<WhatsAppConnectWizard activeOrg={{ company_id: '' }} />);
    expect(screen.getByText('Organização necessária')).toBeVisible();
    expect(api).not.toHaveBeenCalled();
  });
  it('only creates one instance and displays the actual returned QR after clicking', async () => {
    api.mockResolvedValueOnce(initial()).mockResolvedValueOnce(json({ instance }, 201)).mockResolvedValueOnce(qr());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    const image = await screen.findByRole('img', { name: 'QR Code para conectar o WhatsApp' });
    expect(image).toHaveAttribute('src', 'data:image/png;base64,VEVTVA==');
    expect(screen.getByText('Conexão pendente')).toBeVisible();
    expect(calls()).toEqual([
      ['/api/evolution/instances?company_id=org-a&module_key=wallet', 'GET'],
      ['/api/evolution/instances', 'POST'],
      ['/api/evolution/instances/instance-a/qrcode', 'GET'],
    ]);
    expect(JSON.parse(api.mock.calls[1]?.[1].body)).toEqual({ company_id: 'org-a', module_key: 'wallet' });
  });
  it('uses an existing instance, confirms connection and removes the QR', async () => {
    const onConnected = vi.fn();
    api.mockResolvedValueOnce(initial(instance)).mockResolvedValueOnce(qr()).mockResolvedValueOnce(open());
    render(<WhatsAppConnectWizard activeOrg={org} onConnected={onConnected} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    await screen.findByRole('img');
    click('Já escaneei, verificar conexão');
    expect(await screen.findByRole('heading', { name: 'WhatsApp conectado' })).toBeVisible();
    expect(screen.getByText(/Envio das boas-vindas aceito/)).toBeVisible();
    expect(screen.getByText('+5511999990000')).toBeVisible();
    expect(screen.queryByRole('img')).toBeNull();
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(calls().some(([, method]) => method === 'POST')).toBe(false);
  });
  it('recovers a failed initial query before exposing any QR generation', async () => {
    api.mockResolvedValueOnce(json({ error: 'Serviço indisponível' }, 503)).mockResolvedValueOnce(initial());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Serviço indisponível');
    expect(screen.queryByRole('button', { name: 'Gerar QR Code' })).toBeNull();
    click('Tentar novamente');
    expect(await screen.findByRole('button', { name: 'Gerar QR Code' })).toBeEnabled();
    expect(calls().every(([, method]) => method === 'GET')).toBe(true);
  });
  it('recovers QR failure using the existing instance, without creating another', async () => {
    api.mockResolvedValueOnce(initial(instance)).mockResolvedValueOnce(json({ error: 'QR indisponível' }, 503)).mockResolvedValueOnce(qr());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    expect(await screen.findByRole('alert')).toHaveTextContent('QR indisponível');
    click('Tentar novamente');
    expect(await screen.findByRole('img')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls().some(([, method]) => method === 'POST')).toBe(false);
  });
  it('checks existing connection status without issuing another QR and allows reconnection if closed', async () => {
    api.mockResolvedValueOnce(initial({ ...instance, connection_status: 'open', welcome_status: 'failed' }))
      .mockResolvedValueOnce(json({ id: instance.id, status: 'close' }));
    render(<WhatsAppConnectWizard activeOrg={org} />);
    expect(await screen.findByText(/Não conseguimos confirmar as boas-vindas/)).toBeVisible();
    click('Conferir conexão e boas-vindas');
    expect(await screen.findByRole('button', { name: 'Gerar QR Code' })).toBeEnabled();
    expect(calls().filter(([path]) => String(path).endsWith('/qrcode'))).toHaveLength(0);
  });
  it('waits for asynchronous QR generation and stops requests on confirmation', async () => {
    let status = 'connecting';
    api.mockImplementation(async (path: string) => path.includes('?') ? initial(instance) :
      path.endsWith('/status') ? json({ id: instance.id, status }) :
      path.endsWith('/qrcode') ? json({ qrcode_base64: null, connected: false }) : json({}, 500));
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    expect(await screen.findByRole('heading', { name: 'Preparando seu QR Code' })).toBeVisible();
    status = 'open';
    click('Já escaneei, verificar conexão');
    expect(await screen.findByRole('heading', { name: 'WhatsApp conectado' })).toBeVisible();
    expect(calls().filter(([path]) => String(path).endsWith('/qrcode'))).toHaveLength(1);
  });
  it('does not show a previous organization’s QR when switching scope', async () => {
    api.mockResolvedValueOnce(initial(instance)).mockResolvedValueOnce(qr()).mockResolvedValueOnce(initial());
    const { rerender } = render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    await screen.findByRole('img');
    rerender(<WhatsAppConnectWizard activeOrg={{ company_id: 'org-b' }} moduleKey="scale" />);
    expect(screen.queryByRole('img')).toBeNull();
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    expect(api.mock.calls.at(-1)?.[0]).toContain('company_id=org-b&module_key=scale');
  });
  it('polls automatically, fetches a delayed QR once and stops polling when connected', async () => {
    vi.useFakeTimers();
    const onConnected = vi.fn();
    api.mockResolvedValueOnce(initial(instance))
      .mockResolvedValueOnce(json({ qrcode_base64: null, connected: false }))
      .mockResolvedValueOnce(json({ id: instance.id, status: 'connecting' }))
      .mockResolvedValueOnce(qr())
      .mockResolvedValueOnce(open());
    await act(async () => { render(<WhatsAppConnectWizard activeOrg={org} onConnected={onConnected} />); });
    await act(async () => click('Gerar QR Code'));
    expect(screen.getByRole('heading', { name: 'Preparando seu QR Code' })).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole('img')).toBeVisible();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole('heading', { name: 'WhatsApp conectado' })).toBeVisible();
    const total = api.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(api).toHaveBeenCalledTimes(total);
    expect(onConnected).toHaveBeenCalledTimes(1);
  });
  it('recovers from an already created instance without a second POST', async () => {
    api.mockResolvedValueOnce(initial()).mockResolvedValueOnce(json({ error: 'Instância já existe' }, 409))
      .mockResolvedValueOnce(initial(instance)).mockResolvedValueOnce(qr());
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    expect(await screen.findByRole('img')).toBeVisible();
    expect(calls().filter(([, method]) => method === 'POST')).toHaveLength(1);
  });
  it('aborts a late QR response when leaving the organization', async () => {
    let finish!: (response: Response) => void;
    api.mockResolvedValueOnce(initial(instance)).mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(initial());
    const { rerender } = render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    const signal = api.mock.calls[1]?.[1].signal as AbortSignal;
    rerender(<WhatsAppConnectWizard activeOrg={{ company_id: 'org-b' }} />);
    expect(signal.aborted).toBe(true);
    await act(async () => finish(qr()));
    expect(await screen.findByRole('button', { name: 'Gerar QR Code' })).toBeEnabled();
    expect(screen.queryByRole('img')).toBeNull();
  });
  it('prevents duplicate actions during a pending QR request', async () => {
    let finish!: (response: Response) => void;
    api.mockResolvedValueOnce(initial(instance)).mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    render(<WhatsAppConnectWizard activeOrg={org} />);
    await screen.findByRole('button', { name: 'Gerar QR Code' });
    click('Gerar QR Code');
    const busy = screen.getByRole('button', { name: 'Gerando…' });
    expect(busy).toBeDisabled();
    fireEvent.click(busy);
    expect(calls()).toHaveLength(2);
    await act(async () => finish(qr()));
    expect(await screen.findByRole('img')).toBeVisible();
  });
});
