import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const query = vi.hoisted(() => ({ mode: 'pending' as 'pending'|'error', pending: new Promise(() => {}) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({}),
  useSuspenseQuery: () => { if (query.mode === 'error') throw new Error('simulated offline'); throw query.pending; },
  useMutation: () => ({}),
}));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/protege/protege.functions', () => ({ loadProtection: vi.fn(), saveProtection: vi.fn() }));
vi.mock('@/legacy/protege/Overview', () => ({ Overview: () => null }));
vi.mock('@/legacy/protege/Central', () => ({ Central: () => null }));
vi.mock('@/legacy/protege/Diagnosis', () => ({ Diagnosis: () => null }));
vi.mock('@/legacy/protege/Assets', () => ({ Assets: () => null }));
vi.mock('@/legacy/protege/ScamTest', () => ({ ScamTest: () => null }));
vi.mock('@/legacy/protege/Emergency', () => ({ Emergency: () => null }));
vi.mock('@/legacy/protege/Recommendations', () => ({ Recommendations: () => null }));
vi.mock('@/legacy/protege/WhatsApp', () => ({ WhatsApp: () => null }));
vi.mock('@/legacy/ModuleNavigation', () => ({ ModuleNavigation: () => null }));

import ProtegeModule from '@/legacy/protege/ProtegeModule';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe('Emergency button is independent of the private workspace', () => {
  it('opens public emergency numbers while the private query is pending', () => {
    query.mode = 'pending';
    render(<ProtegeModule userId="test-user" />);
    expect(screen.getByText(/Carregando sua proteção/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Emergência' }));
    expect(screen.getByRole('link', { name: 'Ligar 190 — Polícia Militar' })).toHaveAttribute('href', 'tel:190');
  });
  it('opens even after a backend error', () => {
    query.mode = 'error';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ProtegeModule userId="test-user" />);
    expect(screen.getByText('Não foi possível abrir sua proteção.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Emergência' }));
    expect(screen.getByRole('link', { name: 'Ligar 192 — SAMU' })).toHaveAttribute('href', 'tel:192');
  });
});
