import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './lib/supabase';
import { Button } from '@/components/ui/button';
import AgentConversation from './AgentConversation';
import { SCALE_AGENT_PRESENTATION } from './lib/scaleCrm';
import { useTokenBalance } from './TokenBalanceModule';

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

export default function AgentModule({ activeOrg, unitId = '', walletOnly = false, scaleOnly = false, fiscalOnly = false, initialInput = '', compact = false, initialContext = 'bolso', onNavigate, onReply }) {
  const [status, setStatus] = useState('loading');
  const [agents, setAgents] = useState(null);
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [moduleContext, setModuleContext] = useState(scaleOnly ? 'escala' : walletOnly ? 'bolso' : initialContext === 'escala' ? 'escala' : 'bolso');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState(initialInput);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [plans, setPlans] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [showPlans, setShowPlans] = useState(false);
  const chatRef = useRef(null);
  const { balance, loading: balanceLoading, reload: reloadBalance } = useTokenBalance();

  const loadInitial = useCallback(async () => {
    setStatus('loading');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Unauthorized');
      const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
      const url = `/api/public/fn/atentai-api`;
      if (fiscalOnly) {
        const res = await fetch(`${url}/agents`, { headers });
        if (!res.ok) throw new Error('load');
        const data = await res.json();
        if (!Array.isArray(data.data)) throw new Error('invalid agents');
        setAgents(data.data);
        setSelectedAgent(data.data.find(agent => MODULE_CONTEXTS.escala.categories.includes(agent.category)) || null);
        setStatus('ready');
        return;
      }
      const [agentsRes, plansRes, subRes, usageRes] = await Promise.all([
        fetch(`${url}/agents`, { headers }),
        fetch(`${url}/plans`, { headers }),
        fetch(`${url}/me/subscription`, { headers }),
        fetch(`${url}/me/usage`, { headers }),
      ]);
      if (!agentsRes.ok || !plansRes.ok || !subRes.ok || !usageRes.ok) throw new Error('load');
      const [agentsData, plansData, subData, usageData] = await Promise.all([agentsRes.json(), plansRes.json(), subRes.json(), usageRes.json()]);
      setAgents(agentsData.data);
      if (walletOnly || scaleOnly || compact) {
        const ctxKey = scaleOnly ? 'escala' : walletOnly ? 'bolso' : initialContext;
        const categories = MODULE_CONTEXTS[ctxKey]?.categories || MODULE_CONTEXTS.bolso.categories;
        setSelectedAgent(agentsData.data.find(agent => categories.includes(agent.category)) || null);
      }
      setPlans(plansData.data);
      setSubscription(subData.data);
      setUsage(usageData.summary);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [walletOnly, scaleOnly, compact, initialContext, fiscalOnly]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages]);

  const quotaInfo = subscription?.subscription_plans;
  const balanceTokens = Number(balance?.balance_tokens ?? 0);
  const tokenExhausted = balanceLoading || balance?.is_suspended || balanceTokens <= 0;

  async function handleSend() {
    if (!input.trim() || !selectedAgent || loading || tokenExhausted) return;
    const userMsg = { id: crypto.randomUUID(), role: 'user', content: input.trim() };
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
        body: JSON.stringify({ request_id: crypto.randomUUID(), agent_slug: selectedAgent.slug, module_context: moduleContext, unit_id: fiscalOnly ? undefined : unitId || undefined, message: fiscalOnly ? `Reforma tributária: ${userMsg.content}` : userMsg.content, history: messages }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao processar');
      setMessages([...history, { id: crypto.randomUUID(), role: 'assistant', content: data.reply, agent: data.agent }]);
      setUsage({ total_tokens: (usage?.total_tokens || 0) + (data.tokens_used || 0), message_count: (usage?.message_count || 0) + 1 });
    } catch (err) {
      setError(err.message || 'Nao foi possivel obter resposta do agente.');
    } finally {
      setLoading(false);
      void reloadBalance();
      onReply?.();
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
  const activeContext = fiscalOnly ? { ...MODULE_CONTEXTS.escala, label: 'Reforma tributária' } : MODULE_CONTEXTS[moduleContext];

  if (compact && !selectedAgent) return <div className="workspace-agent-empty" role="status">{status === 'loading' ? 'Preparando seu assistente…' : status === 'error' ? <><p>Não conseguimos abrir a conversa agora.</p><Button variant="outline" onClick={loadInitial}>Tentar novamente</Button></> : 'Nenhum assistente disponível para este módulo.'}</div>;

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
              <span className="row-sub">{formatBRL(quotaInfo?.price_cents || 0)}/mes · {balanceTokens.toLocaleString('pt-BR')} tokens disponíveis</span>
            </div>
            <button className="toggle-btn" onClick={() => setShowPlans(true)}>Ver planos</button>
          </div>
        )}
        {isTestMode && (
          <div className="admin-row" style={{ marginBottom: 16, background: 'rgba(21,161,145,.15)', borderColor: 'rgba(29,228,168,.3)' }}>
            <div>
              <span className="row-title">Modo de homologação ativo</span>
              <span className="row-sub">{balanceTokens.toLocaleString('pt-BR')} tokens disponíveis · Recarregue quando o saldo acabar.</span>
            </div>
            <button className="toggle-btn" onClick={() => setShowPlans(true)}>Ver planos</button>
          </div>
        )}
        {status === 'loading' && <p className="empty-state">Carregando agentes...</p>}
        {status === 'error' && <div className="auth-error" style={{ marginBottom: 16 }}>Não foi possível carregar os agentes agora. <button className="toggle-btn" onClick={loadInitial}>Tentar novamente</button></div>}
        <p className="section-h3" style={{ marginBottom: 10 }}>Escolha onde você precisa de ajuda:</p>
        <div className="bolso-pills" style={{ marginBottom: 18 }}>
          {Object.entries(MODULE_CONTEXTS).filter(([key]) => (!walletOnly || key === 'bolso') && (!scaleOnly || key === 'escala')).map(([key, context]) => <button key={key} className={`bolso-pill ${moduleContext === key ? 'selected' : ''}`} onClick={() => { setModuleContext(key); setSelectedAgent(null); setMessages([]); }}>{context.label}</button>)}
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

  return <AgentConversation fiscalOnly={fiscalOnly} compact={compact} activeContext={activeContext} selectedAgent={selectedAgent} messages={messages} input={input} loading={loading} error={error} tokenExhausted={tokenExhausted} balanceLoading={balanceLoading} balanceTokens={balanceTokens} suspended={balance?.is_suspended} chatRef={chatRef} moduleContext={moduleContext} setInput={setInput} handleKeyDown={handleKeyDown} handleSend={handleSend} resetChat={resetChat} onChangeAgent={() => setSelectedAgent(null)} onNavigate={onNavigate}/>;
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
