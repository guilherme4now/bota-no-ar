import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Deno, createClient } from '../_shim';
import {
  NFSE_HOSTS,
  brasiliaDate,
  buildCancellationXml,
  buildDpsXml,
  buildDps102Preview,
  nfse102PreflightSchema,
  nfse102PilotSchema,
  nfseCancelSchema,
  nfseCertificateUploadSchema,
  nfseCompanyConfigSchema,
  nfseIssueSchema,
  type NfseEnvironment,
} from '../../../lib/nfse-dps';
import { evaluateIbsCbsCompliance, runFiscalAudit } from '../../../lib/nfse-fiscal-audit';
import { validateCpfOrCnpj } from '../../../lib/nfse-whatsapp-parser';
import { certificateMatches, confirmedCancellation, confirmedInvoice, fiscalLayoutBlocked, fiscalOk, invoiceResponseStatus, isAccessKey, isDpsId, validCompetence, type FiscalGovResponse } from '../../../lib/nfse-safety';
import { decryptCertificateBundle, encryptCertificateBundle } from '../../../lib/nfse-crypto';
import { callSigner, getSignerConfig, probeSigner, probeSignerConnection, fiscalVaultConfigured } from '../shared/nfse-signer-client';

function pilotAllowed(companyId: string, cfg: { environment: string; cnpj: string } | null | undefined) {
  return cfg?.environment === 'restricted' &&
    companyId === Deno.env.get('NFSE_102_PILOT_COMPANY_ID') &&
    cfg.cnpj === Deno.env.get('NFSE_102_PILOT_CNPJ') &&
    validateCpfOrCnpj(cfg.cnpj).valid;
}

const isPilotInvoice = (invoice: { idempotency_key?: string }) =>
  String(invoice.idempotency_key || '').startsWith('fiscal-102-pilot:');

const companyQuerySchema = z.object({ company_id: z.string().uuid() });
const danfseQuerySchema = z.object({ company_id: z.string().uuid(), invoice_id: z.string().uuid() });

