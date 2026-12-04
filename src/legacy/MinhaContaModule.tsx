import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import {
  Bell,
  Check,
  Copy,
  CreditCard,
  Crown,
  Download,
  FileText,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import {
  DEFAULT_ATENTAI_PREFERENCES,
  exportAtentaiPersonalDataLgpd,
  getAtentaiAccountOverview,
  requestAtentaiAccountDeletion,
  updateAtentaiAccountDetails,
  type AtentaiAccountPreferences,
} from '@/lib/account/atentai-account.functions';

const TokenBalanceModule = lazy(() => import('./TokenBalanceModule'));
const SubscriptionModule = lazy(() => import('./SubscriptionModule'));
const SupportModule = lazy(() => import('./SupportModule'));

type TabKey =
  | 'overview'
  | 'profile'
  | 'subscription'
  | 'billing'
  | 'invoices'
  | 'usage'
  | 'security'
  | 'preferences'
  | 'benefits'
  | 'timeline'
  | 'privacy'
  | 'support';

type OverviewData = Awaited<ReturnType<typeof getAtentaiAccountOverview>>;

const NAV_ITEMS: Array<{ id: TabKey; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'profile', label: 'Meu Perfil', icon: UserRound },
  { id: 'subscription', label: 'Assinatura', icon: Crown },
  { id: 'billing', label: 'Pagamentos & Tokens', icon: CreditCard },
  { id: 'security', label: 'Segurança & LGPD', icon: Shield },
  { id: 'preferences', label: 'Preferências', icon: Bell },
  { id: 'support', label: 'Suporte', icon: LifeBuoy },
];

function formatBrl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return withTime ? d.toLocaleString('pt-BR') : d.toLocaleDateString('pt-BR');
}

