import { generateKeyPairSync, createVerify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptCertificateBundle, encryptCertificateBundle } from '../lib/nfse-crypto';
import { buildCancellationXml, buildDpsXml, dpsId, nfseCompanyConfigSchema, nfseIssueSchema } from '../lib/nfse-dps';
// @ts-expect-error ESM signer module tested directly
import { signXml } from '../../services/nfse-signer/sign.mjs';

describe('NFS-e Nacional multi-tenant core', () => {
  const companyA = '11111111-1111-4111-8111-111111111111';
  const companyB = '22222222-2222-4222-8222-222222222222';
  const masterKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('encrypts and decrypts A1 certificate bundles with AES-256-GCM bound to companyId', () => {
    const encrypted = encryptCertificateBundle(
      { pfxB64: 'MIIK...base64...', passphrase: 'segredo-super-seguro' },
      companyA,
      masterKey,
    );
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('segredo-super-seguro');

    const decrypted = decryptCertificateBundle(encrypted, companyA, masterKey);
    expect(decrypted).toEqual({ pfxB64: 'MIIK...base64...', passphrase: 'segredo-super-seguro' });

    // Cross-tenant decryption must fail (AAD mismatch)
    expect(() => decryptCertificateBundle(encrypted, companyB, masterKey)).toThrow();
  });

  it('builds canonical DPS XML for ME/EPP and MEI in production and restricted environments', () => {
    const issuerMe = {
      cnpj: '12.345.678/0001-90',
      cityCode: '3550308',
      simplesNacionalOption: '3' as const,
      simplesNacionalApuration: '1' as const,
      simplesNacionalTotalTaxPercent: '6.00',
    };
    const id = dpsId(issuerMe, '1', 42);
    expect(id).toBe('DPS355030821234567800019000001000000000000042');

    const prod = buildDpsXml({
      environment: 'production',
      issuer: issuerMe,
      series: '1',
      number: 42,
      issuedAt: new Date('2026-12-10T15:00:00.000Z'),
      competence: '2026-12-10',
      serviceCode: '010701',
      description: 'Consultoria de TI & Suporte',
      valueCents: 15050,
      taker: { taxId: '12345678901', name: 'Maria Silva', email: 'maria@exemplo.com' },
    });

    expect(prod.xml).toContain('<tpAmb>1</tpAmb>');
    expect(prod.xml).toContain('<dhEmi>2026-12-10T12:00:00-03:00</dhEmi>');
    expect(prod.xml).toContain('<vServ>150.50</vServ>');
    expect(prod.xml).toContain('<pTotTribSN>6.00</pTotTribSN>');
    expect(prod.xml).toContain('Consultoria de TI &amp; Suporte');
    expect(prod.xml).not.toContain('<finNFSe>');

    const restrictedMei = buildDpsXml({
      environment: 'restricted',
      issuer: { ...issuerMe, simplesNacionalOption: '2' },
      series: '1',
      number: 1,
      issuedAt: new Date('2026-12-10T15:00:00.000Z'),
      competence: '2026-12-10',
      serviceCode: '010701',
      description: 'Serviço MEI',
      valueCents: 10000,
    });
    expect(restrictedMei.xml).toContain('<tpAmb>2</tpAmb>');
    expect(restrictedMei.xml).toContain('<finNFSe>0</finNFSe>');
    expect(restrictedMei.xml).toContain('<indTotTrib>0</indTotTrib>');
  });

  it('signs DPS and cancellation XML with valid RSA-SHA256 XMLDSig signature', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const cancelXml = buildCancellationXml({
      environment: 'restricted',
      cnpj: '12345678000190',
      accessKey: '35503082212345678000190000000000000000000000000001',
      at: new Date('2026-12-10T15:00:00.000Z'),
      reasonCode: '1',
      reason: 'Erro na emissão da nota fiscal',
    });

    const signed = signXml(cancelXml, privateKey, 'FAKECERTB64') as string;
    const signedInfoMatch = signed.match(/<SignedInfo>([\s\S]+?)<\/SignedInfo>/);
    const sigValMatch = signed.match(/<SignatureValue>([^<]+)<\/SignatureValue>/);
    expect(signedInfoMatch).toBeTruthy();
    expect(sigValMatch).toBeTruthy();

    const verifier = createVerify('RSA-SHA256');
    verifier.update(`<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfoMatch![1]}</SignedInfo>`);
    expect(verifier.verify(publicKey, sigValMatch![1]!, 'base64')).toBe(true);
  });

  it('validates fiscal config and invoice issue Zod schemas', () => {
    const cfg = nfseCompanyConfigSchema.parse({
      company_id: companyA,
      cnpj: '12.345.678/0001-90',
      city_code: '3550308',
    });
    expect(cfg.cnpj).toBe('12345678000190');
    expect(cfg.environment).toBe('restricted');

    const issue = nfseIssueSchema.parse({
      company_id: companyA,
      idempotency_key: 'pedido-123456',
      service_code: '01.07.01',
      description: 'Manutenção preventiva',
      value_cents: 25000,
    });
    expect(issue.service_code).toBe('010701');
  });
});
