import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from './lib/api';
import Icon from './Icon';

function formatTokens(n) {
  return Number(n ?? 0).toLocaleString('pt-BR');
}

export default function PlatformUsersTab() {
  const [users, setUsers] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [openAction, setOpenAction] = useState(null);

  const loadUsers = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiFetch('/platform/users');
      if (!res.ok) throw new Error();
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error();
      setUsers(body.data);
    } catch { setError('Não foi possível carregar os usuários.'); setUsers([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  const filtered = (users ?? []).filter((u) => (u.email ?? '').toLowerCase().includes(search.trim().toLowerCase()));

  return <div className="admin-section">
    <div className="admin-form-row" style={{ marginBottom: 16 }}><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por e-mail" /></div>
    {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}
    {loading && <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>}
    <div className="admin-list">
      {filtered.map((u) => <div key={u.user_id} className="admin-user-block">
        <div className="admin-row">
          <div>
            <span className="row-title">{u.email}</span>
            <span className="row-sub">Saldo: {formatTokens(u.balance_tokens)} tokens · WhatsApp: {u.whatsapp_connections} · Organizações: {u.organization_count}{u.is_suspended ? ' · Suspenso' : ''}</span>
          </div>
          <div className="admin-row-actions">
            <button className="toggle-btn" onClick={() => setOpenAction(openAction?.userId === u.user_id && openAction.type === 'recharge' ? null : { userId: u.user_id, type: 'recharge' })}>Recarregar</button>
            <button className="toggle-btn" onClick={() => setOpenAction(openAction?.userId === u.user_id && openAction.type === 'ledger' ? null : { userId: u.user_id, type: 'ledger' })}>Extrato</button>
            <button className={`toggle-btn ${u.is_suspended ? '' : 'on'}`} onClick={() => setOpenAction(openAction?.userId === u.user_id && openAction.type === 'suspend' ? null : { userId: u.user_id, type: 'suspend', suspended: u.is_suspended })}>{u.is_suspended ? 'Suspenso' : 'Ativo'}</button>
          </div>
        </div>
        {openAction?.userId === u.user_id && openAction.type === 'recharge' && <RechargeForm userId={u.user_id} onDone={() => { setOpenAction(null); loadUsers(); }} onCancel={() => setOpenAction(null)} />}
        {openAction?.userId === u.user_id && openAction.type === 'suspend' && <SuspendForm userId={u.user_id} suspended={u.is_suspended} onDone={() => { setOpenAction(null); loadUsers(); }} onCancel={() => setOpenAction(null)} />}
        {openAction?.userId === u.user_id && openAction.type === 'ledger' && <LedgerList userId={u.user_id} />}
      </div>)}
      {filtered.length === 0 && !error && !loading && <p className="empty-state">Nenhum usuário encontrado.</p>}
    </div>
  </div>;
}

function RechargeForm({ userId, onDone, onCancel }) {
  const [tokens, setTokens] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    const amount = Number(tokens);
    if (!Number.isInteger(amount) || amount <= 0) { setError('Informe uma quantidade inteira de tokens.'); return; }
    setSaving(true); setError('');
    try {
      const res = await apiFetch('/platform/tokens/recharge', { method: 'POST', body: JSON.stringify({ user_id: userId, tokens: amount, note: note.trim() }) });
      if (!res.ok) throw new Error();
      onDone();
    } catch { setError('Não foi possível registrar a recarga.'); }
    finally { setSaving(false); }
  }

  return <form className="admin-form-row" onSubmit={handleSubmit} style={{ marginTop: 12 }}>
    <input value={tokens} onChange={(e) => setTokens(e.target.value.replace(/\D/g, ''))} placeholder="Quantidade de tokens" inputMode="numeric" />
    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Observação (opcional)" />
    <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} type="submit" disabled={saving}><Icon name="plus" size={16} /> Adicionar</button>
    <button className="icon-btn" type="button" onClick={onCancel} title="Cancelar"><Icon name="x" size={16} /></button>
    {error && <div className="auth-error" style={{ width: '100%' }}>{error}</div>}
  </form>;
}

function SuspendForm({ userId, suspended, onDone, onCancel }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const nextSuspended = !suspended;

  async function handleSubmit(e) {
    e.preventDefault();
    if (nextSuspended && !reason.trim()) { setError('Informe o motivo da suspensão.'); return; }
    setSaving(true); setError('');
    try {
      const res = await apiFetch('/platform/users/suspend', { method: 'POST', body: JSON.stringify({ user_id: userId, suspend: nextSuspended, reason: reason.trim() }) });
      if (!res.ok) throw new Error();
      onDone();
    } catch { setError('Não foi possível alterar o status do usuário.'); }
    finally { setSaving(false); }
  }

  return <form className="admin-form-row" onSubmit={handleSubmit} style={{ marginTop: 12 }}>
    {nextSuspended && <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo da suspensão" />}
    <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} type="submit" disabled={saving}>{nextSuspended ? 'Suspender' : 'Reativar'}</button>
    <button className="icon-btn" type="button" onClick={onCancel} title="Cancelar"><Icon name="x" size={16} /></button>
    {error && <div className="auth-error" style={{ width: '100%' }}>{error}</div>}
  </form>;
}

function LedgerList({ userId }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch(`/platform/ledger?user_id=${encodeURIComponent(userId)}`);
        if (!res.ok) throw new Error();
        const body = await res.json();
        if (!Array.isArray(body?.data)) throw new Error();
        if (active) setEntries(body.data);
      } catch { if (active) setError('Não foi possível carregar o extrato.'); }
    })();
    return () => { active = false; };
  }, [userId]);

  if (error) return <div className="auth-error" style={{ marginTop: 12 }}>{error}</div>;
  if (!entries) return <p style={{ color: '#b7ccdb', fontSize: 13, marginTop: 12 }}>Carregando extrato...</p>;
  if (entries.length === 0) return <p className="empty-state" style={{ marginTop: 12 }}>Nenhum lançamento ainda.</p>;

  return <div className="admin-list" style={{ marginTop: 12 }}>{entries.map((en) => <div key={en.id} className="admin-row"><div><span className="row-title">{en.kind === 'recharge' ? 'Recarga' : en.kind === 'usage' ? 'Uso do agente' : 'Ajuste'}: {en.tokens > 0 ? '+' : ''}{formatTokens(en.tokens)} tokens</span><span className="row-sub">Saldo após: {formatTokens(en.balance_after)} · {new Date(en.created_at).toLocaleString('pt-BR')}{en.note ? ` · ${en.note}` : ''}</span></div></div>)}</div>;
}
