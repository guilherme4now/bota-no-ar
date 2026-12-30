import { describe, expect, it } from 'vitest';
import { certificateMatches, confirmedInvoice, confirmedCancellation, fiscalLayoutBlocked, validCompetence, invoiceResponseStatus } from '../lib/nfse-safety';
import { buildNfseWhatsappDraftReply } from '../server/edge/shared/nfse-agent-actions';
const key = '1'.repeat(50);
const dps = 'DPS' + '1'.repeat(42);
const xml = '<NFSe><infNFSe Id="NFS' + key + '"><nNFSe>123</nNFSe><DPS><infDPS Id="' + dps + '"/></DPS></infNFSe></NFSe>';
describe('fiscal safety regression', () => {
  it('does not authorize partial, mismatched or errored government replies', () => {
    expect(confirmedInvoice({ status: 201, chaveAcesso: key, nfseXml: xml }, dps)?.nfse_number).toBe('123');
    expect(confirmedInvoice({ status: 200, chaveAcesso: key }, dps)).toBeNull();
    expect(confirmedInvoice({ status: 200, nfseXml: xml }, dps)).toBeNull();
    expect(confirmedInvoice({ status: 200, chaveAcesso: key, nfseXml: xml, erros: [{ codigo: 'E' }] }, dps)).toBeNull();
    expect(confirmedInvoice({ status: 200, chaveAcesso: key, nfseXml: xml }, 'DPS' + '2'.repeat(42))).toBeNull();
  });
  it('requires a matching cancellation event rather than HTTP 2xx alone', () => {
    const event = '<evento><chNFSe>' + key + '</chNFSe><e101101><xDesc>Cancelamento</xDesc></e101101></evento>';
    expect(confirmedCancellation({ status: 200 }, key)).toBe(false);
    expect(confirmedCancellation({ status: 200, eventoXml: event }, '2'.repeat(50))).toBe(false);
    expect(confirmedCancellation({ status: 200, eventoXml: event }, key)).toBe(true);
    expect(confirmedCancellation({ status: 200, eventoXml: event, erros: [{ codigo: 'E' }] }, key)).toBe(false);
  });
  it('rejects missing certificate identity and invalid expiry', () => {
    const cnpj = '11222333000181', now = new Date('2026-12-30T12:00:00Z');
    expect(certificateMatches(cnpj, cnpj, '2027-01-01', now)).toBe(true);
    for (const id of [null, '', '99999999999999']) expect(certificateMatches(cnpj, id, '2027-01-01', now)).toBe(false);
    for (const exp of [null, 'invalid', '2026-12-01']) expect(certificateMatches(cnpj, cnpj, exp, now)).toBe(false);
  });
  it('uses Brasília date including the year boundary and invalid calendar days', () => {
    expect(fiscalLayoutBlocked('2026-12-30', new Date('2027-01-01T02:59:00Z'))).toBe(false);
    expect(fiscalLayoutBlocked('2026-12-30', new Date('2027-01-01T03:00:00Z'))).toBe(true);
    expect(fiscalLayoutBlocked('2027-01-01', new Date('2026-12-30T12:00:00Z'))).toBe(true);
    expect(validCompetence('2026-02-30', new Date('2026-12-30T12:00:00Z'))).toBe(false);
    expect(validCompetence('2026-12-31', new Date('2026-12-30T12:00:00Z'))).toBe(false);
  });
  it('does not authorize a pending or rejected idempotent request', () => {
    expect(invoiceResponseStatus('pending')).toBe(202);
    expect(invoiceResponseStatus('pending_reconciliation')).toBe(202);
    expect(invoiceResponseStatus('rejected')).toBe(409);
    expect(invoiceResponseStatus('authorized')).toBe(200);
  });
  it('does not claim a WhatsApp confirmation issued a note', () => {
    const reply = buildNfseWhatsappDraftReply('CONFIRMAR NF');
    expect(reply.handled).toBe(true);
    expect(reply.readyToConfirm).toBe(false);
    expect(reply.plainText).toContain('Nenhuma nota foi emitida');
  });
});
