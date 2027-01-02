import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { ArrowUpRight, CheckCheck, MessageCircle, RefreshCw, Send, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getMirroredWhatsAppMessages } from '@/lib/whatsapp/whatsapp-mirror.functions';

function formatTime(iso) {
  if (!iso) return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export default function AgentConversation({
  compact,
  fiscalOnly = false,
  activeContext,
  selectedAgent,
  messages,
  input,
  loading,
  error,
  tokenExhausted,
  balanceLoading,
  balanceTokens,
  suspended,
  chatRef,
  moduleContext,
  setInput,
  handleKeyDown,
  handleSend,
  resetChat,
  onChangeAgent,
  onNavigate,
}) {
  const fetchMirror = useServerFn(getMirroredWhatsAppMessages);
  const [waMirror, setWaMirror] = useState({ connected: false, phone: null, messages: [] });
  const [syncingWa, setSyncingWa] = useState(false);
  const [showMirror, setShowMirror] = useState(true);

  const syncWhatsApp = useCallback(async () => {
    setSyncingWa(true);
    try {
      const res = await fetchMirror({ data: { moduleContext: moduleContext === 'escala' ? 'escala' : 'bolso' } });
      setWaMirror(res);
    } catch {
      // non-blocking
    } finally {
      setSyncingWa(false);
    }
  }, [fetchMirror, moduleContext]);

  useEffect(() => {
    if (!fiscalOnly) void syncWhatsApp();
  }, [syncWhatsApp, fiscalOnly]);

  const suggestions = fiscalOnly
    ? [
        { label: 'IBS e CBS', text: 'Como IBS e CBS afetam o meu regime tributário?' },
        { label: 'Prazos da reforma', text: 'Quais são os próximos prazos da reforma tributária?' },
        { label: 'Preparar minha empresa', text: 'Quais preparativos devo revisar com a contabilidade?' },
      ]
    : moduleContext === 'escala'
      ? [
          { label: 'Resumo da escala 5x2', text: 'Me dá um resumo da escala 5x2, equipe e regras atuais.' },
          { label: 'Sugerir turnos por segmento', text: 'Considerando os setores e turnos cadastrados na minha unidade, quais melhorias de cobertura você recomenda? Não altere meus cadastros.' },
          { label: 'Transição 44h → 42h → 40h', text: 'Me explique como planejar a transição para 42h e 40h na minha equipe.' },
        ]
      : [
          { label: 'Onde estou gastando demais?', text: 'Onde estou perdendo dinheiro no volume este mês?' },
          { label: 'Onde investir minha sobra?', text: 'Qual a melhor forma de investir minha sobra mensal com segurança?' },
          { label: 'Organizar gastos', text: 'Me ajude a organizar meus gastos e assinaturas.' },
        ];

  const combinedMessages = [
    ...(!fiscalOnly && showMirror ? waMirror.messages : []),
    ...messages.map((m) => ({ ...m, channel: 'web' })),
  ];

  return (
    <div className={cn('module-shell', compact && 'workspace-chat')}>
      {error && <div className="auth-error mb-3" role="alert">{error}</div>}
      {!balanceLoading && tokenExhausted && (
        <div className="auth-error mb-3 flex flex-wrap items-center justify-between gap-2" role="alert">
          <span>{suspended ? 'Sua conta está suspensa. Procure o administrador.' : 'Seus tokens acabaram. Recarregue para continuar a conversa.'}</span>
          {!suspended && onNavigate && (
            <Button variant="outline" size="sm" onClick={() => onNavigate('tokens')}>Ver recargas</Button>
          )}
        </div>
      )}

      {/* WhatsApp-Style Chat Container */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        {/* WhatsApp-style Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white">
              {fiscalOnly ? 'TI' : 'MI'}
              <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <strong className="block truncate text-sm font-bold text-foreground">
                {fiscalOnly ? 'Tina' : 'Michel'} · {compact ? activeContext.label : selectedAgent.display_name}
              </strong>
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Smartphone className="h-3 w-3 text-emerald-600" />
                {fiscalOnly ? 'Consulta tributária neste módulo' : waMirror.connected
                  ? `WhatsApp espelhado (${waMirror.phone || 'conectado'})`
                  : 'Chat ao vivo · Conecte o WhatsApp para espelhar'}
                {!balanceLoading && !tokenExhausted && ` · ${balanceTokens.toLocaleString('pt-BR')} tokens`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!fiscalOnly && waMirror.messages.length > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowMirror((v) => !v)}>
                {showMirror ? 'Ocultar WhatsApp' : `Ver WhatsApp (${waMirror.messages.length})`}
              </Button>
            )}
            {!fiscalOnly && <Button type="button" variant="ghost" size="sm" onClick={() => void syncWhatsApp()} disabled={syncingWa} title="Sincronizar mensagens do WhatsApp">
              <RefreshCw className={cn('h-3.5 w-3.5', syncingWa && 'animate-spin')} />
            </Button>}
            <Button type="button" variant="ghost" size="sm" onClick={resetChat} disabled={loading}>
              Limpar
            </Button>
            {!compact && (
              <Button type="button" variant="outline" size="sm" onClick={onChangeAgent}>
                Trocar agente
              </Button>
            )}
          </div>
        </div>

        {/* WhatsApp Message Stream */}
        <div
          ref={chatRef}
          role="log"
          aria-live="polite"
          className="flex min-h-[260px] max-h-[420px] flex-col gap-2.5 overflow-y-auto bg-muted/20 p-4"
        >
          {combinedMessages.length === 0 && (
            <div className="my-auto mx-auto max-w-md rounded-2xl border border-border bg-card p-4 text-center text-xs leading-relaxed text-muted-foreground">
              <strong className="block text-sm font-semibold text-foreground mb-1">
                {fiscalOnly ? 'Olá! Sou a Tina, sua assistente para a reforma tributária.' : `E aí! Eu sou o Michel, seu consultor no ${activeContext.label}`}
              </strong>
              <p>
                {fiscalOnly ? 'Pergunte sobre mudanças, prazos e preparativos da sua empresa.' : moduleContext === 'escala'
                  ? 'Me conta o que você precisa sobre turnos 5x2, folgas, férias ou a transição 44h → 42h → 40h.'
                  : 'Me conta seus gastos, objetivos ou onde quer investir — vamos fazer seu dinheiro render mais!'}
              </p>
            </div>
          )}

          {combinedMessages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={cn(
                  'max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs whitespace-pre-line',
                  isUser
                    ? 'self-end rounded-br-sm bg-emerald-600 text-white'
                    : 'self-start rounded-bl-sm border border-border bg-card text-foreground',
                )}
              >
                {!isUser && (
                  <span className="mb-0.5 block text-[10px] font-bold text-primary">
                    {fiscalOnly ? 'Tina' : 'Michel'} {msg.channel === 'whatsapp' ? '· WhatsApp' : ''}
                  </span>
                )}
                <div>{msg.content}</div>
                <div
                  className={cn(
                    'mt-1 flex items-center justify-end gap-1 text-[10px]',
                    isUser ? 'text-emerald-100' : 'text-muted-foreground',
                  )}
                >
                  {msg.channel === 'whatsapp' && isUser && <span>WhatsApp ·</span>}
                  <span>{formatTime(msg.created_at)}</span>
                  {isUser && <CheckCheck className="h-3 w-3" />}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="self-start rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground" role="status">
              {fiscalOnly ? 'Tina está preparando a resposta…' : 'Michel está digitando…'}
            </div>
          )}
        </div>

        {/* WhatsApp Composer */}
        <div className="flex items-center gap-2 border-t border-border bg-card p-3">
          <input
            aria-label="Mensagem ao assistente"
            maxLength={fiscalOnly ? 3980 : undefined}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Digite uma mensagem como no WhatsApp…"
            disabled={loading || tokenExhausted}
            className="h-10 flex-1 rounded-full border border-border bg-background px-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            disabled={loading || !input.trim() || tokenExhausted}
            onClick={handleSend}
            aria-label="Enviar mensagem"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Suggestions */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {suggestions.map((s) => (
          <Button key={s.label} variant="outline" size="sm" disabled={loading} onClick={() => setInput(s.text)}>
            <MessageCircle size={13} /> {s.label}
          </Button>
        ))}
        {!fiscalOnly && compact && onNavigate && (
          <Button variant="ghost" size="sm" onClick={() => onNavigate(moduleContext === 'escala' ? 'scale' : 'bolso')}>
            Abrir {moduleContext === 'escala' ? 'Escala 5x2' : 'Bolso'} <ArrowUpRight size={13} />
          </Button>
        )}
      </div>
    </div>
  );
}

