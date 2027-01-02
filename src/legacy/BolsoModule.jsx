import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { Button } from '@/components/ui/button';
import { ModuleNavigation } from './ModuleNavigation';
import { BolsoHome } from './BolsoHome';
import BolsoBalanceSummary from './BolsoBalanceSummary';
import { BolsoShopping } from './BolsoShopping';
import { BolsoEntryDialog } from './BolsoEntryDialog';
import { BolsoSmartImport } from './BolsoSmartImport';
import { WhatsAppPhoneSimulator } from '@/components/WhatsAppPhoneSimulator';
import { useBolsoRoutine } from './useBolsoRoutine';
import { validSection } from '@/lib/module-destinations';
import { lazy, Suspense } from 'react';
const AgentModule = lazy(() => import('./AgentModule'));

function formatCents(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? String(dateStr) : parsed.toLocaleDateString('pt-BR');
}

const TABS = [
  { key: 'home', label: 'Início' },
  { key: 'transactions', label: 'Lançamentos' },
  { key: 'dashboard', label: 'Resumo & Reserva' },
  { key: 'chat', label: 'Assistente & Ajustes' },
];

const ALL_BOLSO_SECTIONS = [
  { key: 'home' }, { key: 'shopping' },
  { key: 'transactions' },
  { key: 'dashboard' },
  { key: 'chat' }, { key: 'whatsapp' }, { key: 'preferences' }, { key: 'privacy' },
];

const HOME_SUBTABS = [
  { key: 'home', label: 'Início' },
  { key: 'shopping', label: 'Supermercado' },
];

const ASSISTANT_SUBTABS = [
  { key: 'chat', label: 'Conversa IA' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'preferences', label: 'Preferências' },
  { key: 'privacy', label: 'Privacidade' },
];

function bolsoGroupForTab(tab) {
  if (tab === 'home' || tab === 'shopping') return 'home';
  if (tab === 'transactions') return 'transactions';
  if (tab === 'dashboard') return 'dashboard';
  return 'chat';
}

