import { useState } from 'react';
import { CheckCheck, Info, RotateCcw, Send } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SimulatorProduct = 'bolso' | 'escala' | 'protege';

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
    initialMessages: DemoMessage[];
    presets: DemoPreset[];
  }
> = {
  bolso: {
    assistantName: 'Atentai Bolso',
    subtitle: 'Assistente financeiro · Demo',
    initialMessages: [
      {
        id: 'b-1',
        sender: 'user',
        text: 'Qual é o meu saldo hoje?',
        time: '09:12',
      },
      {
        id: 'b-2',
        sender: 'assistant',
        text: 'Resumo demonstrativo:\n• Entradas do mês: R$ 8.450,00\n• Saídas pagas: R$ 5.120,00\n• Saldo disponível: R$ 3.330,00',
        time: '09:12',
      },
      {
        id: 'b-3',
        sender: 'user',
        text: 'Tenho contas vencendo esta semana?',
        time: '09:13',
      },
      {
        id: 'b-4',
        sender: 'assistant',
        text: '2 contas fictícias próximas do vencimento:\n• Energia elétrica — R$ 218,40 (amanhã)\n• Internet fibra — R$ 119,90 (sexta)',
        time: '09:13',
      },
    ],
    presets: [
      {
        label: 'Despesas do mês',
        userText: 'Quais foram minhas maiores despesas do mês?',
        replyText:
          'Top categorias (exemplo fictício):\n• Moradia: R$ 2.100,00\n• Mercado: R$ 1.340,00\n• Transporte: R$ 620,00',
      },
      {
        label: 'Contas a pagar',
        userText: 'Resumo das contas a pagar até dia 30',
        replyText:
          'Total previsto a pagar: R$ 980,30 em 4 lançamentos. Seu saldo atual cobre todos com folga de R$ 2.349,70.',
      },
      {
        label: 'Registrar gasto',
        userText: 'Gastei R$ 84,50 no mercado hoje',
        replyText:
          'Entendido! Na versão conectada, eu prepararia o lançamento de R$ 84,50 em Mercado e pediria sua confirmação antes de salvar.',
      },
    ],
  },
  escala: {
    assistantName: 'Atentai Escala 5x2',
    subtitle: 'Gestão de jornadas · Demo',
    initialMessages: [
      {
        id: 'e-1',
        sender: 'user',
        text: 'Como está a escala desta semana?',
        time: '08:40',
      },
      {
        id: 'e-2',
        sender: 'assistant',
        text: 'Resumo demonstrativo (Unidade Centro):\n• 12 colaboradores escalados\n• 100% dentro da regra 5x2 e descanso de 11h\n• 0 alertas de hora extra CLT',
        time: '08:40',
      },
      {
        id: 'e-3',
        sender: 'user',
        text: 'Quem folga no sábado?',
        time: '08:41',
      },
      {
        id: 'e-4',
        sender: 'assistant',
        text: 'Folgas previstas no sábado (exemplo):\n• Ana Paula (Atendimento)\n• Carlos Henrique (Caixa)\n• Marina Silva (Operações)',
        time: '08:41',
      },
    ],
    presets: [
      {
        label: 'Checar horas extras',
        userText: 'Algum colaborador está perto de estourar a jornada?',
        replyText:
          'Verificação demonstrativa: João Pedro está com 42h30 previstas na semana (limite 44h). Recomendo manter a folga de quinta.',
      },
      {
        label: 'Simular troca',
        userText: 'Posso trocar o turno da Ana com o Lucas amanhã?',
        replyText:
          'Sim! A troca mantém o intervalo interjornada de 11h e não gera conflito de cobertura. Nenhuma alteração real foi salva.',
      },
    ],
  },
  protege: {
    assistantName: 'Atentai Protege',
    subtitle: 'Prevenção e suporte · Demo',
    initialMessages: [
      {
        id: 'p-1',
        sender: 'user',
        text: 'Recebi um SMS dizendo que meu PIX foi bloqueado e pedindo para clicar num link. É golpe?',
        time: '14:20',
      },
      {
        id: 'p-2',
        sender: 'assistant',
        text: '⚠️ Alerta alto de golpe (simulação):\n• Bancos não pedem senha ou atualização por link de SMS.\n• Não clique, não informe códigos e bloqueie o remetente.',
        time: '14:20',
      },
    ],
    presets: [
      {
        label: 'Verificar boleto',
        userText: 'Como conferir se um boleto é verdadeiro?',
        replyText:
          'Checklist demonstrativo:\n1. Confira o CNPJ e nome do beneficiário no app do banco.\n2. Compare os primeiros dígitos com o código do banco emissor.\n3. Desconfie de descontos urgentes fora do canal oficial.',
      },
      {
        label: 'Modo emergência',
        userText: 'E se eu tiver caído em um golpe agora?',
        replyText:
          'Passos imediatos (orientação educativa):\n1. Contate o banco pelo número oficial e peça MED no PIX.\n2. Troque senhas e ative 2FA.\n3. Registre Boletim de Ocorrência.',
      },
    ],
  },
};

export function WhatsAppPhoneSimulator({
  product,
  className,
}: {
  product: SimulatorProduct;
  className?: string;
}) {
  const cfg = PRODUCT_CONFIG[product];
  const [messages, setMessages] = useState<DemoMessage[]>(cfg.initialMessages);

  function triggerPreset(preset: DemoPreset) {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text: preset.userText, time },
      { id: `a-${Date.now() + 1}`, sender: 'assistant', text: preset.replyText, time },
    ]);
  }

  return (
    <aside
      className={cn(
        'mx-auto w-full max-w-[330px] rounded-[28px] border border-border bg-card p-2.5 shadow-sm',
        className,
      )}
      aria-label={`Simulador demonstrativo do WhatsApp — ${cfg.assistantName}`}
    >
      {/* Minimalist phone speaker notch */}
      <div className="mx-auto mb-2 h-1.5 w-14 rounded-full bg-muted" aria-hidden="true" />

      {/* Screen */}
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
                {cfg.subtitle}
              </span>
            </div>
          </div>
          <button
            type="button"
            title="Reiniciar demonstração"
            aria-label="Reiniciar demonstração"
            onClick={() => setMessages(cfg.initialMessages)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Explicit fictional notice */}
        <div className="flex items-center gap-1.5 border-b border-border bg-amber-500/10 px-3 py-1.5 text-[10px] text-muted-foreground">
          <Info className="h-3 w-3 shrink-0 text-amber-600" />
          <span>Simulação fictícia · não representa conexão real</span>
        </div>

        {/* Messages */}
        <div className="flex max-h-[250px] flex-col gap-2 overflow-y-auto p-3 text-[11.5px] leading-relaxed">
          {messages.map((m) => (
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

        {/* Quick demonstrative prompts */}
        <div className="border-t border-border bg-muted/30 p-2.5">
          <div className="mb-1.5 text-[10px] font-medium text-muted-foreground">
            Testar pergunta demonstrativa:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cfg.presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => triggerPreset(preset)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[10.5px] font-medium text-foreground transition hover:bg-muted"
              >
                <span>{preset.label}</span>
                <Send className="h-2.5 w-2.5 opacity-60" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
