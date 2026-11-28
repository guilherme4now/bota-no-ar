import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from './lib/api';

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const CATEGORY_LABELS = { general: 'Geral', billing: 'Cobranca', technical: 'Tecnico', agent: 'Agente', feature_request: 'Sugestao' };
const PRIORITY_LABELS = { low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' };
const STATUS_LABELS = { open: 'Aberto', in_progress: 'Em andamento', waiting_client: 'Aguardando cliente', resolved: 'Resolvido' };

const QUICK_DIAGNOSTICS = [
  {
    id: 'wa',
    title: 'WhatsApp não respondeu',
    category: 'technical',
    answer: '1) Confira se o QR Code está conectado (status Aberto). 2) Envie a mensagem de outro número cadastrado (mensagens do próprio número conectado são ignoradas para evitar loop). 3) Confira se há saldo de tokens disponível.',
  },
  {
    id: 'escala',
    title: 'Dúvida na Escala 5x2 (44h/42h/40h)',
    category: 'agent',
    answer: 'Você pode planejar o mês inteiro na aba Planejar Escala. Até 15/12/2026 a referência geral é 44h; de 16/12/2026 a 15/12/2027 é 42h (8h24/dia); a partir de 16/12/2027 é 40h. Sempre confirme sua CCT com o contador.',
  },
  {
    id: 'billing',
    title: 'Planos, PIX, Cartão e Tokens',
    category: 'billing',
    answer: 'Em Minha Conta → Assinatura ou Pagamentos & Tokens você faz upgrade no PIX ou Cartão e acompanha seu saldo de tokens em tempo real.',
  },
  {
    id: 'lgpd',
    title: 'Privacidade e Dados (LGPD)',
    category: 'general',
    answer: 'Em Minha Conta → Segurança & LGPD você pode ativar 2FA, exportar todos os seus dados em JSON ou solicitar exclusão da conta.',
  },
];

export default function SupportModule({ activeOrg }) {
  const [tab, setTab] = useState('tickets');
  const [quickHelp, setQuickHelp] = useState(null);
  const [tickets, setTickets] = useState(null);
  const [calls, setCalls] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showNewTicket, setShowNewTicket] = useState(false);
  const [showNewCall, setShowNewCall] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [replies, setReplies] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const companyId = activeOrg?.company_id;

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [ticketRes, callRes] = await Promise.all([
        apiFetch(`/tickets${filterStatus ? `?status=${filterStatus}` : ''}`),
        apiFetch('/calls'),
      ]);
      if (ticketRes.ok) setTickets((await ticketRes.json()).data);
      if (callRes.ok) setCalls((await callRes.json()).data);
    } catch { setError('Erro ao carregar dados.'); }
    finally { setLoading(false); }
  }, [filterStatus]);

  useEffect(() => { loadData(); }, [loadData]);

  async function loadReplies(ticketId) {
    try {
      const res = await apiFetch(`/tickets/replies?ticket_id=${ticketId}`);
      if (res.ok) setReplies((await res.json()).data);
    } catch { /* ignore */ }
  }

  async function handleCreateTicket(data) {
    setError('');
    try {
      const res = await apiFetch('/tickets', { method: 'POST', body: JSON.stringify({ ...data, company_id: companyId ?? null }) });
      if (!res.ok) throw new Error();
      setShowNewTicket(false);
      loadData();
    } catch { setError('Nao foi possivel criar o ticket.'); }
  }

  async function handleCreateCall(data) {
    setError('');
    try {
      const res = await apiFetch('/calls', { method: 'POST', body: JSON.stringify({ ...data, company_id: companyId ?? null }) });
      if (!res.ok) throw new Error();
      setShowNewCall(false);
      loadData();
    } catch { setError('Nao foi possivel registrar a chamada.'); }
  }

  async function handleSendReply() {
    if (!replyText.trim() || !selectedTicket) return;
    try {
      const res = await apiFetch('/tickets/replies', { method: 'POST', body: JSON.stringify({ ticket_id: selectedTicket.id, body: replyText.trim() }) });
      if (!res.ok) throw new Error();
      setReplyText('');
      loadReplies(selectedTicket.id);
    } catch { setError('Nao foi possivel enviar a resposta.'); }
  }

  async function handleUpdateTicketStatus(ticketId, status) {
    try {
      const res = await apiFetch(`/tickets?id=${ticketId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      if (!res.ok) throw new Error();
      loadData();
      if (selectedTicket?.id === ticketId) setSelectedTicket({ ...selectedTicket, status });
    } catch { setError('Nao foi possivel atualizar o ticket.'); }
  }

  if (selectedTicket) {
    return (
      <div className="module-shell">
        <div className="module-header">
          <div>
            <span className="module-kicker">Suporte</span>
            <h2>{selectedTicket.subject}</h2>
          </div>
          <button className="secondary-cta" style={{ borderRadius: 10, padding: '8px 14px', fontSize: 11 }} onClick={() => { setSelectedTicket(null); setReplies(null); }}>Voltar</button>
        </div>
        {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
        <div className="admin-list" style={{ marginBottom: 16 }}>
          <div className="admin-row">
            <div>
              <span className="row-title">{STATUS_LABELS[selectedTicket.status]}</span>
              <span className="row-sub">{PRIORITY_LABELS[selectedTicket.priority]} · {CATEGORY_LABELS[selectedTicket.category]} · {formatDate(selectedTicket.created_at)}</span>
            </div>
          </div>
          <div className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
            <span className="row-title">Descricao</span>
            <span className="row-sub" style={{ marginTop: 6, lineHeight: 1.6 }}>{selectedTicket.description}</span>
          </div>
        </div>
        <h3 className="section-h3">Respostas</h3>
        <div className="admin-list" style={{ marginBottom: 16 }}>
          {replies?.map(r => (
            <div key={r.id} className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
              <span className="row-sub">{formatDate(r.created_at)}{r.is_internal ? ' · Nota interna' : ''}</span>
              <span className="row-title" style={{ marginTop: 4, fontWeight: 400, lineHeight: 1.6 }}>{r.body}</span>
            </div>
          ))}
          {replies?.length === 0 && <p className="empty-state">Nenhuma resposta ainda.</p>}
        </div>
        <div className="admin-form-row" style={{ alignItems: 'flex-end' }}>
          <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Digite sua resposta..." style={{ flex: 1, height: 40 }} />
          <button className="auth-submit" style={{ width: 'auto', padding: '0 16px', height: 40 }} onClick={handleSendReply}>Enviar</button>
        </div>
        <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
          <button className="toggle-btn" onClick={() => handleUpdateTicketStatus(selectedTicket.id, 'in_progress')}>Em andamento</button>
          <button className="toggle-btn" onClick={() => handleUpdateTicketStatus(selectedTicket.id, 'waiting_client')}>Aguardando cliente</button>
          <button className="toggle-btn on" onClick={() => handleUpdateTicketStatus(selectedTicket.id, 'resolved')}>Resolver</button>
        </div>
      </div>
    );
  }

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Atendimento inteligente · SLA prioritário</span>
          <h2>Central de Suporte</h2>
        </div>
      </div>

      {/* Autoatendimento inteligente em 1 clique antes de abrir ticket */}
      <div className="mb-5 rounded-2xl border border-border bg-card p-4 space-y-3">
        <div>
          <strong className="block text-sm font-semibold text-foreground">Resolução instantânea (sem esperar fila)</strong>
          <span className="text-xs text-muted-foreground">Toque no assunto para ver a solução agora ou abrir um chamado direto para nossa equipe.</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {QUICK_DIAGNOSTICS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setQuickHelp(quickHelp?.id === item.id ? null : item)}
              className={`rounded-xl border p-3 text-left text-xs transition ${quickHelp?.id === item.id ? 'border-primary bg-accent font-semibold text-foreground' : 'border-border bg-background text-foreground hover:border-primary/50'}`}
            >
              {item.title}
            </button>
          ))}
        </div>
        {quickHelp && (
          <div className="rounded-xl border border-primary/25 bg-accent/60 p-3.5 text-xs space-y-2">
            <strong className="block text-foreground">{quickHelp.title}</strong>
            <p className="leading-relaxed text-muted-foreground">{quickHelp.answer}</p>
            <button type="button" className="text-xs font-semibold text-primary underline" onClick={() => setShowNewTicket(true)}>
              Ainda preciso de ajuda humana → Abrir ticket
            </button>
          </div>
        )}
      </div>
      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      <nav className="admin-tabs">
        <button className={`admin-tab ${tab === 'tickets' ? 'active' : ''}`} onClick={() => setTab('tickets')}>Tickets</button>
        <button className={`admin-tab ${tab === 'calls' ? 'active' : ''}`} onClick={() => setTab('calls')}>Chamadas</button>
      </nav>
      {loading && <p className="loading-text">Carregando...</p>}

      {tab === 'tickets' && (
        <div className="module-content">
          <div className="admin-form-row" style={{ marginBottom: 16 }}>
            <button className="auth-submit" style={{ width: 'auto', padding: '10px 20px' }} onClick={() => setShowNewTicket(true)}>+ Novo ticket</button>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="admin-select" style={{ height: 40 }}>
              <option value="">Todos os status</option>
              <option value="open">Aberto</option>
              <option value="in_progress">Em andamento</option>
              <option value="waiting_client">Aguardando cliente</option>
              <option value="resolved">Resolvido</option>
            </select>
          </div>
          <div className="admin-list">
            {tickets?.map(t => (
              <div key={t.id} className="admin-row" style={{ cursor: 'pointer' }} onClick={() => { setSelectedTicket(t); loadReplies(t.id); }}>
                <div>
                  <span className="row-title">{t.subject}</span>
                  <span className="row-sub">{STATUS_LABELS[t.status]} · {PRIORITY_LABELS[t.priority]} · {formatDate(t.created_at)}</span>
                </div>
                <span className={`demo-status ${t.status === 'resolved' ? 'approved' : t.status === 'open' ? 'pending' : 'adjustment'}`}>{STATUS_LABELS[t.status]}</span>
              </div>
            ))}
            {tickets?.length === 0 && <p className="empty-state">Nenhum ticket registrado.</p>}
          </div>
        </div>
      )}

      {tab === 'calls' && (
        <div className="module-content">
          <button className="auth-submit" style={{ width: 'auto', padding: '10px 20px', marginBottom: 16 }} onClick={() => setShowNewCall(true)}>+ Registrar chamada</button>
          <div className="admin-list">
            {calls?.map(c => (
              <div key={c.id} className="admin-row">
                <div>
                  <span className="row-title">{c.subject}</span>
                  <span className="row-sub">{c.status === 'scheduled' ? 'Agendada' : c.status === 'completed' ? 'Concluida' : c.status === 'canceled' ? 'Cancelada' : 'Sem resposta'}{c.scheduled_at ? ` · ${formatDate(c.scheduled_at)}` : ''}{c.duration_minutes ? ` · ${c.duration_minutes}min` : ''}</span>
                </div>
              </div>
            ))}
            {calls?.length === 0 && <p className="empty-state">Nenhuma chamada registrada.</p>}
          </div>
        </div>
      )}

      {showNewTicket && <NewTicketModal onClose={() => setShowNewTicket(false)} onCreate={handleCreateTicket} />}
      {showNewCall && <NewCallModal onClose={() => setShowNewCall(false)} onCreate={handleCreateCall} />}
    </div>
  );
}

function NewTicketModal({ onClose, onCreate }) {
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('general');
  const [priority, setPriority] = useState('normal');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    if (subject.trim().length < 3) { setError('Assunto deve ter ao menos 3 caracteres.'); return; }
    setLoading(true);
    onCreate({ subject: subject.trim(), description: description.trim() || 'Sem descricao', category, priority });
    setLoading(false);
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 460px)' }}>
        <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
        <div className="auth-heading"><h2 style={{ fontSize: 20 }}>Novo ticket</h2></div>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>Assunto<input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Resuma seu problema" /></label>
          <label>Descricao<textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descreva detalhadamente" rows={4} style={{ width: '100%', padding: '10px 12px', color: '#effaff', border: '1px solid rgba(114,183,214,.25)', borderRadius: 10, background: 'rgba(2,25,55,.45)', fontSize: 12, fontFamily: 'inherit', resize: 'vertical' }} /></label>
          <label>Categoria<select value={category} onChange={(e) => setCategory(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="general">Geral</option><option value="billing">Cobranca</option><option value="technical">Tecnico</option><option value="agent">Agente</option><option value="feature_request">Sugestao</option></select></label>
          <label>Prioridade<select value={priority} onChange={(e) => setPriority(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option></select></label>
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" disabled={loading}>{loading ? 'Criando...' : 'Criar ticket'}</button>
        </form>
      </section>
    </div>
  );
}

function NewCallModal({ onClose, onCreate }) {
  const [subject, setSubject] = useState('');
  const [notes, setNotes] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [status, setStatus] = useState('scheduled');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    if (subject.trim().length < 3) { setError('Assunto deve ter ao menos 3 caracteres.'); return; }
    setLoading(true);
    onCreate({ subject: subject.trim(), notes: notes.trim() || null, scheduled_at: scheduledAt || null, status });
    setLoading(false);
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 460px)' }}>
        <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
        <div className="auth-heading"><h2 style={{ fontSize: 20 }}>Registrar chamada</h2></div>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>Assunto<input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Motivo da chamada" /></label>
          <label>Notas (opcional)<textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observacoes da chamada" rows={3} style={{ width: '100%', padding: '10px 12px', color: '#effaff', border: '1px solid rgba(114,183,214,.25)', borderRadius: 10, background: 'rgba(2,25,55,.45)', fontSize: 12, fontFamily: 'inherit', resize: 'vertical' }} /></label>
          <label>Agendar para (opcional)<input value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} type="datetime-local" /></label>
          <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="scheduled">Agendada</option><option value="completed">Concluida</option><option value="canceled">Cancelada</option><option value="no_answer">Sem resposta</option></select></label>
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" disabled={loading}>{loading ? 'Registrando...' : 'Registrar'}</button>
        </form>
      </section>
    </div>
  );
}
