// Fiscal transport safety: a timeout, invalid response or ambiguous error is not a rejection.
import { brasiliaDate, xmlValue } from './nfse-dps';

export type FiscalGovResponse = {
  status?: number;
  chaveAcesso?: string;
  nfseXml?: string;
  signedXml?: string;
  eventoXml?: string;
  erros?: Array<{ codigo?: string; descricao?: string }>;
  raw?: string;
  schema_valid_102?: boolean;
};

export const isAccessKey = (value: unknown): value is string => typeof value === 'string' && /^\d{50}$/.test(value);
export const isDpsId = (value: unknown): value is string => typeof value === 'string' && /^DPS\d{42}$/.test(value);
export const fiscalOk = (res: FiscalGovResponse) =>
  Number.isInteger(res.status) && res.status! >= 200 && res.status! < 300 && !res.erros?.length;

export function validCompetence(value: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value <= brasiliaDate(now);
}

export function fiscalLayoutBlocked(competence: string, now: Date): boolean {
  // Conservative until the 1.02 schema and tax regime have been homologated.
  return competence >= '2027-01-01' || brasiliaDate(now) >= '2027-01-01';
}

export function certificateMatches(cnpj: unknown, certCnpj: unknown, validUntil: unknown, now = new Date()): boolean {
  return typeof cnpj === 'string' && /^\d{14}$/.test(cnpj) && cnpj === certCnpj &&
    typeof validUntil === 'string' && Number.isFinite(Date.parse(validUntil)) && Date.parse(validUntil) > now.getTime();
}

export function confirmedInvoice(res: FiscalGovResponse, expectedDps: string) {
  if (!fiscalOk(res) || !isAccessKey(res.chaveAcesso) || typeof res.nfseXml !== 'string' ||
      !isDpsId(expectedDps) || !res.nfseXml.includes('Id="' + expectedDps + '"') ||
      !res.nfseXml.includes('Id="NFS' + res.chaveAcesso + '"')) return null;
  const number = xmlValue(res.nfseXml, 'nNFSe');
  return number && /^\d+$/.test(number) ? { access_key: res.chaveAcesso, nfse_number: number, nfse_xml: res.nfseXml } : null;
}

export function confirmedCancellation(res: FiscalGovResponse, key: string): boolean {
  return fiscalOk(res) && isAccessKey(key) && typeof res.eventoXml === 'string' &&
    xmlValue(res.eventoXml, 'chNFSe') === key &&
    /<(?:\w+:)?e101101(?:\s|>)/.test(res.eventoXml);
}

export function invoiceResponseStatus(status: string): number {
  return status === 'authorized' ? 200 : status === 'pending' || status === 'pending_reconciliation' ? 202 : 409;
}
