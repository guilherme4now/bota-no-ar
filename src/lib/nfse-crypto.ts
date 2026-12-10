// Server-only AES-256-GCM encryption for client A1 (.pfx) certificates and passphrases.
// Never import this module from client-side code.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

function deriveKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new Error('NFSE_CERT_ENCRYPTION_KEY não configurada.');
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return createHash('sha256').update(trimmed).digest();
}

export interface CertificateBundle {
  pfxB64: string;
  passphrase: string;
}

/**
 * Encrypts `{ pfxB64, passphrase }` with AES-256-GCM bound to `companyId` via AAD.
 * Returns compact `v1:<iv_b64>:<tag_b64>:<ciphertext_b64>` string.
 */
export function encryptCertificateBundle(bundle: CertificateBundle, companyId: string, masterKey: string): string {
  const key = deriveKey(masterKey);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(Buffer.from(`nfse-cert:${companyId}`, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(bundle), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts an AES-256-GCM certificate bundle bound to `companyId`.
 */
export function decryptCertificateBundle(payload: string, companyId: string, masterKey: string): CertificateBundle {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Formato de certificado criptografado inválido.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Payload de certificado incompleto.');
  }
  const key = deriveKey(masterKey);
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'), { authTagLength: TAG_LEN });
  decipher.setAAD(Buffer.from(`nfse-cert:${companyId}`, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  const parsed = JSON.parse(decrypted.toString('utf8')) as Partial<CertificateBundle>;
  if (typeof parsed.pfxB64 !== 'string' || typeof parsed.passphrase !== 'string') {
    throw new Error('Conteúdo do certificado descriptografado inválido.');
  }
  return { pfxB64: parsed.pfxB64, passphrase: parsed.passphrase };
}
