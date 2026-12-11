// Server-side WhatsApp agent helper for NFS-e Nacional commands (plain-text responses).
import {
  formatCentsBRL,
  formatCpfCnpj,
  parseNfseWhatsappMessage,
  type ParsedNfseMessage,
} from '../../../lib/nfse-whatsapp-parser';

const NFSE_INTENT_RE = /\b(emitir\s+(?:a\s+)?(?:nf|nf-?e|nfse|nfs-?e|nota(?:\s+fiscal)?)|gerar\s+(?:a\s+)?(?:nf|nfse|nota(?:\s+fiscal)?)|nota\s+fiscal\s+de|cancelar\s+(?:a\s+)?(?:nf|nfse|nota))\b/i;

export function isNfseWhatsappIntent(message: string): boolean {
  return NFSE_INTENT_RE.test(message);
}

export interface NfseAgentReply {
  handled: boolean;
  readyToConfirm: boolean;
  parsed?: ParsedNfseMessage | undefined;
  plainText: string;
}

/**
 * Interprets a WhatsApp message asking to issue an NFS-e and returns a crisp,
 * plain-text confirmation prompt (or asks only for the missing fields).
 * Always requires explicit manager confirmation before issuing a real fiscal document.
 */
export function buildNfseWhatsappDraftReply(
  message: string,
  options: { companyName?: string; defaultServiceCode?: string; liveEnabled?: boolean } = {},
): NfseAgentReply {
  if (!isNfseWhatsappIntent(message)) {
    return { handled: false, readyToConfirm: false, plainText: '' };
  }

  const parsed = parseNfseWhatsappMessage(message, options.defaultServiceCode);

  if (!parsed.readyToConfirm) {
    return {
      handled: true,
      readyToConfirm: false,
      parsed,
      plainText: [
        'Para montar sua NFS-e Nacional, só preciso que você informe:',
        ...parsed.missingFields.map((f) => `- ${f}`),
        '',
        'Exemplo: Emitir NF de R$ 450,00 para Clínica Central CNPJ 11.222.333/0001-81 por manutenção preventiva',
      ].join('\n'),
    };
  }

  const lines = [
    `Resumo da NFS-e Nacional${options.companyName ? ` (${options.companyName})` : ''}:`,
    `Valor: ${formatCentsBRL(parsed.valueCents!)}`,
    `Tomador: ${parsed.takerName || 'Não identificado'}${parsed.takerTaxId ? ` (${formatCpfCnpj(parsed.takerTaxId)})` : ''}`,
    `Serviço: ${parsed.description}`,
    `Código sugerido: ${parsed.suggestedService.code} - ${parsed.suggestedService.label}`,
    '',
    options.liveEnabled
      ? 'Responda CONFIRMAR NF para emitir agora ou envie o ajuste desejado.'
      : 'Modo demonstração ativo: abra o painel NFS-e Nacional para configurar seu certificado A1 e ativar a emissão real.',
  ];

  return {
    handled: true,
    readyToConfirm: true,
    parsed,
    plainText: lines.join('\n'),
  };
}
