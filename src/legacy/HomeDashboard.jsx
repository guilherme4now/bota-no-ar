import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, CalendarDays, MessageCircle, Settings2, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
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
  protege: { label: 'Atentai Protege', icon: ShieldCheck, view: 'protege', prompt: '' },
};
export default function HomeDashboard({ profile, activeMembership, onNavigate, enabledModuleKeys = [], tokenBalance, tokenLoading, pendingPlan, userId, onUsageChange, onStartTour }) {
  const available = [...['wallet', 'scale'].filter(key => enabledModuleKeys.includes(key)), 'protege'];
  const [context, setContext] = useState(() => pendingPlan === 'scale' && available.includes('scale') ? 'scale' : available[0]);
  const current = available.includes(context) ? context : available[0];
  const displayName = profile?.display_name || profile?.email?.split('@')[0] || 'você';
  const manager = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  const [showAll, setShowAll] = useState(false);
  const guideKey = `atentai:quickstart:hidden:${userId || 'guest'}`;
  const [hideGuide, setHideGuide] = useState(() => {
    try { return localStorage.getItem(guideKey) === '1'; } catch { return false; }
  });
  const toggleGuide = (next) => {
    setHideGuide(next);
    try { localStorage.setItem(guideKey, next ? '1' : '0'); } catch { /* ignore */ }
  };
  const areaName = current === 'wallet' ? 'Bolso' : current === 'scale' ? 'Escala' : 'Protege';
  const goalKeys = current === 'wallet' ? ['transactions', 'shopping', 'dashboard', 'whatsapp'] : current === 'scale' ? ['overview', 'planning', 'requests', 'vacations'] : ['scams', 'assets', 'central:policy', 'emergency'];
  const goals = current === 'scale' && !manager ? [{key:'my-shifts',label:'Meus turnos'},{key:'my-requests',label:'Minhas solicitações'}] : moduleAreas[areaName].filter(area => goalKeys.includes(area.key));

  const setupStep = current === 'scale'
    ? { title: 'Configurar sua Escala 5x2', desc: 'Defina segmento, turnos e equipe em 5 minutos', targetView: 'scale', targetSection: 'planning' }
    : current === 'wallet'
    ? { title: 'Lançar 1º gasto ou importar CSV', desc: 'Organize seu mês e veja onde economizar', targetView: 'bolso', targetSection: 'transactions' }
    : { title: 'Fazer Diagnóstico Patrimonial', desc: 'Descubra seus pontos de proteção em 2 min', targetView: 'protege', targetSection: 'diagnosis' };

  return <div className="workspace-home">
    <div className="workspace-home-meta"><span>{activeMembership?.companies?.name || 'Meu espaço'}</span><div className="flex items-center gap-1">{onStartTour && <Button variant="ghost" size="sm" onClick={onStartTour}><Sparkles size={13} className="mr-1 text-primary"/>Tour guiado</Button>}<Button variant="ghost" size="sm" onClick={() => onNavigate('tokens')}>{tokenLoading ? 'Atualizando uso…' : tokenBalance == null ? 'Meu plano e uso' : `Uso de IA: ${Number(tokenBalance.balance_tokens ?? 0).toLocaleString('pt-BR')} disponíveis`}</Button></div></div>
    <header className="workspace-home-heading"><img src="/favicon.png" alt="Atentai" width="40" height="40"/><div><h1>Oi, {displayName}. O que vamos organizar hoje?</h1><p className="text-sm text-muted-foreground mt-0.5">Escolha abaixo se quer falar de finanças pessoais, escala da equipe ou proteção patrimonial.</p></div></header>
    <div className="workspace-contexts" aria-label="Assunto da conversa">{available.map(key => { const item = CONTEXTS[key]; const Icon = item.icon; return <Button key={key} variant="ghost" className={cn('workspace-context', current === key && 'is-active')} aria-pressed={current === key} onClick={() => setContext(key)}><Icon size={16}/>{item.label}</Button>; })}</div>

    {/* Guia Visual "Por onde começar?" em 3 passos simples */}
    {hideGuide ? (
      <div className="flex justify-center my-2" data-tour="home-quickstart">
        <Button variant="ghost" size="sm" onClick={() => toggleGuide(false)}>
          <Sparkles size={13} className="mr-1.5 text-primary" /> Mostrar guia rápido de início (3 passos)
        </Button>
      </div>
    ) : (
      <section data-tour="home-quickstart" className="my-3 rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="module-kicker">Comece em 3 passos · Super fácil</span>
            <h3 className="text-sm font-bold text-foreground">Como configurar o {CONTEXTS[current].label}</h3>
          </div>
          <div className="flex items-center gap-2">
            {onStartTour && (
              <Button type="button" variant="outline" size="sm" onClick={onStartTour}>
                <Sparkles size={13} className="mr-1 text-primary" /> Ver tour interativo
              </Button>
            )}
            <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => toggleGuide(true)}>
              Ocultar
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigate(CONTEXTS[current].view, 'whatsapp')}
            className="flex flex-col items-start gap-1.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-primary"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
              <MessageCircle size={14} /> Passo 1 · WhatsApp
            </span>
            <strong className="text-xs font-semibold text-foreground">Conectar pelo QR Code</strong>
            <small className="text-[11px] leading-snug text-muted-foreground">Use tudo direto no WhatsApp em 30 segundos.</small>
          </button>

          <button
            type="button"
            onClick={() => onNavigate(setupStep.targetView, setupStep.targetSection)}
            className="flex flex-col items-start gap-1.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-primary"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
              <Settings2 size={14} /> Passo 2 · Configurar
            </span>
            <strong className="text-xs font-semibold text-foreground">{setupStep.title}</strong>
            <small className="text-[11px] leading-snug text-muted-foreground">{setupStep.desc}</small>
          </button>

          <button
            type="button"
            onClick={() => {
              if (current === 'protege') onNavigate('protege');
              else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus();
            }}
            className="flex flex-col items-start gap-1.5 rounded-xl border border-border bg-background p-3 text-left transition hover:border-primary"
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
              <Sparkles size={14} /> Passo 3 · Conversar
            </span>
            <strong className="text-xs font-semibold text-foreground">Falar com seu Consultor IA</strong>
            <small className="text-[11px] leading-snug text-muted-foreground">Peça análises, dicas e ajustes em linguagem simples.</small>
          </button>
        </div>
      </section>
    )}

    <ModuleIntroduction key={`${userId}-${current}-${activeMembership?.company_id}`} userId={userId} moduleKey={current} {...(activeMembership ? { activeOrg: activeMembership } : {})}/>
    <nav className="workspace-goals" aria-label={`Objetivos ${areaName}`}>{goals.map(goal => <Button key={goal.key} variant="outline" onClick={() => onNavigate(CONTEXTS[current].view, goal.key)}>{goal.label}<ArrowUpRight size={14}/></Button>)}</nav>
    <div data-tour="home-chat">
    {current === 'protege' ? <section className="workspace-protege-preview"><Button variant="outline" onClick={() => onNavigate('protege')}><ShieldCheck size={16}/>Abrir minha proteção<ArrowUpRight size={16}/></Button><p>Prevenção de golpes, bens e seguros. Orientações educativas, sem garantia de proteção. O chat livre com IA e o WhatsApp real do Protege ainda não estão disponíveis.</p></section> : <>
      <Suspense fallback={<p className="loading-text" role="status">Preparando sua conversa…</p>}><AgentModule key={`${current}-${activeMembership?.company_id}`} activeOrg={activeMembership} compact initialContext={current === 'scale' ? 'escala' : 'bolso'} onNavigate={onNavigate} onReply={onUsageChange}/></Suspense>
    </>}
    </div>
    <WorkspaceSnapshot key={`${current}-${userId}-${activeMembership?.company_id}`} moduleKey={current} userId={userId} companyId={activeMembership?.company_id} manager={manager}/>
    {available.length > 1 && <section className="workspace-all-snapshots"><Button variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Recolher visão dos módulos' : 'Visão dos meus outros módulos'}</Button>{showAll && available.filter(key => key !== current).map(key => <WorkspaceSnapshot key={`${key}-${userId}-${activeMembership?.company_id}`} moduleKey={key} userId={userId} companyId={activeMembership?.company_id} manager={manager}/>)}</section>}
    <WorkspaceCheckIn key={`${userId}-${current}`} userId={userId} moduleKey={current} onTalk={() => { if (current === 'protege') onNavigate('protege'); else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus(); }}/>
  </div>;
}
