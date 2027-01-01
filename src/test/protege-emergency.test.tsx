import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EmergencyContacts, EmergencyQuickAccess } from '@/legacy/protege/EmergencyQuickAccess';
import { emergencies } from '@/lib/protege/content';

afterEach(cleanup);
describe('Protege — access to emergency services', () => {
  it('opens public telephone numbers without needing any private-data or WhatsApp context', () => {
    const checklist = vi.fn();
    render(<EmergencyQuickAccess onChecklist={checklist} />);
    fireEvent.click(screen.getByRole('button', { name: 'Emergência' }));
    const dialog = screen.getByRole('dialog', { name: 'Precisa de ajuda agora?' });
    for (const [name, number] of [['Polícia Militar','190'],['SAMU','192'],['Corpo de Bombeiros','193']]) {
      expect(within(dialog).getByRole('link', { name: `Ligar ${number} — ${name}` })).toHaveAttribute('href', `tel:${number}`);
    }
    expect(within(dialog).getByText(/não aciona equipes de resgate automaticamente/)).toBeVisible();
    for (const flow of emergencies) expect(within(dialog).getByText(flow.title)).toBeInTheDocument();
    expect(checklist).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abrir meu checklist de emergência' }));
    expect(checklist).toHaveBeenCalledOnce();
  });
  it('provides the same direct phone links inside the checklist screen', () => {
    render(<EmergencyContacts />);
    expect(screen.getAllByRole('link').map(link=>link.getAttribute('href'))).toEqual(['tel:190','tel:192','tel:193']);
  });
});
