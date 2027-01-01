// Adapted from gabrielbuzziv/emissor-nfse-nacional (MIT License)
// Canonical XML builders and Zod schemas for multi-tenant NFS-e Nacional (DPS + Cancellation).
import { z } from 'zod';
import { isNumericTaxId, normalizeNumericTaxId } from './nfse-identity';

export type NfseEnvironment = 'production' | 'restricted';
export type SimplesOption = '2' | '3'; // 2 = MEI, 3 = ME/EPP

export const NFSE_NS = 'http://www.sped.fazenda.gov.br/nfse';
const LAYOUT_VERSION = '1.01';
const APP_VERSION = 'atentai-nfse-1';
const TAX_ID_CNPJ = '2';

export const NFSE_HOSTS = {
  production: { sefin: 'sefin.nfse.gov.br', adn: 'adn.nfse.gov.br' },
  restricted: { sefin: 'sefin.producaorestrita.nfse.gov.br', adn: 'adn.producaorestrita.nfse.gov.br' },
} as const satisfies Record<NfseEnvironment, { sefin: string; adn: string }>;

const digits = (text: string): string => text.replace(/\D/g, '');
const numericTaxId = (value: string, lengths: readonly number[]): string => {
  if (!isNumericTaxId(value, lengths)) throw new Error('Identificador fiscal não suportado pelo leiaute 1.01 do emissor.');
  return normalizeNumericTaxId(value);
};

export const nfseCompanyConfigSchema = z.object({
  company_id: z.string().uuid(),
  environment: z.enum(['restricted', 'production']).default('restricted'),
  cnpj: z.string().refine((v) => isNumericTaxId(v, [14]), 'O emissor atual exige CNPJ numérico com 14 dígitos.').transform(normalizeNumericTaxId),
  city_code: z.string().transform(digits).refine((v) => v.length === 7, 'Código IBGE do município deve ter 7 dígitos.'),
  municipal_subscription: z.string().trim().max(30).optional().default(''),
  simples_option: z.enum(['2', '3']).default('3'),
  simples_apuration: z.enum(['1', '2', '3']).default('1'),
  simples_total_tax_percent: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Alíquota do Simples deve estar no formato 6.00.')
    .default('6.00'),
  dps_series: z
    .string()
    .transform(digits)
    .refine((v) => v.length >= 1 && v.length <= 5 && Number(v) >= 1 && Number(v) <= 49999, 'Série DPS deve estar entre 1 e 49999.')
    .default('1'),
  default_service_code: z
    .string()
    .transform(digits)
    .refine((v) => v === '' || v.length === 6, 'Código de tributação nacional (cTribNac) deve ter 6 dígitos.')
    .optional()
    .default(''),
  default_nbs_code: z
    .string()
    .transform(digits)
    .refine((v) => v === '' || v.length === 9, 'Código NBS deve ter 9 dígitos.')
    .optional()
    .default(''),
});

export type NfseCompanyConfigInput = z.infer<typeof nfseCompanyConfigSchema>;

export const nfseCertificateUploadSchema = z.object({
  company_id: z.string().uuid(),
  pfx_b64: z.string().min(100, 'Arquivo .pfx inválido.').max(280_000, 'Arquivo .pfx muito grande.'),
  passphrase: z.string().min(1, 'Informe a senha do certificado A1.').max(200),
});

export const nfseIssueSchema = z.object({
  company_id: z.string().uuid(),
  idempotency_key: z.string().trim().min(6).max(120),
  competence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Competência deve estar no formato AAAA-MM-DD.').optional(),
  service_code: z.string().transform(digits).refine((v) => v.length === 6, 'Código de tributação nacional deve ter 6 dígitos.'),
  nbs_code: z
    .string()
    .transform(digits)
    .refine((v) => v === '' || v.length === 9, 'Código NBS deve ter 9 dígitos.')
    .optional(),
  description: z.string().trim().min(5, 'Descrição do serviço muito curta.').max(2000),
  value_cents: z.number().int().min(1, 'Valor deve ser maior que zero.').max(999_999_999),
  taker: z
    .object({
      tax_id: z
        .string()
        .refine((v) => isNumericTaxId(v, [11, 14]), 'O emissor atual exige CPF ou CNPJ numérico do tomador.').transform(normalizeNumericTaxId),
      name: z.string().trim().min(2).max(300),
      email: z.string().trim().email('E-mail do tomador inválido.').max(80).optional().or(z.literal('')),
      phone: z.string().max(30).transform(digits).refine((v) => v.length <= 20, 'Telefone inválido.').optional().default(''),
    })
    .optional(),
  replaces: z
    .object({
      access_key: z.string().regex(/^\d{50}$/, 'Chave de acesso substituída deve ter 50 dígitos.'),
      reason_code: z.enum(['01', '02', '03', '04', '05', '99']),
      reason: z.string().trim().min(15).max(255).optional(),
    })
    .optional(),
});

