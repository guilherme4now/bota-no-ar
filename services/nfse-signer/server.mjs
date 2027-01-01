// Multi-tenant stateless mTLS + XMLDSig bridge for Sistema Nacional NFS-e.
// Adapted from gabrielbuzziv/emissor-nfse-nacional (MIT License).
// Never writes client .pfx certificates or passphrases to disk or logs.
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { timingSafeEqual, X509Certificate, createPrivateKey } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { gunzipSync, gzipSync } from 'node:zlib';
import { signXml } from './sign.mjs';

const PORT = Number(process.env.PORT || 8080);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 30_000);
const SIGNER_TOKEN = process.env.NFSE_SIGNER_TOKEN || '';
// New installations are restricted by default. Real government access must be
// explicitly enabled in an independently homologated deployment.
const SIGNER_SCOPE = process.env.NFSE_SIGNER_SCOPE || 'restricted';
if (!['restricted', 'mixed'].includes(SIGNER_SCOPE)) {
  throw new Error('NFSE_SIGNER_SCOPE inválido (restricted ou mixed).');
}

const PILOT_CNPJ = process.env.NFSE_102_PILOT_CNPJ || '';
const RESTRICTED_HOST = 'sefin.producaorestrita.nfse.gov.br';
const pilotEnabled = SIGNER_SCOPE === 'restricted' && /^\d{14}$/.test(PILOT_CNPJ);

const ALLOWED_GOV_HOSTS = new Set([
  'sefin.nfse.gov.br',
  'sefin.producaorestrita.nfse.gov.br',
  'adn.nfse.gov.br',
  'adn.producaorestrita.nfse.gov.br',
]);

