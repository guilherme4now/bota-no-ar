import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import BolsoModule from '../legacy/BolsoModule';
const mockApi = vi.hoisted(() => vi.fn());
vi.mock('../legacy/lib/api', () => ({ apiFetch: mockApi }));
vi.mock('../legacy/WhatsAppConnectWizard', () => ({ default: () => null }));
vi.mock('../legacy/BolsoSmartImport', () => ({ BolsoSmartImport: () => null }));
vi.mock('../legacy/BolsoEntryDialog', () => ({ BolsoEntryDialog: () => null }));
vi.mock('@/components/WhatsAppPhoneSimulator', () => ({ WhatsAppPhoneSimulator: () => null }));
afterEach(() => { cleanup(); mockApi.mockReset(); });

describe('Bolso: erro de leitura não é ausência de transações', () => {
  it('mostra erro, desabilita importação e recupera a lista no retry', async () => {
    let fail = true;
    mockApi.mockImplementation(async (path: string) => {
      if (path === '/wallet/entries' && fail) return new Response('{}', { status: 503 });
      const body = path === '/bolso/summary' ? { income_cents: 1000, expense_cents: 0, balance_cents: 1000 } : { data: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    render(<BolsoModule userId='user-a' initialSection='transactions' />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar seus dados financeiros');
    expect(screen.queryByText('Nenhuma transação encontrada com esses filtros.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Importar / CSV' })).toBeDisabled();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhuma transação encontrada com esses filtros.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Importar / CSV' })).toBeEnabled();
  });
});
