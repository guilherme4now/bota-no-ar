import { describe, expect, it } from 'vitest';
import {
  evaluateIbsCbsCompliance,
  parseScheduledDateFromMessage,
  runFiscalAudit,
} from '../lib/nfse-fiscal-audit';
import { buildNfseWhatsappDraftReply, detectNfseWhatsappIntent } from '../server/edge/shared/nfse-agent-actions';

describe('Fiscal Audit Engine, IBS/CBS Monitor, Scheduler & Safe WhatsApp Agent', () => {
  const validIssuer = {
    cnpj: '11.222.333/0001-81',
    cityCode: '3550308',
    simplesOption: '3' as const,
    dpsSeries: '1',
    environment: 'restricted' as const,
    hasCertificate: true,
    certCnpj: '11222333000181',
    certValidUntil: '2027-06-01T00:00:00.000Z',
    integrationReady: true,
  };

  it('returns APROVADA when all issuer, certificate, recipient, operation and IBS/CBS checks pass in 2026', () => {
    const report = runFiscalAudit({
      issuer: validIssuer,
      recipient: { name: 'Clínica Central', taxId: '11.222.333/0001-81' },
      operation: {
        documentType: 'NFS-e',
        serviceCode: '140101',
        description: 'Manutenção preventiva',
        valueCents: 45000,
        competenceDate: '2026-12-10',
      },
      now: new Date('2026-12-10T12:00:00.000Z'),
    });

    expect(report.status).toBe('APROVADA');
    expect(report.canEmit).toBe(true);
    expect(report.blockers).toEqual([]);
  });

  it('blocks issuance automatically on 2027-01-01+ when IBS/CBS layout is not yet enabled', () => {
    const ibs2027 = evaluateIbsCbsCompliance({
      simplesOption: '3',
      operationDate: '2027-01-15',
      ibsCbsLayoutSupported: false,
    });
    expect(ibs2027.state).toBe('BLOQUEADO');
    expect(ibs2027.blockingMessage).toContain('incompatibilidade entre o leiaute fiscal configurado e as exigências atuais de IBS/CBS');

    const report = runFiscalAudit({
      issuer: validIssuer,
      recipient: { name: 'Clínica Central', taxId: '11.222.333/0001-81' },
      operation: {
        serviceCode: '140101',
        description: 'Manutenção preventiva',
        valueCents: 45000,
        competenceDate: '2027-01-15',
      },
      now: new Date('2026-12-10T12:00:00.000Z'),
    });
    expect(report.status).toBe('BLOQUEADA');
    expect(report.canEmit).toBe(false);
  });

  it('blocks a retroactive 2026 competence when emitting in 2027, even with a claimed layout flag', () => {
    const report = runFiscalAudit({
      issuer: validIssuer,
      recipient: { name: 'Cliente', taxId: '11222333000181' },
      operation: { serviceCode: '140101', description: 'Manutenção preventiva', valueCents: 45000, competenceDate: '2026-12-30', ibsCbsLayoutSupported: true },
      now: new Date('2027-01-01T12:00:00Z'),
    });
    expect(report.canEmit).toBe(false);
    expect(report.checks.find(c => c.key === 'ibs_cbs')?.state).toBe('BLOQUEADO');
  });

  it('blocks expired certificates and warns on possible duplicate invoices', () => {
    const expiredReport = runFiscalAudit({
      issuer: { ...validIssuer, certValidUntil: '2026-11-01T00:00:00.000Z' },
      recipient: { name: 'Clínica Central', taxId: '11.222.333/0001-81' },
      operation: {
        serviceCode: '140101',
        description: 'Manutenção preventiva',
        valueCents: 45000,
        competenceDate: '2026-12-10',
      },
      now: new Date('2026-12-10T12:00:00.000Z'),
    });
    expect(expiredReport.status).toBe('BLOQUEADA');
    expect(expiredReport.blockers.some((b) => b.includes('vencido'))).toBe(true);

    const dupReport = runFiscalAudit({
      issuer: validIssuer,
      recipient: { name: 'Clínica Central', taxId: '11.222.333/0001-81' },
      operation: {
        serviceCode: '140101',
        description: 'Manutenção preventiva',
        valueCents: 45000,
        competenceDate: '2026-12-10',
      },
      recentInvoices: [
        { takerTaxId: '11222333000181', takerName: 'Clínica Central', valueCents: 45000, competence: '2026-12-10', status: 'authorized' },
      ],
      now: new Date('2026-12-10T12:00:00.000Z'),
    });
    expect(dupReport.status).toBe('APROVADA_COM_ALERTAS');
    expect(dupReport.warnings.some((w) => w.includes('duplicidade'))).toBe(true);
  });

  it('parses Brazilian natural-language scheduling expressions accurately', () => {
    const base = new Date(2026, 11, 10, 10, 0, 0); // 2026-12-10 (Thu)
    expect(parseScheduledDateFromMessage('Emita uma nota para João amanhã', base)).toMatchObject({
      isScheduled: true,
      scheduledDate: '2026-12-11',
    });
    expect(parseScheduledDateFromMessage('Agende uma nota para João no dia 15 de janeiro', base)).toMatchObject({
      isScheduled: true,
      scheduledDate: '2027-01-15',
    });
    expect(parseScheduledDateFromMessage('Todo dia 5 emitir nota de R$ 1.200 para Alfa', base)).toMatchObject({
      isScheduled: true,
      scheduledDate: '2027-01-05',
      recurringDayOfMonth: 5,
    });
  });

  it('disambiguates multiple clients with similar names and protects against generic cancellation', () => {
    const reply = buildNfseWhatsappDraftReply('Emitir NF de R$ 500 para João por consultoria', {
      knownClients: [
        { name: 'João Silva', taxId: '52998224725' },
        { name: 'João Pedro Ltda', taxId: '11222333000181' },
      ],
    });
    expect(reply.readyToConfirm).toBe(false);
    expect(reply.ambiguousClients).toHaveLength(2);
    expect(reply.plainText).toContain('João Silva');
    expect(reply.plainText).toContain('João Pedro Ltda');

    expect(detectNfseWhatsappIntent('Cancele aquela nota')).toBe('cancel');
    const cancelReply = buildNfseWhatsappDraftReply('Cancele aquela nota');
    expect(cancelReply.intent).toBe('cancel');
    expect(cancelReply.readyToConfirm).toBe(false);
    expect(cancelReply.plainText).toContain('nunca cancelo uma nota autorizada sem verificar primeiro');
  });
});
