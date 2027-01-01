// Server-side WhatsApp Fiscal Assistant (plain-text responses, full audit, scheduling & safe cancellation).
import { Deno } from '../_shim';
import { probeSigner } from './nfse-signer-client';
import { newSimulation, simulationReducer } from '../../../lib/nfse-simulation';
import {
  formatAuditSummaryPlainText,
  parseScheduledDateFromMessage,
  runFiscalAudit,
  type AuditIssuerInput,
  type FiscalAuditReport,
  type ParsedSchedule,
  type RecentInvoiceFingerprint,
} from '../../../lib/nfse-fiscal-audit';
import {
  formatCentsBRL,
  parseNfseWhatsappMessage,
  type ParsedNfseMessage,
  type SavedNfseClient,
} from '../../../lib/nfse-whatsapp-parser';

export type NfseWhatsappIntent = 'issue' | 'schedule' | 'cancel' | 'history' | 'ibs_cbs' | 'diagnostic' | 'simulation' | 'none';

const SCHEDULE_RE = /\b(agend[ae]|program[ae]|todo\s+dia\s+\d{1,2}|me\s+lembr[ae]\s+de\s+emitir|joga\s+pra|semana\s+que\s+vem|amanh[aã])\b/i;
const CANCEL_RE = /\b(cancel[ae]|n[aã]o\s+quero\s+mais\s+emitir|estorn[ae])\b.*\b(nota|nf|nfse|agendamento)\b|\b(nota|nf|nfse|agendamento)\b.*\b(cancel[ae])\b/i;
const HISTORY_RE = /\b(mostre|listar|quais\s+notas|quanto\s+emitimos|[uú]ltima\s+nota|localiz[ae]\s+a\s+nota|reenvi[ae]|pdf\s+da\s+nota|agendadas)\b/i;
const IBS_CBS_RE = /\b(ibs|cbs|reforma\s+tribut[aá]ria)\b/i;
const ISSUE_RE = /\b(emit(?:ir|[aei])|faz(?:er)?\s+a?\s*nota|gerar\s+(?:a\s+)?(?:nf|nfse|nota)|nota\s+fiscal\s+de|nota\s+de)\b/i;

export function detectNfseWhatsappIntent(message: string): NfseWhatsappIntent {
  if (/^\s*simul(?:ar|a[çc][aã]o)\s+(?:(?:uma|a)\s+)?(?:nota|nfse|nf)\b/i.test(message)) return 'simulation';
  if (/^\s*(?:teste|diagn[oó]stico)\s+fiscal[.!]?\s*$/i.test(message)) return 'diagnostic';
  if (CANCEL_RE.test(message)) return 'cancel';
  if (IBS_CBS_RE.test(message)) return 'ibs_cbs';
  if (HISTORY_RE.test(message)) return 'history';
  if (SCHEDULE_RE.test(message) && /\b(nota|nf|nfse|emit)\b/i.test(message)) return 'schedule';
  if (ISSUE_RE.test(message) || /^\s*confirmar\s+(?:nf|nfse|nota)\s*$/i.test(message)) return 'issue';
  return 'none';
}

export function isNfseWhatsappIntent(message: string): boolean {
  return detectNfseWhatsappIntent(message) !== 'none';
}

function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function findMatchingClients(name: string | null, knownClients?: readonly SavedNfseClient[]): SavedNfseClient[] {
  if (!name || !knownClients?.length) return [];
  const target = normalizeName(name);
  if (!target) return [];
  const exact = knownClients.filter((c) => normalizeName(c.name) === target);
  if (exact.length > 0) return exact;
  return knownClients.filter((c) => normalizeName(c.name).includes(target) || target.includes(normalizeName(c.name)));
}

export interface NfseAgentReply {
  handled: boolean;
  intent: NfseWhatsappIntent;
  readyToConfirm: boolean;
  ambiguousClients?: SavedNfseClient[] | undefined;
  parsed?: ParsedNfseMessage | undefined;
  schedule?: ParsedSchedule | undefined;
  audit?: FiscalAuditReport | undefined;
  plainText: string;
}

