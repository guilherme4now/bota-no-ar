import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './lib/supabase';
import { SCALE_AGENT_PRESENTATION } from './lib/scaleCrm';

const CATEGORY_LABELS = {
  accounting: 'Contabilidade',
  support: 'Suporte',
  whatsapp: 'WhatsApp',
  legal: 'Juridico',
};

const MODULE_CONTEXTS = {
  bolso: { label: 'Atentai no Bolso', categories: ['accounting'], description: 'finanças pessoais, gastos, categorias, orçamento e organização financeira' },
  escala: { label: 'Atentai Escala 5x2', categories: ['support', 'whatsapp'], description: 'atendimento interno dos funcionários, turnos, folgas e solicitações ao gestor pelo WhatsApp conectado' },
};

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function AgentModule({ activeOrg, walletOnly = false, initialInput = '' }) {
  const [status, setStatus] = useState('loading');
  const [agents, setAgents] = useState(null);
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [moduleContext, setModuleContext] = useState('bolso');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState(initialInput);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [plans, setPlans] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [showPlans, setShowPlans] = useState(false);
  const chatRef = useRef(null);

  const loadInitial = useCallback(async () => {
    setStatus('loading');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
      const url = `/api/public/fn/atentai-api`;
      const [agentsRes, plansRes, subRes, usageRes] = await Promise.all([
        fetch(`${url}/agents`, { headers }),
        fetch(`${url}/plans`, { headers }),
        fetch(`${url}/me/subscription`, { headers }),
        fetch(`${url}/me/usage`, { headers }),
      ]);
      if (!agentsRes.ok || !plansRes.ok || !subRes.ok || !usageRes.ok) throw new Error('load');
      const [agentsData, plansData, subData, usageData] = await Promise.all([agentsRes.json(), plansRes.json(), subRes.json(), usageRes.json()]);
      setAgents(agentsData.data);
      if (walletOnly) setSelectedAgent(agentsData.data.find(agent => agent.category === 'accounting') || null);
      setPlans(plansData.data);
      setSubscription(subData.data);
      setUsage(usageData.summary);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [walletOnly]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages]);

  const quotaInfo = subscription?.subscription_plans;
  const testMessageQuota = 50;
  const remainingMessages = Math.max(0, (quotaInfo?.monthly_message_quota ?? testMessageQuota) - (usage?.message_count || 0));
  const quotaExhausted = status === 'ready' && remainingMessages === 0;

  async function handleSend() {
    if (!input.trim() || !selectedAgent || loading || quotaExhausted) return;
    const userMsg = { role: 'user', content: input.trim() };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setLoading(true);
    setError('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const res = await fetch(`/api/public/fn/run-agent`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: crypto.randomUUID(), agent_slug: selectedAgent.slug, module_context: moduleContext, message: userMsg.content, history: messages }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao processar');
      setMessages([...history, { role: 'assistant', content: data.reply, agent: data.agent }]);
      setUsage({ total_tokens: (usage?.total_tokens || 0) + (data.tokens_used || 0), message_count: (usage?.message_count || 0) + 1 });
    } catch (err) {
      setError(err.message || 'Nao foi possivel obter resposta do agente.');
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function resetChat() {
    setMessages([]);
    setError('');
  }

  const isTestMode = !subscription;
  const availableAgents = (agents?.filter((agent) => MODULE_CONTEXTS[moduleContext].categories.includes(agent.category)) || []).map((agent) => {
    const presentation = moduleContext === 'escala' ? SCALE_AGENT_PRESENTATION[agent.slug] : null;
    return presentation ? { ...agent, display_name: presentation.name, description: presentation.description } : agent;
  });
  const activeContext = MODULE_CONTEXTS[moduleContext];

  if (!selectedAgent) {
    return (
      <div className="module-shell">
        <div className="module-header">
          <div>
            <span className="module-kicker">Agentes IA</span>
            <h2>Agentes Atentai</h2>
          </div>
        </div>
        {subscription && (
          <div className="admin-row" style={{ marginBottom: 16, background: 'rgba(21,161,145,.15)', borderColor: 'rgba(29,228,168,.3)' }}>
            <div>
              <span className="row-title">Plano: {quotaInfo?.name || 'Gratuito'}</span>
              <span className="row-sub">{formatBRL(quotaInfo?.price_cents || 0)}/mes · {remainingMessages} mensagens restantes</span>
            </div>
            <button className="toggle-btn" onClick={() => setShowPlans(true)}>Ver planos</button>
          </div>
        )}
        {isTestMode && (
          <div className="admin-row" style={{ marginBottom: 16, background: 'rgba(21,161,145,.15)', borderColor: 'rgba(29,228,168,.3)' }}>
            <div>
              <span className="row-title">Modo de homologação ativo</span>
              <span className="row-sub">Você pode testar os agentes sem pagamento · {remainingMessages} mensagens disponíveis</span>
            </div>
            <button className="toggle-btn" onClick={() => setShowPlans(true)}>Ver planos</button>
          </div>
        )}
        {status === 'loading' && <p className="empty-state">Carregando agentes...</p>}
        {status === 'error' && <div className="auth-error" style={{ marginBottom: 16 }}>Não foi possível carregar os agentes agora. <button className="toggle-btn" onClick={loadInitial}>Tentar novamente</button></div>}
        <p className="section-h3" style={{ marginBottom: 10 }}>Escolha onde você precisa de ajuda:</p>
        <div className="bolso-pills" style={{ marginBottom: 18 }}>
          {Object.entries(MODULE_CONTEXTS).filter(([key]) => !walletOnly || key === 'bolso').map(([key, context]) => <button key={key} className={`bolso-pill ${moduleContext === key ? 'selected' : ''}`} onClick={() => { setModuleContext(key); setSelectedAgent(null); setMessages([]); }}>{context.label}</button>)}
        </div>
        <p className="section-h3" style={{ marginBottom: 16 }}>Agentes para {activeContext.label}:</p>
        <div className="admin-list">
          {availableAgents.map(a => (
            <div key={a.id} className="admin-row" style={{ cursor: 'pointer' }} onClick={() => { setSelectedAgent(a); setMessages([]); }}>
              <div>
                <span className="row-title">{a.display_name}</span>
                <span className="row-sub">{CATEGORY_LABELS[a.category]} · {a.description}</span>
              </div>
            </div>
          ))}
          {status === 'ready' && availableAgents.length === 0 && <p className="empty-state">Nenhum agente disponível para este módulo.</p>}
        </div>
        {showPlans && <PlansModal plans={plans} subscription={subscription} onClose={() => setShowPlans(false)} onSubscribed={() => { setShowPlans(false); window.location.reload(); }} />}
      </div>
    );
  }

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">{activeContext.label} · {CATEGORY_LABELS[selectedAgent.category]}</span>
          <h2>{selectedAgent.display_name}</h2>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="toggle-btn" onClick={resetChat}>Nova conversa</button>
          <button className="secondary-cta" style={{ borderRadius: 10, padding: '8px 14px', fontSize: 11 }} onClick={() => setSelectedAgent(null)}>Trocar agente</button>
        </div>
      </div>
      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      {quotaExhausted && <div className="auth-error" style={{ marginBottom: 12 }}>Você atingiu o limite de mensagens deste período.</div>}
      {!quotaExhausted && remainingMessages <= 5 && (
        <div className="auth-error" style={{ marginBottom: 12 }}>Você tem apenas {remainingMessages} mensagens restantes neste período.</div>
      )}
      <div className="demo-chat-wrap" style={{ maxWidth: 'none', margin: 0 }}>
        <div className="demo-chat" ref={chatRef} role="log" aria-live="polite">
          {messages.length === 0 && (
            <div className="demo-context-empty">
              <p>Envie uma mensagem para iniciar a conversa com {selectedAgent.display_name}. O agente está focado em {activeContext.description}.</p>
            </div>
          )}
          {messages.map((msg, i) => (
            msg.role === 'user' ? (
              <div key={i} className="demo-bubble user"><div className="demo-bubble-body">{msg.content}</div></div>
            ) : (
              <div key={i} className="demo-bubble agent">
                <span className="demo-agent-avatar" style={{ width: 26, height: 26 }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" /></svg></span>
                <div className="demo-bubble-body">{msg.content}</div>
              </div>
            )
          ))}
          {loading && (
            <div className="demo-bubble agent">
              <span className="demo-agent-avatar" style={{ width: 26, height: 26 }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" /></svg></span>
              <div className="demo-bubble-body"><div className="demo-typing"><span /><span /><span /></div></div>
            </div>
          )}
        </div>
        <div className="demo-chat-actions" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            autoFocus
            aria-label="Mensagem ao assistente"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Digite sua mensagem..."
            disabled={loading || quotaExhausted}
            style={{ flex: 1, height: 40, padding: '0 14px', color: '#effaff', border: '1px solid rgba(114,183,214,.25)', borderRadius: 12, background: 'rgba(2,25,55,.45)', fontSize: 13, outline: 'none' }}
          />
          <button className="auth-submit" style={{ width: 'auto', padding: '0 18px', height: 40 }} disabled={loading || !input.trim() || quotaExhausted} onClick={handleSend}>
            {loading ? '...' : 'Enviar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PlansModal({ plans, subscription, onClose, onSubscribed }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function handleSelect() {
    setError('Os pagamentos ainda não estão configurados. Continue usando o modo de homologação sem cobrança.');
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 480px)' }}>
        <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
        <div className="auth-heading"><h2 style={{ fontSize: 20 }}>Planos comerciais</h2><p>Os pagamentos serão habilitados depois da homologação. Por enquanto, o modo de teste continua liberado.</p></div>
        <div className="admin-list">
          {plans?.map(p => (
            <div key={p.id} className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span className="row-title">{p.name}</span>
                  <span className="row-sub">{formatBRL(p.price_cents)}/mes · {p.monthly_message_quota} mensagens · {p.monthly_token_quota.toLocaleString('pt-BR')} tokens</span>
                </div>
                {subscription?.plan_id === p.id ? (
                  <span className="demo-status approved">Plano atual</span>
                ) : (
                  <button className="toggle-btn" style={{ fontSize: 11 }} disabled={loading} onClick={handleSelect}>Indisponível agora</button>
                )}
              </div>
              {p.features && (
                <ul style={{ margin: '8px 0 0', padding: '0 0 0 16px', listStyle: 'disc', color: '#b8cad8', fontSize: 11, lineHeight: 1.6 }}>
                  {p.features.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              )}
            </div>
          ))}
          {plans?.length === 0 && <p className="empty-state">Nenhum plano disponivel.</p>}
        </div>
        {error && <div className="auth-error" style={{ marginTop: 12 }}>{error}</div>}
      </section>
    </div>
  );
}
