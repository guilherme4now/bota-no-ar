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
  { code: '071001', label: 'Limpeza de vias, parques e espaços públicos', keywords: ['limpeza de rua', 'limpeza de vias', 'limpeza de parque', 'limpeza de praca', 'faxina de praca', 'logradouros'] },
  { code: '071002', label: 'Limpeza e conservação de imóveis', keywords: ['faxina', 'diarista', 'limpeza residencial', 'limpeza de imovel', 'limpeza de imoveis', 'limpeza de casa', 'limpeza de apartamento', 'limpeza de escritorio', 'limpeza predial', 'higienizacao residencial'] },
  { code: '071102', label: 'Jardinagem e poda', keywords: ['jardinagem', 'poda'] },
  { code: '070201', label: 'Execução de obra por administração', keywords: ['administracao de obra', 'obra por administracao'] },
  { code: '070202', label: 'Execução de obra por empreitada ou subempreitada', keywords: ['empreitada', 'subempreitada'] },
  { code: '070501', label: 'Reparação, conservação e reforma de imóveis', keywords: ['reforma de casa', 'reforma residencial', 'reforma de imovel', 'reforma predial', 'reparo de parede', 'reparo de imovel', 'reforma de apartamento', 'reforma de edificio'] },
  { code: '060101', label: 'Cabeleireiro, barbearia e manicure', keywords: ['cabelo', 'barbearia', 'manicure', 'pedicure'] },
  { code: '060201', label: 'Estética e depilação', keywords: ['estetica', 'depilacao'] },
  { code: '060301', label: 'Massagens e atividades congêneres', keywords: ['massagem', 'massagens'] },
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

const UNCLASSIFIED_SERVICE: NfseServiceCatalogItem = {
  code: '',
  label: 'Classificação fiscal a confirmar',
  keywords: [],
};

export function suggestServiceFromDescription(description: string, _fallbackCode?: string): NfseServiceCatalogItem {
  const norm = normalizeForMatch(description);
  const matches = (keyword: string) => {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(norm);
  };
  const construction = COMMON_NFSE_SERVICES.filter((item) =>
    ['070201', '070202', '070501'].includes(item.code) && item.keywords.some(matches),
  );
  if (construction.length > 0) return construction.length === 1 ? construction[0]! : UNCLASSIFIED_SERVICE;
  // A trade alone does not identify the legal nature of a construction service.
  if (['pedreiro', 'alvenaria', 'construcao civil', 'obra', 'obras', 'reforma', 'eletricista', 'encanador'].some(matches)) {
    return UNCLASSIFIED_SERVICE;
  }
  const publicCleaning = COMMON_NFSE_SERVICES.find((item) => item.code === '071001')!;
  if (publicCleaning.keywords.some(matches)) return publicCleaning;
  const ranked = COMMON_NFSE_SERVICES.map((item) => ({
    item,
    score: item.keywords.reduce((score, keyword) => score + (matches(keyword) ? (keyword.length >= 4 ? 2 : 1) : 0), 0),
  })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  // No default code or arbitrary tie-breaker may turn an unknown service into a ready invoice.
  if (!ranked[0] || ranked[0].score === ranked[1]?.score) return UNCLASSIFIED_SERVICE;
  return ranked[0].item;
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
  // Do not turn negative, malformed, over-limit or ambiguous amounts into a charge.
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(cleaned);
  const ungrouped = /^\d+(?:[.,]\d{1,2})?$/.test(cleaned);
  if (!grouped && !ungrouped) return null;
  const normalized = grouped ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(',', '.');
  const [whole, fraction = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 999_999_999 ? cents : null;
}

function findClientsByName(name: string | null, knownClients?: readonly SavedNfseClient[]): SavedNfseClient[] {
  if (!name || !knownClients?.length) return [];
  const target = normalizeForMatch(name).trim();
  if (!target) return [];
  const exact = knownClients.filter((c) => normalizeForMatch(c.name).trim() === target);
  return exact.length ? exact : knownClients.filter((c) => normalizeForMatch(c.name).includes(target) || target.includes(normalizeForMatch(c.name)));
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
  const amounts = [...textWithoutTax.matchAll(/R\$\s*([+-]?\s*[\d.,]+)(?:\s*(?:reais|real|brl)\b)?|([+-]?\s*[\d.,]+)\s*(?:reais|real|brl)\b/gi)];
  const fallback = textWithoutTax.match(/\bde\s+([+-]?\s*[\d.,]+)/i);
  const amount = amounts.length === 1 ? (amounts[0]?.[1] ?? amounts[0]?.[2]) : amounts.length === 0 ? fallback?.[1] : undefined;
  const valueCents = amount ? parseBrazilianAmount(amount) : null;

  // 3. Extract taker name ("para / pra <Nome>" before CNPJ/CPF/por/referente/de)
  const nameMatch = text.match(
    /\b(?:para|pra|cliente|tomador)\s+(?:a\s+|o\s+)?([^(\n]+?)(?=\s*(?:\(|cnpj|cpf|\bpor\b|\breferente\b|\bservi[çc]o\b|\bref\.?\b|,|$))/i,
  );
  const extractedName = nameMatch?.[1]?.trim().replace(/[.,;:\-]+$/, '') || null;

  // Auto-resolve client CNPJ/CPF/email/phone from saved directory by name so user never needs to speak CNPJ
  const matches = !rawTax ? findClientsByName(extractedName, knownClients) : [];
  const matchedClient = matches.length === 1 ? matches[0]! : null;
  const matchedTaxCheck = matchedClient ? validateCpfOrCnpj(matchedClient.taxId) : null;

  // 4. Extract service description ("por / referente a / serviço: ...")
  const descMatch = text.match(/\b(?:por|referente(?:\s+a[o]?)?|servi[çc]o\s*:?|ref\.?)\s+(.+)$/i);
  const description = descMatch?.[1]?.trim().replace(/[.]+$/, '') || null;

  const suggestedService = suggestServiceFromDescription(description || '', defaultServiceCode);

  const missingFields: string[] = [];
  if (!valueCents) missingFields.push('valor do serviço (ex.: R$ 450,00)');
  if (!description) missingFields.push('descrição do serviço (ex.: por manutenção preventiva)');
  if (description && !suggestedService.code) missingFields.push('tipo de serviço e código fiscal (detalhe o serviço; para obras, informe se é empreitada, administração ou reforma)');
  if (matches.length > 1) missingFields.push('qual cliente deseja usar (há mais de um cadastro com esse nome)');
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
  environment?: 'production' | 'restricted' | 'simulation';
}): string {
  const greeting = params.takerName ? `Olá, ${params.takerName}!` : 'Olá!';
  const testOnly = params.environment === 'simulation' || params.environment === 'restricted';
  const lines = testOnly ? [
    'SIMULAÇÃO / HOMOLOGAÇÃO — SEM VALOR FISCAL.',
    'Nenhuma nota fiscal válida foi emitida.',
    `Valor de teste: ${formatCentsBRL(params.valueCents)}`,
  ] : [
    `${greeting} Segue a confirmação da sua Nota Fiscal de Serviço (NFS-e #${params.nfseNumber}) emitida por ${params.companyName}.`,
    `Valor: ${formatCentsBRL(params.valueCents)}`,
    ...(params.accessKey ? [`Chave de acesso: ${params.accessKey}`] : []),
    'Obrigado pela confiança!',
  ];
  const digitsPhone = params.phone ? onlyDigits(params.phone) : '';
  const target = digitsPhone.length >= 10 ? (digitsPhone.startsWith('55') ? digitsPhone : `55${digitsPhone}`) : '';
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join('\n'))}`;
}


