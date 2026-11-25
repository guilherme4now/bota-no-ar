import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function AgentConversation({ compact, activeContext, selectedAgent, messages, input, loading, error, tokenExhausted, balanceLoading, balanceTokens, suspended, chatRef, moduleContext, setInput, handleKeyDown, handleSend, resetChat, onChangeAgent, onNavigate }) {
  const suggestions = moduleContext === 'escala'
    ? [
        { label: 'Resumo da escala 5x2', text: 'Me dá um resumo da escala 5x2, equipe e regras atuais.' },
        { label: 'Sugerir turnos por segmento', text: 'Trabalho em padaria. Quais turnos 5x2 (manhã, tarde, noite) você recomenda?' },
        { label: 'Informar férias ou folga', text: 'Quero informar férias e folga de uma colaboradora da equipe.' },
      ]
    : [{ label: 'Organizar meus gastos', text: 'Me ajude a organizar meus gastos e assinaturas.' }];
  return <div className={cn('module-shell', compact && 'workspace-chat')}>
    <div className={cn('module-header', compact && 'workspace-chat-heading')}>
      <div><span className="module-kicker">{activeContext.label}</span><h2>{compact ? activeContext.label : selectedAgent.display_name}</h2></div>
      <div className="workspace-chat-tools"><Button variant="ghost" size="sm" onClick={resetChat} disabled={loading}>Nova conversa</Button>{!compact && <Button variant="outline" size="sm" onClick={onChangeAgent}>Trocar agente</Button>}</div>
    </div>
    {error && <div className="auth-error" role="alert">{error}</div>}
    {!balanceLoading && tokenExhausted && <div className="auth-error" role="alert">{suspended ? 'Sua conta está suspensa. Procure o administrador.' : 'Seus tokens acabaram. Recarregue para continuar a conversa.'}{!suspended && onNavigate && <Button variant="outline" size="sm" onClick={() => onNavigate('tokens')}>Ver recargas</Button>}</div>}
    {!balanceLoading && !tokenExhausted && <p className="workspace-token-note">Saldo: {balanceTokens.toLocaleString('pt-BR')} tokens.</p>}
    <div className="demo-chat-wrap workspace-conversation-wrap">
      <div className="demo-chat" ref={chatRef} role="log" aria-live="polite">
        {messages.length === 0 && <div className="demo-context-empty"><p>{compact ? (moduleContext === 'escala' ? 'Vamos cuidar da sua equipe? Me conte o que você precisa sobre turnos, folgas ou jornada.' : 'Vamos cuidar da sua rotina? Me conte sobre seus gastos, objetivos ou dúvidas financeiras.') : `Envie uma mensagem para iniciar a conversa com ${selectedAgent.display_name}. O agente está focado em ${activeContext.description}.`}</p></div>}
        {messages.map(msg => <div key={msg.id} className={cn('demo-bubble', msg.role === 'user' ? 'user' : 'agent')}><div className="demo-bubble-body">{msg.content}</div></div>)}
        {loading && <div className="demo-bubble agent" role="status"><div className="demo-bubble-body">Respondendo…</div></div>}
      </div>
      <div className="demo-chat-actions workspace-composer"><input aria-label="Mensagem ao assistente" value={input} onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown} placeholder="Digite sua mensagem…" disabled={loading || tokenExhausted} className="workspace-message-input"/><Button disabled={loading || !input.trim() || tokenExhausted} onClick={handleSend}>{loading ? 'Respondendo…' : 'Enviar'}</Button></div>
    </div>
    {compact && <><div className="workspace-suggestions">{suggestions.map(s => <Button key={s.label} variant="outline" size="sm" disabled={loading} onClick={() => setInput(s.text)}><MessageCircle size={14}/>{s.label}</Button>)}{onNavigate && <Button variant="ghost" size="sm" onClick={() => onNavigate(moduleContext === 'escala' ? 'scale' : 'bolso')}>Abrir {moduleContext === 'escala' ? 'Escala' : 'Bolso'}<ArrowUpRight size={14}/></Button>}</div><p className="workspace-token-note">A IA usa tokens somente ao enviar uma mensagem. Buscar áreas e ver os primeiros passos não consome tokens.</p></>}
  </div>;
}