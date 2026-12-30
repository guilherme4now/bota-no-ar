import { useState } from 'react';
import {
  Compass,
  Headphones,
  HelpCircle,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface FloatingSupportCopilotProps {
  activeView: string;
  onNavigate: (view: string, section?: string) => void;
  onStartTour: () => void;
}

interface QuickAction {
  label: string;
  hint: string;
  view: string;
  section?: string;
}

const CONTEXT_GUIDE: Record<string, { title: string; intro: string; actions: QuickAction[] }> = {
  bolso: {
    title: 'Ajuda rápida · Atentai no Bolso',
    intro: 'Posso te guiar passo a passo nos lançamentos, reserva de emergência ou conexão do WhatsApp.',
    actions: [
      { label: 'Lançar um gasto ou receita', hint: 'Ir para Lançamentos', view: 'bolso', section: 'transactions' },
      { label: 'Ver resumo e reserva de emergência', hint: 'Ir para Resumo & Reserva', view: 'bolso', section: 'dashboard' },
      { label: 'Conectar WhatsApp do Bolso', hint: 'Abrir QR Code', view: 'bolso', section: 'whatsapp' },
    ],
  },
  scale: {
    title: 'Ajuda rápida · Escala 5x2',
    intro: 'Quer configurar a escala 5x2 pelo Chat, gerar o mês todo ou cadastrar a equipe?',
    actions: [
      { label: 'Gerar escala 5x2 (Mês todo)', hint: 'Ir para Planejar escala', view: 'scale', section: 'planning' },
      { label: 'Cadastrar equipe e férias', hint: 'Ir para Equipe & Férias', view: 'scale', section: 'crm' },
      { label: 'Conversar com o agente 5x2', hint: 'Abrir Assistente IA', view: 'scale', section: 'chat' },
    ],
  },
  protege: {
    title: 'Ajuda rápida · Atentai Protege',
    intro: 'Precisa testar se uma mensagem é golpe, abrir o Modo Emergência ou guardar um documento?',
    actions: [
      { label: 'Testar se uma mensagem é golpe', hint: 'Abrir Central Antigolpe', view: 'protege', section: 'scams' },
      { label: 'Acionar Modo Emergência', hint: 'Checklist imediato', view: 'protege', section: 'emergency' },
      { label: 'Guardar bens e notas fiscais', hint: 'Abrir Cofre privado', view: 'protege', section: 'assets' },
    ],
  },
  'whatsapp-inbox': {
    title: 'Ajuda rápida · Chat WhatsApp',
    intro: 'Aqui você vê o espelho ao vivo das mensagens reais do WhatsApp e pode responder direto da tela.',
    actions: [
      { label: 'Conectar WhatsApp do Bolso', hint: 'Abrir QR Code', view: 'bolso', section: 'whatsapp' },
      { label: 'Conectar WhatsApp da Escala 5x2', hint: 'Abrir QR Code', view: 'scale', section: 'whatsapp' },
      { label: 'Falar com suporte humano', hint: 'Abrir chamado', view: 'support' },
    ],
  },
  'company-admin': {
    title: 'Ajuda rápida · Organização',
    intro: 'Gerencie membros, convites por e-mail, filiais/unidades e módulos ativos da sua empresa.',
    actions: [
      { label: 'Abrir Escala 5x2 das unidades', hint: 'Ir para Escala 5x2', view: 'scale', section: 'planning' },
      { label: 'Ver assinatura e planos', hint: 'Ir para Minha assinatura', view: 'subscription' },
      { label: 'Falar com suporte humano', hint: 'Abrir chamado', view: 'support' },
    ],
  },
  default: {
    title: 'Tina · Agente de Suporte Atentai',
    intro: 'Me diga o que você precisa fazer agora — eu te mostro onde clicar ou resolvo sua dúvida na hora.',
    actions: [
      { label: 'Abrir Atentai no Bolso', hint: 'Finanças e investimentos', view: 'bolso' },
      { label: 'Abrir Escala 5x2', hint: 'Turnos, folgas e CLT', view: 'scale', section: 'planning' },
      { label: 'Abrir Chat WhatsApp espelhado', hint: 'Mensagens ao vivo', view: 'whatsapp-inbox' },
    ],
  },
};

function answerInstantQuestion(question: string): { text: string; action?: { label: string; view: string; section?: string } } {
  const q = question.toLowerCase();
  if (q.includes('cartão') || q.includes('cartao') || q.includes('pix') || q.includes('pagar') || q.includes('assinatura')) {
    return {
      text: 'Fique tranquilo(a): o Atentai NUNCA salva os dados do seu cartão de crédito. Você pode pagar no PIX sem cartão ou pelo ambiente criptografado da Stripe (PCI-DSS + 3D Secure).',
      action: { label: 'Ver planos e pagamentos', view: 'subscription' },
    };
  }
  if (q.includes('whatsapp') || q.includes('qr') || q.includes('conectar')) {
    return {
      text: 'Para conectar o WhatsApp, basta abrir a aba WhatsApp do Bolso ou da Escala 5x2 e ler o QR Code pelo celular. Depois disso, as mensagens aparecem espelhadas em "Chat WhatsApp".',
      action: { label: 'Ir para conexão WhatsApp', view: 'bolso', section: 'whatsapp' },
    };
  }
  if (q.includes('escala') || q.includes('5x2') || q.includes('turno') || q.includes('folga') || q.includes('44') || q.includes('42') || q.includes('40')) {
    return {
      text: 'Na Escala 5x2, você pode configurar tudo clicando nos cards OU conversando comigo no modo Chat — eu pergunto passo a passo e já salvo setores, turnos, jornada (42h como referência atual, 40h por opção da empresa) e equipe automaticamente!',
      action: { label: 'Abrir Escala 5x2', view: 'scale', section: 'planning' },
    };
  }
  if (q.includes('golpe') || q.includes('roubo') || q.includes('protege') || q.includes('emergencia') || q.includes('emergência')) {
    return {
      text: 'No Atentai Protege você pode testar mensagens suspeitas na Central Antigolpe ou acionar o Modo Emergência com checklist imediato no topo da tela.',
      action: { label: 'Abrir Atentai Protege', view: 'protege', section: 'scams' },
    };
  }
  if (q.includes('unidade') || q.includes('filial') || q.includes('membro') || q.includes('convite') || q.includes('organiza')) {
    return {
      text: 'Em Organização você convida gestores e funcionários, cria filiais/unidades e ativa ou desativa módulos da empresa.',
      action: { label: 'Abrir Organização', view: 'company-admin' },
    };
  }
  return {
    text: 'Posso te guiar por qualquer tela com o Tour Interativo ou abrir um chamado direto para o nosso time humano acompanhar você.',
    action: { label: 'Abrir chamado de suporte', view: 'support' },
  };
}

export function FloatingSupportCopilot({
  activeView,
  onNavigate,
  onStartTour,
}: FloatingSupportCopilotProps) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [chat, setChat] = useState<Array<{ id: string; role: 'agent' | 'user'; text: string; action?: { label: string; view: string; section?: string } }>>([]);

  const guide = CONTEXT_GUIDE[activeView] ?? CONTEXT_GUIDE['default'];

  function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) return;
    const reply = answerInstantQuestion(trimmed);
    setChat((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', text: trimmed },
      { id: crypto.randomUUID(), role: 'agent', text: reply.text, ...(reply.action ? { action: reply.action } : {}) },
    ]);
    setQuestion('');
  }

  if (!guide) return null;

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label="Central interativa de dúvidas e suporte"
          className="w-[min(92vw,370px)] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 bg-emerald-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20 text-xs font-bold">
                TI
                <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-emerald-600 bg-emerald-300" />
              </div>
              <div className="min-w-0">
                <strong className="block truncate text-sm font-bold">{guide.title}</strong>
                <span className="block text-[11px] text-emerald-100">Tina · Agente de Suporte ao vivo</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar suporte"
              className="grid h-8 w-8 place-items-center rounded-full text-white/90 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="max-h-[420px] space-y-3 overflow-y-auto p-4">
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">{guide.intro}</p>

            {/* Interactive "Show me on screen" Tour Button */}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onStartTour();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-left text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100/80"
            >
              <span className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-emerald-600" />
                Me mostrar onde clicar nesta tela (Tour guiado)
              </span>
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            </button>

            {/* Contextual 1-click actions */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Atalhos rápidos para esta tela
              </span>
              {guide.actions.map((act) => (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => {
                    onNavigate(act.view, act.section);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-left text-xs transition hover:border-emerald-300 hover:bg-muted/40"
                >
                  <div>
                    <strong className="block font-semibold text-foreground">{act.label}</strong>
                    <span className="text-[11px] text-muted-foreground">{act.hint}</span>
                  </div>
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                </button>
              ))}
            </div>

            {/* Instant Q&A stream */}
            {chat.length > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                {chat.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'ml-8 bg-emerald-600 text-white'
                        : 'mr-4 border border-border bg-muted/40 text-foreground'
                    }`}
                  >
                    <p className="m-0">{msg.text}</p>
                    {msg.action && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!msg.action) return;
                          onNavigate(msg.action.view, msg.action.section);
                          setOpen(false);
                        }}
                        className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        {msg.action.label}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Payment privacy badge */}
            <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>Segurança: o Atentai nunca salva dados do seu cartão de crédito.</span>
            </div>
          </div>

          {/* Ask Tina + Human Support Footer */}
          <div className="border-t border-border bg-muted/30 p-3 space-y-2">
            <form onSubmit={handleAsk} className="flex items-center gap-1.5">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Digite sua dúvida agora…"
                aria-label="Perguntar para a agente de suporte"
                className="h-9 flex-1 rounded-full border border-border bg-background px-3.5 text-xs text-foreground outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={!question.trim()}
                aria-label="Enviar dúvida"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-xs"
              onClick={() => {
                onNavigate('support');
                setOpen(false);
              }}
            >
              <MessageCircle className="h-3.5 w-3.5 mr-1.5" /> Falar com suporte humano / Abrir chamado
            </Button>
          </div>
        </section>
      )}

      {/* Floating Bottom-Right Trigger Pill */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Abrir dúvidas e suporte com a Tina"
        className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-700 hover:scale-[1.02] active:scale-95"
      >
        <span className="relative flex h-5 w-5 items-center justify-center">
          <Headphones className="h-4 w-4" />
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-300 animate-ping" />
          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-300" />
        </span>
        <span className="hidden sm:inline">{open ? 'Fechar ajuda' : 'Dúvidas & Suporte'}</span>
      </button>
    </div>
  );
}

