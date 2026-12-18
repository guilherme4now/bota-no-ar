import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, CalendarDays, FileText, MessageCircle, Send, Settings2, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import ModuleIntroduction from './ModuleIntroduction';
import WorkspaceCheckIn from './WorkspaceCheckIn';
import WorkspaceSnapshot from './WorkspaceSnapshot';
import { moduleAreas } from '@/lib/module-destinations';
const AgentModule = lazy(() => import('./AgentModule'));
const CONTEXTS = {
  wallet: { label: 'Atentai no Bolso', icon: Wallet, view: 'bolso', prompt: 'Me ajude a organizar meus gastos e assinaturas.' },
  scale: { label: 'Atentai Escala 5x2', icon: CalendarDays, view: 'scale', prompt: 'Me dá um resumo sobre a escala 5x2.' },
  nfse: { label: 'Emita NF · Em breve', icon: FileText, view: 'nfse', prompt: '' },
  protege: { label: 'Atentai Protege', icon: ShieldCheck, view: 'protege', prompt: '' },
};

function HomeNfseWhatsappSim({ onOpenModule }) {
  const [input, setInput] = useState('Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva');
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'agent',
      text: 'Olá! Em breve você poderá emitir NFS-e Nacional direto pelo WhatsApp sem precisar falar o CNPJ do cliente — só dizer o nome, valor e serviço (simulação sem valor fiscal).',
    },
  ]);
  const [count, setCount] = useState(0);

  function simulate(rawText) {
    const text = (rawText ?? input).trim();
    if (!text) return;
    const valMatch = text.match(/R\$\s*([\d.,]+)/i) || text.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
    const parsedVal = valMatch?.[1] ? Number(valMatch[1].replace(/\./g, '').replace(',', '.')) : 450;
    const formatted = (Number.isFinite(parsedVal) && parsedVal > 0 ? parsedVal : 450).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
    const nextNum = 202600042 + count;
    setCount((c) => c + 1);
    setMessages((prev) => [
      ...prev,
      { id: prev.length + 1, sender: 'user', text },
      {
        id: prev.length + 2,
        sender: 'agent',
        text: `[SIMULAÇÃO] NFS-e #${nextNum} autorizada (${formatted} · cód. 010701). PDF DANFSe e XML prontos para envio ao cliente no WhatsApp.`,
      },
    ]);
    if (rawText === undefined) setInput('');
  }

  return (
    <section className="space-y-3" aria-label="Simulação de emissão de NF pelo WhatsApp">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <strong className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <MessageCircle size={15} className="text-primary" />
            Emita NF através do WhatsApp
            <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[10px] font-semibold">Em breve · Simulação</span>
          </strong>
          <p className="text-xs text-muted-foreground m-0">
            Experimente como funcionará a emissão de NFS-e Nacional pelo chat (nenhuma nota real é emitida).
          </p>
        </div>
        <Button size="sm" variant="outline" className="shrink-0" onClick={onOpenModule}>
          <FileText size={14} className="mr-1.5" />
          Abrir painel NFS-e
          <ArrowUpRight size={13} className="ml-1" />
        </Button>
      </div>

      <div className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2 max-h-52 overflow-y-auto" role="log" aria-live="polite">
        {messages.map((m) => (
          <div
            key={m.id}
            className={
              m.sender === 'user'
                ? 'ml-auto max-w-[85%] rounded-xl bg-primary text-primary-foreground px-3 py-2 text-xs'
                : 'mr-auto max-w-[90%] rounded-xl bg-card border border-border/60 text-foreground px-3 py-2 text-xs'
            }
          >
            {m.text}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground transition"
          onClick={() => simulate('Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva')}
        >
          Exemplo: R$ 450,00 manutenção
        </button>
        <button
          type="button"
          className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground transition"
          onClick={() => simulate('Emitir NF de R$ 1.200,00 para Padaria Sol por consultoria mensal')}
        >
          Exemplo: R$ 1.200,00 consultoria
        </button>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          simulate();
        }}
      >
        <input
          aria-label="Mensagem de simulação de NF no WhatsApp"
          className="flex-1 min-w-0 text-xs"
          placeholder="Digite o valor, cliente e serviço para simular…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <Button type="submit" size="sm">
          <Send size={13} className="mr-1" /> Simular
        </Button>
      </form>
    </section>
  );
}