export type NfseIssueInput = z.infer<typeof nfseIssueSchema>;

// Anexo VII IndOp IBS/CBS v1.03.00 (NT009), coluna indNFSe = S.
// This is only a structural allowlist, not a determination of tax applicability.
export const NFSE_102_IND_OP = [
  '010101', '010102', '010103', '010106', '020101', '020102', '020201',
  '020202', '020301', '020401', '030101', '030102', '040101', '050101',
  '050102', '050201', '060101', '070101', '070102', '100101', '100102',
  '100201', '100301', '100302', '100401', '100501', '100502', '100601',
] as const;
export const nfse102TaxSchema = z.object({
  ind_final: z.enum(['0', '1']),
  ind_op: z.enum(NFSE_102_IND_OP),
  cst: z.string().regex(/^\d{3}$/, 'Informe o CST de 3 dígitos validado pelo responsável fiscal.'),
  class_trib: z.string().regex(/^\d{6}$/, 'Informe a classificação tributária com 6 dígitos.'),
}).strict().refine(v => v.class_trib.startsWith(v.cst), 'A classificação tributária deve corresponder ao CST.');
export const nfse102PreflightSchema = nfseIssueSchema.omit({ idempotency_key: true, replaces: true }).extend({
  taker: nfseIssueSchema.shape.taker.unwrap(),
  ibs_cbs: nfse102TaxSchema,
}).strict();
export const nfse102PilotSchema = nfse102PreflightSchema.extend({ confirm_test: z.literal(true) });
export type Nfse102Tax = z.infer<typeof nfse102TaxSchema>;


export const nfseCancelSchema = z.object({
  company_id: z.string().uuid(),
  invoice_id: z.string().uuid(),
  reason_code: z.enum(['1', '2', '9']).default('1'),
  reason: z.string().trim().min(15, 'Motivo do cancelamento deve ter pelo menos 15 caracteres.').max(255),
});

export interface NfseIssuer {
  cnpj: string;
  cityCode: string;
  municipalSubscription?: string | undefined;
  simplesNacionalOption: SimplesOption;
  simplesNacionalApuration?: '1' | '2' | '3' | undefined;
  simplesNacionalTotalTaxPercent?: string | undefined;
}

export interface DpsBuildInput {
  environment: NfseEnvironment;
  issuer: NfseIssuer;
  series: string;
  number: number;
  issuedAt: Date;
  competence: string;
  serviceCode: string;
  nbsCode?: string | undefined;
  description: string;
  valueCents: number;
  taker?: {
    taxId: string;
    name: string;
    email?: string | undefined;
    phone?: string | undefined;
  } | undefined;
  replaces?: {
    accessKey: string;
    reasonCode: '01' | '02' | '03' | '04' | '05' | '99';
    reason?: string | undefined;
  } | undefined;
}

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const el = (name: string, content: string | readonly string[]): string =>
  `<${name}>${typeof content === 'string' ? escapeXml(content) : content.join('')}</${name}>`;

const opt = (name: string, content: string | undefined): string => (content ? el(name, content) : '');

const centsToDecimal = (cents: number): string => (cents / 100).toFixed(2);
const clip = (value: string, max: number): string => value.trim().slice(0, max);

/** Brasília time (UTC-3, no DST since 2019) in NFS-e layout format. */
export const brasiliaDateTime = (date: Date): string =>
  `${new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 19)}-03:00`;

export const brasiliaDate = (date: Date): string => brasiliaDateTime(date).slice(0, 10);

/** "DPS" + city (7) + inscription type (1) + CNPJ (14) + series (5) + number (15). */
export const dpsId = (issuer: NfseIssuer, series: string, number: number): string =>
  `DPS${digits(issuer.cityCode)}${TAX_ID_CNPJ}${numericTaxId(issuer.cnpj, [14])}${digits(series).padStart(5, '0')}${String(number).padStart(15, '0')}`;

export function buildDpsXml(input: DpsBuildInput): { id: string; xml: string } {
  return serializeDps(input);
}

/** Restricted 1.02 XML; transmission is only allowed by the separately gated pilot. */
export function buildDps102Preview(input: DpsBuildInput, tax: Nfse102Tax): { id: string; xml: string } {
  if (input.environment !== 'restricted' || !input.taker || input.replaces) {
    throw new Error('Prévia 1.02 exclusiva de homologação, com tomador igual ao destinatário e sem substituição.');
  }
  return serializeDps(input, nfse102TaxSchema.parse(tax));
}

