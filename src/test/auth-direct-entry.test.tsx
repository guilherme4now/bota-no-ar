import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '@/legacy/App';

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));

vi.mock('@/legacy/lib/supabase', () => ({ supabase: { auth } }));
vi.mock('@/legacy/lib/api', () => ({ apiFetch: vi.fn(), evolutionApiFetch: vi.fn() }));
vi.mock('@/legacy/TokenBalanceModule', () => ({ default: () => null, LowBalanceAlert: () => null, useTokenBalance: () => ({}) }));
vi.mock('@/legacy/HomeDashboard', () => ({ default: () => null }));
vi.mock('@/legacy/ModuleIntroduction', () => ({ default: () => null }));
vi.mock('@/legacy/PasswordUpdateScreen', () => ({ default: () => null }));
vi.mock('@/legacy/DemoSection', () => ({ default: () => <div>Demo</div> }));

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState({}, '', '/');
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});
afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

describe('Acesso direto ao login', () => {
  it('oferece um link real no cabeçalho e abre o formulário sem modal pelo endereço direto', async () => {
    const home = render(<App />);
    const link = await screen.findByRole('link', { name: 'Entrar' });
    expect(link).toHaveAttribute('href', '/?auth=login');
    home.unmount();
    window.history.replaceState({}, '', link.getAttribute('href')!);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Entre na sua conta.' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
    expect(screen.getByLabelText('Senha')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao início' })).toHaveAttribute('href', '/');
  });

  it('permite corrigir credenciais, informa falhas e mantém a recuperação acessível', async () => {
    window.history.replaceState({}, '', '/?auth=login');
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: 'Invalid login credentials' } });
    auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    render(<App />);
    const email = await screen.findByLabelText('E-mail');
    fireEvent.change(email, { target: { value: 'teste@example.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'senha-ficticia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos');
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'teste@example.com', password: 'senha-ficticia' });
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }));
    expect(screen.getByRole('heading', { name: 'Redefina sua senha.' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar instruções' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Se esse e-mail estiver cadastrado');
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('teste@example.com', { redirectTo: window.location.origin });
  });

  it('não deixa a entrada bloqueada caso a leitura inicial da sessão rejeite', async () => {
    window.history.replaceState({}, '', '/?auth=login');
    auth.getSession.mockRejectedValue(new Error('Sessão indisponível'));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Entre na sua conta.' })).toBeInTheDocument();
  });
});
