import { describe, expect, it } from 'vitest';
import {
  buildClientWhatsappShareUrl,
  formatCpfCnpj,
  isValidCnpj,
  isValidCpf,
  parseNfseWhatsappMessage,
  suggestServiceFromDescription,
} from '../lib/nfse-whatsapp-parser';
import { buildNfseWhatsappDraftReply, isNfseWhatsappIntent } from '../server/edge/shared/nfse-agent-actions';

describe('NFS-e WhatsApp UX — CPF/CNPJ validation, natural-language parser & agent replies', () => {
  it('validates real Brazilian CPF and CNPJ check digits', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false);

    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('529.982.247-26')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);

    expect(formatCpfCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatCpfCnpj('52998224725')).toBe('529.982.247-25');
  });

  it('extracts value, taker, valid CNPJ, description and auto-suggests cTribNac from a natural WhatsApp message', () => {
    const parsed = parseNfseWhatsappMessage(
      'Emitir NF de R$ 450,00 para Clínica Central CNPJ 11.222.333/0001-81 por manutenção preventiva de equipamentos',
    );
    expect(parsed.readyToConfirm).toBe(true);
    expect(parsed.valueCents).toBe(45000);
    expect(parsed.takerName).toBe('Clínica Central');
    expect(parsed.takerTaxId).toBe('11222333000181');
    expect(parsed.takerTaxIdValid).toBe(true);
    expect(parsed.description).toBe('manutenção preventiva de equipamentos');
    expect(parsed.suggestedService.code).toBe('140101');
  });

  it('flags invalid CNPJ check digits and missing fields cleanly', () => {
    const badCnpj = parseNfseWhatsappMessage('Emitir NF de R$ 300 para Loja X CNPJ 11.222.333/0001-99 por consultoria');
    expect(badCnpj.readyToConfirm).toBe(false);
    expect(badCnpj.takerTaxIdValid).toBe(false);
    expect(badCnpj.missingFields.some((f) => f.includes('CPF/CNPJ válido'))).toBe(true);

    const incomplete = parseNfseWhatsappMessage('Emitir NF de 250 reais');
    expect(incomplete.readyToConfirm).toBe(false);
    expect(incomplete.valueCents).toBe(25000);
    expect(incomplete.missingFields.some((f) => f.includes('descrição'))).toBe(true);
  });

  it('maps common Portuguese service descriptions to national cTribNac codes', () => {
    expect(suggestServiceFromDescription('Consultoria empresarial mensal').code).toBe('170101');
    expect(suggestServiceFromDescription('Gestão de tráfego e marketing').code).toBe('170601');
    expect(suggestServiceFromDescription('Suporte técnico em servidor').code).toBe('010701');
  });

  it('builds plain-text WhatsApp agent confirmation reply and wa.me client share link', () => {
    expect(isNfseWhatsappIntent('Emitir NF de R$ 1.200,00 para Padaria Sol por consultoria')).toBe(true);
    expect(isNfseWhatsappIntent('Bom dia, qual meu saldo do bolso?')).toBe(false);

    const validIssuer = {
      cnpj: '11.222.333/0001-81',
      cityCode: '3550308',
      simplesOption: '3' as const,
      hasCertificate: true,
      certCnpj: '11222333000181',
      certValidUntil: '2027-06-01T00:00:00.000Z',
      integrationReady: true,
      environment: 'restricted' as const,
    };

    const reply = buildNfseWhatsappDraftReply(
      'Emitir NF de R$ 1.200,00 para Padaria Sol CNPJ 11.222.333/0001-81 por consultoria empresarial',
      { companyName: 'Atentai Demo', liveEnabled: true, issuer: validIssuer, now: new Date('2026-12-10T12:00:00.000Z') },
    );
    expect(reply.handled).toBe(true);
    expect(reply.readyToConfirm).toBe(true);
    expect(reply.plainText).toContain('AUDITORIA DE NOTA FISCAL');
    expect(reply.plainText).toContain('1.200,00');
    expect(reply.plainText).toContain('APROVADO PARA EMISSÃO');
    expect(reply.plainText).toContain('CONFIRMAR NF');
    expect(reply.plainText).not.toContain('**');

    const shareUrl = buildClientWhatsappShareUrl({
      phone: '(11) 99999-8888',
      companyName: 'Atentai Demo',
      nfseNumber: '202600042',
      valueCents: 120000,
      takerName: 'Padaria Sol',
      accessKey: '35503082212345678000190000010000000000000000000042',
    });
    expect(shareUrl.startsWith('https://wa.me/5511999998888?text=')).toBe(true);
    expect(decodeURIComponent(shareUrl)).toContain('NFS-e #202600042');
  });

  it('resolves saved client automatically by name when user does not speak or type CNPJ', () => {
    const knownClients = [
      { name: 'Clínica Central', taxId: '11.222.333/0001-81', email: 'fin@clinica.com', phone: '11999990000' },
    ];
    const parsed = parseNfseWhatsappMessage(
      'Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
      '010701',
      knownClients,
    );
    expect(parsed.readyToConfirm).toBe(true);
    expect(parsed.matchedFromDirectory).toBe(true);
    expect(parsed.takerName).toBe('Clínica Central');
    expect(parsed.takerTaxId).toBe('11222333000181');
    expect(parsed.takerEmail).toBe('fin@clinica.com');

    const reply = buildNfseWhatsappDraftReply(
      'Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
      { companyName: 'Atentai Demo', liveEnabled: true, knownClients, now: new Date('2026-12-10T12:00:00.000Z') },
    );
    expect(reply.readyToConfirm).toBe(true);
    expect(reply.plainText).toContain('Cadastro fiscal do cliente: cadastrado');
    expect(reply.plainText).not.toContain('11.222.333/0001-81');
  });
});
