import { Deno } from '../_shim';
import type { NfseEnvironment } from '../../../lib/nfse-dps';

function getSignerTransport() {
  const url = (Deno.env.get('NFSE_SIGNER_URL') || '').replace(/\/+$/, '');
  const token = Deno.env.get('NFSE_SIGNER_TOKEN') || '';
  let endpoint: URL | undefined;
  try { endpoint = new URL(url); } catch { /* configuration missing or invalid */ }
  if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || !token.trim()) {
    throw new Error('Serviço de emissão NFS-e ainda não configurado (defina NFSE_SIGNER_URL, NFSE_SIGNER_TOKEN e NFSE_CERT_ENCRYPTION_KEY nos Secrets).');
  }
  return { url, token };
}

export function fiscalVaultConfigured(): boolean {
  return Boolean(Deno.env.get('NFSE_CERT_ENCRYPTION_KEY')?.trim());
}

export function getSignerConfig() {
  const transport = getSignerTransport();
  const masterKey = Deno.env.get('NFSE_CERT_ENCRYPTION_KEY') || '';
  if (!masterKey.trim()) throw new Error('Cofre de certificados ainda não configurado.');
  return { ...transport, masterKey };
}

export async function callSigner<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { url, token } = getSignerConfig();
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
    redirect: 'error',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data['error'] || `Falha no serviço assinador NFS-e (HTTP ${res.status}).`));
  }
  return data as T;
}

export type SignerStatus = 'not_configured' | 'unavailable' | 'unauthorized' | 'update_required' | 'scope_mismatch' | 'verified';
export async function probeSignerConnection(environment?: NfseEnvironment): Promise<{ status: SignerStatus; scope?: 'restricted' | 'mixed'; restricted102?: boolean }> {
  let signer: ReturnType<typeof getSignerTransport>;
  try { signer = getSignerTransport(); } catch { return { status: 'not_configured' }; }
  try {
    const response = await fetch(signer.url + '/ready', {
      method: 'POST', headers: { authorization: `Bearer ${signer.token}`, 'content-type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(6000), cache: 'no-store', redirect: 'error',
    });
    if ([401, 403].includes(response.status)) return { status: 'unauthorized' };
    if (response.status === 404 || response.status === 405) return { status: 'update_required' };
    if (!response.ok) return { status: 'unavailable' };
    const body = await response.json();
    if (body.ok !== true || body.status !== 200 || body.mode !== 'multi-tenant-stateless' ||
        !['restricted', 'mixed'].includes(body.scope) || body.layout !== '1.01') return { status: 'update_required' };
    const scope = body.scope as 'restricted' | 'mixed';
    if ((scope === 'restricted' && environment === 'production') ||
        (Deno.env.get('NFSE_SIGNER_REQUIRE_RESTRICTED') === 'true' && scope !== 'restricted')) {
      return { status: 'scope_mismatch', scope };
    }
    return { status: 'verified', scope, restricted102: scope === 'restricted' && body.restricted_issue_102 === true };
  } catch { return { status: 'unavailable' }; }
}



// Issuance still requires the certificate vault, even when HTTPS is working.
export async function probeSigner(environment?: NfseEnvironment): Promise<Awaited<ReturnType<typeof probeSignerConnection>>> {
  if (!fiscalVaultConfigured()) return { status: 'not_configured' };
  return probeSignerConnection(environment);
}
