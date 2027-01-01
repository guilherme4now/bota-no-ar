// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NfseConnectionDiagnostic } from '../legacy/NfseConnectionDiagnostic';
const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));
vi.mock('../legacy/lib/api', () => ({ nfseApiFetch: fetchApi }));
const id='11111111-1111-4111-8111-111111111111';
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe('connection UX', () => {
  it('checks signer separately without any certificate or CNPJ and diagnoses missing database and vault', async () => {
    fetchApi.mockResolvedValue(Response.json({signer_status:'verified',signer_scope:'restricted',vault_configured:false,config_readable:false,history_readable:true,company_configured:false,environment_compatible:true,checked_at:'2027-01-01T12:00:00Z',fiscal_submission:false}));
    render(<NfseConnectionDiagnostic companyId={id} onSimulation={vi.fn()}/>);
    fireEvent.click(screen.getByRole('button',{name:'Verificar conexão'}));
    expect(await screen.findByText('HTTPS e autenticação conferidos')).toBeTruthy();
    expect(screen.getByText('Chave de criptografia pendente')).toBeTruthy();
    expect(screen.getByText('Consulta indisponível')).toBeTruthy();
    expect(fetchApi).toHaveBeenCalledTimes(1);
    expect(fetchApi.mock.calls[0]?.[0]).toBe('/diagnostic?company_id='+id);
    expect(fetchApi.mock.calls[0]?.[1]).toMatchObject({method:'GET',cache:'no-store'});
    expect(fetchApi.mock.calls[0]?.[1]).not.toHaveProperty('body');
  });
  it('explains that an update is not published and directs users without a company to simulation', async () => {
    const action=vi.fn(); const {unmount}=render(<NfseConnectionDiagnostic companyId="" onSimulation={action}/>);
    expect((screen.getByRole('button',{name:'Verificar conexão'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'Experimentar sem CNPJ ou A1'}));
    expect(action).toHaveBeenCalledOnce(); expect(fetchApi).not.toHaveBeenCalled();
    unmount(); fetchApi.mockResolvedValue(new Response(null,{status:404}));
    render(<NfseConnectionDiagnostic companyId={id} onSimulation={action}/>);
    fireEvent.click(screen.getByRole('button',{name:'Verificar conexão'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Diagnóstico ainda não publicado');
  });
});
