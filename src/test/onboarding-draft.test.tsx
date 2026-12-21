import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readOnboardingDraft, rememberOnboardingView, takeOnboardingView, validOnboardingPlan, writeOnboardingDraft } from '@/lib/onboarding-draft';
import { Onboarding } from '@/legacy/App';

vi.mock('@/legacy/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/legacy/lib/api', () => ({ apiFetch: vi.fn(), evolutionApiFetch: vi.fn() }));
vi.mock('@/legacy/TokenBalanceModule', () => ({ default: () => null, LowBalanceAlert: () => null, useTokenBalance: () => ({}) }));
vi.mock('@/legacy/HomeDashboard', () => ({ default: () => null }));
vi.mock('@/legacy/ModuleIntroduction', () => ({ default: () => null }));
vi.mock('@/legacy/PasswordUpdateScreen', () => ({ default: () => null }));

beforeEach(() => sessionStorage.clear());
afterEach(() => cleanup());
const props = { session: { user: { id: 'manager-a' } }, pendingPlan: 'scale' as const, onCreated: vi.fn(), onInviteAccept: vi.fn(), onSignOut: vi.fn() };

describe('Primeiro cadastro sem perda de contexto ou troca de conta', () => {
  it('valida o plano, ignora dados globais antigos e retoma somente o rascunho do próprio usuário', () => {
    sessionStorage.setItem('atentai-onboarding-draft', JSON.stringify({ plan: 'scale', companyName: 'Empresa antiga' }));
    writeOnboardingDraft(sessionStorage, 'a', { plan: 'scale', companyName: 'Empresa A', unitName: 'Matriz', displayName: '' });
    expect(readOnboardingDraft(sessionStorage, 'a', null).companyName).toBe('Empresa A');
    expect(readOnboardingDraft(sessionStorage, 'b', 'wallet')).toEqual({ plan: 'wallet', companyName: '', unitName: '', displayName: '' });
    expect(validOnboardingPlan('admin')).toBeNull();
    expect(readOnboardingDraft(sessionStorage, 'b', 'admin').plan).toBeNull();
  });
  it('retoma dados após recarregar, sem mostrar o formulário do outro usuário', () => {
    const first = render(<Onboarding {...props} />);
    fireEvent.change(screen.getByLabelText('Nome da organização'), { target: { value: 'Loja fictícia A' } });
    fireEvent.change(screen.getByLabelText('Nome da primeira unidade'), { target: { value: 'Matriz A' } });
    first.unmount();
    const second = render(<Onboarding {...props} />);
    expect(screen.getByLabelText('Nome da organização')).toHaveValue('Loja fictícia A');
    expect(screen.getByLabelText('Nome da primeira unidade')).toHaveValue('Matriz A');
    second.unmount();
    render(<Onboarding {...props} session={{ user: { id: 'manager-b' } }} />);
    expect(screen.getByLabelText('Nome da organização')).toHaveValue('');
  });
  it('permite voltar da escolha de escala para aceitar convite sem criar empresa', () => {
    const first = render(<Onboarding {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Escolher outro módulo ou usar convite' }));
    expect(screen.getByRole('button', { name: /Tenho um convite/ })).toBeTruthy();
    first.unmount();
    render(<Onboarding {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Tenho um convite/ }));
    expect(screen.getByLabelText('Código do convite')).toBeTruthy();
    expect(screen.queryByLabelText('Nome da organização')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sair desta conta' }));
    expect(props.onSignOut).toHaveBeenCalled();
    expect(props.onCreated).not.toHaveBeenCalled();
  });
  it('consome destino pós-cadastro apenas da conta correspondente', () => {
    rememberOnboardingView(sessionStorage, 'a', 'scale');
    expect(takeOnboardingView(sessionStorage, 'b')).toBeNull();
    expect(takeOnboardingView(sessionStorage, 'a')).toBe('scale');
    expect(takeOnboardingView(sessionStorage, 'a')).toBeNull();
  });
});