export default function HomeDashboard({ profile, activeMembership, onNavigate, enabledModuleKeys = [], tokenBalance, tokenLoading, pendingPlan, userId, onUsageChange, onStartTour }) {
  const available = [...['wallet', 'scale'].filter(key => enabledModuleKeys.includes(key)), 'nfse', 'protege'];
  const [context, setContext] = useState(() => pendingPlan === 'scale' && available.includes('scale') ? 'scale' : available[0]);
  const current = available.includes(context) ? context : available[0];
  const displayName = profile?.display_name || profile?.email?.split('@')[0] || 'você';
  const manager = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  const [showAll, setShowAll] = useState(false);
  const guideKey = `atentai:quickstart:open:${userId || 'guest'}`;
  const [showGuide, setShowGuide] = useState(() => {
    try { return localStorage.getItem(guideKey) === '1'; } catch { return false; }
  });
  const toggleGuide = (next) => {
    setShowGuide(next);
    try { localStorage.setItem(guideKey, next ? '1' : '0'); } catch { /* ignore */ }
  };
  const areaName = current === 'wallet' ? 'Bolso' : current === 'scale' ? 'Escala' : current === 'nfse' ? 'NFSe' : 'Protege';
  const goalKeys = current === 'wallet'
    ? ['transactions', 'shopping', 'dashboard', 'whatsapp']
    : current === 'scale'
    ? ['planning', 'results', 'crm', 'requests']
    : current === 'nfse'
    ? ['simulation', 'issue', 'invoices', 'config']
    : ['scams', 'assets', 'central:policy', 'emergency'];
  const goals = current === 'scale' && !manager ? [{ key: 'my-shifts', label: 'Meus turnos' }, { key: 'my-requests', label: 'Minhas solicitações' }] : moduleAreas[areaName].filter(area => goalKeys.includes(area.key));

  const setupStep = current === 'scale'
    ? { title: 'Configurar sua Escala 5x2', desc: 'Defina segmento, turnos e equipe em 5 minutos', targetView: 'scale', targetSection: 'planning' }
    : current === 'wallet'
    ? { title: 'Lançar 1º gasto ou importar CSV', desc: 'Organize seu mês e veja onde economizar', targetView: 'bolso', targetSection: 'transactions' }
    : current === 'nfse'
    ? { title: 'Configurar CNPJ e Certificado A1', desc: 'Prepare sua empresa para emitir NFS-e Nacional', targetView: 'nfse', targetSection: 'config' }
    : { title: 'Fazer Diagnóstico Patrimonial', desc: 'Descubra seus pontos de proteção em 2 min', targetView: 'protege', targetSection: 'diagnosis' };

  return (
    <div className="workspace-home mx-auto max-w-3xl space-y-7 py-2">
      {/* Barra discreta de contexto organizacional e saldo */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground/75 truncate">
          {activeMembership?.companies?.name || 'Meu espaço'}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => toggleGuide(!showGuide)}
            data-tour="home-quickstart"
          >
            <Sparkles size={13} className="mr-1 text-primary" />
            {showGuide ? 'Ocultar guia' : 'Primeiros passos'}
          </Button>
          {onStartTour && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onStartTour}
            >
              Tour
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-xs tabular-nums text-muted-foreground hover:text-foreground"
            onClick={() => onNavigate('tokens')}
          >
            {tokenLoading
              ? 'Atualizando uso…'
              : tokenBalance == null
              ? 'Plano e uso'
              : `${Number(tokenBalance.balance_tokens ?? 0).toLocaleString('pt-BR')} tokens`}
          </Button>
        </div>
      </div>

      {/* Saudação editorial + seletor limpo de módulo */}
      <header className="flex flex-col items-center text-center gap-5 pt-2">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground m-0">
            Oi, {displayName}. O que importa agora?
          </h1>
          <p className="text-sm text-muted-foreground m-0">
            Seus números essenciais e seu assistente no mesmo lugar.
          </p>
        </div>

        <div
          className="inline-flex flex-wrap items-center justify-center gap-1 rounded-full border border-border/80 bg-muted/50 p-1"
          role="group"
          aria-label="Assunto da conversa"
        >
          {available.map((key) => {
            const item = CONTEXTS[key];
            const Icon = item.icon;
            const active = current === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setContext(key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition',
                  active
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon size={14} className={active ? 'text-primary' : undefined} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Guia rápido recolhível sob demanda */}
      {showGuide && (
        <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[var(--shadow-subtle)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground m-0">Primeiros passos · {CONTEXTS[current].label}</h3>
              <p className="text-xs text-muted-foreground m-0 mt-0.5">Configure o essencial em poucos minutos.</p>
            </div>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => toggleGuide(false)}
            >
              Fechar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate(CONTEXTS[current].view, current === 'nfse' ? 'simulation' : 'whatsapp')}
              className="flex flex-col items-start gap-1 rounded-xl border border-border/70 bg-background/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-background"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                <MessageCircle size={14} /> 1. WhatsApp
              </span>
              <strong className="text-xs font-semibold text-foreground">{current === 'nfse' ? 'Simular NF no WhatsApp' : 'Conectar pelo QR Code'}</strong>
              <small className="text-[11px] leading-snug text-muted-foreground">{current === 'nfse' ? 'Teste a emissão de NFS-e pelo chat.' : 'Use direto no WhatsApp em 30 segundos.'}</small>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(setupStep.targetView, setupStep.targetSection)}
              className="flex flex-col items-start gap-1 rounded-xl border border-border/70 bg-background/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-background"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                <Settings2 size={14} /> 2. Configurar
              </span>
              <strong className="text-xs font-semibold text-foreground">{setupStep.title}</strong>
              <small className="text-[11px] leading-snug text-muted-foreground">{setupStep.desc}</small>
            </button>

            <button
              type="button"
              onClick={() => {
                if (current === 'protege') onNavigate('protege');
                else if (current === 'nfse') document.querySelector('.workspace-home input[aria-label="Mensagem de simulação de NF no WhatsApp"]')?.focus();
                else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus();
              }}
              className="flex flex-col items-start gap-1 rounded-xl border border-border/70 bg-background/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-background"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                <Sparkles size={14} /> 3. Conversar
              </span>
              <strong className="text-xs font-semibold text-foreground">Falar com seu Consultor IA</strong>
              <small className="text-[11px] leading-snug text-muted-foreground">Peça análises e ajustes em linguagem simples.</small>
            </button>
          </div>
        </section>
      )}

      {/* 1. O que importa primeiro: resumo factual em destaque */}
      {current !== 'nfse' && (
        <WorkspaceSnapshot
          key={`${current}-${userId}-${activeMembership?.company_id}`}
          moduleKey={current}
          userId={userId}
          companyId={activeMembership?.company_id}
          manager={manager}
        />
      )}

      {/* 2. Ação principal: Assistente IA, Simulador NFS-e WhatsApp ou Protege */}
      <div data-tour="home-chat" className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-[var(--shadow-subtle)]">
        {current === 'nfse' ? (
          <HomeNfseWhatsappSim onOpenModule={() => onNavigate('nfse', 'simulation')} />
        ) : current === 'protege' ? (
          <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-1">
            <div className="space-y-1">
              <strong className="text-sm font-semibold text-foreground block">Atentai Protege · Espaço privado</strong>
              <p className="text-xs text-muted-foreground leading-relaxed m-0">
                Prevenção de golpes, bens e documentos protegidos em espaço separado. Orientações educativas, sem garantia de cobertura.
              </p>
            </div>
            <Button size="sm" className="shrink-0 w-full sm:w-auto" onClick={() => onNavigate('protege')}>
              <ShieldCheck size={15} className="mr-1.5" />
              Abrir minha proteção
              <ArrowUpRight size={14} className="ml-1" />
            </Button>
          </section>
        ) : (
          <Suspense fallback={<p className="loading-text" role="status">Preparando sua conversa…</p>}>
            <AgentModule
              key={`${current}-${activeMembership?.company_id}`}
              activeOrg={activeMembership}
              compact
              initialContext={current === 'scale' ? 'escala' : 'bolso'}
              onNavigate={onNavigate}
              onReply={onUsageChange}
            />
          </Suspense>
        )}
      </div>

      <section className="space-y-3" aria-label={`Atalhos ${areaName}`}>
        <h2 className="text-sm font-semibold text-foreground">O que você quer fazer?</h2>
      <nav className="grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label={`Objetivos ${areaName}`}>
        {goals.map((goal) => (
          <button
            key={goal.key}
            type="button"
            onClick={() => onNavigate(CONTEXTS[current].view, goal.key)}
            className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 min-h-12 text-sm font-medium text-left text-foreground transition hover:border-primary/40 hover:bg-muted/30"
          >
            <span>{goal.label}</span>
            <ArrowUpRight size={13} className="text-muted-foreground transition group-hover:text-primary" />
          </button>
        ))}
      </nav>
      </section>

      {/* Controles secundários discretos */}
      <div className="border-t border-border/60 pt-5 space-y-4">
        {available.length > 1 ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                aria-expanded={showAll}
                onClick={() => setShowAll(!showAll)}
              >
                {showAll ? 'Recolher outros módulos' : 'Ver resumo dos outros módulos'}
              </Button>
              {current !== 'nfse' && (
                <ModuleIntroduction
                  key={`${userId}-${current}-${activeMembership?.company_id}`}
                  userId={userId}
                  moduleKey={current}
                  {...(activeMembership ? { activeOrg: activeMembership } : {})}
                />
              )}
            </div>
            {showAll && (
              <div className="grid grid-cols-1 gap-4">
                {available
                  .filter((key) => key !== current && key !== 'nfse')
                  .map((key) => (
                    <WorkspaceSnapshot
                      key={`${key}-${userId}-${activeMembership?.company_id}`}
                      moduleKey={key}
                      userId={userId}
                      companyId={activeMembership?.company_id}
                      manager={manager}
                    />
                  ))}
              </div>
            )}
          </section>
        ) : current !== 'nfse' ? (
          <ModuleIntroduction
            key={`${userId}-${current}-${activeMembership?.company_id}`}
            userId={userId}
            moduleKey={current}
            {...(activeMembership ? { activeOrg: activeMembership } : {})}
          />
        ) : null}

        {current !== 'nfse' && (
          <WorkspaceCheckIn
            key={`${userId}-${current}`}
            userId={userId}
            moduleKey={current}
            onTalk={() => {
              if (current === 'protege') onNavigate('protege');
              else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus();
            }}
          />
        )}
      </div>
    </div>
  );
}
