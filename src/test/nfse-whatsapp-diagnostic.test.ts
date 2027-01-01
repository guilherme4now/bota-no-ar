import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectNfseWhatsappIntent, tryHandleNfseWhatsAppMessage } from '../server/edge/shared/nfse-agent-actions';
const { probe } = vi.hoisted(() => ({ probe: vi.fn() }));
vi.mock('../server/edge/shared/nfse-signer-client', () => ({ probeSigner: probe }));

describe('WhatsApp fiscal diagnostic (read-only, no emission)', () => {
  afterEach(() => vi.resetAllMocks());
  it('recognizes exact test command, checks authorized signer and uses only company scope', async () => {
    const eq = vi.fn().mockReturnThis();
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnThis(), eq, maybeSingle: vi.fn().mockResolvedValue({
      data: { environment: 'restricted', cert_cnpj: '11222333000181', cert_valid_until: '2027-06-01' }, error: null,
    }) });
    probe.mockResolvedValue({ status: 'verified', scope: 'restricted' });
    const result = await tryHandleNfseWhatsAppMessage({ from }, 'tenant-a', 'Teste fiscal');
    expect(result).toMatchObject({ handled: true, intent: 'diagnostic', readyToConfirm: false });
    expect(result.reply).toContain('somente homologação');
    expect(result.reply).toContain('Nenhuma nota foi emitida');
    expect(result.reply).not.toContain('11222333000181');
    expect(eq).toHaveBeenCalledWith('company_id', 'tenant-a');
    expect(from.mock.calls).toEqual([['nfse_company_configs']]);
    expect(probe).toHaveBeenCalledWith('restricted');
    expect(detectNfseWhatsappIntent('quero testar a escala')).toBe('none');
  });
  it('simulates a WhatsApp fiscal message without accessing company data, signing or issuing', async () => {
    const from = vi.fn(() => { throw new Error('must not access database'); });
    const result = await tryHandleNfseWhatsAppMessage({ from }, 'tenant-a', 'Simular nota de R$ 150 para Cliente Exemplo por limpeza residencial');
    expect(result).toMatchObject({handled:true,intent:'simulation',readyToConfirm:false});
    expect(result.reply).toContain('SEM VALOR FISCAL');
    expect(result.reply).toContain('071002');
    expect(result.reply).toContain('Nenhuma nota foi emitida');
    expect(from).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    expect(detectNfseWhatsappIntent('simular escala')).toBe('none');
  });
  it('reports invalid token rather than claiming readiness', async () => {
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({data: null,error: null}) });
    probe.mockResolvedValue({status:'unauthorized'});
    const result = await tryHandleNfseWhatsAppMessage({from}, 'tenant-b', 'diagnóstico fiscal');
    expect(result.reply).toContain('token não autorizado');
    expect(result.readyToConfirm).toBe(false);
  });
});
