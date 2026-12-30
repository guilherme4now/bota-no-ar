// The Receita Federal CNPJ format has 12 alphanumeric characters and two numeric DVs.
// This validates the checksum locally, not registration, status, ownership or tax eligibility.
export const PFAE_PORTAL_URL = 'https://www.gov.br/pt-br/servicos/inscrever-ou-atualizar-cnpj-de-pessoa-fisica-com-atividade-economica';
export const CNPJ_STATUS_URL = 'https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/';
export const NATIONAL_NFSE_PORTAL_URL = 'https://www.nfse.gov.br/EmissorNacional/';

export function normalizeCnpj(raw: string): string {
  return raw.trim().replace(/[.\/-]/g, '').toUpperCase();
}

export function checkCnpjFormat(raw: string): { valid: boolean; alphanumeric: boolean; normalized: string } {
  const normalized = normalizeCnpj(raw);
  const alphanumeric = /[A-Z]/.test(normalized);
  if (!/^[A-Za-z0-9.\/-]+$/.test(raw.trim()) || !/^[A-Z0-9]{12}[0-9]{2}$/.test(normalized) || /^(\d)\1{13}$/.test(normalized)) {
    return { valid: false, alphanumeric, normalized };
  }
  const digit = (base: string) => {
    const sum = [...base].reverse().reduce((acc, char, i) => acc + (char.charCodeAt(0) - 48) * (2 + i % 8), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const base = normalized.slice(0, 12);
  const first = digit(base);
  const second = digit(base + first);
  return { valid: normalized.slice(12) === `${first}${second}`, alphanumeric, normalized };
}

// The existing DPS 1.01 integration is numeric-only. Never silently drop letters
// (including a letter appended to an otherwise valid fiscal identifier).
export function normalizeNumericTaxId(raw: string): string {
  return raw.trim().replace(/[.\/-]/g, '');
}

export function isNumericTaxId(raw: string, lengths: readonly number[]): boolean {
  const normalized = normalizeNumericTaxId(raw);
  return /^\d+$/.test(normalized) && lengths.includes(normalized.length);
}
