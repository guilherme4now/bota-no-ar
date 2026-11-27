import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCheck, Info, Pause, Play, RotateCcw, Send } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SimulatorProduct = 'bolso' | 'escala' | 'protege';
export type WhatsAppSimulatorMode = 'demo' | 'connected';

export interface WhatsAppConnectionStatus {
  mode: WhatsAppSimulatorMode;
  provider?: 'evolution' | 'meta_cloud_api' | null;
  accountLabel?: string | null;
  connected: boolean;
}

type DemoMessage = {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  time: string;
};

type DemoPreset = {
  label: string;
  userText: string;
  replyText: string;
};

const PRODUCT_CONFIG: Record<
  SimulatorProduct,
  {
    assistantName: string;
    subtitle: string;
    script: DemoMessage[];
    presets: DemoPreset[];
    fallbackReply: string;
  }
> = {
  bolso: {
    assistantName: 'Atentai Bolso',
    subtitle: 'Assistente financeiro · Demo',
    script: [
      { id: 'b-1', sender: 'user', text: 'Qual é o meu saldo hoje?', time: '09:12' },
      {
        id: 'b-2',
        sender: 'assistant',
        text: 'Resumo demonstrativo:\n• Entradas do mês: R$ 8.450,00\n• Saídas pagas: R$ 5.120,00\n• Saldo disponível: R$ 3.330,00',
        time: '09:12',
      },
      { id: 'b-3', sender: 'user', text: 'Tenho contas a pagar esta semana?', time: '09:13' },
      {
        id: 'b-4',
        sender: 'assistant',
        text: '2 vencimentos fictícios próximos:\n• Energia elétrica — R$ 218,40 (amanhã)\n• Internet fibra — R$ 119,90 (sexta)',
        time: '09:13',
      },
      { id: 'b-5', sender: 'user', text: 'Quais foram minhas despesas do mês?', time: '09:14' },
      {
        id: 'b-6',
        sender: 'assistant',
        text: 'Despesas demonstrativas por categoria:\n• Moradia: R$ 2.100,00\n• Mercado: R$ 1.340,00\n• Transporte: R$ 620,00',
        time: '09:14',
      },
    ],
    presets: [
      {
        label: 'Saldo atual',
        userText: 'Qual é o meu saldo disponível?',
        replyText: 'Exemplo fictício: seu saldo demonstrativo atual é de R$ 3.330,00 após R$ 5.120,00 em saídas.',
      },
      {
        label: 'Contas a pagar',
        userText: 'Quais contas vencem até o fim do mês?',
        replyText: 'Total previsto a pagar (demo): R$ 980,30 em 4 lançamentos, cobertos pelo saldo atual.',
      },
      {
        label: 'Registrar gasto',
        userText: 'Gastei R$ 84,50 no mercado hoje',
        replyText: 'Na conta conectada, eu prepararia o lançamento de R$ 84,50 em Mercado e pediria sua confirmação antes de salvar.',
      },
    ],
    fallbackReply:
      'Resposta demonstrativa (fictícia): no modo conectado do Atentai Bolso, eu consultaria seus lançamentos reais e pediria confirmação antes de qualquer alteração.',
  },
  escala: {
    assistantName: 'Atentai Escala 5x2',
    subtitle: 'Gestão de jornadas · Demo',
    script: [
      { id: 'e-1', sender: 'user', text: 'Crie a escala 5x2 da próxima semana.', time: '08:40' },
      {
        id: 'e-2',
        sender: 'assistant',
        text: 'Escala demonstrativa montada (Unidade Centro):\n• 12 colaboradores distribuídos nos turnos Manhã e Tarde\n• Descanso de 11h e limite 5x2 validados\n• 0 alertas de hora extra CLT',
        time: '08:40',
      },
      { id: 'e-3', sender: 'user', text: 'Quem está de folga no domingo e qual é o turno do feriado?', time: '08:41' },
      {
        id: 'e-4',
        sender: 'assistant',
        text: 'Domingo (rodízio fictício):\n• Folga: Ana Paula, Carlos e Marina\n• Turno reduzido (09h–15h): 4 colaboradores\n\nFeriado nacional:\n• Regra personalizada aplicada com folga compensatória sinalizada para validação.',
        time: '08:41',
      },
    ],
    presets: [
      {
        label: 'Quem folga hoje',
        userText: 'Quem está de folga hoje?',
        replyText: 'Exemplo demonstrativo: Ana Paula (Atendimento) e Carlos Henrique (Caixa) estão em folga programada 5x2.',
      },
      {
        label: 'Turnos de domingo',
        userText: 'Mostre os turnos de domingo',
        replyText: 'Domingo (simulação): Manhã 09h–15h (2 pessoas) e Tarde 15h–21h (2 pessoas), mantendo o rodízio legal.',
      },
      {
        label: 'Regra de feriado',
        userText: 'Como ficou o próximo feriado?',
        replyText: 'Feriado (simulação): operação especial cadastrada com cobertura mínima de 3 colaboradores e folga compensatória.',
      },
    ],
    fallbackReply:
      'Resposta demonstrativa (fictícia): no modo conectado do Escala 5x2, eu validaria regras CLT/CCT e pediria sua aprovação antes de publicar qualquer turno.',
  },
  protege: {
    assistantName: 'Atentai Protege',
    subtitle: 'Prevenção e suporte · Demo',
    script: [
      {
        id: 'p-1',
        sender: 'user',
        text: 'Recebi um SMS dizendo que meu PIX foi bloqueado e pedindo para clicar num link. É golpe?',
        time: '14:20',
      },
      {
        id: 'p-2',
        sender: 'assistant',
        text: '⚠️ Alerta alto de golpe (simulação):\n• Bancos não pedem senha ou desbloqueio por link de SMS.\n• Não clique, não informe códigos e bloqueie o remetente.',
        time: '14:20',
      },
      {
        id: 'p-3',
        sender: 'user',
        text: 'Como posso acompanhar minhas ações de proteção?',
        time: '14:21',
      },
      {
        id: 'p-4',
        sender: 'assistant',
        text: 'No painel Atentai Protege você acessa seu diagnóstico educativo, checklist de prevenção, documentos privados e o Modo Emergência passo a passo.',
        time: '14:21',
      },
    ],
    presets: [
      {
        label: 'Testar boleto',
        userText: 'Como conferir se um boleto é verdadeiro?',
        replyText:
          'Checklist educativo (demo):\n1. Confirme CNPJ e beneficiário no app do banco.\n2. Confira os primeiros dígitos com o código do banco.\n3. Desconfie de descontos urgentes fora do canal oficial.',
      },
      {
        label: 'Modo emergência',
        userText: 'O que fazer se eu cair em um golpe?',
        replyText:
          'Orientação educativa imediata:\n1. Acione o banco pelo canal oficial e solicite MED no PIX.\n2. Troque senhas e ative 2FA.\n3. Registre Boletim de Ocorrência.',
      },
    ],
    fallbackReply:
      'Resposta demonstrativa (fictícia): orientação educativa do Atentai Protege. Nenhum dado real foi enviado ou alterado.',
  },
};

