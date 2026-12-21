import { useState, useEffect, useRef } from 'react';
import { ShieldCheck } from 'lucide-react';
import PublicProtege from './PublicProtege';

const CATEGORIES = ['Alimentação', 'Transporte', 'Moradia', 'Lazer', 'Saúde', 'Outros'];
const LUNCH_AMOUNT = 42.9;
const BASE_BREAKDOWN = { Moradia: 420.0, Alimentação: 270.0, Transporte: 180.0 };
const MONTHLY_BUDGET = 3000.0;
const INITIAL_TOTAL = 870.0;

const SHIFT_DATE = 'Sexta-feira, 24 de outubro';
const SHIFT_TIME = '14h às 22h';
const ALT_DATE = 'Sábado, 25 de outubro';
const EMPLOYEE_NAME = 'João';

function formatBRL(v) {
  const rounded = Math.round(v * 100) / 100;
  return rounded.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
}

function computeBreakdown(category) {
  const b = { ...BASE_BREAKDOWN };
  b[category] = (b[category] || 0) + LUNCH_AMOUNT;
  return b;
}

function breakdownTotal(b) {
  return Object.values(b).reduce((a, v) => a + v, 0);
}

function DemoIcon({ name, size = 18 }) {
  const paths = {
    wallet: <><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z" /><path d="M4 8h16M15 14h.01" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01" /></>,
    spark: <path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" />,
    send: <><path d="m22 2-7 20-4-9-9-4 20-7Z" /><path d="M22 2 11 13" /></>,
    check: <path d="m5 12 5 5L20 7" />,
    arrow: <path d="m9 18 6-6-6-6" />,
    refresh: <><path d="M3 12a9 9 0 0 1 15-6.7L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15 6.7L3 16" /><path d="M3 21v-5h5" /></>,
    document: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 12h6M9 16h6" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function TypingDots() {
  return <div className="demo-typing" aria-label="Agente digitando"><span /><span /><span /></div>;
}

function AgentBubble({ children }) {
  return (
    <div className="demo-bubble agent">
      <span className="demo-agent-avatar"><DemoIcon name="spark" size={14} /></span>
      <div className="demo-bubble-body">{children}</div>
    </div>
  );
}

function UserBubble({ children }) {
  return <div className="demo-bubble user"><div className="demo-bubble-body">{children}</div></div>;
}

function WalletDemo({ onAuth, reducedMotion }) {
  const [phase, setPhase] = useState('idle');
  const [messages, setMessages] = useState([]);
  const [typing, setTyping] = useState(false);
  const [expenseRegistered, setExpenseRegistered] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('Alimentação');
  const msgId = useRef(0);
  const timer = useRef(null);
  const chatRef = useRef(null);
  const qrRef = useRef(null);

  const DELAY = reducedMotion ? 0 : 1300;
  const total = expenseRegistered ? INITIAL_TOTAL + LUNCH_AMOUNT : INITIAL_TOTAL;
  const remaining = MONTHLY_BUDGET - total;
  const pct = Math.round((total / MONTHLY_BUDGET) * 100);
  const breakdown = expenseRegistered ? computeBreakdown(selectedCategory) : BASE_BREAKDOWN;
  const breakdownTotalVal = breakdownTotal(breakdown);

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [messages, typing]);
  useEffect(() => { if (phase !== 'idle' && !typing && qrRef.current) { const b = qrRef.current.querySelector('button'); b?.focus(); } }, [phase, typing]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function push(sender, text, type = 'text', data = null) {
    setMessages(prev => [...prev, { id: ++msgId.current, sender, text, type, data }]);
  }

  function agentSays(text, type = 'text', data = null, after) {
    setTyping(true);
    timer.current = setTimeout(() => {
      push('agent', text, type, data);
      setTyping(false);
      if (after) after();
    }, DELAY);
  }

  function start() {
    push('user', 'Gastei R$ 42,90 no almoço.');
    agentSays(`Quer registrar R$ 42,90 como despesa de ${selectedCategory} hoje?`, 'text', null, () => setPhase('await-confirm'));
  }

  function confirm() {
    push('user', 'Confirmar');
    agentSays(`Pronto! Lancei ${formatBRL(LUNCH_AMOUNT)} em ${selectedCategory}.`, 'text', null, () => {
      setExpenseRegistered(true);
      setPhase('await-explore');
    });
  }

  function pickCategory(cat) {
    setSelectedCategory(cat);
    push('user', cat);
    agentSays(`Quer registrar R$ 42,90 como despesa de ${cat} hoje?`, 'text', null, () => setPhase('await-confirm'));
  }

  function askMonthTotal() {
    push('user', 'Quanto gastei este mês?');
    agentSays(
      `Até hoje você gastou ${formatBRL(breakdownTotalVal)} neste mês. Seu orçamento de ${formatBRL(MONTHLY_BUDGET)} tem ${formatBRL(MONTHLY_BUDGET - breakdownTotalVal)} restantes.`,
      'text', null, () => setPhase('done-month'),
    );
  }

  function askBreakdown() {
    push('user', 'Ver meus gastos por categoria');
    agentSays('', 'breakdown', breakdown, () => setPhase('done-categories'));
  }

  function reset() {
    clearTimeout(timer.current);
    setMessages([]); setTyping(false); setPhase('idle');
    setExpenseRegistered(false); setSelectedCategory('Alimentação');
  }

  function handleQuickReply(action, value) {
    if (action === 'confirm') confirm();
    else if (action === 'edit') setPhase('editing-category');
    else if (action === 'pick') pickCategory(value);
    else if (action === 'month') askMonthTotal();
    else if (action === 'breakdown') askBreakdown();
  }

  let quickReplies = [];
  if (!typing) {
    if (phase === 'await-confirm') quickReplies = [{ label: 'Confirmar', action: 'confirm' }, { label: 'Editar categoria', action: 'edit' }];
    else if (phase === 'editing-category') quickReplies = CATEGORIES.map(c => ({ label: c, action: 'pick', value: c }));
    else if (phase === 'await-explore') quickReplies = [{ label: 'Quanto gastei este mês?', action: 'month' }, { label: 'Ver meus gastos por categoria', action: 'breakdown' }];
  }

  const isDone = phase === 'done-month' || phase === 'done-categories';
  const stepNum = phase === 'idle' ? 0 : isDone ? 3 : phase === 'await-explore' ? 2 : 1;

  return (
    <div className="demo-stage">
      <div className="demo-chat-wrap">
        <div className="demo-chat-header">
          <span className="demo-agent-avatar"><DemoIcon name="spark" size={14} /></span>
          <div><strong>Agente Atentai</strong><span>simulação</span></div>
        </div>
        <div className="demo-chat" ref={chatRef} role="log" aria-live="polite" aria-label="Conversa de demonstração">
          {messages.map(msg => {
            if (msg.type === 'breakdown') {
              return (
                <AgentBubble key={msg.id}>
                  <p className="demo-bubble-text">Seus gastos por categoria neste mês:</p>
                  <ul className="demo-cat-list">
                    {Object.entries(msg.data).sort((a, b) => b[1] - a[1]).map(([cat, val]) => (
                      <li key={cat} className="demo-cat-row"><span>{cat}</span><span>{formatBRL(val)}</span></li>
                    ))}
                  </ul>
                  <p className="demo-cat-total">Total: {formatBRL(breakdownTotal(msg.data))}</p>
                  <p className="demo-legend">Exemplo ilustrativo; seus dados reais não estão conectados.</p>
                </AgentBubble>
              );
            }
            return msg.sender === 'user' ? <UserBubble key={msg.id}>{msg.text}</UserBubble> : <AgentBubble key={msg.id}>{msg.text}</AgentBubble>;
          })}
          {typing && <AgentBubble><TypingDots /></AgentBubble>}
        </div>
        <div className="demo-chat-actions" ref={qrRef}>
          {phase === 'idle' && <button className="demo-start-btn" onClick={start}><DemoIcon name="send" size={16} /> Começar conversa</button>}
          {quickReplies.length > 0 && (
            <div className="demo-quick-replies" role="group" aria-label="Opções de resposta">
              {quickReplies.map(qr => <button key={qr.label} className="demo-qr" onClick={() => handleQuickReply(qr.action, qr.value)}>{qr.label}</button>)}
            </div>
          )}
          {isDone && (
            <div className="demo-cta-area">
              <button className="primary-cta demo-cta-btn" onClick={() => onAuth('signup', 'wallet')}>Criar minha conta <DemoIcon name="arrow" size={15} /></button>
              <button className="demo-reset" onClick={reset}><DemoIcon name="refresh" size={14} /> Recomeçar</button>
            </div>
          )}
        </div>
        {phase !== 'idle' && (
          <div className="demo-step-bar">
            <span className="demo-step">Etapa {stepNum} de 3</span>
            {!isDone && <button className="demo-reset-sm" onClick={reset}>Recomeçar</button>}
          </div>
        )}
      </div>
      <div className="demo-context">
        <div className="demo-card">
          <div className="demo-card-title"><DemoIcon name="wallet" size={16} /> Resumo do mês</div>
          <div className="demo-card-row"><span>Despesas do mês</span><strong>{formatBRL(total)}</strong></div>
          <div className="demo-card-row"><span>Orçamento mensal</span><strong>{formatBRL(MONTHLY_BUDGET)}</strong></div>
          <div className="demo-card-row"><span>Restante</span><strong>{formatBRL(remaining)}</strong></div>
          <div className="demo-card-bar"><span style={{ width: `${pct}%` }} /></div>
          <p className="demo-card-note">Dados de exemplo — seus dados reais não estão conectados</p>
        </div>
      </div>
    </div>
  );
}

function ScaleDemo({ onAuth, reducedMotion }) {
  const [phase, setPhase] = useState('idle');
  const [messages, setMessages] = useState([]);
  const [typing, setTyping] = useState(false);
  const [view, setView] = useState('employee');
  const [requestStatus, setRequestStatus] = useState(null);
  const msgId = useRef(0);
  const timer = useRef(null);
  const chatRef = useRef(null);
  const qrRef = useRef(null);

  const DELAY = reducedMotion ? 0 : 1300;

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [messages, typing]);
  useEffect(() => { if (phase !== 'idle' && !typing && qrRef.current) { const b = qrRef.current.querySelector('button'); b?.focus(); } }, [phase, typing]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function push(sender, text, type = 'text') {
    setMessages(prev => [...prev, { id: ++msgId.current, sender, text, type }]);
  }

  function agentSays(text, type, after) {
    setTyping(true);
    timer.current = setTimeout(() => {
      push('agent', text, type || 'text');
      setTyping(false);
      if (after) after();
    }, DELAY);
  }

  function start() {
    push('user', 'Preciso trocar meu turno de sexta. Posso entrar no sábado?');
    agentSays('Posso ajudar a registrar o pedido. Qual horário de sexta você quer trocar?', null, () => setPhase('await-time'));
  }

  function provideTime() {
    push('user', '14h às 22h');
    agentSays('Entendi. Quer indicar uma pessoa para avaliar a troca ou prefere enviar para o gestor?', null, () => setPhase('await-route'));
  }

  function chooseRoute(r) {
    push('user', r === 'manager' ? 'Enviar ao gestor' : 'Indicar colega');
    const msg = r === 'manager' ? 'Pedido registrado. O gestor receberá uma notificação para revisar.' : 'Pedido registrado. O colega indicado receberá a solicitação para avaliar.';
    agentSays(msg, null, () => {
      setRequestStatus('pending');
      setPhase('request-shown');
      timer.current = setTimeout(() => {
        setView('manager');
        agentSays(
          `Visão do gestor — simulação. ${EMPLOYEE_NAME} pediu troca da ${SHIFT_DATE} (${SHIFT_TIME}) para ${ALT_DATE}. A empresa configura as regras; conflitos precisam ser revisados antes da publicação.`,
          null, () => setPhase('manager-review'),
        );
      }, DELAY + 600);
    });
  }

  function approve() {
    setRequestStatus('approved');
    setView('employee');
    agentSays('Seu pedido de troca foi aprovado no exemplo. A escala será atualizada após a publicação. Nenhuma escala real foi publicada.', 'notification', () => setPhase('approved'));
  }

  function requestAdjustment() {
    setRequestStatus('adjustment');
    setView('employee');
    agentSays('O gestor pediu um ajuste: "Confirmar se o sábado cobre o mesmo horário 14h-22h." Responda quando puder. Nenhuma escala real foi alterada.', 'notification', () => setPhase('adjustment'));
  }

  function reset() {
    clearTimeout(timer.current);
    setMessages([]); setTyping(false); setPhase('idle'); setView('employee'); setRequestStatus(null);
  }

  function handleQuickReply(action, value) {
    if (action === 'time') provideTime();
    else if (action === 'route') chooseRoute(value);
    else if (action === 'approve') approve();
    else if (action === 'adjust') requestAdjustment();
  }

  let quickReplies = [];
  if (!typing) {
    if (phase === 'await-time') quickReplies = [{ label: '14h às 22h', action: 'time' }];
    else if (phase === 'await-route') quickReplies = [{ label: 'Enviar ao gestor', action: 'route', value: 'manager' }, { label: 'Indicar colega', action: 'route', value: 'colleague' }];
    else if (phase === 'manager-review') quickReplies = [{ label: 'Aprovar no exemplo', action: 'approve' }, { label: 'Pedir ajuste', action: 'adjust' }];
  }

  const isDone = phase === 'approved' || phase === 'adjustment';
  const stepMap = { 'await-time': 1, 'await-route': 2, 'request-shown': 3, 'manager-review': 3, 'approved': 4, 'adjustment': 4 };
  const stepNum = stepMap[phase] || 0;

  return (
    <div className="demo-stage">
      <div className="demo-chat-wrap">
        <div className="demo-chat-header">
          <span className="demo-agent-avatar"><DemoIcon name="spark" size={14} /></span>
          <div><strong>Agente Atentai</strong><span>simulação</span></div>
          {view === 'manager' && <span className="demo-view-badge">Visão do gestor</span>}
        </div>
        <div className="demo-chat" ref={chatRef} role="log" aria-live="polite" aria-label="Conversa de demonstração">
          {messages.map(msg => {
            if (msg.type === 'notification') {
              return (
                <div key={msg.id} className="demo-notification">
                  <DemoIcon name="check" size={16} />
                  <span>{msg.text}</span>
                </div>
              );
            }
            return msg.sender === 'user' ? <UserBubble key={msg.id}>{msg.text}</UserBubble> : <AgentBubble key={msg.id}>{msg.text}</AgentBubble>;
          })}
          {typing && <AgentBubble><TypingDots /></AgentBubble>}
        </div>
        <div className="demo-chat-actions" ref={qrRef}>
          {phase === 'idle' && <button className="demo-start-btn" onClick={start}><DemoIcon name="send" size={16} /> Começar conversa</button>}
          {quickReplies.length > 0 && (
            <div className="demo-quick-replies" role="group" aria-label="Opções de resposta">
              {quickReplies.map(qr => <button key={qr.label} className="demo-qr" onClick={() => handleQuickReply(qr.action, qr.value)}>{qr.label}</button>)}
            </div>
          )}
          {isDone && (
            <div className="demo-cta-area">
              <button className="primary-cta demo-cta-btn" onClick={() => onAuth('signup', 'scale')}>Criar minha conta <DemoIcon name="arrow" size={15} /></button>
              <button className="demo-reset" onClick={reset}><DemoIcon name="refresh" size={14} /> Recomeçar</button>
            </div>
          )}
        </div>
        {phase !== 'idle' && (
          <div className="demo-step-bar">
            <span className="demo-step">Etapa {stepNum} de 4</span>
            {!isDone && <button className="demo-reset-sm" onClick={reset}>Recomeçar</button>}
          </div>
        )}
      </div>
      <div className="demo-context">
        {requestStatus ? (
          <div className="demo-request-card">
            <div className="demo-card-title"><DemoIcon name="calendar" size={16} /> Pedido de troca</div>
            <div className="demo-req-row"><span>Funcionário</span><strong>{EMPLOYEE_NAME}</strong></div>
            <div className="demo-req-row"><span>Data atual</span><strong>{SHIFT_DATE}</strong></div>
            <div className="demo-req-row"><span>Turno atual</span><strong>{SHIFT_TIME}</strong></div>
            <div className="demo-req-row"><span>Alternativa</span><strong>{ALT_DATE}</strong></div>
            <div className="demo-req-row"><span>Status</span><span className={`demo-status ${requestStatus}`}>{requestStatus === 'pending' ? 'Aguardando aprovação' : requestStatus === 'approved' ? 'Aprovada no exemplo' : 'Ajuste solicitado'}</span></div>
            <p className="demo-card-note">Demonstração fictícia — nenhuma escala real foi publicada</p>
          </div>
        ) : (
          <div className="demo-context-empty">
            <DemoIcon name="calendar" size={28} />
            <p>Inicie a conversa para ver o pedido de troca aparecer aqui.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function NfseDemo({ onAuth, reducedMotion }) {
  const [phase, setPhase] = useState('idle');
  const [messages, setMessages] = useState([]);
  const [typing, setTyping] = useState(false);
  const [valueBrl, setValueBrl] = useState(450.0);
  const [issued, setIssued] = useState(false);
  const [pdfSent, setPdfSent] = useState(false);
  const msgId = useRef(0);
  const timer = useRef(null);
  const chatRef = useRef(null);
  const qrRef = useRef(null);

  const DELAY = reducedMotion ? 0 : 1200;

  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [messages, typing]);
  useEffect(() => { if (phase !== 'idle' && !typing && qrRef.current) { const b = qrRef.current.querySelector('button'); b?.focus(); } }, [phase, typing]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function push(sender, text) {
    setMessages((prev) => [...prev, { id: ++msgId.current, sender, text }]);
  }

  function agentSays(text, after) {
    setTyping(true);
    timer.current = setTimeout(() => {
      push('agent', text);
      setTyping(false);
      if (after) after();
    }, DELAY);
  }

  function start() {
    push('user', 'Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva.');
    agentSays(
      'Encontrei Clínica Central nos seus clientes cadastrados! Confira: Valor R$ 450,00 · Serviço 140101 (Manutenção preventiva). Posso emitir agora?',
      () => setPhase('await-confirm'),
    );
  }

  function adjustValue() {
    setValueBrl(600.0);
    push('user', 'Alterar valor para R$ 600,00');
    agentSays(
      'Atualizei o valor para R$ 600,00 para Clínica Central. Posso emitir agora?',
      () => setPhase('await-confirm'),
    );
  }

  function confirmIssue() {
    push('user', 'Confirmar e emitir');
    agentSays(
      `NFS-e #202600042 autorizada no Sistema Nacional! Valor ${formatBRL(valueBrl)}. Quer que eu envie o PDF (DANFSe) para o cliente no WhatsApp?`,
      () => {
        setIssued(true);
        setPhase('await-send');
      },
    );
  }

  function sendPdf() {
    push('user', 'Enviar PDF para o cliente');
    agentSays(
      'Pronto! Enviei o PDF DANFSe e o XML autorizado para Clínica Central. Tudo salvo no seu painel fiscal.',
      () => {
        setPdfSent(true);
        setPhase('done');
      },
    );
  }

  function reset() {
    clearTimeout(timer.current);
    setMessages([]);
    setTyping(false);
    setPhase('idle');
    setValueBrl(450.0);
    setIssued(false);
    setPdfSent(false);
  }

  let quickReplies = [];
  if (!typing) {
    if (phase === 'await-confirm') {
      quickReplies = [
        { label: 'Confirmar e emitir', onClick: confirmIssue },
        ...(valueBrl === 450 ? [{ label: 'Alterar valor (R$ 600,00)', onClick: adjustValue }] : []),
      ];
    } else if (phase === 'await-send') {
      quickReplies = [{ label: 'Enviar PDF para o cliente', onClick: sendPdf }];
    }
  }

  const isDone = phase === 'done';
  const stepNum = phase === 'idle' ? 0 : isDone ? 3 : phase === 'await-send' ? 2 : 1;

  return (
    <div className="demo-stage">
      <div className="demo-chat-wrap">
        <div className="demo-chat-header">
          <span className="demo-agent-avatar"><DemoIcon name="document" size={14} /></span>
          <div><strong>Atentai NFS-e (WhatsApp)</strong><span>em breve · simulação</span></div>
        </div>
        <div className="demo-chat" ref={chatRef} role="log" aria-live="polite" aria-label="Simulação de emissão de NF pelo WhatsApp">
          {messages.map((msg) =>
            msg.sender === 'user' ? <UserBubble key={msg.id}>{msg.text}</UserBubble> : <AgentBubble key={msg.id}>{msg.text}</AgentBubble>,
          )}
          {typing && <AgentBubble><TypingDots /></AgentBubble>}
        </div>
        <div className="demo-chat-actions" ref={qrRef}>
          {phase === 'idle' && (
            <button className="demo-start-btn" onClick={start}>
              <DemoIcon name="send" size={16} /> Simular emissão de NF no WhatsApp
            </button>
          )}
          {quickReplies.length > 0 && (
            <div className="demo-quick-replies" role="group" aria-label="Opções de resposta">
              {quickReplies.map((qr) => (
                <button key={qr.label} className="demo-qr" onClick={qr.onClick}>{qr.label}</button>
              ))}
            </div>
          )}
          {isDone && (
            <div className="demo-cta-area">
              <button className="primary-cta demo-cta-btn" onClick={() => onAuth('signup')}>
                Criar minha conta <DemoIcon name="arrow" size={15} />
              </button>
              <button className="demo-reset" onClick={reset}>
                <DemoIcon name="refresh" size={14} /> Recomeçar
              </button>
            </div>
          )}
        </div>
        {phase !== 'idle' && (
          <div className="demo-step-bar">
            <span className="demo-step">Etapa {stepNum} de 3</span>
            {!isDone && <button className="demo-reset-sm" onClick={reset}>Recomeçar</button>}
          </div>
        )}
      </div>
      <div className="demo-context">
        {issued ? (
          <div className="demo-request-card">
            <div className="demo-card-title"><DemoIcon name="document" size={16} /> NFS-e Nacional #202600042</div>
            <div className="demo-req-row"><span>Tomador</span><strong>Clínica Central</strong></div>
            <div className="demo-req-row"><span>CNPJ</span><strong>12.345.678/0001-90</strong></div>
            <div className="demo-req-row"><span>Valor</span><strong>{formatBRL(valueBrl)}</strong></div>
            <div className="demo-req-row"><span>Status</span><span className="demo-status approved">{pdfSent ? 'Autorizada · PDF enviado' : 'Autorizada no exemplo'}</span></div>
            <p className="demo-card-note">Simulação ilustrativa — em breve disponível para Simples Nacional e MEI via WhatsApp</p>
          </div>
        ) : (
          <div className="demo-context-empty">
            <DemoIcon name="document" size={28} />
            <p>Inicie a conversa para ver a NFS-e Nacional sendo emitida pelo WhatsApp aqui.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function DemoSection({ onAuth }) {
  const [activeDemo, setActiveDemo] = useState('scale');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  return (
    <section className="demo-section public-section" id="modulos">
      <div className="demo-intro">
        <div className="section-label">Veja o Atentai em ação</div>
        <h2>Escolha um módulo e acompanhe uma conversa realista.</h2>
        <p>É uma demonstração interativa — nenhuma mensagem é enviada.</p>
      </div>
      <div className="demo-selector" role="tablist" aria-label="Módulos" onKeyDown={(event) => {
        const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
        const index = tabs.indexOf(event.target);
        if (index < 0) return;
        const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        tabs[next].focus();
        tabs[next].click();
      }}>
        {[
          { key: 'scale', icon: 'calendar', label: 'Atentai Escala 5x2', description: 'Monte e ajuste a escala com sua equipe.' },
          { key: 'wallet', icon: 'wallet', label: 'Atentai no Bolso', description: 'Organize seus gastos conversando.' },
          { key: 'protege', label: 'Atentai Protege', description: 'Golpes, bens e seguros em um só lugar.' },
          { key: 'nfse', icon: 'document', label: 'Emita NF · Em breve', description: 'Emita NF através do WhatsApp.' },
        ].map(({ key, icon, label, description }) => (
          <button key={key} type="button" id={`demo-tab-${key}`} role="tab" aria-selected={activeDemo === key} aria-controls={`demo-panel-${key}`} tabIndex={activeDemo === key ? 0 : -1} className={`demo-tab ${activeDemo === key ? 'active' : ''}`} onClick={() => setActiveDemo(key)}>
            {icon ? <DemoIcon name={icon} size={18} /> : <ShieldCheck size={18} />}
            <span className="demo-tab-label">{label}</span>
            <small>{description}</small>
          </button>
        ))}
      </div>
      <div className="demo-badge-line">
        <span className="demo-badge"><DemoIcon name="spark" size={12} /> Demonstração fictícia — nenhuma mensagem é enviada</span>
      </div>
      {['scale', 'wallet', 'protege', 'nfse'].map(key => (
        <div key={key} id={`demo-panel-${key}`} role="tabpanel" aria-labelledby={`demo-tab-${key}`} hidden={activeDemo !== key} tabIndex={activeDemo === key ? 0 : -1}>
          {activeDemo === key && (key === 'wallet' ? <WalletDemo onAuth={onAuth} reducedMotion={reducedMotion} /> : key === 'scale' ? <ScaleDemo onAuth={onAuth} reducedMotion={reducedMotion} /> : key === 'protege' ? <PublicProtege onAuth={onAuth} /> : <NfseDemo onAuth={onAuth} reducedMotion={reducedMotion} />)}
        </div>
      ))}
    </section>
  );
}

export default DemoSection;
