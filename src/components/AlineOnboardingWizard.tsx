import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  LifeBuoy,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  loadOnboardingProgress,
  ONBOARDING_MODULES,
  saveOnboardingProgress,
  trackOnboardingEvent,
  type OnboardingMode,
  type OnboardingModuleKey,
  type OnboardingProgressState,
} from '@/lib/onboarding/onboarding-modules';

export interface AlineOnboardingWizardProps {
  userId: string;
  companyId?: string;
  moduleKey: OnboardingModuleKey;
  defaultUserName?: string;
  defaultCompanyName?: string;
  autoOpen?: boolean;
  onNavigate: (view: string, section?: string) => void;
  onOpenChange?: (open: boolean) => void;
}

const TOTAL_STEPS = 7; // 0..6

export function AlineOnboardingWizard({
  userId,
  companyId,
  moduleKey,
  defaultUserName = '',
  defaultCompanyName = '',
  autoOpen = true,
  onNavigate,
  onOpenChange,
}: AlineOnboardingWizardProps) {
  const cfg = ONBOARDING_MODULES[moduleKey];
  const [state, setState] = useState<OnboardingProgressState>(() =>
    loadOnboardingProgress(userId, moduleKey, {
      userName: defaultUserName,
      companyName: defaultCompanyName,
      companyId,
    }),
  );
  const [open, setOpen] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);
  const [fieldError, setFieldError] = useState('');

  // Auto-open on first access (Golden Rule: before secondary tooltips)
  useEffect(() => {
    const loaded = loadOnboardingProgress(userId, moduleKey, {
      userName: defaultUserName,
      companyName: defaultCompanyName,
      companyId,
    });
    setState(loaded);
    if (autoOpen && !loaded.completed && !loaded.paused) {
      setOpen(true);
      onOpenChange?.(true);
      trackOnboardingEvent('onboarding_started', { moduleKey, step: loaded.step, mode: loaded.mode });
    } else {
      setOpen(false);
      onOpenChange?.(false);
    }
  }, [userId, companyId, moduleKey, autoOpen, defaultUserName, defaultCompanyName, onOpenChange]);

  const setOpenSafe = (nextOpen: boolean) => {
    setOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const updateState = (patch: Partial<OnboardingProgressState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      saveOnboardingProgress(userId, next, companyId);
      return next;
    });
  };

  const updateAnswers = (patch: Partial<OnboardingProgressState['answers']>) => {
    setFieldError('');
    setState((prev) => {
      const next = { ...prev, answers: { ...prev.answers, ...patch } };
      saveOnboardingProgress(userId, next, companyId);
      return next;
    });
  };

  const handlePauseForLater = () => {
    updateState({ paused: true });
    trackOnboardingEvent('onboarding_paused', { moduleKey, step: state.step, mode: state.mode });
    setOpenSafe(false);
  };

  const handleChooseMode = (mode: OnboardingMode) => {
    const nextStep = mode === 'quick' ? 3 : 1;
    updateState({ mode, step: nextStep, paused: false });
    trackOnboardingEvent('onboarding_mode_selected', { moduleKey, step: nextStep, mode });
  };

  const handleNext = () => {
    setFieldError('');
    if (state.step === 1 && !state.answers.userName.trim()) {
      setFieldError('Informe como podemos chamar você para personalizar o atendimento.');
      return;
    }
    if (state.step === 3 && moduleKey === 'protege' && !state.answers.privacyConsent) {
      setFieldError('Confirme que entendeu como seus dados privados são protegidos antes de continuar.');
      return;
    }
    const nextStep = Math.min(TOTAL_STEPS - 1, state.step + 1);
    updateState({ step: nextStep, ...(nextStep === 6 ? { completed: true, paused: false } : {}) });
    trackOnboardingEvent(nextStep === 6 ? 'onboarding_completed' : 'onboarding_step_viewed', {
      moduleKey,
      step: nextStep,
      mode: state.mode,
    });
  };

  const handleBack = () => {
    setFieldError('');
    if (state.mode === 'quick' && state.step === 3) {
      updateState({ step: 0 });
      return;
    }
    updateState({ step: Math.max(0, state.step - 1) });
  };

  const selectedSegment =
    cfg.segments.find((s) => s.id === state.answers.segmentId) ?? cfg.segments[0]!;
  const selectedEssential =
    cfg.essentialOptions.find((o) => o.value === state.answers.essentialChoice) ?? cfg.essentialOptions[0]!;
  const viewForModule = moduleKey === 'wallet' ? 'bolso' : moduleKey === 'scale' ? 'scale' : 'protege';
  const progressPct = Math.round(((state.step + 1) / TOTAL_STEPS) * 100);

  // Keyboard Escape pauses cleanly without losing progress
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handlePauseForLater();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, state.step, state.mode]);

  return (
    <>
      {/* Non-invasive compact bar when paused or WhatsApp deferred */}
      {!open && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
              {cfg.onboardingAgent.initials}
            </span>
            <div className="min-w-0">
              <strong className="block truncate text-foreground">
                {state.completed
                  ? `Implantação do ${cfg.title} concluída`
                  : `Continue sua implantação com a ${cfg.onboardingAgent.name} (${progressPct}%)`}
              </strong>
              <span className="block truncate text-[11px] text-muted-foreground">
                {state.whatsappDeferred && cfg.whatsappSupported
                  ? 'Lembrete: conecte seu WhatsApp quando estiver pronto para receber avisos.'
                  : 'Você pode revisar ou retomar sua configuração guiada a qualquer momento.'}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {state.whatsappDeferred && cfg.whatsappSupported && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNavigate(viewForModule, 'whatsapp')}
              >
                <MessageCircle className="h-3.5 w-3.5" /> Conectar WhatsApp
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={state.completed ? 'ghost' : 'default'}
              onClick={() => {
                updateState({ paused: false, ...(state.completed ? { step: 0 } : {}) });
                setOpenSafe(true);
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {state.completed ? 'Revisar guia' : 'Retomar guia'}
            </Button>
          </div>
        </div>
      )}

      {/* Main First-Access Onboarding Window (Priority 1 over all secondary tooltips) */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="aline-onboarding-title">
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
            {/* Top header with Aline's identity & progress */}
            <header className="border-b border-border bg-muted/30 px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground shadow-sm">
                    {cfg.onboardingAgent.initials}
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-primary">
                      <Sparkles className="h-3 w-3" /> {cfg.onboardingAgent.name} · {cfg.onboardingAgent.role}
                    </span>
                    <h2 id="aline-onboarding-title" className="text-base font-bold text-foreground">
                      Implantação guiada · {cfg.title}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handlePauseForLater}
                  aria-label="Pausar e fazer depois"
                  title="Pausar e continuar depois"
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${progressPct}%` }} />
                </div>
                <span className="font-semibold text-foreground">Etapa {state.step + 1} de {TOTAL_STEPS}</span>
              </div>
            </header>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
              {/* ETAPA 0 — Boas-vindas com Aline */}
              {state.step === 0 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/70 p-4 text-sm leading-relaxed text-foreground">
                    “Olá{state.answers.userName ? `, ${state.answers.userName}` : ''}! Seja bem-vindo(a)! Eu sou a <strong>{cfg.onboardingAgent.name}</strong>, {cfg.onboardingAgent.role}. Vou acompanhar você passo a passo para configurar o <strong>{cfg.title}</strong>{cfg.whatsappSupported ? ' e conectar tudo ao WhatsApp' : ''}. Não precisa entender de tecnologia: eu vou explicar cada etapa de forma simples. Podemos começar?”
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1">
                      <Clock className="h-3.5 w-3.5 text-primary" /> Tempo estimado: <strong>{cfg.estimatedMinutes}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Progresso salvo automaticamente
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-muted-foreground">{cfg.welcomeCopy}</p>

                  {showExplanation && (
                    <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground space-y-1.5">
                      <strong className="text-foreground block">Como funciona a implantação?</strong>
                      <p>No <strong>Modo Guiado</strong>, eu explico o módulo, adapto exemplos ao seu negócio, monto uma prévia e ajudo na conexão do WhatsApp. Na <strong>Configuração Rápida</strong>, vamos direto para os ajustes essenciais.</p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
                    <Button type="button" size="lg" className="h-auto py-3 justify-start text-left" onClick={() => handleChooseMode('guided')}>
                      <div>
                        <strong className="flex items-center gap-1.5 text-sm"><Sparkles className="h-4 w-4" /> Continuar guiado (Recomendado)</strong>
                        <span className="block text-[11px] font-normal opacity-90">Passo a passo simples com exemplos</span>
                      </div>
                    </Button>
                    <Button type="button" size="lg" variant="outline" className="h-auto py-3 justify-start text-left" onClick={() => handleChooseMode('quick')}>
                      <div>
                        <strong className="flex items-center gap-1.5 text-sm"><Zap className="h-4 w-4 text-primary" /> Configuração rápida</strong>
                        <span className="block text-[11px] font-normal text-muted-foreground">Ir direto ao essencial (avançado)</span>
                      </div>
                    </Button>
                  </div>
                </div>
              )}

              {/* ETAPA 1 — Conhecer usuário e empresa */}
              {state.step === 1 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-foreground">
                    “Primeiro, quero conhecer um pouco sobre você para adaptar todos os exemplos à sua realidade.”
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-foreground">
                      Como posso te chamar? <span className="ml-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">Obrigatório</span>
                      <input
                        type="text"
                        value={state.answers.userName}
                        onChange={(e) => updateAnswers({ userName: e.target.value })}
                        placeholder="Ex.: Guilherme"
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-normal"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-foreground">
                      Nome da empresa ou espaço <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Opcional</span>
                      <input
                        type="text"
                        value={state.answers.companyName}
                        onChange={(e) => updateAnswers({ companyName: e.target.value })}
                        placeholder={moduleKey === 'scale' ? 'Ex.: Padaria Central' : 'Ex.: Meu Espaço'}
                        className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-normal"
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-foreground">
                      Qual opção mais combina com você? <span className="ml-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] text-primary">Recomendado</span>
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {cfg.segments.map((seg) => (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => updateAnswers({ segmentId: seg.id })}
                          className={cn(
                            'rounded-xl border p-3 text-left text-xs transition',
                            state.answers.segmentId === seg.id
                              ? 'border-primary bg-accent font-semibold text-foreground'
                              : 'border-border bg-background text-muted-foreground hover:border-primary/50',
                          )}
                        >
                          <strong className="block text-foreground">{seg.label}</strong>
                          <span className="mt-0.5 block text-[11px] font-normal">{seg.exampleRoutine}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {moduleKey === 'scale' && (
                    <label className="block text-xs font-semibold text-foreground">
                      Quantas pessoas participam da escala? <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Recomendado</span>
                      <select
                        className="admin-select mt-1 w-full text-xs"
                        value={state.answers.teamSize}
                        onChange={(e) => updateAnswers({ teamSize: e.target.value })}
                      >
                        <option value="1 a 4 pessoas">1 a 4 pessoas</option>
                        <option value="5 a 15 pessoas">5 a 15 pessoas</option>
                        <option value="16 a 50 pessoas">16 a 50 pessoas</option>
                        <option value="Mais de 50 pessoas">Mais de 50 pessoas</option>
                      </select>
                    </label>
                  )}

                  {fieldError && <p role="alert" className="text-xs font-medium text-destructive">{fieldError}</p>}
                </div>
              )}

              {/* ETAPA 2 — Explicação visual simples */}
              {state.step === 2 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-foreground">
                    “Perfeito{state.answers.userName ? `, ${state.answers.userName}` : ''}! Antes de configurar, veja em 20 segundos o que o <strong>{cfg.title}</strong> faz — e o que ele não faz.”
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2">
                      <strong className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" /> O que este módulo faz
                      </strong>
                      <ul className="space-y-1.5 text-xs text-foreground">
                        {cfg.doesList.map((item) => <li key={item}>• {item}</li>)}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2">
                      <strong className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <ShieldCheck className="h-4 w-4 text-primary" /> Transparência (o que não faz)
                      </strong>
                      <ul className="space-y-1.5 text-xs text-muted-foreground">
                        {cfg.doesNotList.map((item) => <li key={item}>• {item}</li>)}
                      </ul>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-background p-3.5 text-xs">
                    <strong className="block text-foreground">Exemplo para {selectedSegment.label}:</strong>
                    <p className="mt-1 text-muted-foreground">{cfg.dailyUsageSummary}</p>
                  </div>
                </div>
              )}

              {/* ETAPA 3 — Configuração essencial */}
              {state.step === 3 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-foreground">
                    “Agora vamos definir apenas o essencial para colocar tudo no ar. Você poderá ajustar qualquer detalhe depois sem perder nada.”
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-foreground">{cfg.essentialPromptLabel}</span>
                    <div className="space-y-2">
                      {cfg.essentialOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateAnswers({ essentialChoice: opt.value, essentialChoiceExplicit: true })}
                          className={cn(
                            'flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left text-xs transition',
                            state.answers.essentialChoice === opt.value
                              ? 'border-primary bg-accent'
                              : 'border-border bg-background hover:border-primary/50',
                          )}
                        >
                          <div>
                            <strong className="block text-foreground">{opt.label}</strong>
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">{opt.hint}</span>
                          </div>
                          <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            {opt.tag}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                    {cfg.legalOrPrivacyNote}
                  </div>

                  {moduleKey === 'protege' && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-border bg-background p-3 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={state.answers.privacyConsent}
                        onChange={(e) => updateAnswers({ privacyConsent: e.target.checked })}
                        className="mt-0.5 h-4 w-4 accent-primary"
                      />
                      <span>Entendi que minha área Protege é pessoal, privada e exige apenas os dados que eu escolher registrar.</span>
                    </label>
                  )}

                  {fieldError && <p role="alert" className="text-xs font-medium text-destructive">{fieldError}</p>}
                </div>
              )}

              {/* ETAPA 4 — Prévia / Simulação */}
              {state.step === 4 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-foreground">
                    “Veja como sua configuração vai ficar na prática! Está tudo certo com essas informações? Você pode alterar qualquer item agora ou continuar e ajustar depois.”
                  </div>

                  <div className="rounded-xl border border-border bg-background p-4 space-y-2 text-xs">
                    <div className="flex justify-between border-b border-border pb-1.5">
                      <span className="text-muted-foreground">Responsável</span>
                      <strong className="text-foreground">{state.answers.userName || 'Você'}</strong>
                    </div>
                    {state.answers.companyName && (
                      <div className="flex justify-between border-b border-border pb-1.5">
                        <span className="text-muted-foreground">Empresa / Espaço</span>
                        <strong className="text-foreground">{state.answers.companyName}</strong>
                      </div>
                    )}
                    <div className="flex justify-between border-b border-border pb-1.5">
                      <span className="text-muted-foreground">Perfil / Segmento</span>
                      <strong className="text-foreground">{selectedSegment.label}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Configuração escolhida</span>
                      <strong className="text-foreground text-right">{selectedEssential.label}</strong>
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <MessageCircle className="h-3.5 w-3.5" /> Prévia no WhatsApp ({cfg.whatsappAgent.name})
                    </span>
                    <p className="text-xs leading-relaxed text-foreground">“{selectedSegment.exampleWhatsappReply}”</p>
                  </div>
                </div>
              )}

              {/* ETAPA 5 — Conectar WhatsApp */}
              {state.step === 5 && (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-sm border border-primary/20 bg-accent/60 p-3.5 text-xs leading-relaxed text-foreground">
                    “Agora vem a parte que mais facilita sua rotina: conectar o <strong>WhatsApp</strong>. Vou explicar tudo antes de abrir o QR Code.”
                  </div>

                  <div className="rounded-xl border border-border bg-background p-4 space-y-2.5 text-xs">
                    <div>
                      <strong className="text-foreground block">Por que conectar?</strong>
                      <p className="text-muted-foreground">{cfg.whatsappWhy}</p>
                    </div>
                    <div>
                      <strong className="text-foreground block">Privacidade e permissões</strong>
                      <p className="text-muted-foreground">{cfg.whatsappPermissions}</p>
                    </div>
                    {cfg.whatsappSupported && (
                      <ol className="list-decimal pl-4 space-y-1 text-muted-foreground pt-1">
                        <li>Abra o <strong>WhatsApp</strong> no seu celular.</li>
                        <li>Toque em <strong>Aparelhos conectados → Conectar um aparelho</strong>.</li>
                        <li>Aponte a câmera para o QR Code na tela de WhatsApp do Atentai. Se expirar, basta clicar em <em>Gerar novo QR</em>.</li>
                      </ol>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {cfg.whatsappSupported && (
                      <Button
                        type="button"
                        onClick={() => {
                          updateState({ step: 6, completed: true, paused: false, whatsappDeferred: false });
                          trackOnboardingEvent('onboarding_completed', { moduleKey, step: 6, mode: state.mode });
                          setOpenSafe(false);
                          onNavigate(viewForModule, 'whatsapp');
                        }}
                      >
                        <MessageCircle className="h-4 w-4" /> Ir conectar WhatsApp agora
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        updateState({ step: 6, completed: true, paused: false, whatsappDeferred: cfg.whatsappSupported });
                        trackOnboardingEvent('onboarding_whatsapp_deferred', { moduleKey, step: 6, mode: state.mode });
                      }}
                    >
                      {cfg.whatsappSupported ? 'Conectar depois e concluir' : 'Continuar para ativação'}
                    </Button>
                  </div>
                </div>
              )}

              {/* ETAPA 6 — Mensagem de ativação com Michel */}
              {state.step === 6 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                    <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-600" />
                    <div>
                      <strong className="block text-sm font-bold text-foreground">Configuração inicial concluída!</strong>
                      <span className="text-xs text-muted-foreground">
                        O <strong>{cfg.title}</strong> já está pronto para você usar.
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-background p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                        {cfg.whatsappAgent.initials}
                      </span>
                      <div className="text-xs">
                        <strong className="block text-foreground">{cfg.whatsappAgent.name}</strong>
                        <span className="text-[11px] text-muted-foreground">{cfg.whatsappAgent.role}</span>
                      </div>
                    </div>
                    <p className="text-xs leading-relaxed text-foreground">
                      “{cfg.whatsappActivationMessage(state.answers.userName, state.answers.companyName)}”
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-foreground">Próximos passos recomendados:</span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {cfg.postActivationChecklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setOpenSafe(false);
                            onNavigate(viewForModule, item.targetSection);
                          }}
                          className="rounded-lg border border-border bg-background p-2.5 text-left text-xs hover:border-primary transition"
                        >
                          <strong className="block text-foreground">{item.label}</strong>
                          <span className="text-[10px] font-semibold text-primary">Abrir →</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer — Always offers Back, Help, Pause/Support, and Primary Next */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                {state.step > 0 && state.step < 6 && (
                  <Button type="button" variant="outline" size="sm" onClick={handleBack}>
                    <ArrowLeft className="h-3.5 w-3.5" /> Voltar
                  </Button>
                )}
                {state.step === 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowExplanation((v) => !v)}>
                    <HelpCircle className="h-3.5 w-3.5" /> {showExplanation ? 'Ocultar explicação' : 'Ver explicação'}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    handlePauseForLater();
                    onNavigate(viewForModule, 'chat');
                  }}
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Tirar dúvida no chat
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    handlePauseForLater();
                    onNavigate('support');
                  }}
                >
                  <LifeBuoy className="h-3.5 w-3.5" /> Falar com suporte
                </Button>
              </div>

              <div className="flex items-center gap-2">
                {state.step < 6 && (
                  <Button type="button" variant="ghost" size="sm" onClick={handlePauseForLater}>
                    Fazer depois
                  </Button>
                )}
                {state.step > 0 && state.step < 5 && (
                  <Button type="button" size="sm" onClick={handleNext}>
                    Continuar <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                )}
                {state.step === 6 && (
                  <Button type="button" size="sm" onClick={() => setOpenSafe(false)}>
                    <Check className="h-3.5 w-3.5" /> Abrir meu painel
                  </Button>
                )}
              </div>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

