// Natural-language parser, CPF/CNPJ validator and service catalog for WhatsApp-first NFS-e Nacional.
import { isNumericTaxId, normalizeNumericTaxId } from "./nfse-identity";

export interface NfseServiceCatalogItem {
  code: string; // 6-digit cTribNac
  label: string;
  keywords: readonly string[];
}

export const COMMON_NFSE_SERVICES: readonly NfseServiceCatalogItem[] = [
  { code: '010701', label: 'Suporte técnico e manutenção em TI', keywords: ['ti', 'suporte', 'informatica', 'sistema', 'software', 'computador', 'servidor'] },
  { code: '010101', label: 'Desenvolvimento e programação de software', keywords: ['desenvolvimento', 'programacao', 'site', 'app', 'aplicativo', 'web', 'codigo'] },
  { code: '170101', label: 'Assessoria ou consultoria empresarial', keywords: ['consultoria', 'assessoria', 'mentoria', 'gestao', 'planejamento', 'estrategia'] },
  { code: '140101', label: 'Manutenção preventiva e corretiva de equipamentos', keywords: ['manutencao', 'reparo', 'conserto', 'preventiva', 'equipamento', 'maquina', 'ar condicionado', 'eletrica'] },
  { code: '170601', label: 'Marketing, publicidade e gestão de tráfego', keywords: ['marketing', 'trafego', 'anuncio', 'redes sociais', 'social media', 'publicidade', 'campanha'] },
  { code: '171901', label: 'Serviços de contabilidade e fiscal', keywords: ['contabilidade', 'contador', 'imposto', 'balanco', 'folha', 'fiscal'] },
  { code: '080201', label: 'Treinamento, cursos e capacitação', keywords: ['curso', 'treinamento', 'aula', 'palestra', 'workshop', 'capacitacao'] },
  { code: '071001', label: 'Limpeza, conservação e higienização', keywords: ['limpeza', 'faxina', 'higienizacao', 'conservacao', 'zeladoria'] },
  { code: '060101', label: 'Estética, barbearia e cuidados pessoais', keywords: ['estetica', 'cabelo', 'barbearia', 'manicure', 'depilacao', 'massagem'] },
  { code: '040101', label: 'Serviços de saúde e clínica', keywords: ['consulta', 'clinica', 'saude', 'fisioterapia', 'psicologia', 'nutricao', 'odonto'] },
  { code: '171401', label: 'Serviços jurídicos e advocacia', keywords: ['juridico', 'advocacia', 'contrato', 'processo', 'parecer'] },
  { code: '170201', label: 'Design gráfico, identidade visual e criação', keywords: ['design', 'logo', 'identidade visual', 'arte', 'video', 'edicao', 'fotografia'] },
];

export function onlyDigits(v: string): string {
  return v.replace(/\D/g, '');
}

