// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NfseEasyStart } from '../legacy/NfseEasyStart';
import { checkCnpjFormat, PFAE_PORTAL_URL, NATIONAL_NFSE_PORTAL_URL } from '../lib/nfse-identity';
import { validateCpfOrCnpj, parseNfseWhatsappMessage } from '../lib/nfse-whatsapp-parser';
import { dpsId, nfseCompanyConfigSchema, nfseIssueSchema } from '../lib/nfse-dps';
import { workspaceAreas, workspaceViewFromLocation } from '../lib/module-destinations';
import { searchWorkspace } from '../lib/workspace-search';

afterEach(cleanup);

const companyId = '11111111-1111-4111-8111-111111111111';
const callbacks = () => ({ onConfigure: vi.fn(), onIssue: vi.fn(), onSimulation: vi.fn() });

describe('Atentaí Fácil', () => {
  it('validates the official alphanumeric example and legacy check digits without claiming registration', () => {
    expect(checkCnpjFormat('12.ABC.345/01DE-35')).toEqual({ valid: true, alphanumeric: true, normalized: '12ABC34501DE35' });
    expect(checkCnpjFormat('12.abc.345/01de-35').valid).toBe(true);
    expect(checkCnpjFormat('12.ABC.345/01DE-36').valid).toBe(false);
    expect(checkCnpjFormat('11.222.333/0001-81').valid).toBe(true);
    expect(checkCnpjFormat('00.000.000/0000-00').valid).toBe(false);
    expect(checkCnpjFormat('11.222.333/0001-81!').valid).toBe(false);
  });

  it('rejects unsupported tax identifiers instead of converting them to another taxpayer', () => {
    const bad = 'A11222333000181';
    expect(validateCpfOrCnpj(bad).valid).toBe(false);
    expect(nfseCompanyConfigSchema.safeParse({ company_id: companyId, city_code: '3550308', cnpj: bad }).success).toBe(false);
    expect(nfseCompanyConfigSchema.safeParse({ company_id: companyId, city_code: '3550308', cnpj: '12.ABC.345/01DE-35' }).success).toBe(false);
    expect(nfseIssueSchema.safeParse({ company_id: companyId, idempotency_key: 'teste-123', service_code: '071002', description: 'Limpeza residencial', value_cents: 25000, taker: { tax_id: bad, name: 'Cliente' } }).success).toBe(false);
    expect(() => dpsId({ cnpj: bad, cityCode: '3550308', simplesNacionalOption: '3' }, '1', 1)).toThrow();
    const parsed = parseNfseWhatsappMessage('Emitir NF de R$ 250 para Cliente CNPJ 12.ABC.345/01DE-35 por faxina');
    expect(parsed.readyToConfirm).toBe(false);
    expect(parsed.takerTaxIdValid).toBe(false);
    expect(parsed.suggestedService.code).toBe('071002');
  });

  it('takes an autonomous worker to official services without requesting credentials', () => {
    const actions = callbacks();
    render(<NfseEasyStart {...actions} companyConfigured={false} hasCompany={false} backendReady={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Sou autônomo/ }));
    expect(screen.getByRole('link', { name: /Inscrever ou atualizar CNPJ/ }).getAttribute('href')).toBe(PFAE_PORTAL_URL);
    expect(screen.getByRole('link', { name: /Acessar emissor oficial/ }).getAttribute('href')).toBe(NATIONAL_NFSE_PORTAL_URL);
    expect(screen.queryByRole('button', { name: /Configurar dados fiscais/ })).toBeNull();
    expect(actions.onIssue).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('CNPJ'), { target: { value: '12.ABC.345/01DE-35' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir formato' }));
    expect(screen.getByRole('status').textContent).toContain('Formato alfanumérico válido');
    fireEvent.change(screen.getByLabelText('CNPJ'), { target: { value: '12.ABC.345/01DE-36' } });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('preserves the configured company emission and simulation paths', () => {
    const actions = callbacks();
    render(<NfseEasyStart {...actions} companyConfigured hasCompany backendReady />);
    fireEvent.click(screen.getByRole('button', { name: /Tenho MEI ou empresa/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Configurar dados fiscais' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emitir nota fiscal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Testar simulação' }));
    expect(actions.onConfigure).toHaveBeenCalledTimes(1);
    expect(actions.onIssue).toHaveBeenCalledTimes(1);
    expect(actions.onSimulation).toHaveBeenCalledTimes(1);
  });

  it('finds the guided start in global search and direct navigation', () => {
    const areas = workspaceAreas([{ view: 'nfse', label: 'Atentaí Fácil' }], true);
    expect(searchWorkspace(areas, 'CNPJ técnico').some(area => area.section === 'start')).toBe(true);
    expect(workspaceViewFromLocation('/', '#/nfse/start')).toBe('nfse');
  });
});