function relationshipDuration(createdAt: string): string {
  const days = Math.max(1, Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24)));
  if (days < 30) return `${days} dia(s)`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mês(es)`;
  const years = Math.floor(months / 12);
  return `${years} ano(s)`;
}

export interface MinhaContaModuleProps {
  userId: string;
  email: string;
  activeOrg?: { company_id: string; role?: string } | null | undefined;
  onNavigate: (view: string, section?: string) => void;
  onSaved: (name: string) => void;
  onSignOut?: () => void;
}

export default function MinhaContaModule({
  userId,
  email,
  activeOrg,
  onNavigate,
  onSaved,
  onSignOut,
}: MinhaContaModuleProps) {
  const queryClient = useQueryClient();
  const fetchOverview = useServerFn(getAtentaiAccountOverview);
  const saveDetailsFn = useServerFn(updateAtentaiAccountDetails);
  const exportLgpdFn = useServerFn(exportAtentaiPersonalDataLgpd);
  const deleteAccountFn = useServerFn(requestAtentaiAccountDeletion);

  const [tab, setTab] = useState<TabKey>('overview');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [form, setForm] = useState({
    avatar_url: '',
    full_name: '',
    display_name: '',
    phone: '',
    tax_id: '',
    birth_date: '',
    address_line: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'Brasil',
    language: 'pt-BR',
    timezone: 'America/Sao_Paulo',
    billing_name: '',
    billing_tax_id: '',
    billing_address: '',
  });
  const [prefs, setPrefs] = useState<AtentaiAccountPreferences>(DEFAULT_ATENTAI_PREFERENCES);
  const [saving, setSaving] = useState(false);

  // Email change
  const [newEmail, setNewEmail] = useState(email);
  const [changingEmail, setChangingEmail] = useState(false);

  // Payments filter
  const [paySearch, setPaySearch] = useState('');
  const [payStatus, setPayStatus] = useState<'all' | 'paid' | 'pending' | 'failed' | 'refunded'>('all');
  const [selectedTx, setSelectedTx] = useState<OverviewData['financial']['transactions'][number] | null>(null);

  // Security
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPass, setSavingPass] = useState(false);
  const [mfaQr, setMfaQr] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  // Referral & LGPD
  const [copiedRef, setCopiedRef] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  const overviewQuery = useQuery<OverviewData>({
    queryKey: ['atentai-account-overview', userId],
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      const res = await fetchOverview();
      if (!res || typeof res !== 'object' || !res.details || !res.user) {
        throw new Error('Dados da conta indisponíveis.');
      }
      return res;
    },
  });

  const data = overviewQuery.data ?? null;
  const loading = overviewQuery.isPending;
  const error = overviewQuery.isError ? 'Não foi possível carregar os dados da sua conta agora.' : '';

  const load = async () => {
    await queryClient.invalidateQueries({ queryKey: ['atentai-account-overview', userId] });
    await overviewQuery.refetch();
  };

  useEffect(() => {
    const res = overviewQuery.data;
    if (!res?.details) return;
    setForm({
      avatar_url: res.details.avatar_url ?? '',
      full_name: res.details.full_name || res.details.display_name || '',
      display_name: res.details.display_name || '',
      phone: res.details.phone ?? '',
      tax_id: res.details.tax_id ?? '',
      birth_date: res.details.birth_date ?? '',
      address_line: res.details.address_line ?? '',
      city: res.details.city ?? '',
      state: res.details.state ?? '',
      postal_code: res.details.postal_code ?? '',
      country: res.details.country || 'Brasil',
      language: res.details.language || 'pt-BR',
      timezone: res.details.timezone || 'America/Sao_Paulo',
      billing_name: res.details.billing_name ?? '',
      billing_tax_id: res.details.billing_tax_id ?? '',
      billing_address: res.details.billing_address ?? '',
    });
    setPrefs({ ...DEFAULT_ATENTAI_PREFERENCES, ...(res.details.preferences ?? {}) });
    setNewEmail(res.user?.email || email);
  }, [overviewQuery.data, email]);

  const filteredTx = useMemo(() => {
    const txs = data?.financial?.transactions ?? [];
    return txs.filter((tx) => {
      if (payStatus !== 'all' && tx.status !== payStatus) return false;
      if (paySearch.trim()) {
        const q = paySearch.toLowerCase();
        return (tx.id || '').toLowerCase().includes(q) || (tx.description || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [data, paySearch, payStatus]);

  async function handleSaveProfile(e?: FormEvent, overridePrefs?: AtentaiAccountPreferences) {
    if (e) e.preventDefault();
    if (form.full_name.trim().length < 2) {
      setNotice({ type: 'error', text: 'Informe seu nome completo (mínimo 2 caracteres).' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await saveDetailsFn({
        data: { ...form, preferences: overridePrefs ?? prefs },
      });
      if (res.ok) {
        onSaved(res.displayName);
        setNotice({ type: 'success', text: 'Dados da conta salvos com sucesso.' });
        await load();
      }
    } catch {
      setNotice({ type: 'error', text: 'Não foi possível salvar suas alterações.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeEmail(e: FormEvent) {
    e.preventDefault();
    if (!newEmail.trim() || newEmail.trim() === data?.user.email) return;
    setChangingEmail(true);
    setNotice(null);
    const { error: err } = await supabase.auth.updateUser({ email: newEmail.trim() });
    setChangingEmail(false);
    if (err) setNotice({ type: 'error', text: err.message || 'Erro ao solicitar alteração de e-mail.' });
    else setNotice({ type: 'success', text: 'Link de confirmação enviado para o novo e-mail.' });
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      setNotice({ type: 'error', text: 'A senha precisa ter no mínimo 8 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice({ type: 'error', text: 'As senhas não coincidem.' });
      return;
    }
    setSavingPass(true);
    setNotice(null);
    const { error: err } = await supabase.auth.updateUser({ password: newPassword });
    setSavingPass(false);
    if (err) setNotice({ type: 'error', text: err.message || 'Erro ao atualizar senha.' });
    else {
      setNewPassword('');
      setConfirmPassword('');
      setNotice({ type: 'success', text: 'Senha alterada com sucesso.' });
    }
  }

  async function handleStartMfa() {
    setMfaBusy(true);
    setNotice(null);
    const { data: enrolled, error: err } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    setMfaBusy(false);
    if (err || !enrolled) {
      setNotice({ type: 'error', text: err?.message || 'Não foi possível iniciar o 2FA.' });
      return;
    }
    setMfaQr({ factorId: enrolled.id, qrCode: enrolled.totp.qr_code, secret: enrolled.totp.secret });
  }

  async function handleVerifyMfa(e: FormEvent) {
    e.preventDefault();
    if (!mfaQr || mfaCode.trim().length < 6) return;
    setMfaBusy(true);
    const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: mfaQr.factorId });
    if (chErr || !challenge) {
      setMfaBusy(false);
      setNotice({ type: 'error', text: chErr?.message || 'Falha ao iniciar validação 2FA.' });
      return;
    }
    const { error: verErr } = await supabase.auth.mfa.verify({
      factorId: mfaQr.factorId,
      challengeId: challenge.id,
      code: mfaCode.trim(),
    });
    setMfaBusy(false);
    if (verErr) setNotice({ type: 'error', text: 'Código inválido. Tente novamente.' });
    else {
      setMfaQr(null);
      setMfaCode('');
      setNotice({ type: 'success', text: 'Autenticação em dois fatores (2FA) ativada!' });
      await load();
    }
  }

  async function handleExportLgpd() {
    setExporting(true);
    try {
      const res = await exportLgpdFn();
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atentai-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice({ type: 'success', text: 'Arquivo JSON exportado conforme a LGPD.' });
    } catch {
      setNotice({ type: 'error', text: 'Erro ao exportar dados.' });
    } finally {
      setExporting(false);
    }
  }

  async function handleRequestDelete(e: FormEvent) {
    e.preventDefault();
    if (deleteConfirm !== 'EXCLUIR MINHA CONTA') return;
    setDeleting(true);
    try {
      const res = await deleteAccountFn({
        data: { confirmation: 'EXCLUIR MINHA CONTA', reason: deleteReason },
      });
      setDeleteConfirm('');
      setDeleteReason('');
      setNotice({ type: 'success', text: res.message });
    } catch {
      setNotice({ type: 'error', text: 'Não foi possível registrar sua solicitação.' });
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="module-shell flex min-h-[40vh] flex-col items-center justify-center gap-3 text-muted-foreground">
        <LoaderCircle className="h-6 w-6 animate-spin" />
        <p className="text-sm">Carregando central Minha Conta…</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="module-shell">
        <div className="rounded-xl border border-border bg-card p-6">
          <p className="text-sm text-destructive">{error || 'Erro ao carregar dados.'}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" /> Tentar novamente
          </Button>
        </div>
      </div>
    );
  }

  const displayName = data.details.display_name || data.details.full_name || data.user.email || 'Minha Conta';
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Central de controle</span>
          <h2>Minha Conta</h2>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Sidebar / Mobile Nav */}
        <aside className="rounded-2xl border border-border bg-card p-3 lg:sticky lg:top-6 lg:self-start">
          <div className="mb-3 flex items-center gap-3 border-b border-border pb-3">
            {data.details.avatar_url ? (
              <img src={data.details.avatar_url} alt={displayName} className="h-10 w-10 rounded-xl object-cover" />
            ) : (
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-xs font-bold text-primary">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <strong className="block truncate text-xs font-semibold text-foreground">{displayName}</strong>
              <span className="block truncate text-[11px] text-muted-foreground">{data.user.email}</span>
            </div>
          </div>

          <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible" aria-label="Seções Minha Conta">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setTab(item.id); setNotice(null); }}
                  className={cn(
                    'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition',
                    tab === item.id
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {onSignOut && (
            <div className="mt-3 border-t border-border pt-3">
              <button
                type="button"
                onClick={onSignOut}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10"
              >
                <LogOut className="h-4 w-4" /> Sair da conta
              </button>
            </div>
          )}
        </aside>

        {/* Main Content */}
        <div className="min-w-0 space-y-5">
          {notice && (
            <div
              className={cn(
                'rounded-xl border px-4 py-3 text-xs font-medium',
                notice.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-destructive/30 bg-destructive/10 text-destructive',
              )}
            >
              {notice.text}
            </div>
          )}

          {/* 1. VISÃO GERAL */}
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-6">
                <div className="flex items-center gap-4">
                  {data.details.avatar_url ? (
                    <img src={data.details.avatar_url} alt={displayName} className="h-14 w-14 rounded-2xl object-cover" />
                  ) : (
                    <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-lg font-bold text-primary">
                      {initials}
                    </div>
                  )}
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                        {data.subscription?.planName || 'Modo de homologação'}
                      </span>
                      {data.user.mfaEnabled && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">
                          <ShieldCheck className="h-3 w-3" /> 2FA ativo
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-semibold text-foreground">{displayName}</h3>
                    <p className="text-xs text-muted-foreground">
                      {data.user.email} · Criada em {formatDate(data.user.createdAt)} · Relacionamento: {relationshipDuration(data.user.createdAt)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Último acesso: {formatDate(data.user.lastSignInAt, true)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setTab('billing')}>Gerenciar financeiro</Button>
                  <Button size="sm" variant="outline" onClick={() => setTab('profile')}>Editar perfil</Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-border bg-card p-4">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Total investido</span>
                  <strong className="mt-1 block text-2xl font-bold text-foreground">{formatBrl(data.financial.totalInvestedCents)}</strong>
                  <span className="text-[11px] text-muted-foreground">{data.financial.approvedCount} pagamento(s)</span>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Próxima cobrança</span>
                  <strong className="mt-1 block text-2xl font-bold text-foreground">
                    {data.subscription?.priceCents ? formatBrl(data.subscription.priceCents) : 'R$ 0,00'}
                  </strong>
                  <span className="text-[11px] text-muted-foreground">{formatDate(data.subscription?.periodEnd)}</span>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Status da assinatura</span>
                  <strong className="mt-1 block text-2xl font-bold text-foreground capitalize">
                    {data.subscription?.status || 'Ativa'}
                  </strong>
                  <span className="text-[11px] text-muted-foreground">Conta isolada e verificada</span>
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Uso registrado</span>
                  <strong className="mt-1 block text-2xl font-bold text-foreground">{data.usage.totalEvents}</strong>
                  <span className="text-[11px] text-muted-foreground">Eventos reais de IA</span>
                </div>
              </div>
            </div>
          )}

          {/* 2. MEU PERFIL */}
          {tab === 'profile' && (
            <div className="space-y-5">
              <form onSubmit={(e) => void handleSaveProfile(e)} className="rounded-2xl border border-border bg-card p-6">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Dados pessoais e endereço</h3>
                    <p className="text-xs text-muted-foreground">Todos os campos são validados e salvos com segurança na sua conta.</p>
                  </div>
                  <Button type="submit" size="sm" disabled={saving}>
                    <Check className="h-4 w-4" /> {saving ? 'Salvando…' : 'Salvar alterações'}
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[
                    ['full_name', 'Nome completo *', 'text'],
                    ['display_name', 'Nome de exibição', 'text'],
                    ['avatar_url', 'URL da foto de perfil', 'url'],
                    ['phone', 'Telefone / WhatsApp', 'tel'],
                    ['tax_id', 'CPF / CNPJ', 'text'],
                    ['birth_date', 'Data de nascimento', 'date'],
                    ['address_line', 'Endereço completo', 'text'],
                    ['city', 'Cidade', 'text'],
                    ['state', 'Estado', 'text'],
                    ['postal_code', 'CEP', 'text'],
                    ['country', 'País', 'text'],
                  ].map(([key = '', label, type]) => (
                    <label key={key} className="flex flex-col gap-1.5 text-xs">
                      <span className="font-medium text-foreground">{label}</span>
                      <input
                        type={type}
                        required={key === 'full_name'}
                        value={form[key as keyof typeof form]}
                        onChange={(e) => setForm((c) => ({ ...c, [key]: e.target.value }))}
                        className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground"
                      />
                    </label>
                  ))}
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="font-medium text-foreground">Idioma</span>
                    <select
                      value={form.language}
                      onChange={(e) => setForm((c) => ({ ...c, language: e.target.value }))}
                      className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground"
                    >
                      <option value="pt-BR">Português (Brasil)</option>
                      <option value="en">English</option>
                      <option value="es">Español</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="font-medium text-foreground">Fuso horário</span>
                    <select
                      value={form.timezone}
                      onChange={(e) => setForm((c) => ({ ...c, timezone: e.target.value }))}
                      className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground"
                    >
                      <option value="America/Sao_Paulo">Brasília (GMT-3)</option>
                      <option value="America/Manaus">Manaus (GMT-4)</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </label>
                </div>
              </form>

              <form onSubmit={(e) => void handleChangeEmail(e)} className="rounded-2xl border border-border bg-card p-6">
                <h3 className="text-sm font-semibold text-foreground">Alterar e-mail de acesso</h3>
                <p className="mt-1 text-xs text-muted-foreground">Exige confirmação de segurança no novo endereço.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="h-9 flex-1 min-w-[220px] rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  />
                  <Button type="submit" size="sm" variant="outline" disabled={changingEmail || newEmail.trim() === data.user.email}>
                    {changingEmail ? 'Enviando…' : 'Confirmar alteração'}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* 3. MINHA ASSINATURA (reuses real Atentai SubscriptionModule) */}
          {tab === 'subscription' && (
            <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando assinatura…</p>}>
              <SubscriptionModule onNavigate={onNavigate} />
            </Suspense>
          )}

          {/* 4. FINANCEIRO & TOKENS */}
          {tab === 'billing' && (
            <div className="space-y-5">
              <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando saldo…</p>}>
                <TokenBalanceModule onNavigate={onNavigate} />
              </Suspense>
              <div className="rounded-2xl border border-border bg-card p-6">
                <h3 className="text-base font-semibold text-foreground">Histórico financeiro</h3>
                <p className="mb-4 text-xs text-muted-foreground">
                  Nunca armazenamos números completos de cartões ou CVV. Todos os registros refletem transações reais.
                </p>
                <div className="mb-4 flex flex-wrap gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <input
                      value={paySearch}
                      onChange={(e) => setPaySearch(e.target.value)}
                      placeholder="Buscar transação..."
                      className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground"
                    />
                  </div>
                  <select
                    value={payStatus}
                    onChange={(e) => setPayStatus(e.target.value as typeof payStatus)}
                    className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground"
                  >
                    <option value="all">Todos os status</option>
                    <option value="paid">Pago</option>
                    <option value="pending">Pendente</option>
                    <option value="failed">Recusado</option>
                    <option value="refunded">Reembolsado</option>
                  </select>
                </div>
                {filteredTx.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">Nenhuma movimentação financeira registrada até o momento.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="p-3">ID</th>
                          <th className="p-3">Descrição</th>
                          <th className="p-3">Data</th>
                          <th className="p-3">Valor</th>
                          <th className="p-3">Status</th>
                          <th className="p-3">Detalhes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTx.map((tx) => (
                          <tr key={tx.id} className="border-t border-border">
                            <td className="p-3 font-mono">{tx.id.slice(0, 8)}</td>
                            <td className="p-3 font-medium">{tx.description}</td>
                            <td className="p-3">{formatDate(tx.createdAt, true)}</td>
                            <td className="p-3 font-semibold">{formatBrl(tx.amountCents)}</td>
                            <td className="p-3 capitalize">{tx.status}</td>
                            <td className="p-3">
                              <Button variant="ghost" size="sm" onClick={() => setSelectedTx(tx)}>Ver</Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. FATURAS & FISCAL */}
          {tab === 'invoices' && (
            <form onSubmit={(e) => void handleSaveProfile(e)} className="rounded-2xl border border-border bg-card p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Dados fiscais e faturamento</h3>
                  <p className="text-xs text-muted-foreground">Utilizados na emissão de recibos e notas fiscais.</p>
                </div>
                <Button type="submit" size="sm" disabled={saving}>{saving ? 'Salvando…' : 'Salvar dados fiscais'}</Button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium">Razão social / Nome</span>
                  <input className="h-9 rounded-md border border-border bg-background px-3 text-xs" value={form.billing_name} onChange={(e) => setForm((c) => ({ ...c, billing_name: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-1.5 text-xs">
                  <span className="font-medium">CNPJ / CPF</span>
                  <input className="h-9 rounded-md border border-border bg-background px-3 text-xs" value={form.billing_tax_id} onChange={(e) => setForm((c) => ({ ...c, billing_tax_id: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-1.5 text-xs md:col-span-2">
                  <span className="font-medium">Endereço de faturamento</span>
                  <input className="h-9 rounded-md border border-border bg-background px-3 text-xs" value={form.billing_address} onChange={(e) => setForm((c) => ({ ...c, billing_address: e.target.value }))} />
                </label>
              </div>
            </form>
          )}

          {/* 6. MEU CONSUMO */}
          {tab === 'usage' && (() => {
            const daily = data.usage?.daily ?? [];
            const monthly = data.usage?.monthly ?? [];
            const maxDaily = Math.max(1, ...daily.map((d) => d.tokens));
            const maxMonthly = Math.max(1, ...monthly.map((m) => m.runs));
            return (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-[var(--shadow-subtle)]">
                  <h3 className="mb-4 text-sm font-semibold text-foreground">Consumo diário (14 dias)</h3>
                  <div className="flex h-44 items-end gap-1.5">
                    {daily.map((d) => (
                      <div key={d.label} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          title={`${d.label}: ${d.tokens.toLocaleString('pt-BR')} tokens`}
                          className="w-full rounded-t bg-primary/75 transition-all"
                          style={{ height: `${Math.max(4, Math.round((d.tokens / maxDaily) * 140))}px` }}
                        />
                        <span className="text-[9px] text-muted-foreground tabular-nums">{d.label.slice(0, 2)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-[var(--shadow-subtle)]">
                  <h3 className="mb-4 text-sm font-semibold text-foreground">Comparativo mensal (6 meses)</h3>
                  <div className="flex h-44 items-end gap-2">
                    {monthly.map((m) => (
                      <div key={m.label} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          title={`${m.label}: ${m.runs} execuções`}
                          className="w-full rounded-t bg-primary/80 transition-all"
                          style={{ height: `${Math.max(4, Math.round((m.runs / maxMonthly) * 140))}px` }}
                        />
                        <span className="text-[10px] text-muted-foreground tabular-nums">{m.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 7. SEGURANÇA */}
          {tab === 'security' && (
            <div className="space-y-5">
              <form onSubmit={(e) => void handleChangePassword(e)} className="rounded-2xl border border-border bg-card p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Alterar senha</h3>
                    <p className="text-xs text-muted-foreground">Mínimo de 8 caracteres.</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const { error: err } = await supabase.auth.resetPasswordForEmail(data.user.email, { redirectTo: window.location.origin });
                      setNotice(err ? { type: 'error', text: 'Erro ao enviar e-mail de recuperação.' } : { type: 'success', text: `Recuperação enviada para ${data.user.email}.` });
                    }}
                  >
                    Enviar recuperação por e-mail
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <input type="password" required minLength={8} placeholder="Nova senha" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-9 rounded-md border border-border bg-background px-3 text-xs" />
                  <input type="password" required minLength={8} placeholder="Confirmar senha" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="h-9 rounded-md border border-border bg-background px-3 text-xs" />
                </div>
                <Button type="submit" size="sm" className="mt-4" disabled={savingPass}>
                  <KeyRound className="h-4 w-4" /> {savingPass ? 'Salvando…' : 'Atualizar senha'}
                </Button>
              </form>

              <div className="rounded-2xl border border-border bg-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Autenticação em dois fatores (2FA)</h3>
                    <p className="text-xs text-muted-foreground">Proteja o acesso com código TOTP (Google Authenticator / Authy).</p>
                  </div>
                  {data.user.mfaEnabled ? (
                    <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-600">2FA Ativo</span>
                  ) : (
                    <Button variant="outline" size="sm" disabled={mfaBusy} onClick={() => void handleStartMfa()}>Ativar 2FA</Button>
                  )}
                </div>
                {mfaQr && (
                  <form onSubmit={(e) => void handleVerifyMfa(e)} className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-border p-4">
                    <img src={mfaQr.qrCode} alt="QR Code 2FA" width={140} height={140} />
                    <div className="flex-1 space-y-2">
                      <p className="text-xs text-muted-foreground">Escaneie o QR Code ou use a chave: <code>{mfaQr.secret}</code></p>
                      <div className="flex gap-2">
                        <input value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="Código de 6 dígitos" maxLength={6} className="h-9 rounded-md border border-border bg-background px-3 text-xs" required />
                        <Button type="submit" size="sm" disabled={mfaBusy}>Confirmar</Button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-6">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Sessões ativas</h3>
                  <p className="text-xs text-muted-foreground">Último acesso: {formatDate(data.user.lastSignInAt, true)}</p>
                </div>
                <Button variant="outline" size="sm" onClick={async () => { await supabase.auth.signOut({ scope: 'global' }); onSignOut?.(); }}>
                  <LogOut className="h-4 w-4" /> Encerrar todas as sessões
                </Button>
              </div>
            </div>
          )}

          {/* 8. NOTIFICAÇÕES */}
          {tab === 'preferences' && (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h3 className="mb-4 text-base font-semibold text-foreground">Notificações e preferências</h3>
              <div className="divide-y divide-border">
                {([
                  ['email_notifications', 'Notificações por e-mail', 'Confirmações e avisos importantes da conta.'],
                  ['in_app_notifications', 'Notificações internas', 'Alertas em tempo real dentro do Atentai.'],
                  ['billing_alerts', 'Alertas de cobrança', 'Avisos sobre recargas e vencimentos.'],
                  ['renewal_notices', 'Avisos de renovação', 'Lembretes antes da renovação da assinatura.'],
                  ['payment_failed_alerts', 'Pagamento recusado', 'Aviso imediato em caso de falha de pagamento.'],
                  ['product_updates', 'Atualizações da plataforma', 'Novidades do Bolso, Escala 5x2 e Protege.'],
                  ['marketing_emails', 'Comunicações promocionais', 'Cupons e benefícios exclusivos.'],
                ] as Array<[keyof AtentaiAccountPreferences, string, string]>).map(([k, title, desc]) => (
                  <label key={k} className="flex cursor-pointer items-center justify-between gap-4 py-3">
                    <div>
                      <strong className="block text-xs font-semibold text-foreground">{title}</strong>
                      <span className="text-[11px] text-muted-foreground">{desc}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs[k]}
                      onChange={(e) => {
                        const next = { ...prefs, [k]: e.target.checked };
                        setPrefs(next);
                        void handleSaveProfile(undefined, next);
                      }}
                      className="h-4 w-4 accent-emerald-600"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 9. BENEFÍCIOS */}
          {tab === 'benefits' && (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h3 className="text-base font-semibold text-foreground">Programa de indicação</h3>
              <p className="mt-1 text-xs text-muted-foreground">Compartilhe seu código exclusivo do Atentai.</p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Seu código</span>
                  <strong className="block text-xl font-bold tracking-widest text-foreground">{data.details.referral_code}</strong>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(`${window.location.origin}/?ref=${data.details.referral_code}`);
                    setCopiedRef(true);
                    setTimeout(() => setCopiedRef(false), 2500);
                  }}
                >
                  {copiedRef ? <><Check className="h-4 w-4" /> Copiado!</> : <><Copy className="h-4 w-4" /> Copiar link</>}
                </Button>
              </div>
            </div>
          )}

          {/* 10. LINHA DO TEMPO */}
          {tab === 'timeline' && (
            <div className="rounded-2xl border border-border bg-card p-6">
              <h3 className="mb-4 text-base font-semibold text-foreground">Linha do tempo da conta</h3>
              <div className="space-y-4 border-l border-border pl-4">
                {data.timeline.map((ev) => (
                  <div key={ev.id} className="relative">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-xs font-semibold text-foreground">{ev.title}</strong>
                      <span className="text-[11px] text-muted-foreground">{formatDate(ev.createdAt, true)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{ev.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 11. PRIVACIDADE LGPD (exibida também dentro de Segurança & LGPD) */}
          {(tab === 'privacy' || tab === 'security') && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-6">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Exportação de dados pessoais (LGPD)</h3>
                  <p className="text-xs text-muted-foreground">Baixe um arquivo JSON com todos os seus dados cadastrados.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled={exporting} onClick={() => void handleExportLgpd()}>
                    <Download className="h-4 w-4" /> {exporting ? 'Exportando…' : 'Exportar JSON'}
                  </Button>
                  <a href="/privacidade" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                    <FileText className="h-3.5 w-3.5" /> Privacidade
                  </a>
                </div>
              </div>

              <form onSubmit={(e) => void handleRequestDelete(e)} className="rounded-2xl border border-destructive/30 bg-card p-6">
                <h3 className="text-base font-semibold text-foreground">Solicitar exclusão da conta</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Digite <code>EXCLUIR MINHA CONTA</code> para registrar a solicitação conforme a LGPD.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="EXCLUIR MINHA CONTA" className="h-9 rounded-md border border-border bg-background px-3 text-xs" required />
                  <input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Motivo (opcional)" className="h-9 rounded-md border border-border bg-background px-3 text-xs" />
                </div>
                <Button type="submit" variant="destructive" size="sm" className="mt-4" disabled={deleting || deleteConfirm !== 'EXCLUIR MINHA CONTA'}>
                  <Trash2 className="h-4 w-4" /> {deleting ? 'Registrando…' : 'Confirmar solicitação'}
                </Button>
              </form>
            </div>
          )}

          {/* 12. SUPORTE (reuses real Atentai SupportModule) */}
          {tab === 'support' && (
            <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando suporte…</p>}>
              <SupportModule activeOrg={activeOrg} />
            </Suspense>
          )}
        </div>
      </div>

      {/* Transaction detail modal */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" onClick={() => setSelectedTx(null)}>
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <strong className="text-sm font-semibold">Detalhes da transação</strong>
              <button type="button" onClick={() => setSelectedTx(null)} aria-label="Fechar"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span>ID</span><code>{selectedTx.id}</code></div>
              <div className="flex justify-between"><span>Descrição</span><strong>{selectedTx.description}</strong></div>
              <div className="flex justify-between"><span>Data</span><strong>{formatDate(selectedTx.createdAt, true)}</strong></div>
              <div className="flex justify-between"><span>Valor</span><strong>{formatBrl(selectedTx.amountCents)}</strong></div>
              <div className="flex justify-between"><span>Status</span><strong className="capitalize">{selectedTx.status}</strong></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
