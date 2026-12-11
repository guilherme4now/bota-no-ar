// Server-side WhatsApp agent helper for NFS-e Nacional commands (plain-text responses).
import {
  formatCentsBRL,
  parseNfseWhatsappMessage,
  type ParsedNfseMessage,
  type SavedNfseClient,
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
 * Resolves saved clients by name automatically so users never need to speak a CNPJ.
 */
export function buildNfseWhatsappDraftReply(
  message: string,
  options: {
    companyName?: string;
    defaultServiceCode?: string;
    liveEnabled?: boolean;
    knownClients?: readonly SavedNfseClient[];
  } = {},
): NfseAgentReply {
  if (!isNfseWhatsappIntent(message)) {
    return { handled: false, readyToConfirm: false, plainText: '' };
  }

  const parsed = parseNfseWhatsappMessage(message, options.defaultServiceCode, options.knownClients);

  if (!parsed.readyToConfirm) {
    return {
      handled: true,
      readyToConfirm: false,
      parsed,
      plainText: [
        'Para montar sua NFS-e Nacional, só preciso que você informe:',
        ...parsed.missingFields.map((f) => `- ${f}`),
        '',
        'Exemplo: Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
      ].join('\n'),
    };
  }

  const takerLine = parsed.takerName
    ? `Cliente: ${parsed.takerName}${parsed.matchedFromDirectory ? ' (cadastro encontrado automaticamente)' : ''}`
    : 'Cliente: Sem identificação';

  const lines = [
    `Resumo da NFS-e Nacional${options.companyName ? ` (${options.companyName})` : ''}:`,
    `Valor: ${formatCentsBRL(parsed.valueCents!)}`,
    takerLine,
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
