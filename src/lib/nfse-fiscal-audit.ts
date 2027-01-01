// Automatic Fiscal Audit Engine, IBS/CBS Tax Reform Monitor & Natural-Language Fiscal Scheduler.
// Rule: Never mark a check as VALIDADO unless it was actually verified.

import { addDays, format } from 'date-fns';
import { brasiliaDate } from './nfse-dps';
import {
  formatCentsBRL,
  formatCpfCnpj,
  onlyDigits,
  validateCpfOrCnpj,
} from './nfse-whatsapp-parser';

export type AuditOverallStatus = 'APROVADA' | 'APROVADA_COM_ALERTAS' | 'PENDENTE' | 'BLOQUEADA';
export type AuditCheckState = 'VALIDADO' | 'ALERTA' | 'PENDENTE' | 'BLOQUEADO' | 'NAO_VERIFICADO';

export interface AuditCheckItem {
  key: 'issuer' | 'certificate' | 'integration' | 'recipient' | 'operation' | 'ibs_cbs' | 'duplicity';
  label: string;
  state: AuditCheckState;
  detail: string;
}

export interface FiscalAuditReport {
  status: AuditOverallStatus;
  canEmit: boolean;
  checks: AuditCheckItem[];
  blockers: string[];
  warnings: string[];
  pending: string[];
}

export interface AuditIssuerInput {
  cnpj?: string | null | undefined;
  cityCode?: string | null | undefined;
  simplesOption?: '2' | '3' | '1' | string | null | undefined;
  dpsSeries?: string | null | undefined;
  environment?: 'restricted' | 'production' | undefined;
  hasCertificate: boolean;
  certCnpj?: string | null | undefined;
  certValidUntil?: string | null | undefined;
  integrationReady: boolean;
}

export interface AuditRecipientInput {
  name?: string | null | undefined;
  taxId?: string | null | undefined;
  address?: string | null | undefined;
}

export interface AuditOperationInput {
  documentType?: 'NFS-e' | 'NF-e' | undefined;
  serviceCode?: string | null | undefined;
  description?: string | null | undefined;
  valueCents?: number | null | undefined;
  competenceDate?: string | null | undefined; // YYYY-MM-DD
  scheduledDate?: string | null | undefined; // YYYY-MM-DD
  ibsCbsLayoutSupported?: boolean | undefined;
}

export interface RecentInvoiceFingerprint {
  takerTaxId?: string | null | undefined;
  takerName?: string | null | undefined;
  valueCents: number;
  competence: string;
  status: string;
}

export interface IbsCbsCheckResult {
  state: AuditCheckState;
  detail: string;
  blockingMessage?: string | undefined;
}

/**
 * Monitoramento da Reforma Tributária — IBS e CBS (EC 132/2023 / LC 214/2025).
 * Bloqueio conservador do produto, não determinação de obrigatoriedade tributária por operação.
 * Nunca presume alíquotas nem marca conformidade quando há incompatibilidade de leiaute.
 */
export function evaluateIbsCbsCompliance(params: {
  simplesOption?: string | null | undefined;
  operationDate?: string | null | undefined;
  ibsCbsLayoutSupported?: boolean | undefined;
}): IbsCbsCheckResult {
  const opDate = params.operationDate || format(new Date(), 'yyyy-MM-dd');
  const isSimples = params.simplesOption === '2' || params.simplesOption === '3';
  const needsHomologation = !isSimples || opDate >= '2027-01-01';

  if (!needsHomologation) {
    return {
      state: 'VALIDADO',
      detail: 'Prévia no escopo legado de 2026; não comprova enquadramento ou conformidade tributária.',
    };
  }

  // A boolean alone is not evidence of XSD validation or government acceptance.
  return {
    state: 'BLOQUEADO',
    detail: 'Leiaute 1.02 e regras IBS/CBS aguardando homologação',
    blockingMessage:
      'Identifiquei uma possível incompatibilidade entre o leiaute fiscal configurado e as exigências atuais de IBS/CBS. A emissão foi suspensa até a validação.',
  };
}

