import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';

function formatCents(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('pt-BR');
}

const TABS = [
  { key: 'dashboard', label: 'Painel' },
  { key: 'transactions', label: 'Transações' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'preferences', label: 'Preferências' },
  { key: 'privacy', label: 'Privacidade' },
];

export default function BolsoModule({ activeOrg }) {
  const [tab, setTab] = useState('dashboard');
  const [profile, setProfile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [entries, setEntries] = useState(null);
  const [categories, setCategories] = useState(null);
  const [personality, setPersonality] = useState(null);
  const [notifs, setNotifs] = useState(null);
  const [consents, setConsents] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filterKind, setFilterKind] = useState('');
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [showAddEntry, setShowAddEntry] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [profRes, sumRes, entRes, catRes, persRes, notifRes, consRes] = await Promise.all([
        apiFetch('/bolso/profile'),
        apiFetch('/bolso/summary'),
        apiFetch('/wallet/entries'),
        apiFetch('/wallet/categories'),
        apiFetch('/bolso/personality'),
        apiFetch('/bolso/notifications'),
        apiFetch('/bolso/consents'),
      ]);
      if (profRes.ok) setProfile(await profRes.json());
      if (sumRes.ok) setSummary(await sumRes.json());
      if (entRes.ok) setEntries((await entRes.json()).data);
      if (catRes.ok) setCategories((await catRes.json()).data);
      if (persRes.ok) setPersonality((await persRes.json()).data);
      if (notifRes.ok) setNotifs((await notifRes.json()).data);
      if (consRes.ok) setConsents((await consRes.json()).data);
    } catch { setError('Erro ao carregar dados.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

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

  const whatsappConsent = consents?.find((c) => c.consent_type === 'whatsapp');
  const dataConsent = consents?.find((c) => c.consent_type === 'data_processing');
  const income = Number(summary?.income_cents || 0);
  const expense = Number(summary?.expense_cents || 0);
  const healthScore = income > 0 ? Math.max(0, Math.min(100, Math.round(((income - expense) / income) * 100))) : 0;
  const healthLabel = healthScore >= 30 ? 'Saudável' : healthScore > 0 ? 'Atenção' : 'Revisar';
  const healthInsight = income === 0 ? 'Registre uma entrada para começar a acompanhar sua evolução.' : expense > income ? 'As despesas superaram as entradas. O agente pode ajudar a montar um plano de ajuste.' : healthScore >= 30 ? 'Você está mantendo uma boa margem entre entradas e despesas.' : 'Sua margem está apertada. Vale revisar as categorias com maior gasto.';

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Atentai AI Bolso</span>
          <h2>Olá, {profile?.data?.display_name || 'você'}</h2>
          {editingName ? (
            <form className="bolso-name-form" onSubmit={saveName}>
              <input className="bolso-name-input" value={nameDraft} maxLength={120} onChange={(e) => setNameDraft(e.target.value)} placeholder="Como posso te chamar?" aria-label="Seu nome" autoFocus />
              <button type="submit" className="bolso-name-save" disabled={savingName}>{savingName ? 'Salvando...' : 'Salvar'}</button>
              <button type="button" className="bolso-name-cancel" onClick={() => setEditingName(false)} disabled={savingName}>Cancelar</button>
              {nameError && <span className="bolso-name-error" role="alert">{nameError}</span>}
            </form>
          ) : (
            <button type="button" className="bolso-name-edit" onClick={startEditName}>Editar nome</button>
          )}
        </div>
        {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      </div>
      <nav className="admin-tabs">
        {TABS.map((t) => <button key={t.key} className={`admin-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </nav>
      {loading && <p className="loading-text">Carregando...</p>}

      {tab === 'dashboard' && summary && (
        <div className="module-content">
          {summary.is_demo && <div className="bolso-demo-notice" style={{ marginBottom: 16 }}><strong>Dados de demonstração</strong><span>Os valores abaixo são fictícios. Adicione lançamentos reais para ver seu resumo verdadeiro.</span></div>}
          <div className="stat-cards">
            <div className="stat-card income"><span className="stat-label">Entradas</span><span className="stat-value">{formatCents(summary.income_cents)}</span></div>
            <div className="stat-card expense"><span className="stat-label">Despesas</span><span className="stat-value">{formatCents(summary.expense_cents)}</span></div>
            <div className="stat-card balance"><span className="stat-label">Saldo</span><span className="stat-value">{formatCents(summary.balance_cents)}</span></div>
          </div>
          <div className="bolso-health-card">
            <div className="bolso-health-copy"><span className="bolso-health-kicker">Radar financeiro</span><strong>{healthLabel}</strong><p>{healthInsight}</p></div>
            <div className="bolso-health-score"><span>{healthScore}</span><small>/ 100</small></div>
            <button className="bolso-health-action" onClick={() => setTab('transactions')}>Revisar lançamentos</button>
          </div>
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
                        <span className="row-sub">Entradas: {formatCents(vals.income)} · Saídas: {formatCents(vals.expense)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="empty-state">Nenhuma transação categorizada ainda.</p>}
          </div>
          {notifs?.data?.paused && <div className="auth-message" style={{ marginBottom: 12 }}>Seus alertas estão pausados. Você pode reativar em Preferências.</div>}
        </div>
      )}

      {tab === 'transactions' && (
        <div className="module-content">
          <button className="auth-submit" style={{ width: 'auto', padding: '10px 20px', marginBottom: 16 }} onClick={() => setShowAddEntry(true)}>+ Novo lançamento</button>
          <div className="bolso-filters">
            <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} className="admin-select" style={{ height: 38 }} aria-label="Filtrar por tipo">
              <option value="">Todos os tipos</option>
              <option value="income">Entradas</option>
              <option value="expense">Despesas</option>
            </select>
            <input type="date" value={filterStart} onChange={(e) => setFilterStart(e.target.value)} aria-label="Data inicial" />
            <input type="date" value={filterEnd} onChange={(e) => setFilterEnd(e.target.value)} aria-label="Data final" />
            {(filterKind || filterStart || filterEnd) && <button className="bolso-clear-filters" onClick={() => { setFilterKind(''); setFilterStart(''); setFilterEnd(''); }}>Limpar</button>}
          </div>
          <div className="admin-list" style={{ marginTop: 12 }}>
            {filteredEntries.map((e) => {
              const cat = categories?.find((c) => c.id === e.category_id);
              return (
                <div key={e.id} className="admin-row">
                  <div>
                    <span className="row-title">{e.kind === 'income' ? '+' : '-'} {formatCents(e.amount_cents)}</span>
                    <span className="row-sub">{formatDate(e.entry_date)} · {cat?.name || 'Sem categoria'}{e.description ? ` · ${e.description}` : ''}</span>
                  </div>
                </div>
              );
            })}
            {filteredEntries.length === 0 && <p className="empty-state">Nenhuma transação encontrada com esses filtros.</p>}
            {!entries && <p className="empty-state">Carregando transações...</p>}
          </div>
        </div>
      )}

      {showAddEntry && <AddEntryModal categories={categories} onClose={() => setShowAddEntry(false)} onSaved={() => { setShowAddEntry(false); loadData(); }} />}
      {tab === 'whatsapp' && (
        <div className="module-content">
          <div className="bolso-section" style={{ marginBottom: 16 }}>
            <h3 className="section-h3">Conectar WhatsApp</h3>
            <p style={{ color: '#b8cad8', fontSize: 13, marginBottom: 16 }}>Conecte seu WhatsApp para receber alertas de gastos e conversar com o agente financeiro pelo celular.</p>
          </div>
          {activeOrg ? (
            <WhatsAppConnectWizard activeOrg={activeOrg} moduleKey="wallet" />
          ) : (
            <div className="bolso-pending-banner"><span className="bolso-pending-icon">!</span><div><strong>Organização necessária</strong><span>Você precisa pertencer a uma organização para conectar o WhatsApp. Crie ou entre em uma organização primeiro.</span></div></div>
          )}
        </div>
      )}
      {tab === 'preferences' && (
        <div className="module-content">
          <PreferencesForm notifs={notifs} personality={personality} onSaved={loadData} />
        </div>
      )}

      {tab === 'privacy' && (
        <div className="module-content">
          <PrivacyTab consents={consents} notifs={notifs} onSaved={loadData} />
        </div>
      )}
    </div>
  );
}

function PreferencesForm({ notifs, personality, onSaved }) {
  const [frequency, setFrequency] = useState(notifs?.data?.frequency || 'daily');
  const [alertTime, setAlertTime] = useState(notifs?.data?.alert_time || '09:00');
  const [quietStart, setQuietStart] = useState(notifs?.data?.quiet_start || '');
  const [quietEnd, setQuietEnd] = useState(notifs?.data?.quiet_end || '');
  const [maxMessages, setMaxMessages] = useState(notifs?.data?.max_messages_per_day || 10);
  const [paused, setPaused] = useState(notifs?.data?.paused || false);
  const [tone, setTone] = useState(personality?.data?.tone || 'direct');
  const [addressForm, setAddressForm] = useState(personality?.data?.address_form || 'voce');
  const [useSlang, setUseSlang] = useState(personality?.data?.use_slang || false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleSave() {
    setLoading(true); setMsg('');
    try {
      await apiFetch('/bolso/notifications', { method: 'POST', body: JSON.stringify({ frequency, alert_time: alertTime, quiet_start: quietStart || null, quiet_end: quietEnd || null, max_messages_per_day: maxMessages, paused }) });
      await apiFetch('/bolso/personality', { method: 'POST', body: JSON.stringify({ tone, address_form: addressForm, use_slang: useSlang }) });
      setMsg('Preferências salvas.');
      onSaved();
    } catch { setMsg('Erro ao salvar.'); }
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
      <button className="auth-submit" disabled={loading} onClick={handleSave}>{loading ? 'Salvando...' : 'Salvar preferências'}</button>
    </div>
  );
}

function PrivacyTab({ consents, notifs, onSaved }) {
  const whatsappConsent = consents?.find((c) => c.consent_type === 'whatsapp');
  const dataConsent = consents?.find((c) => c.consent_type === 'data_processing');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');

  async function toggleConsent(type, granted) {
    setLoading(true); setMsg('');
    try {
      await apiFetch('/bolso/consents', { method: 'POST', body: JSON.stringify({ consent_type: type, granted }) });
      setMsg(granted ? 'Consentimento concedido.' : 'Consentimento revogado.');
      onSaved();
    } catch { setMsg('Erro ao atualizar consentimento.'); }
    finally { setLoading(false); }
  }

  return (
    <div>
      <h3 className="section-h3">Consentimentos</h3>
      <div className="bolso-consent-card" style={{ marginBottom: 12 }}>
        <div><strong>Mensagens via WhatsApp</strong><p>{whatsappConsent?.granted ? 'Concedido em ' + (whatsappConsent.granted_at ? formatDate(whatsappConsent.granted_at) : '-') : 'Não concedido ou revogado.'}</p></div>
        {whatsappConsent?.granted ? (
          <button className="toggle-btn" disabled={loading} onClick={() => toggleConsent('whatsapp', false)}>Revogar</button>
        ) : (
          <button className="toggle-btn on" disabled={loading} onClick={() => toggleConsent('whatsapp', true)}>Conceder</button>
        )}
      </div>
      <div className="bolso-consent-card" style={{ marginBottom: 12 }}>
        <div><strong>Tratamento de dados</strong><p>{dataConsent?.granted ? 'Concedido em ' + (dataConsent.granted_at ? formatDate(dataConsent.granted_at) : '-') : 'Não concedido ou revogado.'}</p></div>
        {dataConsent?.granted ? (
          <button className="toggle-btn" disabled={loading} onClick={() => toggleConsent('data_processing', false)}>Revogar</button>
        ) : (
          <button className="toggle-btn on" disabled={loading} onClick={() => toggleConsent('data_processing', true)}>Conceder</button>
        )}
      </div>
      {msg && <div className="auth-message" style={{ marginBottom: 12 }}>{msg}</div>}

      <h3 className="section-h3" style={{ marginTop: 24 }}>Pausar alertas</h3>
      <p style={{ color: '#b8cad8', fontSize: 13, marginBottom: 12 }}>Para parar de receber mensagens, você pode pausar os alertas aqui ou enviar "PARAR" pelo WhatsApp.</p>
      <button className={`toggle-btn ${notifs?.data?.paused ? '' : 'on'}`} disabled={loading} onClick={async () => { setLoading(true); setMsg(''); try { const res = await apiFetch('/bolso/notifications', { method: 'POST', body: JSON.stringify({ paused: !notifs?.data?.paused }) }); if (!res.ok) throw new Error(); setMsg(notifs?.data?.paused ? 'Alertas reativados.' : 'Alertas pausados.'); } catch { setMsg('Erro ao alterar alertas.'); } finally { setLoading(false); } onSaved(); }}>{notifs?.data?.paused ? 'Alertas pausados — Reativar' : 'Pausar alertas'}</button>

      <h3 className="section-h3" style={{ marginTop: 24 }}>Dados</h3>
      <p style={{ color: '#b8cad8', fontSize: 13 }}>Seus dados financeiros são armazenados em centavos inteiros e protegidos por RLS. Apenas você tem acesso. Para solicitar exclusão dos seus dados, entre em contato pelo suporte.</p>
    </div>
  );
}

function AddEntryModal({ categories, onClose, onSaved }) {
  const [kind, setKind] = useState('expense');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const cents = Math.round(parseFloat(amount.replace(',', '.')) * 100);
      if (!cents || cents <= 0) throw new Error('Informe um valor válido.');
      const res = await apiFetch('/wallet/entries', {
        method: 'POST',
        body: JSON.stringify({ kind, amount_cents: cents, category_id: categoryId || null, entry_date: entryDate, description: description.trim() || null }),
      });
      if (!res.ok) throw new Error();
      onSaved();
    } catch (err) {
      setError(err.message || 'Não foi possível salvar o lançamento.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 460px)' }}>
        <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
        <div className="auth-heading"><h2 style={{ fontSize: 20 }}>Novo lançamento</h2></div>
        <form onSubmit={handleSubmit} className="auth-form">
          <div className="bolso-pills" style={{ marginBottom: 16 }}>
            <button type="button" className={`bolso-pill ${kind === 'income' ? 'selected' : ''}`} onClick={() => setKind('income')}>Entrada</button>
            <button type="button" className={`bolso-pill ${kind === 'expense' ? 'selected' : ''}`} onClick={() => setKind('expense')}>Despesa</button>
          </div>
          <label>Valor (R$)<input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" inputMode="decimal" autoFocus /></label>
          <label>Categoria<select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="admin-select" style={{ height: 40 }}>
            <option value="">Sem categoria</option>
            {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label>Data<input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></label>
          <label>Descrição (opcional)<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex: Almoço" /></label>
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar lançamento'}</button>
        </form>
      </section>
    </div>
  );
}