export function buildNfseWhatsappDraftReply(
  message: string,
  options: {
    companyName?: string;
    defaultServiceCode?: string;
    liveEnabled?: boolean;
    issuer?: AuditIssuerInput;
    knownClients?: readonly SavedNfseClient[];
    recentInvoices?: readonly RecentInvoiceFingerprint[];
    now?: Date;
  } = {},
): NfseAgentReply {
  const intent = detectNfseWhatsappIntent(message);
  if (intent === 'none') {
    return { handled: false, intent, readyToConfirm: false, plainText: '' };
  }

  if (/^\s*confirmar\s+(?:nf|nfse|nota)\s*$/i.test(message)) {
    return { handled: true, intent: 'issue', readyToConfirm: false,
      plainText: 'Nenhuma nota foi emitida. A confirmação pelo WhatsApp ainda não está habilitada; abra o painel Atentaí Fiscal para revisar e emitir.' };
  }
  if (intent === 'simulation') {
    const state = simulationReducer(newSimulation(), { type: 'message', text: message });
    const draft = state.pending;
    const plainText = draft ? [
      'SIMULAÇÃO — SEM VALOR FISCAL',
      'Valor de teste: ' + formatCentsBRL(draft.valueCents!),
      'Serviço: ' + draft.description,
      'Código sugerido para conferência: ' + draft.suggestedService.code,
      'Para confirmar, cancelar ou revisar a prévia, acesse o simulador no painel Atentaí Fácil.',
      'Nenhuma nota foi emitida ou registrada. Não use dados pessoais reais no teste.'
    ].join('\n') : ['SIMULAÇÃO — SEM VALOR FISCAL', state.messages.at(-1)?.text || 'Envie um exemplo de serviço.',
      'Exemplo: Simular nota de R$ 150 para Cliente Exemplo por limpeza residencial.',
      'Nenhuma nota foi emitida ou registrada.'].join('\n');
    return { handled: true, intent, readyToConfirm: false, plainText };
  }
  if (intent === 'diagnostic') return {
    handled: true, intent, readyToConfirm: false,
    plainText: 'Diagnóstico fiscal disponível para gestores pelo canal autorizado. Nenhuma nota foi emitida.',
  };
  // 1. Cancelamento seguro (Seção 10)
  if (intent === 'cancel') {
    return {
      handled: true,
      intent,
      readyToConfirm: false,
      plainText: [
        'Recebi seu pedido de cancelamento. Por segurança fiscal, nunca cancelo uma nota autorizada sem verificar primeiro.',
        'Me diga qual é o número da nota ou o nome do cliente (e se trata-se de um agendamento futuro ou de uma nota já emitida) para eu conferir o prazo legal e as alternativas.',
      ].join('\n'),
    };
  }

  // 2. Monitoramento IBS/CBS (Seção 5)
  if (intent === 'ibs_cbs') {
    return {
      handled: true,
      intent,
      readyToConfirm: false,
      plainText: [
        'Monitoramento IBS/CBS (Reforma Tributária):',
        '- A aplicação mantém a emissão integrada de 2027 bloqueada até homologar o leiaute 1.02 e as regras IBS/CBS por regime e operação.',
        '- Os prazos e campos variam conforme enquadramento e operação. Consulte a documentação nacional e o responsável fiscal.',
        'Confira a conexão e o certificado em Atentaí Fiscal > Configuração. Nenhuma nota foi enviada.',
      ].join('\n'),
    };
  }

  // 3. Consulta de histórico / agendamentos (Seção 6)
  if (intent === 'history') {
    const count = options.recentInvoices?.length ?? 0;
    const environment = options.issuer?.environment === 'production' ? 'Produção' : 'Homologação (sem valor fiscal)';
    const total = (options.recentInvoices || [])
      .filter((i) => i.status === 'authorized')
      .reduce((acc, i) => acc + i.valueCents, 0);
    return {
      handled: true,
      intent,
      readyToConfirm: false,
      plainText: count > 0
        ? `Ambiente: ${environment}. Encontrei ${count} registro(s) recente(s) no histórico, somando ${formatCentsBRL(total)} em notas autorizadas. Abra a aba Notas no painel para consultar os documentos; PDFs oficiais dependem do portal.`
        : `Ambiente: ${environment}. Não encontrei registros recentes neste histórico. Consulte o painel para conferir todos os documentos.`,
    };
  }

  // 4. Emissão ou Agendamento
  const now = options.now ?? new Date();
  const schedule = parseScheduledDateFromMessage(message, now);

  // Desambiguação de clientes com nomes semelhantes (Seção 2, Regra 2) antes de resolver o primeiro match
  const rawParsed = parseNfseWhatsappMessage(message, options.defaultServiceCode);
  if (!rawParsed.takerTaxId && rawParsed.takerName && options.knownClients?.length) {
    const matches = findMatchingClients(rawParsed.takerName, options.knownClients);
    if (matches.length > 1) {
      return {
        handled: true,
        intent,
        readyToConfirm: false,
        ambiguousClients: matches,
        parsed: rawParsed,
        schedule,
        plainText: [
          `Encontrei ${matches.length} clientes parecidos com "${rawParsed.takerName}". Qual deles você quer usar?`,
          ...matches.map((c, idx) => `${idx + 1}. ${c.name}`),
        ].join('\n'),
      };
    }
  }

  const parsed = parseNfseWhatsappMessage(message, options.defaultServiceCode, options.knownClients);

  if (!parsed.readyToConfirm) {
    return {
      handled: true,
      intent,
      readyToConfirm: false,
      parsed,
      schedule,
      plainText: [
        'Para preparar sua NFS-e Nacional, só preciso que você informe:',
        ...parsed.missingFields.map((f) => `- ${f}`),
        '',
        'Exemplo: Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
      ].join('\n'),
    };
  }

  // Executa auditoria fiscal real (nunca marca VALIDADO sem verificar!)
  const issuerInput: AuditIssuerInput = options.issuer ?? {
    cnpj: null,
    cityCode: null,
    simplesOption: '3',
    hasCertificate: false,
    integrationReady: Boolean(options.liveEnabled),
    environment: 'restricted',
  };

  const audit = runFiscalAudit({
    issuer: issuerInput,
    recipient: {
      name: parsed.takerName,
      taxId: parsed.takerTaxId,
    },
    operation: {
      documentType: 'NFS-e',
      serviceCode: parsed.suggestedService.code,
      description: parsed.description,
      valueCents: parsed.valueCents,
      competenceDate: schedule.scheduledDate,
      scheduledDate: schedule.scheduledDate,
    },
    recentInvoices: options.recentInvoices,
    now,
  });

  if (intent === 'schedule' || schedule.isScheduled) {
    const header = !audit.canEmit
      ? 'Atenção: identifiquei um impedimento antes de programar essa emissão.'
      : `Prévia da emissão para ${schedule.label}. O agendamento automático ainda não está habilitado: nenhuma nota foi agendada.`;
    const body = formatAuditSummaryPlainText({
      clientName: parsed.takerName,
      hasClientDocument: Boolean(parsed.takerTaxId),
      documentType: 'NFS-e',
      operationDate: schedule.scheduledDate,
      scheduledDate: schedule.scheduledDate,
      valueCents: parsed.valueCents!,
      description: parsed.description!,
      report: audit,
    });
    return {
      handled: true,
      intent: 'schedule',
      readyToConfirm: false,
      parsed,
      schedule,
      audit,
      plainText: `${header}\n\n${body}`,
    };
  }

  const summary = formatAuditSummaryPlainText({
    clientName: parsed.takerName,
    hasClientDocument: Boolean(parsed.takerTaxId),
    documentType: 'NFS-e',
    operationDate: schedule.scheduledDate,
    scheduledDate: schedule.scheduledDate,
    valueCents: parsed.valueCents!,
    description: parsed.description!,
    report: audit,
  });

  return {
    handled: true,
    intent: 'issue',
    readyToConfirm: audit.canEmit,
    parsed,
    schedule,
    audit,
    plainText: summary,
  };
}