/**
 * Executa a auditoria fiscal completa antes de emitir qualquer nota.
 */
export function runFiscalAudit(params: {
  issuer: AuditIssuerInput;
  recipient?: AuditRecipientInput | undefined;
  operation: AuditOperationInput;
  recentInvoices?: readonly RecentInvoiceFingerprint[] | undefined;
  now?: Date | undefined;
}): FiscalAuditReport {
  const now = params.now ?? new Date();
  const checks: AuditCheckItem[] = [];
  const blockers: string[] = [];
  const warnings: string[] = [];
  const pending: string[] = [];

  // 1. Emitente
  const issuerCnpj = params.issuer.cnpj ? validateCpfOrCnpj(params.issuer.cnpj) : null;
  const cityOk = onlyDigits(params.issuer.cityCode || '').length === 7;
  if (!params.issuer.cnpj || !cityOk) {
    pending.push('Dados fiscais do emitente incompletos (CNPJ e código IBGE de 7 dígitos).');
    checks.push({ key: 'issuer', label: 'Emitente', state: 'PENDENTE', detail: 'Configure CNPJ e município IBGE na Central Fiscal.' });
  } else if (!issuerCnpj?.valid || issuerCnpj.type !== 'cnpj') {
    blockers.push('CNPJ do emitente inválido.');
    checks.push({ key: 'issuer', label: 'Emitente', state: 'BLOQUEADO', detail: 'CNPJ do emitente com dígito verificador inválido.' });
  } else {
    checks.push({ key: 'issuer', label: 'Emitente', state: 'VALIDADO', detail: `CNPJ ${formatCpfCnpj(issuerCnpj.digits)} · IBGE ${onlyDigits(params.issuer.cityCode || '')}` });
  }

  // 2. Certificado Digital A1
  if (!params.issuer.hasCertificate) {
    pending.push('Certificado digital e-CNPJ A1 (.pfx) não configurado.');
    checks.push({ key: 'certificate', label: 'Certificado', state: 'PENDENTE', detail: 'Envie o certificado A1 na Central de Certificados.' });
  } else {
    const expMs = params.issuer.certValidUntil ? Date.parse(params.issuer.certValidUntil) : NaN;
    const daysLeft = Number.isFinite(expMs) ? Math.ceil((expMs - now.getTime()) / 86_400_000) : null;
    if (daysLeft !== null && daysLeft <= 0) {
      blockers.push('Certificado digital A1 vencido. Renove e reenvie antes de emitir.');
      checks.push({ key: 'certificate', label: 'Certificado', state: 'BLOQUEADO', detail: 'Certificado vencido.' });
    } else if (!params.issuer.certCnpj || daysLeft === null) {
      pending.push('Identidade ou validade do certificado não confirmada. Reenvie o A1.');
      checks.push({ key: 'certificate', label: 'Certificado', state: 'NAO_VERIFICADO', detail: 'CNPJ ou validade não verificados.' });
    } else if (params.issuer.certCnpj && issuerCnpj?.digits && onlyDigits(params.issuer.certCnpj) !== issuerCnpj.digits) {
      blockers.push('CNPJ do certificado A1 diverge do CNPJ da empresa emissora.');
      checks.push({ key: 'certificate', label: 'Certificado', state: 'BLOQUEADO', detail: 'CNPJ do certificado diverge do emitente.' });
    } else if (daysLeft !== null && daysLeft <= 30) {
      warnings.push(`Certificado A1 vence em ${daysLeft} dia(s). Programe a renovação.`);
      checks.push({ key: 'certificate', label: 'Certificado', state: 'ALERTA', detail: `Válido, mas vence em ${daysLeft} dia(s).` });
    } else {
      checks.push({ key: 'certificate', label: 'Certificado', state: 'VALIDADO', detail: 'CNPJ e vigência conferidos localmente; aceitação fiscal depende do governo.' });
    }
  }

  // 3. Integração Fiscal
  if (!params.issuer.integrationReady) {
    pending.push('Integração com o provedor/serviço mTLS ainda em modo demonstração.');
    checks.push({ key: 'integration', label: 'Integração fiscal', state: 'NAO_VERIFICADO', detail: 'Modo demonstração (aguardando ativação no Lovable Cloud).' });
  } else {
    checks.push({ key: 'integration', label: 'Integração fiscal', state: 'VALIDADO', detail: `Assinador configurado (${params.issuer.environment === 'production' ? 'Produção' : 'Homologação'}); autorização depende do governo.` });
  }

  // 4. Destinatário
  const recTax = params.recipient?.taxId ? validateCpfOrCnpj(params.recipient.taxId) : null;
  if (params.recipient?.taxId && !recTax?.valid) {
    blockers.push('CPF/CNPJ do destinatário com dígito verificador inválido.');
    checks.push({ key: 'recipient', label: 'Cadastro do cliente', state: 'BLOQUEADO', detail: 'CPF/CNPJ do tomador inválido.' });
  } else if (params.recipient?.name) {
    checks.push({
      key: 'recipient',
      label: 'Cadastro do cliente',
      state: 'VALIDADO',
      detail: recTax?.valid ? `${params.recipient.name} (documento validado)` : `${params.recipient.name} (sem identificação fiscal)`,
    });
  } else {
    checks.push({ key: 'recipient', label: 'Cadastro do cliente', state: 'ALERTA', detail: 'Sem tomador identificado (consumidor final).' });
    warnings.push('Nota sem identificação de tomador.');
  }

  // 5. Operação e Tributação
  const svcDigits = onlyDigits(params.operation.serviceCode || '');
  const valOk = typeof params.operation.valueCents === 'number' && params.operation.valueCents > 0;
  const descOk = Boolean(params.operation.description && params.operation.description.trim().length >= 5);
  if (!valOk || !descOk || svcDigits.length !== 6) {
    const missingOps: string[] = [];
    if (!valOk) missingOps.push('valor > R$ 0,00');
    if (!descOk) missingOps.push('descrição do serviço');
    if (svcDigits.length !== 6) missingOps.push('código de tributação nacional (6 dígitos)');
    pending.push(`Dados da operação pendentes: ${missingOps.join(', ')}.`);
    checks.push({ key: 'operation', label: 'Tributação e operação', state: 'PENDENTE', detail: `Falta: ${missingOps.join(', ')}.` });
  } else {
    checks.push({ key: 'operation', label: 'Tributação e operação', state: 'VALIDADO', detail: `Código ${svcDigits} · ${formatCentsBRL(params.operation.valueCents!)}` });
  }

  // 6. IBS e CBS (Reforma Tributária)
  const competenceDate = params.operation.scheduledDate || params.operation.competenceDate || brasiliaDate(now);
  const auditDate = brasiliaDate(now);
  const ibs = evaluateIbsCbsCompliance({
    simplesOption: params.issuer.simplesOption,
    operationDate: competenceDate > auditDate ? competenceDate : auditDate,
    ibsCbsLayoutSupported: params.operation.ibsCbsLayoutSupported,
  });
  checks.push({ key: 'ibs_cbs', label: 'IBS/CBS', state: ibs.state, detail: ibs.detail });
  if (ibs.state === 'BLOQUEADO' && ibs.blockingMessage) {
    blockers.push(ibs.blockingMessage);
  }

  // 7. Duplicidade
  const opDate = params.operation.competenceDate || format(now, 'yyyy-MM-dd');
  const duplicate = (params.recentInvoices || []).find(
    (inv) =>
      inv.status === 'authorized' &&
      inv.valueCents === params.operation.valueCents &&
      inv.competence === opDate &&
      ((recTax?.digits && inv.takerTaxId === recTax.digits) ||
        (params.recipient?.name &&
          inv.takerName &&
          inv.takerName.toLocaleLowerCase('pt-BR') === params.recipient.name.toLocaleLowerCase('pt-BR'))),
  );
  if (duplicate) {
    warnings.push('Possível duplicidade: já existe nota autorizada com mesmo cliente, valor e data.');
    checks.push({ key: 'duplicity', label: 'Duplicidade', state: 'ALERTA', detail: 'POSSÍVEL DUPLICIDADE DETECTADA' });
  } else {
    checks.push({ key: 'duplicity', label: 'Duplicidade', state: 'VALIDADO', detail: 'NÃO IDENTIFICADA' });
  }

  let status: AuditOverallStatus = 'APROVADA';
  if (blockers.length > 0) status = 'BLOQUEADA';
  else if (pending.length > 0) status = 'PENDENTE';
  else if (warnings.length > 0) status = 'APROVADA_COM_ALERTAS';

  return {
    status,
    canEmit: blockers.length === 0 && pending.length === 0,
    checks,
    blockers,
    warnings,
    pending,
  };
}

