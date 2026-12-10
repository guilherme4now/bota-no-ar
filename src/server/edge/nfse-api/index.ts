import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Deno, createClient } from '../_shim';
import {
  NFSE_HOSTS,
  brasiliaDate,
  buildCancellationXml,
  buildDpsXml,
  nfseCancelSchema,
  nfseCertificateUploadSchema,
  nfseCompanyConfigSchema,
  nfseIssueSchema,
  xmlValue,
  type NfseEnvironment,
} from '../../../lib/nfse-dps';
import { decryptCertificateBundle, encryptCertificateBundle } from '../../../lib/nfse-crypto';

const companyQuerySchema = z.object({ company_id: z.string().uuid() });
const danfseQuerySchema = z.object({ company_id: z.string().uuid(), invoice_id: z.string().uuid() });

function getSignerConfig() {
  const url = (Deno.env.get('NFSE_SIGNER_URL') || '').replace(/\/+$/, '');
  const token = Deno.env.get('NFSE_SIGNER_TOKEN') || '';
  const masterKey = Deno.env.get('NFSE_CERT_ENCRYPTION_KEY') || '';
  if (!url || !token || !masterKey) {
    throw new Error('Serviço de emissão NFS-e ainda não configurado (defina NFSE_SIGNER_URL, NFSE_SIGNER_TOKEN e NFSE_CERT_ENCRYPTION_KEY nos Secrets).');
  }
  return { url, token, masterKey };
}

async function callSigner<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { url, token } = getSignerConfig();
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data['error'] || `Falha no serviço assinador NFS-e (HTTP ${res.status}).`));
  }
  return data as T;
}

function subpathFromRequest(req: Request): string {
  const pathname = new URL(req.url).pathname;
  const marker = '/nfse-api';
  const idx = pathname.indexOf(marker);
  const sub = idx >= 0 ? pathname.slice(idx + marker.length) : pathname;
  return sub.replace(/\/+$/, '') || '/';
}

async function authenticateManager(req: Request, companyId: string): Promise<{ client: SupabaseClient; userId: string } | Response> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const authHeader = req.headers.get('authorization') || '';
  if (!supabaseUrl || !supabaseAnon) {
    return Response.json({ error: 'Configuração do servidor incompleta.' }, { status: 500 });
  }
  if (!authHeader.startsWith('Bearer ')) {
    return Response.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
  }
  const client = createClient(supabaseUrl, supabaseAnon, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData?.user?.id) {
    return Response.json({ error: 'Sessão inválida ou expirada.' }, { status: 401 });
  }
  const { data: permitted, error: accessError } = await client.rpc('has_company_access', {
    p_company_id: companyId,
    p_manager_only: true,
  });
  if (accessError || !permitted) {
    return Response.json({ error: 'Apenas gestores autorizados desta empresa podem gerenciar NFS-e.' }, { status: 403 });
  }
  return { client, userId: userData.user.id };
}

