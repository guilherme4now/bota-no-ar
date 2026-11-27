import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from './lib/api';
import Icon from './Icon';

function formatTokens(n) {
  return Number(n ?? 0).toLocaleString('pt-BR');
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function PlatformTokensTab() {
  const [section, setSection] = useState('pool');

  return (
    <div className="admin-section">
      <nav className="admin-tabs" style={{ marginBottom: 20 }}>
        <button className={`admin-tab ${section === 'pool' ? 'active' : ''}`} onClick={() => setSection('pool')}>Reserva global</button>
        <button className={`admin-tab ${section === 'consumption' ? 'active' : ''}`} onClick={() => setSection('consumption')}>Consumo geral</button>
        <button className={`admin-tab ${section === 'coupons' ? 'active' : ''}`} onClick={() => setSection('coupons')}>Cupons</button>
      </nav>
      {section === 'pool' && <PoolSection />}
      {section === 'consumption' && <ConsumptionSection />}
      {section === 'coupons' && <CouponsSection />}
    </div>
  );
}

function PoolSection() {
  const [pool, setPool] = useState(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [form, setForm] = useState({ kind: 'recharge', tokens: '', note: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [poolRes, histRes] = await Promise.all([
        apiFetch('/platform/token-pool'),
        apiFetch('/platform/token-pool/history'),
      ]);
      if (poolRes.ok) setPool((await poolRes.json()).data);
      if (histRes.ok) setHistory((await histRes.json()).data);
      if (!poolRes.ok) throw new Error();
    } catch { setError('Não foi possível carregar a reserva global.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleAdjust(e) {
    e.preventDefault();
    const tokens = Number(form.tokens);
    if (!Number.isInteger(tokens) || tokens === 0) { setActionError('Informe uma quantidade inteira diferente de zero.'); return; }
    setSaving(true); setActionError('');
    try {
      const res = await apiFetch('/platform/token-pool/adjust', { method: 'POST', body: JSON.stringify({ kind: form.kind, tokens, note: form.note.trim() }) });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Não foi possível ajustar a reserva.');
      }
      setForm({ kind: 'recharge', tokens: '', note: '' });
      load();
    } catch (err) { setActionError(err.message); }
    finally { setSaving(false); }
  }

  if (loading) return <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>;

  const available = (pool?.total_tokens ?? 0) - (pool?.reserved_tokens ?? 0);

  return (
    <div>
      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="sub-usage-grid" style={{ marginBottom: 24 }}>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Total de tokens</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--foreground)' }}>{formatTokens(pool?.total_tokens)}</span>
        </div>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Reservados</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--warning-foreground)' }}>{formatTokens(pool?.reserved_tokens)}</span>
        </div>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Disponíveis</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--primary)' }}>{formatTokens(available)}</span>
        </div>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Consumidos (usuários)</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--muted-foreground)' }}>{formatTokens(pool?.consumed_tokens)}</span>
        </div>
      </div>

      <h3 className="section-h3" style={{ marginBottom: 12 }}>Ajustar reserva global</h3>
      {actionError && <div className="auth-error" style={{ marginBottom: 16 }}>{actionError}</div>}
      <form className="admin-form-row" onSubmit={handleAdjust} style={{ marginBottom: 24 }}>
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="admin-select">
          <option value="recharge">Abastecer</option>
          <option value="reserve">Reservar</option>
          <option value="adjustment">Ajuste (+/-)</option>
        </select>
        <input value={form.tokens} onChange={(e) => setForm({ ...form, tokens: form.kind === 'adjustment' ? e.target.value.replace(/(?!^-)[^0-9]/g, '') : e.target.value.replace(/\D/g, '') })} placeholder={form.kind === 'adjustment' ? 'Ex.: 50000 ou -10000' : 'Quantidade de tokens'} inputMode="text" />
        <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Observação (opcional)" />
        <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} type="submit" disabled={saving}><Icon name="plus" size={16} /> Aplicar</button>
      </form>

      <h3 className="section-h3" style={{ marginBottom: 12 }}>Histórico de ajustes</h3>
      <div className="admin-list">
        {history?.map((h) => (
          <div key={h.id} className="admin-row">
            <div>
              <span className="row-title">{h.kind === 'recharge' ? 'Abastecimento' : h.kind === 'reserve' ? 'Reserva' : h.kind === 'consume' ? 'Consumo' : 'Ajuste'}: {h.tokens > 0 ? '+' : ''}{formatTokens(h.tokens)} tokens</span>
              <span className="row-sub">Saldo após: {formatTokens(h.balance_after)} · {formatDate(h.created_at)}{h.note ? ` · ${h.note}` : ''}</span>
            </div>
          </div>
        ))}
        {history?.length === 0 && <p className="empty-state">Nenhum ajuste registrado.</p>}
      </div>
    </div>
  );
}