export default function BolsoModule({ activeOrg, userId, initialSection }) {
  const [entrySaved, setEntrySaved] = useState(false);
  const [tab, setTab] = useState(() => validSection(ALL_BOLSO_SECTIONS, initialSection, 'home'));
  const routine = useBolsoRoutine(userId);
  const [entryDescription, setEntryDescription] = useState('');
  const [chatQuestion, setChatQuestion] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [profile, setProfile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [entries, setEntries] = useState(null);
  const [categories, setCategories] = useState(null);
  const [personality, setPersonality] = useState(null);
  const [notifs, setNotifs] = useState(null);
  const [consents, setConsents] = useState(null);
  const [settingsState, setSettingsState] = useState({ tab: null, phase: 'loading' });
  const [settingsRetry, setSettingsRetry] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filterKind, setFilterKind] = useState('');
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [showAddEntry, setShowAddEntry] = useState(false);
  const [showSmartImport, setShowSmartImport] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [profRes, sumRes, entRes, catRes, accRes] = await Promise.all([
        apiFetch('/bolso/profile'),
        apiFetch('/bolso/summary'),
        apiFetch('/wallet/entries'),
        apiFetch('/wallet/categories'),
        apiFetch('/wallet/accounts'),
      ]);
      if (![profRes, sumRes, entRes, catRes, accRes].every(res => res.ok)) throw new Error('incomplete response');
      const [prof, sum, ent, cat, acc] = await Promise.all([profRes.json(), sumRes.json(), entRes.json(), catRes.json(), accRes.json()]);
      if (!sum || !Array.isArray(ent?.data) || !Array.isArray(cat?.data) || !Array.isArray(acc?.data)) throw new Error('incomplete data');
      setProfile(prof); setSummary(sum); setEntries(ent.data); setCategories(cat.data); setAccounts(acc.data);
    } catch {
      setSummary(null); setEntries(null); setCategories(null); setAccounts([]);
      setError('Não foi possível carregar seus dados financeiros. Tente novamente.');
    }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Fetch settings on each visit. Never present defaults as confirmed preferences
  // or consent status while the request is pending or failed.
  useEffect(() => {
    if (!['preferences', 'privacy', 'dashboard'].includes(tab)) return;
    let active = true;
    setSettingsState({ tab, phase: 'loading' });
    const read = async (path) => {
      const res = await apiFetch(path);
      if (!res.ok) throw new Error('settings read failed');
      const json = await res.json();
      if (!json || !Object.hasOwn(json, 'data')) throw new Error('incomplete settings');
      return json.data;
    };
    (async () => {
      try {
        const [notifications, secondary] = await Promise.all([
          read('/bolso/notifications'),
          tab === 'dashboard' ? Promise.resolve(null) : read(tab === 'preferences' ? '/bolso/personality' : '/bolso/consents'),
        ]);
        if (!active) return;
        if (tab === 'privacy' && !Array.isArray(secondary)) throw new Error('invalid consents');
        setNotifs(notifications);
        if (tab === 'preferences') setPersonality(secondary);
        else if (tab === 'privacy') setConsents(secondary);
        setSettingsState({ tab, phase: 'ready' });
      } catch {
        if (active) setSettingsState({ tab, phase: 'error' });
      }
    })();
    return () => { active = false; };
  }, [tab, settingsRetry]);

  function updateConsent(saved) {
    setConsents(previous => [...(previous || []).filter(item => item.consent_type !== saved.consent_type), saved]);
  }
  const settingsReady = settingsState.tab === tab && settingsState.phase === 'ready';
  const settingsFailed = settingsState.tab === tab && settingsState.phase === 'error';
  function retrySettings() {
    setSettingsState({ tab, phase: 'loading' });
    setSettingsRetry(value => value + 1);
  }

  function startEditName() {
    setNameDraft(profile?.data?.display_name || '');
    setNameError('');
    setEditingName(true);
  }

  async function saveName(e) {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) { setNameError('Digite um nome.'); return; }
    setSavingName(true); setNameError('');
    try {
      const res = await apiFetch('/bolso/profile', { method: 'POST', body: JSON.stringify({ display_name: trimmed }) });
      if (!res.ok) throw new Error('save failed');
      setProfile(await res.json());
      setEditingName(false);
    } catch { setNameError('Não foi possível salvar o nome. Tente novamente.'); }
    finally { setSavingName(false); }
  }

  const filteredEntries = (entries || []).filter((e) => {
    if (filterKind && e.kind !== filterKind) return false;
    if (filterStart && e.entry_date < filterStart) return false;
    if (filterEnd && e.entry_date > filterEnd) return false;
    return true;
  });

  const income = Number(summary?.income_cents || 0);
  const expense = Number(summary?.expense_cents || 0);
  const healthScore = income > 0 ? Math.max(0, Math.min(100, Math.round(((income - expense) / income) * 100))) : 0;
  const healthLabel = healthScore >= 30 ? 'Saudável' : healthScore > 0 ? 'Atenção' : 'Revisar';
  const healthInsight = income === 0 ? 'Registre uma entrada para começar a acompanhar sua evolução.' : expense > income ? 'As despesas superaram as entradas. O agente pode ajudar a montar um plano de ajuste.' : healthScore >= 30 ? 'Você está mantendo uma boa margem entre entradas e despesas.' : 'Sua margem está apertada. Vale revisar as categorias com maior gasto.';

  return (
    <div className="module-shell bolso-workspace">
      <div className="module-header">
        <div>
          <span className="module-kicker">Atentai no Bolso</span>
          <div className="flex flex-wrap items-center gap-2">
            <h2>Olá, {profile?.data?.display_name || 'você'}</h2>
            {!editingName && (
              <Button variant="ghost" size="sm" type="button" className="h-7 px-2 text-xs text-muted-foreground" onClick={startEditName}>
                Editar nome
              </Button>
            )}
          </div>
          {editingName && (
            <form className="bolso-name-form mt-2" onSubmit={saveName}>
              <input className="bolso-name-input" value={nameDraft} maxLength={120} onChange={(e) => setNameDraft(e.target.value)} placeholder="Como posso te chamar?" aria-label="Seu nome" autoFocus />
              <Button variant="default" size="sm" type="submit" disabled={savingName}>{savingName ? 'Salvando...' : 'Salvar'}</Button>
              <Button variant="ghost" size="sm" type="button" onClick={() => setEditingName(false)} disabled={savingName}>Cancelar</Button>
              {nameError && <span className="bolso-name-error" role="alert">{nameError}</span>}
            </form>
          )}
        </div>
        <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" className="flex-1 sm:flex-initial" disabled={entries === null || loading} onClick={() => setShowSmartImport(true)}>
            Importar / CSV
          </Button>
          <Button type="button" size="sm" className="flex-1 sm:flex-initial" disabled={entries === null || loading} onClick={() => { setEntryDescription(''); setShowAddEntry(true); }}>
            + Novo lançamento
          </Button>
        </div>
        {error && <div className="auth-error mb-3 w-full" role="alert">{error} <Button variant="outline" size="sm" disabled={loading} onClick={loadData}>Tentar novamente</Button></div>}
      </div>
      <ModuleNavigation items={TABS} value={bolsoGroupForTab(tab)} onSelect={setTab} label="Bolso" />
      {bolsoGroupForTab(tab) === 'home' && (
        <div className="bolso-pills mb-3.5">
          {HOME_SUBTABS.map((sub) => (
            <Button variant="outline" key={sub.key} type="button" className={`bolso-pill ${tab === sub.key ? 'selected' : ''}`} onClick={() => setTab(sub.key)}>
              {sub.label}
            </Button>
          ))}
        </div>
      )}
      {bolsoGroupForTab(tab) === 'chat' && (
        <div className="bolso-pills mb-3.5">
          {ASSISTANT_SUBTABS.map((sub) => (
            <Button variant="outline" key={sub.key} type="button" className={`bolso-pill ${tab === sub.key ? 'selected' : ''}`} onClick={() => setTab(sub.key)}>
              {sub.label}
            </Button>
          ))}
        </div>
      )}
      {routine.error && <p className="auth-error" role="status">{routine.error}</p>}
      {tab === 'home' && entries !== null && (
        <div className="space-y-4">
          <div className="min-w-0">
            <BolsoBalanceSummary summary={summary} onAdd={()=>{setEntryDescription('');setShowAddEntry(true);}} onDetails={()=>setTab('dashboard')} />
            <BolsoHome
              state={routine.state}
              update={routine.update}
              ready={routine.ready}
              entries={entries || []}
              quickPrompts={[
                'Onde estou perdendo dinheiro no volume este mês?',
                'Qual a melhor forma de investir minha sobra com segurança?',
                'Me ajude a montar minha reserva de emergência',
              ]}
              onNavigate={setTab}
              onExpense={(shortcut) => { setEntryDescription(shortcut.description); setShowAddEntry(true); }}
              onChat={(question) => { setChatQuestion(question); setTab('chat'); }}
            />
          </div>
          <details className="rounded-xl border border-border bg-card px-4 py-2"><summary className="cursor-pointer text-sm font-medium py-2">Ver exemplo de conversa no WhatsApp (demonstração)</summary><WhatsAppPhoneSimulator product="bolso" className="mx-auto max-w-sm" /></details>
        </div>
      )}
      <BolsoSmartImport open={showSmartImport} onOpenChange={setShowSmartImport} existingEntries={entries || []} onImported={loadData} />
      {tab === 'shopping' && <BolsoShopping state={routine.state} update={routine.update} ready={routine.ready} />}
      {tab === 'chat' && <Suspense fallback={<p className="loading-text">Abrindo conversa…</p>}><AgentModule key={activeOrg?.company_id || "personal"} activeOrg={activeOrg} walletOnly initialInput={chatQuestion} /></Suspense>}
      {loading && <p role="status" className="loading-text">Carregando...</p>}

      {tab === 'dashboard' && summary && (
        <div className="module-content">
          {summary.is_demo && <div className="bolso-demo-notice mb-4"><strong>Dados de demonstração</strong><span>Os valores abaixo são fictícios. Adicione lançamentos reais para ver seu resumo verdadeiro.</span></div>}
          <div className="stat-cards">
            <div className="stat-card income"><span className="stat-label">Entradas</span><span className="stat-value tabular-nums">{formatCents(summary.income_cents)}</span></div>
            <div className="stat-card expense"><span className="stat-label">Despesas</span><span className="stat-value tabular-nums">{formatCents(summary.expense_cents)}</span></div>
            <div className="stat-card balance"><span className="stat-label">Saldo</span><span className="stat-value tabular-nums">{formatCents(summary.balance_cents)}</span></div>
          </div>
          <div className="bolso-health-card">
            <div className="bolso-health-copy"><span className="bolso-health-kicker">Radar financeiro</span><strong>{healthLabel}</strong><p>{healthInsight}</p></div>
            <div className="bolso-health-score"><span>{healthScore}</span><small>/ 100</small></div>
            <Button variant="outline" size="sm" className="bolso-health-action" onClick={() => setTab('transactions')}>Revisar lançamentos</Button>
          </div>
          {(() => {
            // summary.balance_cents já inclui opening_balance_cents + entradas - despesas (evita somar saldo inicial em dobro)
            const reserveCents = Math.max(0, Number(summary.balance_cents || 0));
            const monthsCovered = expense > 0 ? reserveCents / expense : 0;
            const targetCents = expense * 6;
            return (
              <div className="bolso-health-card mt-3">
                <div className="bolso-health-copy">
                  <span className="bolso-health-kicker">Reserva de emergência (meta 3 a 6 meses)</span>
                  <strong>{expense > 0 ? `${monthsCovered.toFixed(1)} meses cobertos` : 'Sem despesas no mês'}</strong>
                  <p>
                    {expense > 0
                      ? `Reserva estimada: ${formatCents(reserveCents)} · Ideal (6 meses): ${formatCents(targetCents)}.`
                      : 'Registre seus gastos mensais para calcular quanto precisa na reserva de emergência.'}
                  </p>
                </div>
                <Button variant="outline" size="sm" className="bolso-health-action" onClick={() => { setChatQuestion('Como montar e investir minha reserva de emergência com base nos meus gastos?'); setTab('chat'); }}>
                  Plano de reserva com IA
                </Button>
              </div>
            );
          })()}
          <div className="bolso-section">
            <h3 className="section-h3">Resumo por categoria</h3>
            {Object.keys(summary.by_category || {}).length > 0 ? (
              <div className="admin-list">
                {Object.entries(summary.by_category).map(([catId, vals]) => {
                  const cat = categories?.find((c) => c.id === catId);
                  return (
                    <div key={catId} className="admin-row">
                      <div>
                        <span className="row-title">{cat?.name || 'Sem categoria'}</span>
                        <span className="row-sub tabular-nums">Entradas: {formatCents(vals.income)} · Saídas: {formatCents(vals.expense)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="empty-state">Nenhuma transação categorizada ainda.</p>}
          </div>
          {(notifs?.paused ?? notifs?.data?.paused) && <div className="auth-message mb-3">Seus alertas estão pausados. Você pode reativar em Preferências.</div>}
        </div>
      )}

      {tab === 'transactions' && (
        <div className="module-content space-y-4">
          {entrySaved && <div role="status" className="rounded-xl border border-primary/30 bg-card p-4 flex flex-wrap items-center justify-between gap-3"><div><strong className="text-sm">Lançamento salvo</strong><p className="text-sm text-muted-foreground">Veja seus lançamentos abaixo ou consulte o resumo.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => { setEntrySaved(false); setTab('dashboard'); }}>Ver resumo</Button><Button variant="ghost" size="sm" onClick={() => setEntrySaved(false)}>Fechar</Button></div></div>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" className="w-full sm:w-auto" disabled={entries === null || loading} onClick={() => { setEntryDescription(''); setShowAddEntry(true); }}>
              + Novo lançamento
            </Button>
            {(filterKind || filterStart || filterEnd) && (
              <Button variant="ghost" size="sm" type="button" onClick={() => { setFilterKind(''); setFilterStart(''); setFilterEnd(''); }}>
                Limpar filtros
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} className="admin-select w-full" aria-label="Filtrar por tipo">
              <option value="">Todos os tipos</option>
              <option value="income">Entradas</option>
              <option value="expense">Despesas</option>
            </select>
            <input type="date" value={filterStart} onChange={(e) => setFilterStart(e.target.value)} aria-label="Data inicial" className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground" />
            <input type="date" value={filterEnd} onChange={(e) => setFilterEnd(e.target.value)} aria-label="Data final" className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground" />
          </div>
          <div className="admin-list">
            {filteredEntries.map((e) => {
              const cat = categories?.find((c) => c.id === e.category_id);
              return (
                <div key={e.id} className="admin-row bolso-transaction-row">
                  <div className="min-w-0">
                    <span className="row-title block truncate">{e.description || cat?.name || 'Lançamento'}</span>
                    <span className="row-sub">{formatDate(e.entry_date)} · {cat?.name || 'Sem categoria'}</span>
                  </div>
                  <strong className={`bolso-transaction-value shrink-0 tabular-nums ${e.kind === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}`}>
                    {e.kind === 'income' ? '+' : '−'} {formatCents(e.amount_cents)}
                  </strong>
                </div>
              );
            })}
            {entries !== null && filteredEntries.length === 0 && <p className="empty-state">Nenhuma transação encontrada com esses filtros.</p>}
            {entries === null && !error && <p role="status" className="empty-state">Carregando transações...</p>}
          </div>
        </div>
      )}

      {showAddEntry && <BolsoEntryDialog categories={categories || []} accounts={accounts} initialDescription={entryDescription} onClose={() => setShowAddEntry(false)} onRefresh={loadData} onSaved={() => { setShowAddEntry(false); setFilterKind(''); setFilterStart(''); setFilterEnd(''); setEntrySaved(true); setTab('transactions'); loadData(); }} />}
      {tab === 'whatsapp' && (
        <div className="module-content">
          <WhatsAppConnectWizard activeOrg={activeOrg} moduleKey="wallet" />
        </div>
      )}
      {['preferences', 'privacy'].includes(tab) && (
        <div className="module-content">
          {!settingsReady ? (
            settingsFailed ? <div role="alert" className="auth-error">Não foi possível consultar suas configurações. <Button type="button" variant="outline" size="sm" onClick={retrySettings}>Tentar novamente</Button></div>
              : <p role="status" className="empty-state">Carregando configurações…</p>
          ) : tab === 'preferences' ? (
            <PreferencesForm notifs={notifs} personality={personality} onNotificationsSaved={setNotifs} onPersonalitySaved={setPersonality} />
          ) : (
            <PrivacyTab consents={consents} notifs={notifs} onConsentSaved={updateConsent} onNotificationsSaved={setNotifs} />
          )}
        </div>
      )}
    </div>
  );
}

function PreferencesForm({ notifs, personality, onNotificationsSaved, onPersonalitySaved }) {
  const n = notifs?.data ?? notifs ?? {};
  const p = personality?.data ?? personality ?? {};
  const [frequency, setFrequency] = useState(n.frequency || 'daily');
  const [alertTime, setAlertTime] = useState(n.alert_time || '09:00');
  const [quietStart, setQuietStart] = useState(n.quiet_start || '');
  const [quietEnd, setQuietEnd] = useState(n.quiet_end || '');
  const [maxMessages, setMaxMessages] = useState(n.max_messages_per_day ?? 10);
  const [paused, setPaused] = useState(Boolean(n.paused));
  const [tone, setTone] = useState(p.tone || 'direct');
  const [addressForm, setAddressForm] = useState(p.address_form || 'voce');
  const [useSlang, setUseSlang] = useState(Boolean(p.use_slang));
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!notifs) return;
    const d = notifs?.data ?? notifs;
    if (d.frequency) setFrequency(d.frequency);
    if (d.alert_time) setAlertTime(d.alert_time);
    setQuietStart(d.quiet_start || '');
    setQuietEnd(d.quiet_end || '');
    if (d.max_messages_per_day !== undefined) setMaxMessages(d.max_messages_per_day);
    setPaused(Boolean(d.paused));
  }, [notifs]);

  useEffect(() => {
    if (!personality) return;
    const d = personality?.data ?? personality;
    if (d.tone) setTone(d.tone);
    if (d.address_form) setAddressForm(d.address_form);
    setUseSlang(Boolean(d.use_slang));
  }, [personality]);

  async function handleSave() {
    setLoading(true); setMsg('');
    try {
      const r1 = await apiFetch('/bolso/notifications', { method: 'POST', body: JSON.stringify({ frequency, alert_time: alertTime, quiet_start: quietStart || null, quiet_end: quietEnd || null, max_messages_per_day: maxMessages, paused }) });
      if (!r1.ok) throw new Error();
      const notification = (await r1.json()).data;
      if (!notification) throw new Error();
      onNotificationsSaved(notification);
      const r2 = await apiFetch('/bolso/personality', { method: 'POST', body: JSON.stringify({ tone, address_form: addressForm, use_slang: useSlang }) });
      if (!r2.ok) throw new Error();
      const savedPersonality = (await r2.json()).data;
      if (!savedPersonality) throw new Error();
      onPersonalitySaved(savedPersonality);
      setMsg('Preferências salvas.');
    } catch { setMsg('Erro ao salvar preferências.'); }
    finally { setLoading(false); }
  }

  return (
    <div>
      <h3 className="section-h3">Personalidade do agente</h3>
      <label className="auth-form-label">Tom<select value={tone} onChange={(e) => setTone(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="direct">Direto</option><option value="consultant">Consultor</option><option value="funny">Leve e engraçado</option></select></label>
      <label className="auth-form-label">Tratamento<select value={addressForm} onChange={(e) => setAddressForm(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="voce">Você</option><option value="tu">Tu</option><option value="senhor">Senhor/a</option></select></label>
      <label className="bolso-checkbox" style={{ marginBottom: 20 }}><input type="checkbox" checked={useSlang} onChange={(e) => setUseSlang(e.target.checked)} /><span>Pode usar gírias</span></label>

      <h3 className="section-h3">Alertas</h3>
      <label className="auth-form-label">Frequência<select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="daily">Diária</option><option value="weekly">Semanal</option><option value="monthly">Mensal</option></select></label>
      <label className="auth-form-label">Horário preferido<input type="time" value={alertTime} onChange={(e) => setAlertTime(e.target.value)} /></label>
      <label className="auth-form-label">Silêncio (início)<input type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} /></label>
      <label className="auth-form-label">Silêncio (fim)<input type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} /></label>
      <label className="auth-form-label">Máximo de mensagens/dia<input type="number" min="0" max="100" value={maxMessages} onChange={(e) => setMaxMessages(parseInt(e.target.value) || 0)} /></label>
      <label className="bolso-checkbox" style={{ marginBottom: 20 }}><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /><span>Pausar alertas</span></label>

      {msg && <div className="auth-message" style={{ marginBottom: 12 }}>{msg}</div>}
      <Button variant="outline" className="auth-submit" disabled={loading} onClick={handleSave}>{loading ? 'Salvando...' : 'Salvar preferências'}</Button>
    </div>
  );
}

function PrivacyTab({ consents, notifs, onConsentSaved, onNotificationsSaved }) {
  const whatsappConsent = consents?.find((c) => c.consent_type === 'whatsapp');
  const dataConsent = consents?.find((c) => c.consent_type === 'data_processing');
  const isPaused = Boolean(notifs?.paused ?? notifs?.data?.paused);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');

  async function toggleConsent(type, granted) {
    setLoading(true); setMsg('');
    try {
      const res = await apiFetch('/bolso/consents', { method: 'POST', body: JSON.stringify({ consent_type: type, granted }) });
      if (!res.ok) throw new Error();
      const saved = (await res.json()).data;
      if (saved?.consent_type !== type || saved.granted !== granted) throw new Error();
      onConsentSaved(saved);
      setMsg(granted ? 'Consentimento concedido.' : 'Consentimento revogado.');
    } catch { setMsg('Erro ao atualizar consentimento.'); }
    finally { setLoading(false); }
  }

  return (
    <div>
      <h3 className="section-h3">Consentimentos</h3>
      <div className="bolso-consent-card" style={{ marginBottom: 12 }}>
        <div><strong>Mensagens via WhatsApp</strong><p>{whatsappConsent?.granted ? 'Concedido em ' + (whatsappConsent.granted_at ? formatDate(whatsappConsent.granted_at) : '-') : 'Não concedido ou revogado.'}</p></div>
        {whatsappConsent?.granted ? (
          <Button variant="outline" className="toggle-btn" aria-label="Revogar consentimento de WhatsApp" disabled={loading} onClick={() => toggleConsent('whatsapp', false)}>Revogar</Button>
        ) : (
          <Button variant="outline" className="toggle-btn on" aria-label="Conceder consentimento de WhatsApp" disabled={loading} onClick={() => toggleConsent('whatsapp', true)}>Conceder</Button>
        )}
      </div>
      <div className="bolso-consent-card" style={{ marginBottom: 12 }}>
        <div><strong>Tratamento de dados</strong><p>{dataConsent?.granted ? 'Concedido em ' + (dataConsent.granted_at ? formatDate(dataConsent.granted_at) : '-') : 'Não concedido ou revogado.'}</p></div>
        {dataConsent?.granted ? (
          <Button variant="outline" className="toggle-btn" aria-label="Revogar consentimento de tratamento de dados" disabled={loading} onClick={() => toggleConsent('data_processing', false)}>Revogar</Button>
        ) : (
          <Button variant="outline" className="toggle-btn on" aria-label="Conceder consentimento de tratamento de dados" disabled={loading} onClick={() => toggleConsent('data_processing', true)}>Conceder</Button>
        )}
      </div>
      {msg && <div className="auth-message" style={{ marginBottom: 12 }}>{msg}</div>}

      <h3 className="section-h3" style={{ marginTop: 24 }}>Pausar alertas</h3>
      <p className="text-sm text-muted-foreground" style={{ marginBottom: 12 }}>Para parar de receber mensagens, você pode pausar os alertas aqui ou enviar "PARAR" pelo WhatsApp.</p>
      <Button variant="outline" className={`toggle-btn ${isPaused ? '' : 'on'}`} disabled={loading} onClick={async () => { setLoading(true); setMsg(''); try { const res = await apiFetch('/bolso/notifications', { method: 'POST', body: JSON.stringify({ paused: !isPaused }) }); if (!res.ok) throw new Error(); const saved = (await res.json()).data; if (saved?.paused !== !isPaused) throw new Error(); onNotificationsSaved(saved); setMsg(isPaused ? 'Alertas reativados.' : 'Alertas pausados.'); } catch { setMsg('Erro ao alterar alertas.'); } finally { setLoading(false); } }}>{isPaused ? 'Alertas pausados — Reativar' : 'Pausar alertas'}</Button>

      <h3 className="section-h3" style={{ marginTop: 24 }}>Dados</h3>
      <p className="text-sm text-muted-foreground">Seus dados financeiros são armazenados em centavos inteiros e protegidos por RLS. Apenas você tem acesso. Para solicitar exclusão dos seus dados, entre em contato pelo suporte.</p>
    </div>
  );
}
