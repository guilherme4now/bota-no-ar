// Multi-tenant stateless mTLS + XMLDSig bridge for Sistema Nacional NFS-e.
// Adapted from gabrielbuzziv/emissor-nfse-nacional (MIT License).
// Never writes client .pfx certificates or passphrases to disk or logs.
import { execFileSync } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { gunzipSync, gzipSync } from 'node:zlib';
import { signXml } from './sign.mjs';

const PORT = Number(process.env.PORT || 8080);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS || 30_000);
const SIGNER_TOKEN = process.env.NFSE_SIGNER_TOKEN || '';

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
  const openssl = (args, input) => execFileSync('openssl', args, { input, env, stdio: 'pipe' }).toString();
  const readPfx = (args) => openssl(['pkcs12', '-legacy', '-passin', 'env:PFX_PASS', ...args], pfx);

  try {
    const certPem = openssl(['x509'], readPfx(['-nokeys', '-clcerts']));
    const keyPem = openssl(['pkey'], readPfx(['-nocerts', '-nodes']));
    const notAfterRaw = openssl(['x509', '-noout', '-enddate'], certPem).trim().replace('notAfter=', '');
    const subject = openssl(['x509', '-noout', '-subject', '-nameopt', 'UTF8'], certPem).trim().replace(/^subject=\s*/, '');
    const notAfterDate = new Date(notAfterRaw);
    const cnpjMatch = subject.match(/\b(\d{14})\b/);
    return {
      pfx,
      passphrase,
      keyPem,
      certB64: certPem.replace(/-----[^-]+-----|\s/g, ''),
      subject,
      cnpj: cnpjMatch ? cnpjMatch[1] : null,
      notAfter: Number.isNaN(notAfterDate.getTime()) ? notAfterRaw : notAfterDate.toISOString(),
      expired: !Number.isNaN(notAfterDate.getTime()) && notAfterDate.getTime() < Date.now(),
    };
  } catch (error) {
    const detail = String(error.stderr || error.message).trim().split('\n')[0];
    throw Object.assign(new Error(`Não foi possível abrir o certificado A1 (senha incorreta ou arquivo inválido): ${detail}`), { status: 400 });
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
        response.on('data', (chunk) => chunks.push(chunk));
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
        json[key.replace('GZipB64', '')] = gunzipSync(Buffer.from(value, 'base64')).toString('utf8');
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

const routes = {
  'GET /health': async () => ({ status: 200, json: { ok: true, mode: 'multi-tenant-stateless' } }),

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

  'POST /dps': async ({ host, xml, pfxB64, passphrase }) => {
    const cert = parseCertificate(pfxB64, passphrase);
    if (cert.expired) throw Object.assign(new Error('Certificado A1 expirado.'), { status: 400 });
    const signed = signXml(xml, cert.keyPem, cert.certB64);
    const response = await govRequest(cert, host, 'POST', '/SefinNacional/nfse', {
      dpsXmlGZipB64: gzipSync(signed).toString('base64'),
    });
    return { status: response.status, json: { ...decodeGovJson(response.body), signedXml: signed } };
  },

  'POST /event': async ({ host, chave, xml, pfxB64, passphrase }) => {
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
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status, ...json }));
    } catch (error) {
      response
        .writeHead(error.status ?? 502, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: String(error.message ?? error) }));
    }
  })
  .listen(PORT, () => {
    console.log(`[nfse-signer] listening on :${PORT}`);
  });