function ConsumptionSection() {
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiFetch('/platform/consumption');
      if (!res.ok) throw new Error();
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error();
      setUsers(body.data);
    } catch { setError('Não foi possível carregar o consumo.'); setUsers([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = (users ?? []).filter((u) => (u.email ?? '').toLowerCase().includes(search.trim().toLowerCase()));
  const totalConsumed = (users ?? []).reduce((sum, u) => sum + (u.total_consumed ?? 0), 0);
  const totalBalance = (users ?? []).reduce((sum, u) => sum + (u.balance_tokens ?? 0), 0);

  if (loading) return <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>;

  return (
    <div>
      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="sub-usage-grid" style={{ marginBottom: 24 }}>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Total consumido (todos usuários)</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--primary)' }}>{formatTokens(totalConsumed)}</span>
        </div>
        <div className="sub-usage-card">
          <div className="sub-usage-header"><span className="sub-usage-label">Total em saldos</span></div>
          <span style={{ fontSize: 28, fontWeight: 700, color: 'var(--foreground)' }}>{formatTokens(totalBalance)}</span>
        </div>
      </div>
      <div className="admin-form-row" style={{ marginBottom: 16 }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por e-mail" />
      </div>
      <div className="admin-list">
        {filtered.map((u) => (
          <div key={u.user_id} className="admin-row">
            <div>
              <span className="row-title">{u.email}</span>
              <span className="row-sub">Saldo: {formatTokens(u.balance_tokens)} · Consumido: {formatTokens(u.total_consumed)}{u.is_suspended ? ' · Suspenso' : ''}</span>
            </div>
          </div>
        ))}
        {filtered.length === 0 && !error && <p className="empty-state">Nenhum usuário encontrado.</p>}
      </div>
    </div>
  );
}

function CouponsSection() {
  const [coupons, setCoupons] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ code: '', description: '', discount_percent: '10', max_redemptions: '100', expires_at: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiFetch('/platform/coupons');
      if (!res.ok) throw new Error();
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error();
      setCoupons(body.data);
    } catch { setError('Não foi possível carregar os cupons.'); setCoupons([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true); setActionError('');
    const expiresAt = form.expires_at.trim() ? new Date(form.expires_at.trim()).toISOString() : null;
    try {
      const res = await apiFetch('/platform/coupons', { method: 'POST', body: JSON.stringify({
        code: form.code.trim(),
        description: form.description.trim() || null,
        discount_percent: Number(form.discount_percent),
        max_redemptions: Number(form.max_redemptions),
        expires_at: expiresAt,
      }) });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Não foi possível criar o cupom.');
      }
      setForm({ code: '', description: '', discount_percent: '10', max_redemptions: '100', expires_at: '' });
      setShowForm(false);
      load();
    } catch (err) { setActionError(err.message); }
    finally { setSaving(false); }
  }

  async function handleToggle(coupon) {
    setActionError('');
    try {
      const res = await apiFetch('/platform/coupons/update', { method: 'POST', body: JSON.stringify({ coupon_id: coupon.id, is_active: !coupon.is_active }) });
      if (!res.ok) throw new Error();
      load();
    } catch { setActionError('Não foi possível alterar o cupom.'); }
  }

  if (loading) return <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>;

  return (
    <div>
      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}
      {actionError && <div className="auth-error" style={{ marginBottom: 16 }}>{actionError}</div>}
      <div style={{ marginBottom: 16 }}>
        <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} onClick={() => setShowForm(!showForm)}>
          <Icon name="plus" size={16} /> {showForm ? 'Cancelar' : 'Criar cupom'}
        </button>
      </div>
      {showForm && (
        <form className="admin-form-row" onSubmit={handleCreate} style={{ marginBottom: 24, flexWrap: 'wrap' }}>
          <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="Código (ex: PROMO20)" required />
          <input value={form.discount_percent} onChange={(e) => setForm({ ...form, discount_percent: e.target.value.replace(/\D/g, '') })} placeholder="% desconto (0-100)" inputMode="numeric" required />
          <input value={form.max_redemptions} onChange={(e) => setForm({ ...form, max_redemptions: e.target.value.replace(/\D/g, '') })} placeholder="Máx. resgates" inputMode="numeric" required />
          <input value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} placeholder="Expira em (YYYY-MM-DD)" type="date" />
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Descrição (opcional)" style={{ flexGrow: 2 }} />
          <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} type="submit" disabled={saving}>Salvar</button>
        </form>
      )}
      <div className="admin-list">
        {coupons?.map((c) => (
          <div key={c.id} className="admin-row">
            <div>
              <span className="row-title">{c.code} · {c.discount_percent}% desconto</span>
              <span className="row-sub">
                {c.description ? `${c.description} · ` : ''}Resgates: {c.redemptions_count}/{c.max_redemptions}
                {c.expires_at ? ` · Expira: ${new Date(c.expires_at).toLocaleDateString('pt-BR')}` : ' · Sem validade'}
                {c.is_active ? '' : ' · Inativo'}
              </span>
            </div>
            <button className={`toggle-btn ${c.is_active ? 'on' : ''}`} onClick={() => handleToggle(c)}>
              {c.is_active ? 'Ativo' : 'Inativo'}
            </button>
          </div>
        ))}
        {coupons?.length === 0 && !error && <p className="empty-state">Nenhum cupom criado ainda.</p>}
      </div>
    </div>
  );
}
