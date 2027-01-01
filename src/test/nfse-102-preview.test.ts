import { describe, expect, it } from 'vitest';
import { buildDps102Preview, buildDpsXml, type DpsBuildInput } from '../lib/nfse-dps';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error ESM signer module tested directly
import { signXml } from '../../services/nfse-signer/sign.mjs';

const input: DpsBuildInput = {
  environment: 'restricted',
  issuer: { cnpj: '12345678000195', cityCode: '3550308', simplesNacionalOption: '3', simplesNacionalApuration: '1', simplesNacionalTotalTaxPercent: '6.00' },
  series: '1', number: 1, issuedAt: new Date('2027-01-01T12:00:00Z'), competence: '2027-01-01',
  serviceCode: '010701', nbsCode: '115011000', description: 'Caso sintético de teste & validação', valueCents: 100,
  taker: { taxId: '12345678909', name: 'Tomador fictício' },
};
// Structural fixtures only; not a real classification or fiscal recommendation.
const tax = { ind_final: '0', ind_op: '100101', cst: '000', class_trib: '000001' } as const;
describe('Prévia restrita NFS-e 1.02', () => {
  it('builds a 1.02 preview with the correct group order, without changing legacy serialization', () => {
    const { xml } = buildDps102Preview(input, tax);
    expect(xml).toContain('versao="1.02"');
    expect(xml).toContain('<tpAmb>2</tpAmb>');
    expect(xml).toContain('</toma><indDest>0</indDest><serv>');
    expect(xml).toContain('<IBSCBS><indFinal>0</indFinal><cIndOp>100101</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib>');
    expect(buildDpsXml(input).xml).toContain('versao="1.01"');
    expect(buildDpsXml(input).xml).not.toContain('<IBSCBS>');
  });
  it('rejects production, absent recipient, unknown indicator and inconsistent CST', () => {
    expect(() => buildDps102Preview({...input, environment:'production'}, tax)).toThrow();
    expect(() => buildDps102Preview({...input, taker: undefined}, tax)).toThrow();
    expect(() => buildDps102Preview(input, {...tax, ind_op:'999999'} as unknown as typeof tax)).toThrow();
    expect(() => buildDps102Preview(input, {...tax, class_trib:'999999'})).toThrow();
  });
  it('passes official XSD validation after signing, and rejects corrupted XML and production', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nfse-preview-'));
    try {
      const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=synthetic-test', '-keyout', key, '-out', cert], {stdio:'pipe'});
      const certificate = readFileSync(cert, 'utf8').replace(/-----[^-]+-----|\s/g, '');
      const signed = signXml(buildDps102Preview(input, tax).xml, readFileSync(key,'utf8'), certificate);
      const validate = (xml: string) => execFileSync('python3', ['services/nfse-signer/validate-preview.py'], { input: xml, stdio:'pipe' });
      expect(() => validate(signed)).not.toThrow();
      expect(() => validate(signed.replace('<tpAmb>2</tpAmb>', '<tpAmb>1</tpAmb>'))).toThrow();
      expect(() => validate(signed.replace('<indDest>0</indDest>', ''))).toThrow();
      expect(() => validate(signed.replace('<vServ>1.00</vServ>', '<vServ>2.00</vServ>'))).toThrow();
    } finally { rmSync(dir, {recursive:true,force:true}); }
  });
});
