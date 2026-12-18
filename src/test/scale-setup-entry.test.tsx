import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ScaleSetupEntry from '@/legacy/ScaleSetupEntry';
vi.mock('@/legacy/lib/api', () => ({apiFetch: async () => Response.json({data:null})}));
vi.mock('@/legacy/ScaleSetupWizard', () => ({default: ({initialMode,onClose}: {initialMode:string;onClose:()=>void}) => <div><span>Modo: {initialMode}</span><button onClick={onClose}>Fechar teste</button></div>}));
describe('entrada da escala', () => {
  afterEach(cleanup);
  it('deixa o gestor escolher chat, cards ou equipe sem abrir formulário automaticamente', async () => {
    const importTeam = vi.fn();
    const qc = new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={qc}><ScaleSetupEntry companyId="company" unitId="unit" companyName="Bar do Sol" onComplete={()=>{}} onImportTeam={importTeam}/></QueryClientProvider>);
    expect(await screen.findByText('Vamos montar sua primeira escala?')).toBeTruthy();
    expect(screen.queryByText('Modo: chat')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/Já tenho uma equipe/i}));
    expect(importTeam).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button',{name:/Montar com a assistente/i}));
    expect(screen.getByText('Modo: chat')).toBeTruthy();
    fireEvent.click(screen.getByText('Fechar teste'));
    fireEvent.click(screen.getByRole('button',{name:/Montar passo a passo/i}));
    expect(screen.getByText('Modo: visual')).toBeTruthy();
  });
});