export async function tryHandleNfseWhatsAppMessage(
  adminClient: any,
  companyId: string,
  text: string,
): Promise<{ handled: boolean; reply?: string; intent?: NfseWhatsappIntent; readyToConfirm?: boolean }> {
  if (!isNfseWhatsappIntent(text)) {
    return { handled: false };
  }
  try {
    if (detectNfseWhatsappIntent(text) === 'simulation') {
      const draft = buildNfseWhatsappDraftReply(text);
      return { handled: true, intent: 'simulation', readyToConfirm: false, reply: draft.plainText };
    }
    if (detectNfseWhatsappIntent(text) === 'diagnostic') {
      const { data: cfg, error } = await adminClient.from('nfse_company_configs')
        .select('environment,cert_cnpj,cert_valid_until,cnpj').eq('company_id', companyId).maybeSingle();
      if (error) throw error;
      const result = await probeSigner(cfg?.environment === 'production' ? 'production' : 'restricted');
      const status = {
        verified: result.scope === 'restricted' ? 'autorizada · somente homologação' : 'autorizada · ambiente compatível',
        not_configured: 'credenciais da integração não configuradas',
        unauthorized: 'token não autorizado',
        unavailable: 'assinador indisponível',
        update_required: 'assinador desatualizado',
        scope_mismatch: 'ambiente incompatível',
      }[result.status];
      return {
        handled: true, intent: 'diagnostic', readyToConfirm: false,
        reply: [
          'DIAGNÓSTICO DE CONEXÃO — TESTE FISCAL (SEM VALOR FISCAL)',
          'Conexão com o assinador: ' + status,
          'Dados fiscais da empresa: ' + (cfg ? 'cadastrados' : 'pendentes'),
          'Certificado: ' + (cfg?.cert_cnpj && cfg?.cert_valid_until ? 'há metadados cadastrados; confira o A1 salvo no painel' : 'pendente de cadastro ou conferência'),
          'Leiaute 2027 / IBS-CBS: aguardando homologação.',
          ...(result.restricted102 && cfg?.environment === 'restricted' &&
            companyId === Deno.env.get('NFSE_102_PILOT_COMPANY_ID') && cfg?.cnpj === Deno.env.get('NFSE_102_PILOT_CNPJ')
            ? ['Piloto 1.02 disponível no painel fiscal, após conferência e confirmação do responsável. Não é possível emitir pelo WhatsApp.'] : []),
          'Nenhuma nota foi emitida, agendada ou enviada ao governo.',
        ].join('\n'),
      };
    }
    const [companyRes, cfgRes, invoicesRes] = await Promise.all([
      adminClient.from('companies').select('name').eq('id', companyId).maybeSingle(),
      adminClient
        .from('nfse_company_configs')
        .select('cnpj,city_code,simples_option,dps_series,default_service_code,encrypted_cert_bundle,cert_cnpj,cert_valid_until,environment')
        .eq('company_id', companyId)
        .maybeSingle(),
      adminClient
        .from('nfse_invoices')
        .select('status,value_cents,taker_tax_id,taker_name,competence,environment')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    if (companyRes?.error || cfgRes?.error || invoicesRes?.error) {
      return { handled: true, intent: detectNfseWhatsappIntent(text), readyToConfirm: false, reply: 'Não consegui consultar os dados fiscais desta empresa. Nenhuma nota foi emitida; confira o painel.' };
    }
    const cfg = cfgRes?.data || null;
    const invoices = cfg && Array.isArray(invoicesRes?.data) ? invoicesRes.data.filter((inv: { environment?: string }) => inv.environment === cfg.environment) : [];

    const knownClientsMap = new Map<string, SavedNfseClient>();
    for (const inv of invoices) {
      if (inv.taker_name && inv.taker_tax_id && !knownClientsMap.has(inv.taker_tax_id)) {
        knownClientsMap.set(inv.taker_tax_id, {
          name: String(inv.taker_name),
          taxId: String(inv.taker_tax_id),
        });
      }
    }

    const recentInvoices: RecentInvoiceFingerprint[] = invoices.map((inv: any) => ({
      takerTaxId: inv.taker_tax_id ? String(inv.taker_tax_id) : null,
      takerName: inv.taker_name ? String(inv.taker_name) : null,
      valueCents: Number(inv.value_cents || 0),
      competence: String(inv.competence || new Date().toISOString().slice(0, 10)),
      status: String(inv.status || 'draft'),
    }));

    const intent = detectNfseWhatsappIntent(text);
    const liveEnabled = Boolean(cfg && (intent === 'issue' || intent === 'schedule') &&
      (await probeSigner(cfg.environment === 'production' ? 'production' : 'restricted')).status === 'verified');

    const issuer: AuditIssuerInput | undefined = cfg
      ? {
          cnpj: cfg.cnpj || null,
          cityCode: cfg.city_code || null,
          simplesOption: cfg.simples_option || null,
          dpsSeries: cfg.dps_series || null,
          environment: cfg.environment === 'production' ? 'production' : 'restricted',
          hasCertificate: Boolean(cfg.encrypted_cert_bundle),
          certCnpj: cfg.cert_cnpj || null,
          certValidUntil: cfg.cert_valid_until || null,
          integrationReady: liveEnabled,
        }
      : undefined;

    const draft = buildNfseWhatsappDraftReply(text, {
      ...(companyRes?.data?.name ? { companyName: String(companyRes.data.name) } : {}),
      ...(cfg?.default_service_code ? { defaultServiceCode: String(cfg.default_service_code) } : {}),
      liveEnabled,
      ...(issuer ? { issuer } : {}),
      knownClients: [...knownClientsMap.values()],
      recentInvoices,
    });

    if (!draft.handled) return { handled: false };
    return {
      handled: true,
      reply: draft.plainText,
      intent: draft.intent,
      readyToConfirm: false,
    };
  } catch {
    return { handled: true, intent: detectNfseWhatsappIntent(text), readyToConfirm: false, reply: 'Não consegui consultar os dados fiscais agora. Nenhuma nota foi emitida. Tente novamente mais tarde.' };
  }
}