function serializeDps(input: DpsBuildInput, tax?: Nfse102Tax): { id: string; xml: string } {
  const { issuer } = input;
  const id = dpsId(issuer, input.series, input.number);
  const isMeEpp = issuer.simplesNacionalOption === '3';
  const description = clip(tax ? input.description.replace(/\r\n?/g, '\n') : input.description, 2000);
  const takerTaxId = input.taker ? numericTaxId(input.taker.taxId, [11, 14]) : '';
  const takerXml = input.taker
    ? el('toma', [
        el(takerTaxId.length === 14 ? 'CNPJ' : 'CPF', takerTaxId),
        el('xNome', clip(input.taker.name, 300)),
        opt('fone', input.taker.phone ? digits(input.taker.phone) : undefined),
        opt('email', input.taker.email ? clip(input.taker.email, 80) : undefined),
      ])
    : '';

  const totalTaxXml = isMeEpp
    ? el('totTrib', [el('pTotTribSN', issuer.simplesNacionalTotalTaxPercent ?? '0')])
    : el('totTrib', [el('indTotTrib', '0')]);

  const body = [
    el('tpAmb', input.environment === 'production' ? '1' : '2'),
    el('dhEmi', brasiliaDateTime(input.issuedAt)),
    el('verAplic', APP_VERSION),
    el('serie', digits(input.series).padStart(5, '0')),
    el('nDPS', String(input.number)),
    el('dCompet', input.competence),
    el('tpEmit', '1'),
    input.environment === 'restricted' ? el('finNFSe', '0') : '',
    el('cLocEmi', digits(issuer.cityCode)),
    input.replaces
      ? el('subst', [
          el('chSubstda', input.replaces.accessKey),
          el('cMotivo', input.replaces.reasonCode),
          input.replaces.reason ? el('xMotivo', input.replaces.reason.trim().padEnd(15, '.').slice(0, 255)) : '',
        ])
      : '',
    el('prest', [
      el('CNPJ', numericTaxId(issuer.cnpj, [14])),
      opt('IM', issuer.municipalSubscription || undefined),
      el('regTrib', [
        el('opSimpNac', issuer.simplesNacionalOption),
        isMeEpp ? el('regApTribSN', issuer.simplesNacionalApuration ?? '1') : '',
        el('regEspTrib', '0'),
      ]),
    ]),
    takerXml,
    tax ? el('indDest', '0') : '',
    el('serv', [
      el('locPrest', [el('cLocPrestacao', digits(issuer.cityCode))]),
      el(
        'cServ',
        input.environment === 'production'
          ? [el('cTribNac', digits(input.serviceCode)), el('xDescServ', description), opt('cNBS', input.nbsCode ? digits(input.nbsCode) : undefined)]
          : [el('cTribNac', digits(input.serviceCode)), opt('cNBS', input.nbsCode ? digits(input.nbsCode) : undefined), el('xDescServ', description)],
      ),
    ]),
    el('valores', [
      el('vServPrest', [el('vServ', centsToDecimal(input.valueCents))]),
      el('trib', [el('tribMun', [el('tribISSQN', '1'), el('tpRetISSQN', '1')]), totalTaxXml]),
    ]),
    tax ? el('IBSCBS', [
      el('indFinal', tax.ind_final), el('cIndOp', tax.ind_op),
      el('valores', [el('trib', [el('CST', tax.cst), el('cClassTrib', tax.class_trib)])]),
    ]) : '',
  ].join('');

  return {
    id,
    xml: `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NFSE_NS}" versao="${tax ? '1.02' : LAYOUT_VERSION}"><infDPS Id="${id}">${body}</infDPS></DPS>`,
  };
}

export function buildCancellationXml(input: {
  environment: NfseEnvironment;
  cnpj: string;
  accessKey: string;
  at: Date;
  reasonCode: '1' | '2' | '9';
  reason: string;
  layout?: '1.01' | '1.02';
}): string {
  if (input.layout === '1.02' && input.environment !== 'restricted') throw new Error('Evento 1.02 exclusivo de homologação.');
  const eventCode = '101101';
  const id = `PRE${input.accessKey}${eventCode}`;
  const body = [
    el('tpAmb', input.environment === 'production' ? '1' : '2'),
    el('verAplic', APP_VERSION),
    el('dhEvento', brasiliaDateTime(input.at)),
    el('CNPJAutor', numericTaxId(input.cnpj, [14])),
    el('chNFSe', input.accessKey),
    el(`e${eventCode}`, [
      el('xDesc', 'Cancelamento de NFS-e'),
      el('cMotivo', input.reasonCode),
      el('xMotivo', input.reason.replace(/\r\n?/g, '\n').trim().padEnd(15, '.').slice(0, 255)),
    ]),
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8"?><pedRegEvento xmlns="${NFSE_NS}" versao="${input.layout || LAYOUT_VERSION}"><infPedReg Id="${id}">${body}</infPedReg></pedRegEvento>`;
}

export const xmlValue = (xml: string, tag: string): string | undefined =>
  xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1];