async function requireSigner(environment: NfseEnvironment): Promise<Response | null> {
  const result = await probeSigner(environment);
  return result.status === 'verified' ? null : Response.json({
    error: 'Assinador não autorizado, desatualizado ou incompatível com o ambiente fiscal. Nenhuma nova operação foi enviada.',
    signer_status: result.status,
  }, { status: 503 });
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
    // Read-only integration diagnostic, separate from loading fiscal data.
    // No certificate, document, company CNPJ or invoice is sent to the signer.
    if (req.method === 'GET' && subpath === '/diagnostic') {
      const { company_id } = companyQuerySchema.parse(Object.fromEntries(url.searchParams));
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;
      const [cfg, history, connection] = await Promise.allSettled([
        auth.client.from('nfse_company_configs').select('environment,cnpj').eq('company_id', company_id).maybeSingle(),
        auth.client.from('nfse_invoices').select('id').eq('company_id', company_id).limit(1),
        probeSignerConnection('restricted'),
      ]);
      const configOk = cfg.status === 'fulfilled' && !cfg.value.error;
      const historyOk = history.status === 'fulfilled' && !history.value.error;
      const signer = connection.status === 'fulfilled' ? connection.value : { status: 'unavailable' as const };
      const environment = configOk && cfg.status === 'fulfilled' ? cfg.value.data?.environment : null;
      return Response.json({
        signer_status: signer.status,
        signer_scope: 'scope' in signer ? signer.scope ?? null : null,
        vault_configured: fiscalVaultConfigured(),
        config_readable: configOk,
        history_readable: historyOk,
        company_configured: Boolean(configOk && cfg.status === 'fulfilled' && cfg.value.data?.cnpj),
        environment_compatible: environment !== 'production' && signer.status === 'verified' && signer.scope === 'restricted',
        checked_at: new Date().toISOString(),
        fiscal_submission: false,
      }, { headers: { 'cache-control': 'no-store' } });
    }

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
      const signer = await probeSigner(data?.environment as NfseEnvironment | undefined);
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown> | null),
        signer_ready: signer.status === 'verified', signer_status: signer.status, signer_scope: signer.scope ?? null, restricted_issue_102: Boolean(pilotAllowed(company_id, data) && signer.restricted102) });
    }

    // 2. POST /config
    if (req.method === 'POST' && subpath === '/config') {
      const parsed = nfseCompanyConfigSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;
      if (parsed.environment === 'production' && Deno.env.get('NFSE_SIGNER_REQUIRE_RESTRICTED') === 'true')
        return Response.json({ error: 'Esta integração fiscal é exclusiva de homologação.' }, { status: 409 });
      if (!validateCpfOrCnpj(parsed.cnpj).valid) return Response.json({ error: 'CNPJ do emitente inválido.' }, { status: 400 });
      const { data: previous, error: previousError } = await auth.client.from('nfse_company_configs')
        .select('cnpj').eq('company_id', parsed.company_id).maybeSingle();
      if (previousError) throw previousError;
      const cnpjChanged = Boolean(previous && previous.cnpj !== parsed.cnpj);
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
            ...(cnpjChanged ? { encrypted_cert_bundle: null, cert_subject: null, cert_cnpj: null, cert_valid_until: null } : {}),
          },
          { onConflict: 'company_id' },
        )
        .select('*')
        .single();
      if (error) throw error;
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown>) });
    }

    // Revalidate the currently saved encrypted A1 without changing fiscal data,
    // reserving a DPS, signing a document or contacting SEFIN.
    if (req.method === 'POST' && subpath === '/certificate/check') {
      const { company_id } = companyQuerySchema.parse(await req.json());
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;
      const { data: cfg, error } = await auth.client.from('nfse_company_configs')
        .select('cnpj,environment,encrypted_cert_bundle,cert_cnpj,cert_valid_until')
        .eq('company_id', company_id).maybeSingle();
      if (error) throw error;
      if (!cfg?.encrypted_cert_bundle) return Response.json({ error: 'Nenhum certificado A1 foi salvo nesta empresa.' }, { status: 400 });
      const signerFailure = await requireSigner(cfg.environment as NfseEnvironment);
      if (signerFailure) return signerFailure;
      let bundle: ReturnType<typeof decryptCertificateBundle>;
      try {
        bundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, company_id, getSignerConfig().masterKey);
      } catch {
        return Response.json({ error: 'Não foi possível abrir o certificado armazenado. Confira a chave de criptografia original com o administrador; não a substitua.' }, { status: 409 });
      }
      try {
        const check = await callSigner<{ valid: boolean; cnpj: string | null; notAfter: string }>('/validate-cert', { pfxB64: bundle.pfxB64, passphrase: bundle.passphrase });
        if (!check.valid || !certificateMatches(cfg.cnpj, check.cnpj, check.notAfter))
          return Response.json({ error: 'O certificado armazenado não corresponde ao CNPJ ou está fora da validade.' }, { status: 400 });
        return Response.json({ verified: true, valid_until: check.notAfter, environment: cfg.environment, fiscal_submission: false });
      } catch {
        return Response.json({ error: 'Não foi possível validar o A1 no assinador. Nenhum documento fiscal foi transmitido.' }, { status: 503 });
      }
    }

    // 3. POST /certificate
    if (req.method === 'POST' && subpath === '/certificate') {
      const parsed = nfseCertificateUploadSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;

      const { data: existing, error: cfgError } = await auth.client
        .from('nfse_company_configs')
        .select('cnpj,environment')
        .eq('company_id', parsed.company_id)
        .maybeSingle();
      if (cfgError) throw cfgError;
      if (!existing?.cnpj) {
        return Response.json({ error: 'Salve os dados fiscais da empresa (CNPJ e município) antes de enviar o certificado A1.' }, { status: 400 });
      }

      const signerFailure = await requireSigner(existing.environment as NfseEnvironment);
      if (signerFailure) return signerFailure;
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
      if (!certificateMatches(existing.cnpj, certCheck.cnpj, certCheck.notAfter)) {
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
        .eq('cnpj', existing.cnpj)
        .select('*')
        .single();
      if (error) throw error;
      return Response.json({ data: sanitizeConfigRow(data as Record<string, unknown>) });
    }

    // A signed, schema-validated preview is not an issued or authorized NFS-e.
    // Never reserve a DPS sequence, write an invoice or call a government endpoint.
    if (req.method === 'POST' && subpath === '/preview-102') {
      const parsed = nfse102PreflightSchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;
      const { data: cfg, error } = await auth.client.from('nfse_company_configs')
        .select('*').eq('company_id', parsed.company_id).maybeSingle();
      if (error) throw error;
      if (!cfg?.encrypted_cert_bundle || cfg.environment !== 'restricted') return Response.json({
        error: 'Configure o ambiente de homologação e o certificado A1 primeiro.',
      }, { status: 409 });
      const now = new Date();
      const competence = parsed.competence || brasiliaDate(now);
      if (!validCompetence(competence, now) || !validateCpfOrCnpj(parsed.taker.tax_id).valid ||
          !certificateMatches(cfg.cnpj, cfg.cert_cnpj, cfg.cert_valid_until, now)) return Response.json({
        error: 'Confira a competência, CPF/CNPJ do tomador e validade do certificado.',
      }, { status: 400 });
      const signer = await probeSigner('restricted');
      if (signer.status !== 'verified' || signer.scope !== 'restricted') return Response.json({
        error: 'Assinador de homologação indisponível ou incompatível.',
      }, { status: 503 });
      try {
        const bundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, getSignerConfig().masterKey);
        const { xml } = buildDps102Preview({
          environment: 'restricted', issuer: {
            cnpj: cfg.cnpj, cityCode: cfg.city_code, municipalSubscription: cfg.municipal_subscription || undefined,
            simplesNacionalOption: cfg.simples_option, simplesNacionalApuration: cfg.simples_apuration,
            simplesNacionalTotalTaxPercent: cfg.simples_total_tax_percent,
          }, series: cfg.dps_series, number: 1, issuedAt: now, competence,
          serviceCode: parsed.service_code, nbsCode: parsed.nbs_code || cfg.default_nbs_code || undefined,
          description: parsed.description, valueCents: parsed.value_cents,
          taker: { taxId: parsed.taker.tax_id, name: parsed.taker.name, email: parsed.taker.email, phone: parsed.taker.phone },
        }, parsed.ibs_cbs);
        const result = await callSigner<{ status: number; layout: string; xsd_valid: boolean; signed: boolean; fiscal_submission: boolean }>(
          '/preview-102', { xml, ...bundle, cnpj: cfg.cnpj },
        );
        if (result.status !== 200 || result.layout !== '1.02' || result.xsd_valid !== true ||
            result.signed !== true || result.fiscal_submission !== false) throw new Error('Prévia sem validação.');
        return Response.json({ layout: '1.02', xsd_valid: true, signed: true, fiscal_submission: false,
          authorized: false, tax_rules_verified: false });
      } catch {
        return Response.json({ error: 'Prévia não validada. Confira os dados, certificado e atualização do assinador. Nenhuma nota foi transmitida.' }, { status: 422 });
      }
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
    if (req.method === 'POST' && (subpath === '/invoices' || subpath === '/invoices/test-102')) {
      const is102 = subpath === '/invoices/test-102';
      const body = await req.json();
      const pilot = is102 ? nfse102PilotSchema.parse(body) : null;
      const parsed = nfseIssueSchema.parse(pilot ? { ...pilot, idempotency_key: 'restricted-pilot-only' } : body);
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;

      if (!is102) {
        const { data: existingInvoice, error: idempError } = await auth.client
          .from('nfse_invoices')
          .select('*')
          .eq('company_id', parsed.company_id)
          .eq('idempotency_key', parsed.idempotency_key)
          .maybeSingle();
        if (idempError) throw idempError;
        if (existingInvoice) {
          return Response.json({ data: existingInvoice, idempotent: true }, { status: invoiceResponseStatus(existingInvoice.status) });
        }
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
      const now = new Date();
      const environment = cfg.environment as NfseEnvironment;
      const competence = parsed.competence || brasiliaDate(now);
      if (!validCompetence(competence, now)) return Response.json({ error: 'Competência inválida ou futura.' }, { status: 400 });
      if (is102 && (!pilotAllowed(parsed.company_id, cfg) || !['2', '3'].includes(cfg.simples_option))) return Response.json({
        error: 'Piloto 1.02 não habilitado para este emitente ou regime. Nenhuma DPS foi enviada.',
      }, { status: 403 });
      if (!is102 && fiscalLayoutBlocked(competence, now)) return Response.json({ error: 'Emissão suspensa: o leiaute fiscal 1.02 / IBS-CBS ainda precisa de homologação. Utilize o emissor oficial.' }, { status: 409 });
      if (!certificateMatches(cfg.cnpj, cfg.cert_cnpj, cfg.cert_valid_until, now)) return Response.json({ error: 'Certificado vencido, sem CNPJ confirmado ou incompatível. Reenvie o A1.' }, { status: 400 });
      if (parsed.replaces) return Response.json({ error: 'Substituição de nota requer homologação específica; utilize o emissor oficial.' }, { status: 409 });
      const audit = runFiscalAudit({
        issuer: { cnpj: cfg.cnpj, cityCode: cfg.city_code, simplesOption: cfg.simples_option, dpsSeries: cfg.dps_series,
          environment, hasCertificate: true, certCnpj: cfg.cert_cnpj, certValidUntil: cfg.cert_valid_until, integrationReady: true },
        recipient: { name: parsed.taker?.name, taxId: parsed.taker?.tax_id },
        operation: { documentType: 'NFS-e', competenceDate: competence, serviceCode: parsed.service_code,
          description: parsed.description, valueCents: parsed.value_cents },
        now,
      });
      const ibsBlocker = evaluateIbsCbsCompliance({ simplesOption: cfg.simples_option, operationDate: brasiliaDate(now) }).blockingMessage;
      const pilotAuditOk = is102 && !audit.pending.length && audit.blockers.every(b => b === ibsBlocker) &&
        Boolean(parsed.taker && validateCpfOrCnpj(parsed.taker.tax_id).valid);
      if (!audit.canEmit && !pilotAuditOk) return Response.json({ error: audit.blockers[0] || audit.pending[0] || 'Auditoria fiscal pendente.' }, { status: 400 });
      // Stable fingerprint across tabs/devices for an identical fiscal operation.
      // A deliberate identical second document must use an independently verified
      // workflow; do not issue another merely because a browser produced a new UUID.
      const operationKey = is102 ? 'fiscal-102-pilot:' + createHash('sha256').update(parsed.company_id).digest('hex') : 'fiscal-v2:' + createHash('sha256').update(JSON.stringify([
        parsed.company_id, environment, cfg.cnpj, competence, parsed.service_code,
        parsed.nbs_code || cfg.default_nbs_code || '', parsed.description.trim().replace(/\s+/g, ' '), parsed.value_cents,
        parsed.taker?.tax_id || '', parsed.taker?.name?.trim().replace(/\s+/g, ' ') || '',
      ])).digest('hex');
      const { data: priorOperation, error: priorError } = await auth.client.from('nfse_invoices').select('*')
        .eq('company_id', parsed.company_id).eq('idempotency_key', operationKey).maybeSingle();
      if (priorError) throw priorError;
      if (priorOperation) return Response.json({ data: priorOperation, idempotent: true }, { status: invoiceResponseStatus(priorOperation.status) });
      const { data: unresolved, error: unresolvedError } = await auth.client.from('nfse_invoices')
        .select('id,status').eq('company_id', parsed.company_id).eq('environment', environment)
        .in('status', ['pending', 'pending_reconciliation']).limit(1);
      if (unresolvedError) throw unresolvedError;
      if (unresolved?.length) return Response.json({ error: 'Existe uma operação fiscal pendente neste ambiente. Consulte o histórico antes de emitir outra.', data: unresolved[0] }, { status: 409 });
      const signerFailure = await requireSigner(environment);
      if (signerFailure) return signerFailure;
      if (is102 && !(await probeSigner('restricted')).restricted102) return Response.json({ error: 'Assinador do piloto 1.02 ainda não habilitado.' }, { status: 503 });
      const { masterKey } = getSignerConfig();
      const certBundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, masterKey);
      // Validate the actual decrypted A1 before claiming a fiscal operation.
      // An unavailable signer or an invalid key is then a local failure, not an uncertain fiscal submission.
      try {
        const checked = await callSigner<{ valid: boolean; cnpj: string | null; notAfter: string }>('/validate-cert',
          { pfxB64: certBundle.pfxB64, passphrase: certBundle.passphrase });
        if (!checked.valid || !certificateMatches(cfg.cnpj, checked.cnpj, checked.notAfter, now))
          return Response.json({ error: 'O certificado A1 não passou na conferência de identidade e vigência.' }, { status: 400 });
      } catch {
        return Response.json({ error: 'Assinador indisponível ou certificado inválido. Nenhuma nova DPS foi enviada.' }, { status: 503 });
      }
      const { data: nextNumber, error: seqError } = await auth.client.rpc('next_nfse_dps_number', { p_company_id: parsed.company_id });
      if (seqError || !Number.isSafeInteger(nextNumber) || nextNumber <= 0) throw seqError ?? new Error('Não foi possível reservar o número da DPS.');

      const dpsInput: Parameters<typeof buildDpsXml>[0] = {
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
      };
      const { id: dpsIdStr, xml } = pilot ? buildDps102Preview(dpsInput, pilot.ibs_cbs) : buildDpsXml(dpsInput);
      if (pilot) {
        try {
          const result = await callSigner<{ status: number; layout: string; xsd_valid: boolean; signed: boolean; fiscal_submission: boolean }>(
            '/preview-102', { xml, ...certBundle, cnpj: cfg.cnpj });
          if (result.status !== 200 || result.layout !== '1.02' || result.xsd_valid !== true || result.signed !== true || result.fiscal_submission !== false)
            throw new Error('Prévia não validada');
        } catch {
          return Response.json({ error: 'XML de teste não validado. Nenhuma nota foi transmitida.' }, { status: 422 });
        }
      }

      // The unique (company_id, idempotency_key) constraint is the durable claim.
      // Never upsert an already claimed fiscal operation, even after rejection.
      const { data: pendingRow, error: insertError } = await auth.client
        .from('nfse_invoices')
        .insert({
          company_id: parsed.company_id, idempotency_key: operationKey, environment,
          dps_series: cfg.dps_series, dps_number: nextNumber, dps_id: dpsIdStr, dps_xml: xml,
          status: 'pending', competence, service_code: parsed.service_code, description: parsed.description,
          value_cents: parsed.value_cents, taker_tax_id: parsed.taker?.tax_id || null,
          taker_name: parsed.taker?.name || null, created_by: auth.userId,
        }).select('*').single();
      if (insertError) {
        if (insertError.code !== '23505') throw insertError;
        const { data: claimed, error: claimError } = await auth.client.from('nfse_invoices').select('*')
          .eq('company_id', parsed.company_id).eq('idempotency_key', operationKey).maybeSingle();
        if (claimError || !claimed) throw claimError || insertError;
        return Response.json({ data: claimed, idempotent: true }, { status: invoiceResponseStatus(claimed.status) });
      }
      let govRes: FiscalGovResponse = {};
      try {
        govRes = await callSigner<FiscalGovResponse>(is102 ? '/dps-102' : '/dps', { host: NFSE_HOSTS[environment].sefin, xml, cnpj: cfg.cnpj, dpsId: dpsIdStr,
          pfxB64: certBundle.pfxB64, passphrase: certBundle.passphrase });
      } catch { /* The government may have received the DPS. Never retry blindly. */ }
      const authorized = (!is102 || govRes.schema_valid_102 === true) ? confirmedInvoice(govRes, dpsIdStr) : null;
      const governmentCodes = Array.isArray(govRes.erros) ? govRes.erros.map(e => String(e?.codigo || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 40)).filter(Boolean).slice(0, 5) : [];
      const errText = authorized ? null : 'Emissão sem confirmação definitiva. Consulte a DPS no governo antes de qualquer nova tentativa.' + (governmentCodes.length ? ' Códigos do governo: ' + governmentCodes.join(', ') : '');
      const { data: updated, error: updateError } = await auth.client.from('nfse_invoices')
        .update({ ...(authorized || {}), status: authorized ? 'authorized' : 'pending_reconciliation',
          dps_xml: govRes.signedXml || xml, error_message: errText, issued_at: authorized ? new Date().toISOString() : null })
        .eq('company_id', parsed.company_id).eq('id', pendingRow.id).eq('status', 'pending').select('*').maybeSingle();
      if (updateError || !updated) return Response.json({ data: pendingRow, error: 'Emissão enviada ou pendente; confira o histórico antes de uma nova tentativa.' }, { status: 202 });
      return Response.json({ data: updated }, { status: authorized ? 200 : 202 });
    }

    // Recover the existing DPS; this endpoint never submits another fiscal document.
    if (req.method === 'POST' && subpath === '/invoices/reconcile') {
      const parsed = danfseQuerySchema.parse(await req.json());
      const auth = await authenticateManager(req, parsed.company_id);
      if (auth instanceof Response) return auth;
      const { data: invoice, error } = await auth.client.from('nfse_invoices').select('*')
        .eq('company_id', parsed.company_id).eq('id', parsed.invoice_id).maybeSingle();
      if (error) throw error;
      if (!invoice) return Response.json({ error: 'Nota não encontrada.' }, { status: 404 });
      if (!['pending', 'pending_reconciliation'].includes(invoice.status))
        return Response.json({ data: invoice }, { status: invoiceResponseStatus(invoice.status) });
      const { data: cfg, error: cfgError } = await auth.client.from('nfse_company_configs').select('*')
        .eq('company_id', parsed.company_id).single();
      if (cfgError || !cfg?.encrypted_cert_bundle || !certificateMatches(cfg.cnpj, cfg.cert_cnpj, cfg.cert_valid_until))
        return Response.json({ error: 'Certificado fiscal válido necessário à consulta.' }, { status: 400 });
      if (!isDpsId(invoice.dps_id) || invoice.dps_id.slice(11, 25) !== cfg.cnpj)
        return Response.json({ error: 'A DPS pertence a outro emitente ou não está identificada. Consulte o portal oficial.' }, { status: 409 });
      const is102 = isPilotInvoice(invoice);
      if (is102 && (invoice.environment !== 'restricted' || !pilotAllowed(parsed.company_id, { ...cfg, environment: invoice.environment })))
        return Response.json({ error: 'Consulta do piloto fora do escopo autorizado. Utilize o portal oficial.' }, { status: 403 });
      const signerFailure = await requireSigner(invoice.environment as NfseEnvironment);
      if (signerFailure) return signerFailure;
      const { masterKey } = getSignerConfig();
      const cert = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, masterKey);
      const host = NFSE_HOSTS[invoice.environment as NfseEnvironment].sefin;
      const get = (path: string) => callSigner<FiscalGovResponse>(is102 ? '/get-102' : '/get', { host, path, cnpj: cfg.cnpj, dpsId: invoice.dps_id, pfxB64: cert.pfxB64, passphrase: cert.passphrase });
      let changes: Record<string, unknown> | null = null;
      try {
        if (isAccessKey(invoice.access_key)) {
          const event = await get('/SefinNacional/nfse/' + invoice.access_key + '/eventos/101101/1');
          if ((!is102 || event.schema_valid_102 === true) && confirmedCancellation(event, invoice.access_key)) changes = { status: 'cancelled', cancelled_at: new Date().toISOString(), error_message: null };
        } else if (isDpsId(invoice.dps_id)) {
          const dps = await get('/SefinNacional/dps/' + invoice.dps_id);
          if (fiscalOk(dps) && isAccessKey(dps.chaveAcesso)) {
            const note = await get('/SefinNacional/nfse/' + dps.chaveAcesso);
            const confirmed = (!is102 || note.schema_valid_102 === true) ? confirmedInvoice({ ...note, chaveAcesso: note.chaveAcesso || dps.chaveAcesso }, invoice.dps_id) : null;
            if (confirmed) changes = { ...confirmed, status: 'authorized', error_message: null, issued_at: new Date().toISOString() };
          }
        }
      } catch { /* A failed lookup is not proof that a document does not exist. */ }
      if (!changes) return Response.json({ data: invoice, error: 'O governo ainda não confirmou o resultado. Não reenvie a operação; confira o emissor oficial.' }, { status: 202 });
      const { data: updated, error: updateError } = await auth.client.from('nfse_invoices').update(changes)
        .eq('company_id', parsed.company_id).eq('id', invoice.id).eq('status', invoice.status).select('*').maybeSingle();
      if (updateError) throw updateError;
      return Response.json({ data: updated || invoice }, { status: updated ? 200 : 202 });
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
        .select('cnpj,encrypted_cert_bundle,cert_cnpj,cert_valid_until')
        .eq('company_id', parsed.company_id)
        .single();
      if (cfgError || !cfg?.encrypted_cert_bundle || !certificateMatches(cfg.cnpj, cfg.cert_cnpj, cfg.cert_valid_until)) {
        return Response.json({ error: 'Certificado A1 da empresa inválido ou não encontrado.' }, { status: 400 });
      }

      const { masterKey } = getSignerConfig();
      const certBundle = decryptCertificateBundle(cfg.encrypted_cert_bundle, parsed.company_id, masterKey);
      const environment = invoice.environment as NfseEnvironment;
      if (!isDpsId(invoice.dps_id) || invoice.dps_id.slice(11, 25) !== cfg.cnpj || !isAccessKey(invoice.access_key))
        return Response.json({ error: 'Identidade fiscal da nota não corresponde ao emitente configurado.' }, { status: 409 });
      const signerFailure = await requireSigner(environment);
      if (signerFailure) return signerFailure;
      const is102 = isPilotInvoice(invoice);
      if (is102 && (!pilotAllowed(parsed.company_id, { ...cfg, environment }) || !(await probeSigner('restricted')).restricted102))
        return Response.json({ error: 'Cancelamento do piloto fora do escopo autorizado.' }, { status: 403 });
      const cancelXml = buildCancellationXml({
        layout: is102 ? '1.02' : '1.01',
        environment,
        cnpj: cfg.cnpj,
        accessKey: invoice.access_key,
        at: new Date(),
        reasonCode: parsed.reason_code,
        reason: parsed.reason,
      });

      const { data: claimed, error: claimError } = await auth.client.from('nfse_invoices')
        .update({ status: 'pending_reconciliation', error_message: 'Cancelamento aguardando confirmação do governo.' })
        .eq('company_id', parsed.company_id).eq('id', invoice.id).eq('status', 'authorized').select('*').maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) return Response.json({ error: 'Já existe uma operação para esta nota.' }, { status: 409 });
      let response: FiscalGovResponse = {};
      try {
        response = await callSigner<FiscalGovResponse>(is102 ? '/event-102' : '/event', { cnpj: cfg.cnpj, host: NFSE_HOSTS[environment].sefin,
          chave: invoice.access_key, xml: cancelXml, pfxB64: certBundle.pfxB64, passphrase: certBundle.passphrase });
      } catch { /* Do not resend an ambiguous cancellation. */ }
      if ((is102 && response.schema_valid_102 !== true) || !confirmedCancellation(response, invoice.access_key)) return Response.json({ data: claimed, error: 'Cancelamento ainda não confirmado. Consulte a nota antes de tentar novamente.' }, { status: 202 });
      const { data: updated, error: updError } = await auth.client.from('nfse_invoices')
        .update({ status: 'cancelled', cancelled_at: new Date().toISOString(), error_message: null })
        .eq('company_id', parsed.company_id).eq('id', invoice.id).eq('status', 'pending_reconciliation').select('*').maybeSingle();
      if (updError) throw updError;
      return Response.json({ data: updated || claimed }, { status: updated ? 200 : 202 });
    }

    // Official DANFSe API was suspended. Return stored official XML; no fake PDF.
    if (req.method === 'GET' && (subpath === '/invoices/xml' || subpath === '/invoices/danfse')) {
      const { company_id, invoice_id } = danfseQuerySchema.parse(Object.fromEntries(url.searchParams));
      const auth = await authenticateManager(req, company_id);
      if (auth instanceof Response) return auth;
      const { data: invoice, error } = await auth.client.from('nfse_invoices')
        .select('access_key,status,nfse_xml').eq('id', invoice_id).eq('company_id', company_id).maybeSingle();
      if (error) throw error;
      if (!invoice || !isAccessKey(invoice.access_key) || !['authorized', 'cancelled'].includes(invoice.status))
        return Response.json({ error: 'Nota fiscal ainda não confirmada.' }, { status: 404 });
      if (subpath === '/invoices/danfse') return Response.json({ error: 'A API oficial de DANFSe foi suspensa. Obtenha o PDF no portal oficial; o XML autorizado está disponível no histórico.' }, { status: 503 });
      if (!invoice.nfse_xml) return Response.json({ error: 'XML autorizado indisponível. Consulte o portal oficial.' }, { status: 404 });
      return new Response(invoice.nfse_xml, { headers: { 'content-type': 'application/xml; charset=utf-8',
        'content-disposition': 'attachment; filename="NFSe-' + invoice.access_key + '.xml"', 'cache-control': 'no-store' } });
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