/**
 * Formata o modelo oficial de resposta de auditoria (Seção 19) em texto puro para WhatsApp.
 */
export function formatAuditSummaryPlainText(params: {
  clientName?: string | null | undefined;
  hasClientDocument: boolean;
  documentType?: 'NFS-e' | 'NF-e' | undefined;
  operationDate: string;
  scheduledDate?: string | null | undefined;
  valueCents: number;
  description: string;
  report: FiscalAuditReport;
}): string {
  const byKey = new Map(params.report.checks.map((c) => [c.key, c]));
  const statusLabel =
    params.report.status === 'APROVADA'
      ? 'APROVADO PARA EMISSÃO'
      : params.report.status === 'APROVADA_COM_ALERTAS'
      ? 'APROVADO COM ALERTAS'
      : params.report.status === 'PENDENTE'
      ? 'PENDENTE DE CONFIGURAÇÃO/DADOS'
      : 'BLOQUEADO PARA EMISSÃO';

  const fmtDateBr = (iso: string) => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };

  const lines = [
    'AUDITORIA DE NOTA FISCAL',
    '',
    `Cliente: ${params.clientName || 'Sem identificação'}`,
    `Cadastro fiscal do cliente: ${params.hasClientDocument ? 'cadastrado' : 'não informado'}`,
    `Tipo: ${params.documentType || 'NFS-e'}`,
    `Data da operação: ${fmtDateBr(params.operationDate)}`,
    `Data prevista de emissão: ${fmtDateBr(params.scheduledDate || params.operationDate)}`,
    `Valor: ${formatCentsBRL(params.valueCents)}`,
    `Descrição: ${params.description}`,
    '',
    `Cadastro: ${byKey.get('recipient')?.state ?? 'NAO_VERIFICADO'}`,
    `Certificado: ${byKey.get('certificate')?.state ?? 'NAO_VERIFICADO'}`,
    `Integração fiscal: ${byKey.get('integration')?.state ?? 'NAO_VERIFICADO'}`,
    `Tributação: ${byKey.get('operation')?.state ?? 'NAO_VERIFICADO'}`,
    `IBS/CBS: ${byKey.get('ibs_cbs')?.detail ?? 'NÃO VERIFICADO'}`,
    `Duplicidade: ${byKey.get('duplicity')?.detail ?? 'NÃO VERIFICADA'}`,
    '',
    `Status geral: ${statusLabel}`,
  ];

  if (params.report.blockers.length > 0) {
    lines.push('', 'Impedimentos:', ...params.report.blockers.map((b) => `- ${b}`));
  } else if (params.report.pending.length > 0) {
    lines.push('', 'Pendências:', ...params.report.pending.map((p) => `- ${p}`));
  } else {
    lines.push('', 'Prévia conferida. Para emitir, abra o painel Atentaí Fiscal e confirme os dados. Nenhuma nota foi enviada.');
  }

  return lines.join('\n');
}

