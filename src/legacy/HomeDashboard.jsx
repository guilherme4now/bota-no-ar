import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, CalendarDays, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import ModuleIntroduction from './ModuleIntroduction';
import { IntroductionPreview } from './IntroductionPreview';
import WorkspaceCheckIn from './WorkspaceCheckIn';
const AgentModule = lazy(() => import('./AgentModule'));
const CONTEXTS = {
  wallet: { label: 'Bolso', icon: Wallet, view: 'bolso', prompt: 'Me ajude a organizar meus gastos e assinaturas.' },
  scale: { label: 'Escala 5x2', icon: CalendarDays, view: 'scale', prompt: 'Me dá um resumo sobre a escala 5x2.' },
  protege: { label: 'Protege', icon: ShieldCheck, view: 'protege', prompt: '' },
};
export default function HomeDashboard({ profile, activeMembership, onNavigate, enabledModuleKeys = [], tokenBalance, tokenLoading, pendingPlan, userId, onUsageChange }) {
  const available = [...['wallet', 'scale'].filter(key => enabledModuleKeys.includes(key)), 'protege'];
  const [context, setContext] = useState(() => pendingPlan === 'scale' && available.includes('scale') ? 'scale' : available[0]);
  const current = available.includes(context) ? context : available[0];
  const displayName = profile?.display_name || profile?.email?.split('@')[0] || 'você';
  return <div className="workspace-home">
    <div className="workspace-home-meta"><span>{activeMembership?.companies?.name || 'Meu espaço'}</span><Button variant="ghost" size="sm" onClick={() => onNavigate('tokens')}>{tokenLoading ? 'Consultando tokens…' : tokenBalance == null ? 'Consultar saldo de tokens' : `${Number(tokenBalance.balance_tokens ?? 0).toLocaleString('pt-BR')} tokens`}</Button></div>
    <header className="workspace-home-heading"><img src="/favicon.png" alt="Atentai" width="40" height="40"/><h1>Oi, {displayName}. O que vamos organizar hoje?</h1></header>
    <div className="workspace-contexts" aria-label="Assunto da conversa">{available.map(key => { const item = CONTEXTS[key]; const Icon = item.icon; return <Button key={key} variant="ghost" className={cn('workspace-context', current === key && 'is-active')} aria-pressed={current === key} onClick={() => setContext(key)}><Icon size={16}/>{item.label}</Button>; })}</div>
    <ModuleIntroduction key={`${userId}-${current}-${activeMembership?.company_id}`} userId={userId} moduleKey={current} {...(activeMembership ? { activeOrg: activeMembership } : {})}/>
    {current === 'protege' ? <section className="workspace-protege-preview"><h2>Seu cuidado começa aqui</h2><IntroductionPreview moduleKey="protege" onSeen={() => {}}/><Button variant="outline" onClick={() => onNavigate('protege')}><ShieldCheck size={16}/>Abrir minha proteção<ArrowUpRight size={16}/></Button><p>Esta conversa é demonstrativa. O WhatsApp do Protege ainda não envia mensagens reais.</p></section> : <>
      <Suspense fallback={<p className="loading-text" role="status">Preparando sua conversa…</p>}><AgentModule key={`${current}-${activeMembership?.company_id}`} activeOrg={activeMembership} compact initialContext={current === 'scale' ? 'escala' : 'bolso'} onNavigate={onNavigate} onReply={onUsageChange}/></Suspense>
    </>}
    <WorkspaceCheckIn key={`${userId}-${current}`} userId={userId} moduleKey={current} onTalk={() => { if (current === 'protege') onNavigate('protege'); else document.querySelector('.workspace-home input[aria-label="Mensagem ao assistente"]')?.focus(); }}/>
  </div>;
}
