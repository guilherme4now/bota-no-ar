import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface TourStep {
  id: string;
  selector: string;
  badge: string;
  title: string;
  description: string;
  tip: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'sidebar',
    selector: '[data-tour="sidebar-nav"]',
    badge: 'Navegação',
    title: '1. Escolha seu módulo aqui',
    description:
      'No menu lateral você alterna entre Início, Atentai Bolso (finanças), Escala 5x2 (equipe), Atentai Protege e Minha Conta.',
    tip: 'Dica: clique no botão de menu ao lado do logo para recolher e ganhar mais espaço na tela.',
  },
  {
    id: 'quickstart',
    selector: '[data-tour="home-quickstart"]',
    badge: 'Comece por aqui',
    title: '2. Configure tudo em 3 passos simples',
    description:
      'Não sabe por onde começar? Siga estes 3 cartões em ordem: conecte o WhatsApp, configure seu módulo e teste sua IA.',
    tip: 'Dica: quando já estiver craque, você pode recolher este guia em 1 clique.',
  },
  {
    id: 'chat',
    selector: '[data-tour="home-chat"]',
    badge: 'Assistente IA',
    title: '3. Prefere só conversar? Peça aqui',
    description:
      'Digite ou pergunte como se estivesse no WhatsApp: registrar gasto, pedir dica de investimento ou montar sua escala 5x2.',
    tip: 'Dica: a IA chama você pelo nome e sempre pede sua confirmação antes de gravar qualquer dado.',
  },
  {
    id: 'radar',
    selector: '[data-tour="topbar-radar"]',
    badge: 'Sempre atualizado',
    title: '4. Radar de Mudanças · Escala 5x2',
    description:
      'Aqui no topo direito ficam as atualizações de leis da Escala 5x2, CLT e Convenções Coletivas sincronizadas com o sistema.',
    tip: 'Dica: clique sempre que quiser conferir novidades trabalhistas sem sair do painel.',
  },
  {
    id: 'search',
    selector: '[data-tour="topbar-search"]',
    badge: 'Atalho rápido',
    title: '5. Busca instantânea de qualquer tela',
    description:
      'Precisa ir direto para Férias, Feriados, Lançamentos ou Recarga de Tokens? Digite aqui e pule direto sem procurar em menus.',
    tip: 'Dica: funciona em qualquer tela do Atentai.',
  },
  {
    id: 'profile',
    selector: '[data-tour="topbar-profile"]',
    badge: 'Sua conta',
    title: '6. Minha Conta, Planos e Segurança',
    description:
      'Clique no seu perfil para editar seus dados, fazer upgrade de plano no PIX ou Cartão, ativar 2FA e falar com o suporte.',
    tip: 'Pronto! Você já domina o Atentai. Pode refazer este tour quando quiser pelo botão Guia.',
  },
];

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function AtentaiGuidedTour({
  userId,
  forceOpen = false,
  suppressed = false,
  onClose,
}: {
  userId: string;
  forceOpen?: boolean;
  suppressed?: boolean;
  onClose?: () => void;
}) {
  const storageKey = `atentai:tour:v1:${userId || 'guest'}`;
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  // Auto-open once for new users (strictly suppressed while Aline Onboarding Wizard is open)
  useEffect(() => {
    if (suppressed) {
      setOpen(false);
      return;
    }
    if (forceOpen) {
      setStepIndex(0);
      setOpen(true);
      return;
    }
    try {
      const done = localStorage.getItem(storageKey);
      if (!done) {
        const timer = window.setTimeout(() => setOpen(true), 900);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage errors
    }
    return undefined;
  }, [forceOpen, suppressed, storageKey]);

  const activeStep = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];

  const measureTarget = useCallback(() => {
    if (!open || !activeStep) return;
    const el = document.querySelector(activeStep.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect(null);
        return;
      }
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    update();
    const t = window.setTimeout(update, 260);
    return () => window.clearTimeout(t);
  }, [open, activeStep?.selector]);

  useEffect(() => {
    const cleanup = measureTarget();
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      cleanup?.();
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [measureTarget]);

  const finishTour = useCallback(() => {
    try {
      localStorage.setItem(storageKey, 'done');
    } catch {
      // ignore
    }
    setOpen(false);
    onClose?.();
  }, [storageKey, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finishTour();
      if (e.key === 'ArrowRight') {
        if (stepIndex < TOUR_STEPS.length - 1) setStepIndex((i) => i + 1);
        else finishTour();
      }
      if (e.key === 'ArrowLeft' && stepIndex > 0) setStepIndex((i) => i - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stepIndex, finishTour]);

  if (!open || !activeStep) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardWidth = Math.min(350, vw - 24);
  const pad = 8;

  // Smart positioning: prefer below target, fallback above, else centered
  let cardTop = Math.max(16, Math.min(vh - 280, vh / 2 - 120));
  let cardLeft = Math.max(12, (vw - cardWidth) / 2);

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height);
    const spaceRight = vw - (rect.left + rect.width);

    if (spaceRight >= cardWidth + 28 && rect.width < 280) {
      // Place to the right of sidebar
      cardLeft = rect.left + rect.width + 18;
      cardTop = Math.max(16, Math.min(vh - 270, rect.top + 12));
    } else if (spaceBelow >= 240) {
      cardTop = rect.top + rect.height + 16;
      cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2));
    } else {
      cardTop = Math.max(16, rect.top - 250);
      cardLeft = Math.max(12, Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2));
    }
  }

  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / TOUR_STEPS.length) * 100);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Tour guiado do Atentai">
      {/* Backdrop click closes */}
      <div className="fixed inset-0 bg-slate-950/55 transition-opacity" onClick={finishTour} />

      {/* Spotlight highlight ring around target */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl border-2 border-primary transition-all duration-300"
          style={{
            top: Math.max(4, rect.top - pad),
            left: Math.max(4, rect.left - pad),
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.56), 0 0 0 4px rgba(16, 185, 129, 0.35)',
          }}
        />
      )}

      {/* Floating premium tooltip card */}
      <div
        className="fixed z-10 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl transition-all duration-300"
        style={{ top: cardTop, left: cardLeft, width: cardWidth }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-bold text-primary">
            <Sparkles className="h-3 w-3" />
            {activeStep.badge} · {stepIndex + 1}/{TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={finishTour}
            aria-label="Fechar tour"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Progress bar */}
        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${progressPct}%` }} />
        </div>

        <h3 className="mt-3 text-base font-bold text-foreground">{activeStep.title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{activeStep.description}</p>
        <p className="mt-2.5 rounded-lg bg-accent px-3 py-2 text-[11px] font-medium text-primary">
          {activeStep.tip}
        </p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finishTour}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Pular tour
          </button>
          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setStepIndex((i) => i - 1)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (isLast) finishTour();
                else setStepIndex((i) => i + 1);
              }}
            >
              {isLast ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Começar
                </>
              ) : (
                <>
                  Próximo <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
