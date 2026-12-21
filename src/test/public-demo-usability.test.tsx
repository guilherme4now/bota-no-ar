import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import DemoSection from '../legacy/DemoSection';

vi.mock('../legacy/PublicProtege', () => ({ default: () => <div>Protege</div> }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Demonstração pública da escala', () => {
  it('abre a escala primeiro e permite iniciar e alternar os módulos por teclado', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    render(<DemoSection onAuth={vi.fn()} />);
    const scale = screen.getByRole('tab', { name: /Atentai Escala 5x2/ });
    const wallet = screen.getByRole('tab', { name: /Atentai no Bolso/ });
    expect(scale).toHaveAttribute('aria-selected', 'true');
    expect(wallet).toHaveAttribute('tabindex', '-1');
    const panel = screen.getByRole('tabpanel', { name: /Atentai Escala 5x2/ });
    expect(within(panel).getByRole('button', { name: /Começar conversa/ })).toBeTruthy();
    scale.focus();
    fireEvent.keyDown(scale, { key: 'ArrowRight' });
    expect(wallet).toHaveFocus();
    expect(wallet).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: /Atentai no Bolso/ })).toBeTruthy();
    fireEvent.keyDown(wallet, { key: 'Home' });
    expect(scale).toHaveFocus();
    expect(scale).toHaveAttribute('aria-selected', 'true');
  });
});
