import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, evolutionApiFetch } from './lib/api';

// Global WhatsApp inbox for platform admins: conversations grouped by contact, across all organizations.
export default function PlatformWhatsAppTab({ companyId, moduleKey, contactPhone } = {}) {
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [contactInstance, setContactInstance] = useState(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (companyId) params.set('company_id', companyId);
      if (moduleKey) params.set('module_key', moduleKey);
      if (contactPhone) params.set('phone', contactPhone);
      const res = await apiFetch(`/platform/whatsapp-messages?${params}`);
      if (companyId && moduleKey && contactPhone) {
        const instanceRes = await evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=${moduleKey}`);
        if (instanceRes.ok) { const instanceBody = await instanceRes.json(); setContactInstance(instanceBody.instance); }
      }
      if (!res.ok) throw new Error();
      const body = await res.json();
      setMessages(body.data || []); setError('');
    } catch { setError('Não foi possível carregar as mensagens.'); setMessages((m) => m || []); }
  }, [companyId, moduleKey, contactPhone]);

  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  const threads = useMemo(() => {
    const map = new Map();
    for (const m of messages || []) {
      const key = m.instance_id + '|' + m.remote_phone;
      if (!map.has(key)) map.set(key, { key, instanceId: m.instance_id, phone: m.remote_phone, org: m.companies?.name || '—', last: m, items: [] });
      map.get(key).items.push(m);
    }
    return [...map.values()];
  }, [messages]);

  const current = threads.find((t) => t.key === selected) || (contactPhone && contactInstance ? { instanceId: contactInstance.id, phone: contactPhone, org: 'Equipe · Escala', items: threads.find((t) => t.phone === contactPhone)?.items || [] } : null);

  async function send(e) {
    e.preventDefault();
    if (!current || !text.trim()) return;
    if (contactPhone && !window.confirm(`Enviar esta mensagem para +${current.phone}?\n\n${text.trim()}`)) return;
    setSending(true); setError('');
    try {
      const res = await evolutionApiFetch('/api/evolution/messages/send', { method: 'POST', body: JSON.stringify({ instance_id: current.instanceId, number: current.phone, text: text.trim() }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Falha ao enviar.');
      setText(''); load();
    } catch (err) { setError(err.message); } finally { setSending(false); }
  }

  return <div className="admin-section wa-inbox">
    {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
    <div className="wa-inbox-grid">
      <aside className="wa-inbox-list" aria-label="Conversas">
        {messages === null && <p className="empty-state">Carregando...</p>}
        {messages?.length === 0 && <p className="empty-state">{contactPhone ? 'Sem histórico para este funcionário.' : 'Nenhuma mensagem ainda.'}</p>}
        {threads.map((t) => <button key={t.key} className={'wa-thread ' + (t.key === selected ? 'active' : '')} onClick={() => setSelected(t.key)}>
          <strong>+{t.phone}</strong><span className="wa-thread-org">{t.org}</span><span className="wa-thread-last">{t.last.body || '[mídia]'}</span>
        </button>)}
      </aside>
      <section className="wa-inbox-chat">
        {!current ? <p className="empty-state">Selecione uma conversa.</p> : <>
          <header className="wa-chat-head"><strong>+{current.phone}</strong><span>{current.org}</span></header>
          <div className="wa-chat-body">{[...current.items].reverse().map((m) => <div key={m.id} className={'wa-bubble ' + (m.direction === 'outbound' ? 'out' : 'in')}>
            <p>{m.body || '[mídia]'}</p><time>{new Date(m.created_at).toLocaleString('pt-BR')}</time></div>)}</div>
          <form className="wa-chat-form" onSubmit={send}><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva uma resposta..." maxLength={4096} aria-label="Mensagem" /><button className="primary-cta" disabled={sending || !text.trim()}>{sending ? '...' : 'Enviar'}</button></form>
        </>}
      </section>
    </div>
  </div>;
}