function sanitizeConfigRow(row: Record<string, unknown> | null) {
  if (!row) return null;
  const { encrypted_cert_bundle, ...safe } = row;
  return {
    ...safe,
    has_certificate: Boolean(encrypted_cert_bundle),
  };
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });

  const subpath = subpathFromRequest(req);
  const url = new URL(req.url);

  try {
    // 1. GET /config?company_id=...
    if (req.method === 'GET' && subpath === '/config') {
      const { company_id } = companyQuerySchema.parse(Object.fromEntries(url.searchParams));
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;
      const { data, error } = await auth.client
        .from('nfse_company_configs')
        .select('*')
        .eq('company_id', company_id)
        .maybeSingle();
      if (error) throw error;
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown> | null) });
    }

    // 2. POST /config
    if (req.method === 'POST' && subpath === '/config') {
      const parsed = nfseCompanyConfigSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;
      const { data, error } = await auth.client
        .from('nfse_company_configs')
        .upsert(
          {
            company_id: parsed.company_id,
            environment: parsed.environment,
            cnpj: parsed.cnpj,
            city_code: parsed.city_code,
            municipal_subscription: parsed.municipal_subscription || null,
            simples_option: parsed.simples_option,
            simples_apuration: parsed.simples_apuration,
            simples_total_tax_percent: parsed.simples_total_tax_percent,
            dps_series: parsed.dps_series,
            default_service_code: parsed.default_service_code || null,
            default_nbs_code: parsed.default_nbs_code || null,
            updated_by: auth.userId,
          },
          { onConflict: 'company_id' },
        )
        .select('*')
        .single();
      if (error) throw error;
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown>) });
    }

    // 3. POST /certificate
    if (req.method === 'POST' && subpath === '/certificate') {
      const parsed = nfseCertificateUploadSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;

      const { data: existing, error: cfgError } = await auth.client
        .from('nfse_company_configs')
        .select('cnpj')
        .eq('company_id', parsed.company_id)
        .maybeSingle();
      if (cfgError) throw cfgError;
      if (!existing?.cnpj) {
        return Response.json({ error: 'Salve os dados fiscais da empresa (CNPJ e município) antes de enviar o certificado A1.' }, { status: 400 });
      }

      const certCheck = await callSigner<{
        valid: boolean;
        expired: boolean;
        subject: string;
        cnpj: string | null;
        notAfter: string;
      }>('/validate-cert', {
        pfxB64: parsed.pfx_b64,
        passphrase: parsed.passphrase,
      });

      if (certCheck.expired || !certCheck.valid) {
        return Response.json({ error: `Certificado A1 expirado em ${certCheck.notAfter}.` }, { status: 400 });
      }
      if (certCheck.cnpj && certCheck.cnpj !== existing.cnpj) {
        return Response.json(
          { error: `O CNPJ do certificado (${certCheck.cnpj}) não corresponde ao CNPJ cadastrado (${existing.cnpj}).` },
          { status: 400 },
        );
      }

      const { masterKey } = getSignerConfig();
      const encrypted = encryptCertificateBundle(
        { pfxB64: parsed.pfx_b64, passphrase: parsed.passphrase },
        parsed.company_id,
        masterKey,
      );

      const { data, error } = await auth.client
        .from('nfse_company_configs')
        .update({
          encrypted_cert_bundle: encrypted,
          cert_subject: certCheck.subject,
          cert_cnpj: certCheck.cnpj,
          cert_valid_until: certCheck.notAfter,
          updated_by: auth.userId,
        })
        .eq('company_id', parsed.company_id)
        .select('*')
        .single();
      if (error) throw error;
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown>) });
    }

    // 4. GET /invoices?company_id=...
    if (req.method === 'GET' && subpath === '/invoices') {
      const { company_id } = companyQuerySchema.parse(Object.fromEntries(url.searchParams));
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;
      const { data, error } = await auth.client
        .from('nfse_invoices')
        .select('id,company_id,idempotency_key,environment,dps_series,dps_number,dps_id,access_key,nfse_number,status,competence,service_code,description,value_cents,taker_tax_id,taker_name,error_message,issued_at,cancelled_at,created_at')
        .eq('company_id', company_id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return Response.json({ data: data ?? [] });
    }

    // 5. POST /invoices (idempotent issue)
    if (req.method === 'POST' && subpath === '/invoices') {
      const parsed = nfseIssueSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;

      const { data: existingInvoice, error: idempError } = await auth.client
        .from('nfse_invoices')
        .select('*')
        .eq('company_id', parsed.company_id)
        .eq('idempotency_key', parsed.idempotency_key)
        .maybeSingle();
      if (idempError) throw idempError;
      if (existingInvoice && existingInvoice.status !== 'rejected') {
        return Response.json({ data: existingInvoice, idempotent: true });
      }

      const { data: cfg, error: cfgError } = await auth.client
        .from('nfse_company_configs')
        .select('*')
        .eq('company_id', parsed.company_id)
        .maybeSingle();
      if (cfgError) throw cfgError;
      if (!cfg || !cfg.encrypted_cert_bundle) {
        return Response.json({ error: 'Configure os dados fiscais e envie o certificado digital A1 antes de emitir notas.' }, { status: 400 });
      }
      if (cfg.cert_valid_until && Date.parse(cfg.cert_valid_until) < Date.now()) {
        return Response.json({ error: 'O certificado digital A1 desta empresa está expirado.' }, { status: 400 });
      }

      const { masterKey } = getSignerConfig();
      const certBundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, masterKey);
      const { data: nextNumber, error: seqError } = await auth.client.rpc('next_nfse_dps_number', {
        p_company_id: parsed.company_id,
      });
      if (seqError || typeof nextNumber !== 'number') {
        throw seqError ?? new Error('Não foi possível reservar o número da DPS.');
      }

      const now = new Date();
      const environment = cfg.environment as NfseEnvironment;
      const competence = parsed.competence || brasiliaDate(now);
      const { id: dpsIdStr, xml } = buildDpsXml({
        environment,
        issuer: {
          cnpj: cfg.cnpj,
          cityCode: cfg.city_code,
          municipalSubscription: cfg.municipal_subscription || undefined,
          simplesNacionalOption: cfg.simples_option,
          simplesNacionalApuration: cfg.simples_apuration,
          simplesNacionalTotalTaxPercent: cfg.simples_total_tax_percent,
        },
        series: cfg.dps_series,
        number: nextNumber,
        issuedAt: now,
        competence,
        serviceCode: parsed.service_code,
        nbsCode: parsed.nbs_code || cfg.default_nbs_code || undefined,
        description: parsed.description,
        valueCents: parsed.value_cents,
        taker: parsed.taker
          ? {
              taxId: parsed.taker.tax_id,
              name: parsed.taker.name,
              email: parsed.taker.email || undefined,
              phone: parsed.taker.phone || undefined,
            }
          : undefined,
        replaces: parsed.replaces
          ? {
              accessKey: parsed.replaces.access_key,
              reasonCode: parsed.replaces.reason_code,
              reason: parsed.replaces.reason,
            }
          : undefined,
      });

      const { data: pendingRow, error: insertError } = await auth.client
        .from('nfse_invoices')
        .upsert(
          {
            company_id: parsed.company_id,
            idempotency_key: parsed.idempotency_key,
            environment,
            dps_series: cfg.dps_series,
            dps_number: nextNumber,
            dps_id: dpsIdStr,
            status: 'pending',
            competence,
            service_code: parsed.service_code,
            description: parsed.description,
            value_cents: parsed.value_cents,
            taker_tax_id: parsed.taker?.tax_id || null,
            taker_name: parsed.taker?.name || null,
            created_by: auth.userId,
          },
          { onConflict: 'company_id,idempotency_key' },
        )
        .select('*')
        .single();
      if (insertError) throw insertError;

      const host = NFSE_HOSTS[environment].sefin;
      const govRes = await callSigner<{
        status: number;
        chaveAcesso?: string;
        nfseXml?: string;
        signedXml?: string;
        erros?: Array<{ codigo?: string; descricao?: string }>;
        raw?: string;
      }>('/dps', {
        host,
        xml,
        pfxB64: certBundle.pfxB64,
        passphrase: certBundle.passphrase,
      });

      const authorized = govRes.status >= 200 && govRes.status < 300 && Boolean(govRes.chaveAcesso || govRes.nfseXml);
      const nfseNumber = govRes.nfseXml ? xmlValue(govRes.nfseXml, 'nNFSe') || null : null;
      const errText = !authorized
        ? govRes.erros?.map((e) => `${e.codigo ?? ''}: ${e.descricao ?? ''}`).join('; ') || govRes.raw || `Erro HTTP ${govRes.status}`
        : null;

      const { data: updated, error: updateError } = await auth.client
        .from('nfse_invoices')
        .update({
          status: authorized ? 'authorized' : govRes.status >= 500 ? 'pending_reconciliation' : 'rejected',
          access_key: govRes.chaveAcesso || null,
          nfse_number: nfseNumber,
          dps_xml: govRes.signedXml || xml,
          nfse_xml: govRes.nfseXml || null,
          error_message: errText,
          issued_at: authorized ? new Date().toISOString() : null,
        })
        .eq('id', pendingRow.id)
        .select('*')
        .single();
      if (updateError) throw updateError;

      return Response.json({ data: updated }, { status: authorized ? 200 : 422 });
    }

    // 6. POST /invoices/cancel
    if (req.method === 'POST' && subpath === '/invoices/cancel') {
      const parsed = nfseCancelSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;

      const { data: invoice, error: invError } = await auth.client
        .from('nfse_invoices')
        .select('*')
        .eq('id', parsed.invoice_id)
        .eq('company_id', parsed.company_id)
        .maybeSingle();
      if (invError) throw invError;
      if (!invoice || invoice.status !== 'authorized' || !invoice.access_key) {
        return Response.json({ error: 'Apenas notas autorizadas com chave de acesso podem ser canceladas.' }, { status: 400 });
      }

      const { data: cfg, error: cfgError } = await auth.client
        .from('nfse_company_configs')
        .select('cnpj,encrypted_cert_bundle')
        .eq('company_id', parsed.company_id)
        .single();
      if (cfgError || !cfg?.encrypted_cert_bundle) {
        return Response.json({ error: 'Certificado A1 da empresa não encontrado.' }, { status: 400 });
      }

      const { masterKey } = getSignerConfig();
      const certBundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, masterKey);
      const environment = invoice.environment as NfseEnvironment;
      const cancelXml = buildCancellationXml({
        environment,
        cnpj: cfg.cnpj,
        accessKey: invoice.access_key,
        at: new Date(),
        reasonCode: parsed.reason_code,
        reason: parsed.reason,
      });

      const govRes = await callSigner<{
        status: number;
        erros?: Array<{ codigo?: string; descricao?: string }>;
        raw?: string;
      }>('/event', {
        host: NFSE_HOSTS[environment].sefin,
        chave: invoice.access_key,
        xml: cancelXml,
        pfxB64: certBundle.pfxB64,
        passphrase: certBundle.passphrase,
      });

      if (govRes.status < 200 || govRes.status >= 300) {
        const msg = govRes.erros?.map((e) => `${e.codigo ?? ''}: ${e.descricao ?? ''}`).join('; ') || govRes.raw || `HTTP ${govRes.status}`;
        return Response.json({ error: `Governo recusou o cancelamento: ${msg}` }, { status: 422 });
      }

      const { data: updated, error: updError } = await auth.client
        .from('nfse_invoices')
        .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
        .eq('id', invoice.id)
        .select('*')
        .single();
      if (updError) throw updError;
      return Response.json({ data: updated });
    }

    // 7. GET /invoices/danfse?company_id=...&invoice_id=...
    if (req.method === 'GET' && subpath === '/invoices/danfse') {
      const { company_id, invoice_id } = danfseQuerySchema.parse(Object.fromEntries(url.searchParams));
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;

      const { data: invoice, error: invError } = await auth.client
        .from('nfse_invoices')
        .select('access_key,environment,status')
        .eq('id', invoice_id)
        .eq('company_id', company_id)
        .maybeSingle();
      if (invError) throw invError;
      if (!invoice?.access_key) {
        return Response.json({ error: 'Nota fiscal não encontrada ou ainda não autorizada.' }, { status: 404 });
      }

      const { data: cfg, error: cfgError } = await auth.client
        .from('nfse_company_configs')
        .select('encrypted_cert_bundle')
        .eq('company_id', company_id)
        .single();
      if (cfgError || !cfg?.encrypted_cert_bundle) {
        return Response.json({ error: 'Certificado A1 não encontrado.' }, { status: 400 });
      }

      const { masterKey } = getSignerConfig();
      const certBundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, company_id, masterKey);
      const environment = invoice.environment as NfseEnvironment;

      const govRes = await callSigner<{ status: number; pdfB64?: string }>('/get', {
        host: NFSE_HOSTS[environment].adn,
        path: `/danfse/${invoice.access_key}`,
        pfxB64: certBundle.pfxB64,
        passphrase: certBundle.passphrase,
      });

      if (govRes.status < 200 || govRes.status >= 300 || !govRes.pdfB64) {
        return Response.json({ error: 'DANFSe indisponível no momento no portal nacional.' }, { status: 502 });
      }
      return new Response(Buffer.from(govRes.pdfB64, 'base64'), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': `inline; filename="DANFSe-${invoice.access_key}.pdf"`,
        },
      });
    }

    return Response.json({ error: 'Rota NFS-e não encontrada.' }, { status: 404 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : 'Erro interno no serviço NFS-e.' },
      { status: 500 },
    );
  }
}