export function WhatsAppPhoneSimulator({
  product,
  connectionStatus,
  className,
}: {
  product: SimulatorProduct;
  connectionStatus?: WhatsAppConnectionStatus;
  className?: string;
}) {
  const cfg = PRODUCT_CONFIG[product];
  const isConnected = Boolean(connectionStatus?.mode === 'connected' && connectionStatus.connected);

  const [visibleCount, setVisibleCount] = useState(2);
  const [playing, setPlaying] = useState(true);
  const [extraMessages, setExtraMessages] = useState<DemoMessage[]>([]);
  const [draft, setDraft] = useState('');
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing || visibleCount >= cfg.script.length) return;
    const timer = window.setTimeout(() => {
      setVisibleCount((c) => Math.min(cfg.script.length, c + 1));
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [playing, visibleCount, cfg.script.length]);

  const displayedMessages = [...cfg.script.slice(0, visibleCount), ...extraMessages];

  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [displayedMessages.length]);

  function currentTime() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  function restartDemo() {
    setExtraMessages([]);
    setVisibleCount(1);
    setPlaying(true);
  }

  function triggerPreset(preset: DemoPreset) {
    const time = currentTime();
    setVisibleCount(cfg.script.length);
    setPlaying(false);
    setExtraMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text: preset.userText, time },
      { id: `a-${Date.now() + 1}`, sender: 'assistant', text: preset.replyText, time },
    ]);
  }

  function handleSendDraft(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const time = currentTime();
    const matched = cfg.presets.find((p) =>
      text.toLowerCase().includes(p.label.toLowerCase().split(' ')[0] || ''),
    );
    setVisibleCount(cfg.script.length);
    setPlaying(false);
    setDraft('');
    setExtraMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text, time },
      { id: `a-${Date.now() + 1}`, sender: 'assistant', text: matched?.replyText ?? cfg.fallbackReply, time },
    ]);
  }

  return (
    <aside
      className={cn(
        'mx-auto w-full max-w-[340px] rounded-[28px] border border-border bg-card p-2.5 shadow-sm',
        className,
      )}
      aria-label={`Simulador demonstrativo do WhatsApp — ${cfg.assistantName}`}
    >
      {/* Minimalist smartphone speaker notch */}
      <div className="mx-auto mb-2 h-1.5 w-14 rounded-full bg-muted" aria-hidden="true" />

      <div className="overflow-hidden rounded-[20px] border border-border bg-background">
        {/* WhatsApp-style header */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white"
              aria-hidden="true"
            >
              A
            </span>
            <div className="min-w-0">
              <strong className="block truncate text-xs font-semibold text-foreground">
                {cfg.assistantName}
              </strong>
              <span className="block truncate text-[10px] text-muted-foreground">
                {isConnected ? `Conectado · ${connectionStatus?.accountLabel || 'WhatsApp'}` : cfg.subtitle}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={playing ? 'Pausar demonstração' : 'Iniciar demonstração'}
              aria-label={playing ? 'Pausar demonstração' : 'Iniciar demonstração'}
              onClick={() => {
                if (visibleCount >= cfg.script.length) {
                  restartDemo();
                } else {
                  setPlaying((p) => !p);
                }
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {playing && visibleCount < cfg.script.length ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title="Reiniciar demonstração"
              aria-label="Reiniciar demonstração"
              onClick={restartDemo}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Clear demonstration vs connected mode indicator */}
        <div className="flex items-center gap-1.5 border-b border-border bg-amber-500/10 px-3 py-1.5 text-[10px] text-muted-foreground">
          <Info className="h-3 w-3 shrink-0 text-amber-600" />
          <span>
            {isConnected
              ? 'Modo demonstração visual · sua conexão real está na aba WhatsApp'
              : 'Ambiente de demonstração · mensagens fictícias (não é conexão real)'}
          </span>
        </div>

        {/* Message stream */}
        <div ref={messagesRef} className="flex max-h-[240px] flex-col gap-2 overflow-y-auto p-3 text-[11.5px] leading-relaxed" aria-live="polite">
          {displayedMessages.map((m) => (
            <div
              key={m.id}
              className={cn(
                'max-w-[88%] rounded-xl px-2.5 py-2 whitespace-pre-line',
                m.sender === 'user'
                  ? 'self-end rounded-br-sm bg-emerald-600 text-white'
                  : 'self-start rounded-bl-sm border border-border bg-muted/50 text-foreground',
              )}
            >
              <div>{m.text}</div>
              <div
                className={cn(
                  'mt-1 flex items-center justify-end gap-1 text-[9px]',
                  m.sender === 'user' ? 'text-emerald-100' : 'text-muted-foreground',
                )}
              >
                <span>{m.time}</span>
                {m.sender === 'user' && <CheckCheck className="h-3 w-3" />}
              </div>
            </div>
          ))}
        </div>

        {/* Quick prompts */}
        <div className="border-t border-border bg-muted/20 px-2.5 pt-2 pb-1.5">
          <div className="flex flex-wrap gap-1">
            {cfg.presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => triggerPreset(preset)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground transition hover:bg-muted"
              >
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Demonstrative typing bar */}
        <form onSubmit={handleSendDraft} className="flex items-center gap-1.5 border-t border-border bg-background p-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Digite uma mensagem de teste..."
            aria-label="Mensagem demonstrativa"
            className="h-8 flex-1 rounded-full border border-border bg-muted/40 px-3 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Enviar mensagem demonstrativa"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"
            disabled={!draft.trim()}
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </aside>
  );
}