function assertAuthorized(req) {
  if (!SIGNER_TOKEN) {
    throw Object.assign(new Error('NFSE_SIGNER_TOKEN não configurado no serviço.'), { status: 503 });
  }
  const auth = req.headers.authorization || '';
  const expected = `Bearer ${SIGNER_TOKEN}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw Object.assign(new Error('Não autorizado.'), { status: 401 });
  }
}

function assertAllowedHost(host) {
  if (typeof host !== 'string' || !ALLOWED_GOV_HOSTS.has(host)) {
    throw Object.assign(new Error('Host NFS-e não permitido.'), { status: 400 });
  }
  if (SIGNER_SCOPE === 'restricted' && !host.endsWith('.producaorestrita.nfse.gov.br')) {
    throw Object.assign(new Error('Assinador exclusivo de homologação. Produção bloqueada.'), { status: 403 });
  }
}

function parseCertificate(pfxB64, passphrase) {
  if (typeof pfxB64 !== 'string' || !pfxB64.trim()) {
    throw Object.assign(new Error('Certificado .pfx (base64) obrigatório.'), { status: 400 });
  }
  if (typeof passphrase !== 'string' || !passphrase) {
    throw Object.assign(new Error('Senha do certificado obrigatória.'), { status: 400 });
  }
  const pfx = Buffer.from(pfxB64, 'base64');
  if (!pfx.length || pfx.length > 200_000) {
    throw Object.assign(new Error('Tamanho de certificado .pfx inválido.'), { status: 400 });
  }

  const env = { ...process.env, PFX_PASS: passphrase };
  const openssl = (args, input) => execFileSync('openssl', args, { input, env, stdio: 'pipe', timeout: 5000 }).toString();
  const readPfx = (args) => openssl(['pkcs12', '-legacy', '-passin', 'env:PFX_PASS', ...args], pfx);

  try {
    const certPem = openssl(['x509'], readPfx(['-nokeys', '-clcerts']));
    const keyPem = openssl(['pkey'], readPfx(['-nocerts', '-nodes']));
    const certificate = new X509Certificate(certPem);
    if (!certificate.checkPrivateKey(createPrivateKey(keyPem))) throw new Error('Chave privada incompatível com o certificado.');
    const notBefore = Date.parse(certificate.validFrom);
    const notAfterDate = new Date(certificate.validTo);
    if (!Number.isFinite(notBefore) || !Number.isFinite(notAfterDate.getTime())) throw new Error('Validade inválida.');
    if (notBefore > Date.now()) throw new Error('Certificado ainda não vigente.');
    const subject = openssl(['x509', '-noout', '-subject', '-nameopt', 'UTF8'], certPem).trim().replace(/^subject=\s*/, '');
    const matches = [...new Set(subject.match(/\b\d{14}\b/g) || [])];
    return {
      pfx,
      passphrase,
      keyPem,
      certB64: certPem.replace(/-----[^-]+-----|\s/g, ''),
      subject,
      cnpj: matches.length === 1 ? matches[0] : null,
      notAfter: notAfterDate.toISOString(),
      expired: notAfterDate.getTime() <= Date.now(),
    };
  } catch (error) {
    throw Object.assign(new Error('Não foi possível validar o certificado A1: confira arquivo, senha, chave privada e vigência.'), { status: 400 });
  }
}

function govRequest(cert, host, method, path, body) {
  assertAllowedHost(host);
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = https.request(
      {
        host,
        path,
        method,
        pfx: cert.pfx,
        passphrase: cert.passphrase,
        timeout: TIMEOUT_MS,
        headers: {
          accept: 'application/json, application/pdf',
          ...(payload ? { 'content-type': 'application/json' } : {}),
        },
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => { size += chunk.length; if (size > 8_000_000) request.destroy(new Error('Resposta fiscal excede o limite.')); else chunks.push(chunk); });
        response.on('error', reject);
        response.on('aborted', () => reject(new Error('Resposta fiscal interrompida.')));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            type: response.headers['content-type'] ?? '',
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error('Timeout na comunicação com o Sistema Nacional NFS-e.')));
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function decodeGovJson(buffer) {
  const text = buffer.toString('utf8');
  try {
    const json = JSON.parse(text);
    for (const [key, value] of Object.entries(json)) {
      if (key.endsWith('XmlGZipB64') && typeof value === 'string') {
        json[key.replace('GZipB64', '')] = gunzipSync(Buffer.from(value, 'base64'), { maxOutputLength: 8_000_000 }).toString('utf8');
      }
    }
    return json;
  } catch {
    return { raw: text.slice(0, 4000) };
  }
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2_000_000) {
        request.destroy();
        reject(Object.assign(new Error('Payload excede 2MB.'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('JSON inválido.'), { status: 400 }));
      }
    });
    request.on('error', reject);
  });
}

// No caller can choose a different destination or certificate in the pilot.
function pilotCertificate(body) {
  if (!pilotEnabled || body.host !== RESTRICTED_HOST || body.cnpj !== PILOT_CNPJ)
    throw Object.assign(new Error('Piloto 1.02 não habilitado para este emitente/ambiente.'), { status: 403 });
  const cert = parseCertificate(body.pfxB64, body.passphrase);
  if (cert.expired || cert.cnpj !== PILOT_CNPJ)
    throw Object.assign(new Error('Certificado incompatível com o piloto.'), { status: 400 });
  return cert;
}

function signedPilotXml(body, cert, kind, identifier) {
  if (typeof body.xml !== 'string' || body.xml.length > 60_000 || /<!DOCTYPE|<!ENTITY|<Signature[ >]/i.test(body.xml))
    throw Object.assign(new Error('XML de teste inválido.'), { status: 400 });
  try {
    const signed = signXml(body.xml, cert.keyPem, cert.certB64);
    execFileSync('python3', [fileURLToPath(new URL('./validate-preview.py', import.meta.url)), kind, cert.cnpj, identifier],
      { input: signed, stdio: 'pipe', timeout: 8000, maxBuffer: 16_384 });
    return signed;
  } catch {
    throw Object.assign(new Error('XML de teste não validado. Nenhum envio iniciado.'), { status: 422 });
  }
}

function validatedPilotReply(response, kind, key, dpsId) {
  const json = decodeGovJson(response.body);
  // Only this bridge, not an upstream JSON field, may set the validation flag.
  delete json.schema_valid_102;
  delete json.signedXml;
  if (kind === 'lookup') return { status: response.status, json };
  const expectedKey = key || json.chaveAcesso;
  const xml = kind === 'note' ? json.nfseXml : json.eventoXml;
  let valid = false;
  if (response.status >= 200 && response.status < 300 && !json.erros?.length &&
      /^\d{50}$/.test(expectedKey || '') && typeof xml === 'string' &&
      (!json.chaveAcesso || json.chaveAcesso === expectedKey)) {
    try {
      execFileSync('python3', [fileURLToPath(new URL('./validate-reply-102.py', import.meta.url)), kind, expectedKey, dpsId || ''],
        { input: xml, stdio: 'pipe', timeout: 8000, maxBuffer: 16_384 });
      valid = true;
    } catch { /* Invalid or mismatched echoes are never treated as authorizations. */ }
  }
  if (valid && kind === 'note') json.chaveAcesso = expectedKey;
  return { status: response.status, json: { ...json, schema_valid_102: valid } };
}

const routes = {
  'GET /health': async () => {
    if (!SIGNER_TOKEN) throw Object.assign(new Error('Serviço não configurado.'), { status: 503 });
    return { status: 200, json: { ok: true, mode: 'multi-tenant-stateless' } };
  },

  // A health response alone does not establish token authorization or scope.
  'POST /ready': async () => ({
    status: 200,
    json: { ok: true, mode: 'multi-tenant-stateless', scope: SIGNER_SCOPE, layout: '1.01', restricted_issue_102: pilotEnabled },
  }),

  'POST /validate-cert': async ({ pfxB64, passphrase }) => {
    const cert = parseCertificate(pfxB64, passphrase);
    return {
      status: 200,
      json: {
        valid: !cert.expired,
        expired: cert.expired,
        subject: cert.subject,
        cnpj: cert.cnpj,
        notAfter: cert.notAfter,
      },
    };
  },

  // Deliberately separate from /dps. No govRequest, number reservation, or XML response.
  'POST /preview-102': async ({ xml, pfxB64, passphrase, cnpj }) => {
    if (SIGNER_SCOPE !== 'restricted') throw Object.assign(new Error('Prévia exclusiva do assinador de homologação.'), { status: 403 });
    if (typeof xml !== 'string' || xml.length > 60_000 || /<!DOCTYPE|<!ENTITY|<Signature[ >]/i.test(xml)) {
      throw Object.assign(new Error('XML de prévia inválido.'), { status: 400 });
    }
    const cert = parseCertificate(pfxB64, passphrase);
    if (cert.expired || !/^\d{14}$/.test(cnpj || '') || cert.cnpj !== cnpj || !xml.includes('<prest><CNPJ>' + cnpj + '</CNPJ>')) {
      throw Object.assign(new Error('Certificado incompatível com o emitente da prévia.'), { status: 400 });
    }
    try {
      const signed = signXml(xml, cert.keyPem, cert.certB64);
      execFileSync('python3', [fileURLToPath(new URL('./validate-preview.py', import.meta.url))],
        { input: signed, stdio: 'pipe', timeout: 8000, maxBuffer: 16_384 });
    } catch {
      throw Object.assign(new Error('Prévia não validada: confira o preenchimento e a versão do assinador.'), { status: 422 });
    }
    return { status: 200, json: { layout: '1.02', xsd_valid: true, signed: true, fiscal_submission: false } };
  },

  'POST /dps-102': async (body) => {
    const cert = pilotCertificate(body);
    if (!/^DPS\d{42}$/.test(body.dpsId || '') || body.dpsId.slice(11, 25) !== cert.cnpj)
      throw Object.assign(new Error('DPS incompatível com o piloto.'), { status: 400 });
    const signed = signedPilotXml(body, cert, 'dps', body.dpsId);
    const response = await govRequest(cert, RESTRICTED_HOST, 'POST', '/SefinNacional/nfse', {
      dpsXmlGZipB64: gzipSync(signed).toString('base64'),
    });
    const result = validatedPilotReply(response, 'note', null, body.dpsId);
    return { ...result, json: { ...result.json, signedXml: signed } };
  },

  'POST /event-102': async (body) => {
    const cert = pilotCertificate(body);
    if (!/^\d{50}$/.test(body.chave || ''))
      throw Object.assign(new Error('Chave inválida.'), { status: 400 });
    const signed = signedPilotXml(body, cert, 'event', body.chave);
    const response = await govRequest(cert, RESTRICTED_HOST, 'POST', '/SefinNacional/nfse/' + body.chave + '/eventos', {
      pedidoRegistroEventoXmlGZipB64: gzipSync(signed).toString('base64'),
    });
    return validatedPilotReply(response, 'event', body.chave, '');
  },

  'POST /get-102': async (body) => {
    const cert = pilotCertificate(body);
    if (typeof body.path !== 'string' || !/^DPS\d{42}$/.test(body.dpsId || '') || body.dpsId.slice(11, 25) !== cert.cnpj)
      throw Object.assign(new Error('Consulta incompatível com o piloto.'), { status: 400 });
    const lookup = body.path === '/SefinNacional/dps/' + body.dpsId;
    const note = body.path.match(/^\/SefinNacional\/nfse\/(\d{50})$/);
    const event = body.path.match(/^\/SefinNacional\/nfse\/(\d{50})\/eventos\/101101\/1$/);
    if (!lookup && !note && !event) throw Object.assign(new Error('Consulta não permitida.'), { status: 400 });
    const response = await govRequest(cert, RESTRICTED_HOST, 'GET', body.path);
    return validatedPilotReply(response, lookup ? 'lookup' : note ? 'note' : 'event', note?.[1] || event?.[1], body.dpsId);
  },

  'POST /dps': async ({ host, xml, pfxB64, passphrase }) => {
    assertAllowedHost(host);
    if (typeof xml !== 'string' || !/<DPS\b[^>]*\bversao="1\.01">/.test(xml))
      throw Object.assign(new Error('Envio aceita somente o leiaute legado autorizado; prévia 1.02 não pode ser transmitida.'), { status: 400 });
    const cert = parseCertificate(pfxB64, passphrase);
    if (cert.expired) throw Object.assign(new Error('Certificado A1 expirado.'), { status: 400 });
    const signed = signXml(xml, cert.keyPem, cert.certB64);
    const response = await govRequest(cert, host, 'POST', '/SefinNacional/nfse', {
      dpsXmlGZipB64: gzipSync(signed).toString('base64'),
    });
    return { status: response.status, json: { ...decodeGovJson(response.body), signedXml: signed } };
  },

  'POST /event': async ({ host, chave, xml, pfxB64, passphrase }) => {
    assertAllowedHost(host);
    if (typeof xml !== 'string' || !/<pedRegEvento\b[^>]*\bversao="1\.01">/.test(xml))
      throw Object.assign(new Error('Evento legado aceita somente leiaute 1.01.'), { status: 400 });
    if (typeof chave !== 'string' || !/^\d{50}$/.test(chave)) {
      throw Object.assign(new Error('Chave de acesso inválida (50 dígitos).'), { status: 400 });
    }
    const cert = parseCertificate(pfxB64, passphrase);
    if (cert.expired) throw Object.assign(new Error('Certificado A1 expirado.'), { status: 400 });
    const signed = signXml(xml, cert.keyPem, cert.certB64);
    const response = await govRequest(cert, host, 'POST', `/SefinNacional/nfse/${chave}/eventos`, {
      pedidoRegistroEventoXmlGZipB64: gzipSync(signed).toString('base64'),
    });
    return { status: response.status, json: decodeGovJson(response.body) };
  },

  'POST /get': async ({ host, path, pfxB64, passphrase }) => {
    assertAllowedHost(host);
    if (typeof path !== 'string' || !path.startsWith('/')) {
      throw Object.assign(new Error('Caminho inválido.'), { status: 400 });
    }
    const cert = parseCertificate(pfxB64, passphrase);
    const response = await govRequest(cert, host, 'GET', path);
    return response.type.includes('pdf')
      ? { status: response.status, json: { pdfB64: response.body.toString('base64') } }
      : { status: response.status, json: decodeGovJson(response.body) };
  },
};

http
  .createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const key = `${request.method} ${pathname}`;
    try {
      if (key !== 'GET /health') assertAuthorized(request);
      const route = routes[key];
      if (!route) throw Object.assign(new Error('Rota não encontrada.'), { status: 404 });
      const body = request.method === 'POST' ? await readJsonBody(request) : {};
      const { status, json } = await route(body);
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...json, status }));
    } catch (error) {
      response
        .writeHead(error.status ?? 502, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: String(error.message ?? error) }));
    }
  })
  .listen(PORT, () => {
    console.log(`[nfse-signer] listening on :${PORT}`);
  });

