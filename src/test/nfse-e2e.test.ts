import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, createVerify, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decryptCertificateBundle, encryptCertificateBundle } from '../lib/nfse-crypto';
import { buildCancellationXml, buildDpsXml, buildDps102Preview, NFSE_NS } from '../lib/nfse-dps';
// @ts-expect-error ESM signer module tested directly
import { signXml } from '../../services/nfse-signer/sign.mjs';

async function waitForHealth(baseUrl: string, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // server starting
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('nfse-signer server did not start in time');
}

describe('NFS-e Nacional E2E — real OpenSSL A1 (.pfx) + live nfse-signer server + XMLDSig verification', () => {
  const port = 18945;
  const baseUrl = `http://127.0.0.1:${port}`;
  const token = 'e2e-test-signer-token-9f8e7d6c5b4a';
  const masterKey = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  const companyId = '11111111-1111-4111-8111-111111111111';
  const cnpj = '12345678000190';
  const passphrase = 'SenhaA1Teste!2026';

  let tmpDir = '';
  let pfxB64 = '';
  let keyPem = '';
  let certPem = '';
  let serverProc: ChildProcess | null = null;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'nfse-e2e-'));
    const keyPath = join(tmpDir, 'key.pem');
    const certPath = join(tmpDir, 'cert.pem');
    const pfxPath = join(tmpDir, 'empresa.pfx');

    // Generate a real self-signed RSA 2048 X.509 certificate with CNPJ in CN and pack into PKCS#12 (.pfx)
    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '365',
      '-subj',
      `/CN=EMPRESA TESTE LTDA:${cnpj}/O=ICP-Teste/C=BR`,
    ], { stdio: 'pipe' });

    execFileSync('openssl', [
      'pkcs12',
      '-export',
      '-out',
      pfxPath,
      '-inkey',
      keyPath,
      '-in',
      certPath,
      '-passout',
      `pass:${passphrase}`,
    ], { stdio: 'pipe' });

    pfxB64 = readFileSync(pfxPath).toString('base64');
    keyPem = readFileSync(keyPath, 'utf8');
    certPem = readFileSync(certPath, 'utf8');

    serverProc = spawn('node', ['services/nfse-signer/server.mjs'], {
      env: { ...process.env, PORT: String(port), NFSE_SIGNER_TOKEN: token, NFSE_SIGNER_SCOPE: 'restricted', NFSE_102_PILOT_CNPJ: '' },
      stdio: 'pipe',
    });
    await waitForHealth(baseUrl);
  }, 15000);

  afterAll(() => {
    if (serverProc && !serverProc.killed) serverProc.kill('SIGTERM');
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('responds on /health, blocks unauthorized callers, validates real .pfx via OpenSSL, and blocks SSRF hosts', async () => {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toMatchObject({ status: 200, ok: true, mode: 'multi-tenant-stateless' });

    // 2. Unauthorized without Bearer token
    const unauthRes = await fetch(`${baseUrl}/validate-cert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pfxB64, passphrase }),
    });
    expect(unauthRes.status).toBe(401);

    // 3. Wrong passphrase rejected
    const wrongPassRes = await fetch(`${baseUrl}/validate-cert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ pfxB64, passphrase: 'senha-errada' }),
    });
    expect(wrongPassRes.status).toBe(400);

    // 4. Valid real .pfx accepted with extracted CNPJ and expiration date
    const validRes = await fetch(`${baseUrl}/validate-cert`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ pfxB64, passphrase }),
    });
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as Record<string, unknown>;
    expect(validBody['valid']).toBe(true);
    expect(validBody['expired']).toBe(false);
    expect(validBody['cnpj']).toBe(cnpj);
    expect(String(validBody['subject'])).toContain(cnpj);

    // 5. Anti-SSRF: rejects non-government host on /dps
    const ssrfRes = await fetch(`${baseUrl}/dps`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        host: 'evil.example.com',
        xml: '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse"><infDPS Id="DPS1"></infDPS></DPS>',
        pfxB64,
        passphrase,
      }),
    });
    expect(ssrfRes.status).toBe(400);
  });

  it('authenticates readiness and blocks production before accessing the certificate or government', async () => {
    const post = (path: string, body: object, bearer = token) => fetch(baseUrl+path, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer '+bearer },
      body: JSON.stringify(body),
    });
    expect((await post('/ready', {}, 'wrong-token')).status).toBe(401);
    expect(await (await post('/ready', {})).json()).toMatchObject({ok:true,status:200,scope:'restricted',layout:'1.01'});
    for (const path of ['/dps','/event','/get','/dps-102','/event-102','/get-102']) {
      for (const host of ['sefin.nfse.gov.br','adn.nfse.gov.br']) {
        expect((await post(path, {host})).status).toBe(403);
      }
    }
  });

  it('validates a restricted 1.02 preview over HTTP with a synthetic A1 and refuses to transmit it', async () => {
    const { xml } = buildDps102Preview({
      environment:'restricted', issuer:{cnpj,cityCode:'3550308',simplesNacionalOption:'3',simplesNacionalApuration:'1',simplesNacionalTotalTaxPercent:'6.00'},
      series:'1',number:1,issuedAt:new Date('2027-01-01T12:00:00Z'),competence:'2027-01-01',
      serviceCode:'010701',description:'Teste estrutural sem valor fiscal',valueCents:100,
      taker:{taxId:'12345678909',name:'Tomador fictício'},
    }, {ind_final:'0',ind_op:'100101',cst:'000',class_trib:'000001'});
    const post = (path: string, body: object, bearer = token) => fetch(baseUrl+path, {
      method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+bearer},body:JSON.stringify(body),
    });
    const result = await post('/preview-102', {xml,pfxB64,passphrase,cnpj});
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({status:200,layout:'1.02',xsd_valid:true,signed:true,fiscal_submission:false});
    expect((await post('/preview-102',{xml,pfxB64,passphrase,cnpj},'wrong')).status).toBe(401);
    expect((await post('/preview-102',{xml,pfxB64,passphrase,cnpj:'11222333000181'})).status).toBe(400);
    expect((await post('/dps',{xml,host:'sefin.producaorestrita.nfse.gov.br'})).status).toBe(400);
    expect((await post('/dps-102',{xml,host:'sefin.producaorestrita.nfse.gov.br',pfxB64,passphrase,cnpj})).status).toBe(403);
    expect((await post('/event-102',{host:'sefin.producaorestrita.nfse.gov.br',pfxB64,passphrase,cnpj})).status).toBe(403);
    expect((await post('/get-102',{host:'sefin.producaorestrita.nfse.gov.br',pfxB64,passphrase,cnpj})).status).toBe(403);
  });

  it('compiles all four official restricted 1.02 XSD entrypoints without network access', () => {
    const code = "from pathlib import Path\nfrom lxml import etree\nbase=Path('services/nfse-signer/schemas/1.02')\nfor name in ('DPS','NFSe','pedRegEvento','evento'):\n etree.XMLSchema(etree.parse(str(base/(name+'_v1.02.xsd')),etree.XMLParser(resolve_entities=False,no_network=True,load_dtd=False)))";
    expect(() => execFileSync('python3',['-c',code],{stdio:'pipe'})).not.toThrow();
  });

  it('validates signed 1.02 cancellation XSD and rejects tampering or false government replies offline', () => {
    const key = '1'.repeat(50);
    const xml = buildCancellationXml({environment:'restricted',layout:'1.02',cnpj,accessKey:key,
      at:new Date('2027-01-01T12:00:00Z'),reasonCode:'1',reason:'Cancelamento de teste autorizado'});
    const signed = signXml(xml,keyPem,certPem.replace(/-----[^-]+-----|\s/g, '')) as string;
    const args = ['services/nfse-signer/validate-preview.py','event',cnpj,key];
    expect(() => execFileSync('python3',args,{input:signed,stdio:'pipe'})).not.toThrow();
    expect(() => execFileSync('python3',args,{input:signed.replace('Cancelamento de teste autorizado','Cancelamento de teste alterado'),stdio:'pipe'})).toThrow();
    expect(() => execFileSync('python3',args,{input:signed.replace('<tpAmb>2</tpAmb>','<tpAmb>1</tpAmb>'),stdio:'pipe'})).toThrow();
    expect(() => execFileSync('python3',['services/nfse-signer/validate-reply-102.py','event',key,''],{input:signed,stdio:'pipe'})).toThrow();
    expect(() => execFileSync('python3',['services/nfse-signer/validate-reply-102.py','note',key,'DPS'+'1'.repeat(42)],{input:'<NFSe><infNFSe Id="NFS'+key+'"/></NFSe>',stdio:'pipe'})).toThrow();
    expect(() => buildCancellationXml({environment:'production',layout:'1.02',cnpj,accessKey:key,at:new Date(),reasonCode:'1',reason:'Cancelamento de teste autorizado'})).toThrow();
  });

  it('completes full vault round-trip + DPS & Cancellation XMLDSig signing verified against the real X.509 certificate', () => {
    // Encrypt & decrypt real .pfx bundle bound to companyId
    const encrypted = encryptCertificateBundle({ pfxB64, passphrase }, companyId, masterKey);
    const restored = decryptCertificateBundle(encrypted, companyId, masterKey);
    expect(restored.pfxB64).toBe(pfxB64);
    expect(restored.passphrase).toBe(passphrase);

    // Build canonical DPS XML (ME/EPP Simples Nacional) and sign with real key/cert
    const certB64 = certPem.replace(/-----[^-]+-----|\s/g, '');
    const dps = buildDpsXml({
      environment: 'restricted',
      issuer: {
        cnpj,
        cityCode: '3550308',
        simplesNacionalOption: '3',
        simplesNacionalApuration: '1',
        simplesNacionalTotalTaxPercent: '6.00',
      },
      series: '1',
      number: 1,
      issuedAt: new Date('2026-12-10T15:00:00.000Z'),
      competence: '2026-12-10',
      serviceCode: '010701',
      description: 'Manutenção preventiva de equipamentos',
      valueCents: 45000,
      taker: { taxId: '12345678901', name: 'Clínica Central' },
    });

    const signedDps = signXml(dps.xml, keyPem, certB64) as string;

    // Verify SHA-256 DigestValue of canonical <infDPS>
    const infMatch = signedDps.match(/<infDPS Id="([^"]+)">[\s\S]*<\/infDPS>/);
    const digestMatch = signedDps.match(/<DigestValue>([^<]+)<\/DigestValue>/);
    const signedInfoMatch = signedDps.match(/<SignedInfo>([\s\S]+?)<\/SignedInfo>/);
    const sigValueMatch = signedDps.match(/<SignatureValue>([^<]+)<\/SignatureValue>/);
    expect(infMatch && digestMatch && signedInfoMatch && sigValueMatch).toBeTruthy();

    const canonicalInf = infMatch![0].replace('<infDPS Id=', `<infDPS xmlns="${NFSE_NS}" Id=`);
    const expectedDigest = createHash('sha256').update(canonicalInf).digest('base64');
    expect(digestMatch![1]).toBe(expectedDigest);

    // Verify RSA-SHA256 SignatureValue using public key from X.509 cert
    const x509 = new X509Certificate(certPem);
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfoMatch![1]}</SignedInfo>`);
    expect(verifier.verify(x509.publicKey, sigValueMatch![1]!, 'base64')).toBe(true);

    // Also verify cancellation event 101101 signing
    const cancelXml = buildCancellationXml({
      environment: 'restricted',
      cnpj,
      accessKey: '35503082212345678000190000000000000000000000000001',
      at: new Date('2026-12-10T16:00:00.000Z'),
      reasonCode: '1',
      reason: 'Cancelamento de teste ponta a ponta',
    });
    const signedCancel = signXml(cancelXml, keyPem, certB64) as string;
    const cancelSignedInfo = signedCancel.match(/<SignedInfo>([\s\S]+?)<\/SignedInfo>/);
    const cancelSigVal = signedCancel.match(/<SignatureValue>([^<]+)<\/SignatureValue>/);
    const cancelVerifier = createVerify('RSA-SHA256');
    cancelVerifier.update(`<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${cancelSignedInfo![1]}</SignedInfo>`);
    expect(cancelVerifier.verify(x509.publicKey, cancelSigVal![1]!, 'base64')).toBe(true);
  });
});