export function isValidCpf(raw: string): boolean {
  const d = normalizeNumericTaxId(raw);
  if (!isNumericTaxId(raw, [11]) || /^(\d)\1{10}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(d[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(d[10]);
}

export function isValidCnpj(raw: string): boolean {
  const d = normalizeNumericTaxId(raw);
  if (!isNumericTaxId(raw, [14]) || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (base: string, weights: number[]) => {
    const sum = weights.reduce((acc, w, idx) => acc + Number(base[idx]) * w, 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const d1 = calc(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (d1 !== Number(d[12])) return false;
  const d2 = calc(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d2 === Number(d[13]);
}

export function validateCpfOrCnpj(raw: string): { valid: boolean; type: 'cpf' | 'cnpj' | 'invalid'; digits: string } {
  const d = normalizeNumericTaxId(raw);
  if (isNumericTaxId(raw, [11])) return { valid: isValidCpf(d), type: 'cpf', digits: d };
  if (isNumericTaxId(raw, [14])) return { valid: isValidCnpj(d), type: 'cnpj', digits: d };
  return { valid: false, type: 'invalid', digits: d };
}

export function formatCpfCnpj(raw: string): string {
  const d = normalizeNumericTaxId(raw);
  if (isNumericTaxId(raw, [11])) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (isNumericTaxId(raw, [14])) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return raw;
}

export function formatCentsBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function suggestServiceFromDescription(description: string, fallbackCode?: string): NfseServiceCatalogItem {
  const norm = normalizeForMatch(description);
  let best: { item: NfseServiceCatalogItem; score: number } | null = null;
  for (const item of COMMON_NFSE_SERVICES) {
    let score = 0;
    for (const kw of item.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(norm)) {
        score += kw.length >= 4 ? 2 : 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { item, score };
    }
  }
  if (best) return best.item;
  if (fallbackCode) {
    const byCode = COMMON_NFSE_SERVICES.find((s) => s.code === onlyDigits(fallbackCode));
    if (byCode) return byCode;
  }
  return COMMON_NFSE_SERVICES[0]!;
}

export interface SavedNfseClient {
  name: string;
  taxId: string;
  email?: string | undefined;
  phone?: string | undefined;
}

export interface ParsedNfseMessage {
  valueCents: number | null;
  takerTaxId: string | null;
  takerTaxIdValid: boolean;
  takerName: string | null;
  takerEmail: string | null;
  takerPhone: string | null;
  matchedFromDirectory: boolean;
  description: string | null;
  suggestedService: NfseServiceCatalogItem;
  missingFields: string[];
  readyToConfirm: boolean;
}

function parseBrazilianAmount(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  // Handle "1.200,50" or "450,00" or "1200.50" or "450"
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '');
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

function findClientByName(name: string | null, knownClients?: readonly SavedNfseClient[]): SavedNfseClient | null {
  if (!name || !knownClients?.length) return null;
  const target = normalizeForMatch(name).trim();
  if (!target) return null;
  return (
    knownClients.find((c) => normalizeForMatch(c.name) === target) ||
    knownClients.find((c) => normalizeForMatch(c.name).includes(target) || target.includes(normalizeForMatch(c.name))) ||
    null
  );
}

/**
 * Extracts structured NFS-e fields from a natural Portuguese WhatsApp message.
 * Users do NOT need to speak or type the client's CNPJ — when `knownClients` is provided,
 * the client is resolved automatically by name.
 */
export function parseNfseWhatsappMessage(
  rawText: string,
  defaultServiceCode?: string,
  knownClients?: readonly SavedNfseClient[],
): ParsedNfseMessage {
  const text = rawText.trim();

  // 1. Extract CPF or CNPJ if explicitly provided (optional)
  const taxMatch =
    text.match(/\b(?:cnpj|cpf)\s*[:#-]?\s*([A-Z0-9./-]*\d[A-Z0-9./-]*)/i) ||
    text.match(/\b[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-[A-Z0-9]{2}\b/i) ||
    text.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/);

  const rawTax = taxMatch ? (taxMatch[1] ?? taxMatch[0]) : null;
  const taxCheck = rawTax ? validateCpfOrCnpj(rawTax) : null;
  const textWithoutTax = rawTax ? text.replace(taxMatch![0], ' ') : text;

  // 2. Extract monetary value
  const moneyMatch =
    textWithoutTax.match(/R\$\s*([\d.,]+)/i) ||
    textWithoutTax.match(/\b([\d.,]+)\s*(?:reais|real|brl)\b/i) ||
    textWithoutTax.match(/\bde\s+([\d]+(?:[.,]\d{1,3})*)\b/i);
  const valueCents = moneyMatch?.[1] ? parseBrazilianAmount(moneyMatch[1]) : null;

  // 3. Extract taker name ("para / pra <Nome>" before CNPJ/CPF/por/referente/de)
  const nameMatch = text.match(
    /\b(?:para|pra|cliente|tomador)\s+(?:a\s+|o\s+)?([^(\n]+?)(?=\s*(?:\(|cnpj|cpf|\bpor\b|\breferente\b|\bservi[çc]o\b|\bref\.?\b|,|$))/i,
  );
  const extractedName = nameMatch?.[1]?.trim().replace(/[.,;:\-]+$/, '') || null;

  // Auto-resolve client CNPJ/CPF/email/phone from saved directory by name so user never needs to speak CNPJ
  const matchedClient = !rawTax ? findClientByName(extractedName, knownClients) : null;
  const matchedTaxCheck = matchedClient ? validateCpfOrCnpj(matchedClient.taxId) : null;

  // 4. Extract service description ("por / referente a / serviço: ...")
  const descMatch = text.match(/\b(?:por|referente(?:\s+a[o]?)?|servi[çc]o\s*:?|ref\.?)\s+(.+)$/i);
  const description = descMatch?.[1]?.trim().replace(/[.]+$/, '') || null;

  const suggestedService = suggestServiceFromDescription(description || text, defaultServiceCode);

  const missingFields: string[] = [];
  if (!valueCents) missingFields.push('valor do serviço (ex.: R$ 450,00)');
  if (!description) missingFields.push('descrição do serviço (ex.: por manutenção preventiva)');
  if ((rawTax && !taxCheck?.valid) || (matchedClient && !matchedTaxCheck?.valid)) missingFields.push('CPF/CNPJ válido do tomador (formato inválido ou ainda não suportado pelo emissor integrado)');

  return {
    valueCents,
    takerTaxId: rawTax ? (taxCheck?.digits || null) : (matchedTaxCheck?.digits || null),
    takerTaxIdValid: rawTax ? Boolean(taxCheck?.valid) : matchedClient ? Boolean(matchedTaxCheck?.valid) : true,
    takerName: matchedClient?.name || extractedName,
    takerEmail: matchedClient?.email || null,
    takerPhone: matchedClient?.phone || null,
    matchedFromDirectory: Boolean(matchedClient),
    description,
    suggestedService,
    missingFields,
    readyToConfirm: missingFields.length === 0,
  };
}

export function buildClientWhatsappShareUrl(params: {
  phone?: string | undefined;
  companyName: string;
  nfseNumber: string;
  valueCents: number;
  takerName?: string | undefined;
  accessKey?: string | undefined;
}): string {
  const greeting = params.takerName ? `Olá, ${params.takerName}!` : 'Olá!';
  const lines = [
    `${greeting} Segue a confirmação da sua Nota Fiscal de Serviço (NFS-e #${params.nfseNumber}) emitida por ${params.companyName}.`,
    `Valor: ${formatCentsBRL(params.valueCents)}`,
    ...(params.accessKey ? [`Chave de acesso: ${params.accessKey}`] : []),
    'Obrigado pela confiança!',
  ];
  const digitsPhone = params.phone ? onlyDigits(params.phone) : '';
  const target = digitsPhone.length >= 10 ? (digitsPhone.startsWith('55') ? digitsPhone : `55${digitsPhone}`) : '';
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join('\n'))}`;
}

