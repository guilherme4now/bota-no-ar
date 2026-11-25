import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, CalendarDays, ShieldCheck, Wallet } from 'lucide-react';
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
export default function HomeDashboard({ profile, activeMembership, onNavigate, enabledModuleKeys = [], tokenBalance, tokenLoading, pendingPlan, userId, onUsageChange }) {
  const available = [...['wallet', 'scale'].filter(key => enabledModuleKeys.includes(key)), 'protege'];
  const [context, setContext] = useState(() => pendingPlan === 'scale' && available.includes('scale') ? 'scale' : available[0]);
  const current = available.includes(context) ? context : available[0];
  const displayName = profile?.display_name || profile?.email?.split('@')[0] || 'você';
  const manager = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  const [showAll, setShowAll] = useState(false);
  const areaName = current === 'wallet' ? 'Bolso' : current === 'scale' ? 'Escala' : 'Protege';
  const goalKeys = current === 'wallet' ? ['transactions', 'shopping', 'dashboard', 'whatsapp'] : current === 'scale' ? ['overview', 'planning', 'requests', 'vacations'] : ['scams', 'assets', 'central:policy', 'emergency'];
  const goals = current === 'scale' && !manager ? [{key:'my-shifts',label:'Meus turnos'},{key:'my-requests',label:'Minhas solicitações'}] : moduleAreas[areaName].filter(area => goalKeys.includes(area.key));
  return <div className="workspace-home">
    <div className="workspace-home-meta"><span>{activeMembership?.companies?.name || 'Meu espaço'}</span><Button variant="ghost" size="sm" onClick={() => onNavigate('tokens')}>{tokenLoading ? 'Atualizando uso…' : tokenBalance == null ? 'Meu plano e uso' : `Uso de IA: ${Number(tokenBalance.balance_tokens ?? 0).toLocaleString('pt-BR')} disponíveis`}</Button></div>
    <header className="workspace-home-heading"><img src="/favicon.png" alt="Atentai" width="40" height="40"/><div><h1>Oi, {displayName}. O que vamos organizar hoje?</h1><p className="text-sm text-muted-foreground mt-0.5">Escolha abaixo se quer falar de finanças pessoais, escala da equipe ou proteção patrimonial.</p></div></header>
    <div className="workspace-contexts" aria-label="Assunto da conversa">{available.map(key => { const item = CONTEXTS[key]; const Icon = item.icon; return <Button key={key} variant="ghost" className={cn('workspace-context', current === key && 'is-active')} aria-pressed={current === key} onClick={() => setContext(key)}><Icon size={16}/>{item.label}</Button>; })}</div>
    <ModuleIntroduction key={`${userId}-${current}-${activeMembership?.company_id}`} userId={userId} moduleKey={current} {...(activeMembership ? { activeOrg: activeMembership } : {})}/>
    <nav className="workspace-goals" aria-label={`Objetivos ${areaName}`}>{goals.map(goal => <Button key={goal.key} variant="outline" onClick={() => onNavigate(CONTEXTS[current].view, goal.key)}>{goal.label}<ArrowUpRight size={14}/></Button>)}</nav>
    {current === 'protege' ? <section className="workspace-protege-preview"><Button variant="outline" onClick={() => onNavigate('protege')}><ShieldCheck size={16}/>Abrir minha proteção<ArrowUpRight size={16}/></Button><p>Prevenção de golpes, bens e seguros. Orientações educativas, sem garantia de proteção. O chat livre com IA e o WhatsApp real do Protege ainda não estão disponíveis.</p></section> : <>
      <Suspense fallback={<p className="loading-text" role="status">Preparando sua conversa…</p>}><AgentModule key={`${current}-${activeMembership?.company_id}`} activeOrg={activeMembership} compact initialContext={current === 'scale' ? 'escala' : 'bolso'} onNavigate={onNavigate} onReply={onUsageChange}/></Suspense>
    </>}
    <WorkspaceSnapshot key={`${current}-${userId}-${activeMembership?.company_id}`} moduleKey={current} userId={userId} companyId={activeMembership?.company_id} manager={manager}/>
    {available.length > 1 && <section className="workspace-all-snapshots"><Button variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Recolher visão dos módulos' : 'Visão dos meus outros módulos'}</Button>{showAll && available.filter(key => key !== current).map(key => <WorkspaceSnapshot key={`${key}-${userId}-${activeMembership?.company_id}`} moduleKey={key} userId={userId} companyId={activeMembership?.company_id} manager={manager}/>)}</section>}
    <WorkspaceCheckIn key={`${userId}-${current}`} userId={userId} moduleKey={current} onTalk={() => { if (current === 'protege') onNavigate('protege'); else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus(); }}/>
  </div>;
}