export interface ParsedSchedule {
  isScheduled: boolean;
  scheduledDate: string; // YYYY-MM-DD
  recurringDayOfMonth?: number | undefined;
  label: string;
}

const PT_MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

const PT_WEEKDAYS: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6,
};

/**
 * Converte expressões brasileiras ("amanhã", "sexta-feira", "dia 15 de janeiro", "todo dia 5", "dia 10 do próximo mês")
 * em data real YYYY-MM-DD + recorrência mensal quando aplicável.
 */
export function parseScheduledDateFromMessage(rawText: string, now = new Date()): ParsedSchedule {
  const norm = rawText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // 1. Recorrente: "todo dia 5", "todo dia 10"
  const recMatch = norm.match(/\btodo\s+dia\s+(\d{1,2})\b/);
  if (recMatch) {
    const day = Math.max(1, Math.min(28, Number(recMatch[1])));
    const candidate = new Date(now.getFullYear(), now.getMonth(), day);
    if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
      candidate.setMonth(candidate.getMonth() + 1);
    }
    return {
      isScheduled: true,
      scheduledDate: format(candidate, 'yyyy-MM-dd'),
      recurringDayOfMonth: day,
      label: `Recorrente todo dia ${day} (próxima em ${format(candidate, 'dd/MM/yyyy')})`,
    };
  }

  // 2. "amanha"
  if (/\bamanha\b/.test(norm)) {
    const d = addDays(now, 1);
    return { isScheduled: true, scheduledDate: format(d, 'yyyy-MM-dd'), label: `Amanhã (${format(d, 'dd/MM/yyyy')})` };
  }

  // 3. "dia X do proximo mes"
  const nextMonthMatch = norm.match(/\bdia\s+(\d{1,2})\s+do\s+proximo\s+mes\b/);
  if (nextMonthMatch) {
    const day = Math.max(1, Math.min(28, Number(nextMonthMatch[1])));
    const d = new Date(now.getFullYear(), now.getMonth() + 1, day);
    return { isScheduled: true, scheduledDate: format(d, 'yyyy-MM-dd'), label: format(d, 'dd/MM/yyyy') };
  }

  // 4. "dia 15 de janeiro"
  const explicitMonthMatch = norm.match(/\bdia\s+(\d{1,2})\s+de\s+([a-z]+)\b/);
  if (explicitMonthMatch) {
    const day = Math.max(1, Math.min(31, Number(explicitMonthMatch[1])));
    const monthNum = PT_MONTHS[explicitMonthMatch[2] || ''];
    if (monthNum) {
      let year = now.getFullYear();
      const candidate = new Date(year, monthNum - 1, day);
      if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
        year += 1;
      }
      const finalDate = new Date(year, monthNum - 1, day);
      return { isScheduled: true, scheduledDate: format(finalDate, 'yyyy-MM-dd'), label: format(finalDate, 'dd/MM/yyyy') };
    }
  }

  // 5. Dia da semana ("sexta", "sexta-feira")
  for (const [word, targetDow] of Object.entries(PT_WEEKDAYS)) {
    if (new RegExp(`\\b${word}(?:-feira)?\\b`).test(norm)) {
      const currentDow = now.getDay();
      let diff = (targetDow - currentDow + 7) % 7;
      if (diff === 0) diff = 7;
      const d = addDays(now, diff);
      return { isScheduled: true, scheduledDate: format(d, 'yyyy-MM-dd'), label: format(d, 'dd/MM/yyyy') };
    }
  }

  return {
    isScheduled: false,
    scheduledDate: format(now, 'yyyy-MM-dd'),
    label: `Hoje (${format(now, 'dd/MM/yyyy')})`,
  };
}

