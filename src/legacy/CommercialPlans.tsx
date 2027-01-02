import { useCallback, useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Wallet, CalendarDays, ShieldCheck, FileText, Layers, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getPublicCommercialCatalog } from '@/lib/billing/commercial-catalog.functions';
import { availableBillingInterval, formatCommercialMoney, MODULES, type BillingInterval, type PublicCommercialPlan } from '@/lib/billing/commercial-catalog';

export function useCommercialCatalog() {
  const fetchCatalog=useServerFn(getPublicCommercialCatalog);
  const [data,setData]=useState<Awaited<ReturnType<typeof getPublicCommercialCatalog>>|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const latestRequest=useRef(0);
  const refresh=useCallback(async()=>{
    const id=++latestRequest.current;
    setError('');
    try{const next=await fetchCatalog();if(id===latestRequest.current)setData(next);}
    catch {if(id===latestRequest.current){setError('Não foi possível consultar os preços atualizados.');setData(null);}}
    finally{if(id===latestRequest.current)setLoading(false);}
  },[fetchCatalog]);
  useEffect(()=>{
    void refresh();
    const refreshVisible=()=>{if(document.visibilityState==='visible')void refresh();};
    const interval=window.setInterval(refreshVisible,120_000);
    const focus=refreshVisible;
    window.addEventListener('focus',focus);
    return()=>{window.clearInterval(interval);window.removeEventListener('focus',focus);latestRequest.current++;};
  },[refresh]);
  return {data,error,loading,refresh};
}
const features:Record<string,string[]>={
  wallet:['Controle de gastos por texto ou áudio','Categorias, metas e reserva de emergência','Orçamentos mensais','WhatsApp após conexão','Relatórios e resumos'],
  scale:['Escalas mensais e semanais','Estimativas de horas extras e alertas de jornada','Calendário, férias, cadastro da equipe','Turnos por ramo de negócio','Orientação sobre reforma tributária conforme créditos'],
  protege:['Diagnóstico de proteção patrimonial','Cofre privado de bens e documentos','Guias antigolpe e plano de emergência','Área pessoal isolada da empresa'],
  facil:['Orientação para formalização','Emissão de NFS-e conforme disponibilidade da integração'],
};
const icons={wallet:Wallet,scale:CalendarDays,protege:ShieldCheck,facil:FileText};
const signUpKeys=new Set(['wallet','scale','protege','combo','combo_total']);

export function CommercialPrice({plan,interval}:{plan:PublicCommercialPlan;interval:BillingInterval}) {
  const offer=interval==='month'?plan.monthly:plan.annual;
  if(!offer)return <p className="text-sm text-muted-foreground">Não oferecido neste período.</p>;
  return <div className="space-y-1">
    {offer.priceCents<offer.baseCents&&<p className="text-sm text-muted-foreground"><s>{formatCommercialMoney(offer.baseCents)}</s> · {offer.promotionName}</p>}
    <div className="flex flex-wrap items-baseline gap-1"><strong className="text-2xl font-semibold tabular-nums">{formatCommercialMoney(offer.priceCents)}</strong><span className="text-sm text-muted-foreground">/{interval==='month'?'mês':'ano'}</span></div>
  </div>;
}

export default function PublicCommercialPlans({onAuth}:{onAuth:(mode:string,plan?:string)=>void}) {
  const catalog=useCommercialCatalog();
  const [preferredInterval,setInterval]=useState<BillingInterval>('month');
  const plans=catalog.data?.plans??[];
  const interval=availableBillingInterval(plans,preferredInterval);
  const hasMonthly=plans.some(p=>p.monthly!==null);
  const hasAnnual=plans.some(p=>p.annual!==null);
  const shown=plans.filter(p=>interval==='month'?p.monthly!==null:p.annual!==null);
  return <section className="public-section" id="planos" aria-label="Planos do Atentaí">
    <div className="section-label">Planos</div><h2>Escolha o plano ideal para você</h2>
    <p className="section-sub">Escolha por necessidade. A utilização de IA depende do saldo de créditos da conta. Quando habilitado, o pagamento é por período, sem renovação automática.</p>
    {catalog.loading?<p role="status">Consultando planos…</p>:catalog.error?<div role="alert" className="space-y-2"><p>{catalog.error}</p><Button variant="outline" onClick={()=>void catalog.refresh()}>Tentar novamente</Button></div>:<>
      {catalog.data?.referenceOnly&&<p className="text-sm text-muted-foreground">Valores de referência durante a configuração comercial.</p>}
      {catalog.data&&!catalog.data.checkoutReady&&<p className="text-sm text-muted-foreground">Conheça os módulos durante a homologação. Assinaturas pagas ainda não estão disponíveis.</p>}
      {hasAnnual&&<div className="flex justify-center gap-2 my-4" aria-label="Período da assinatura"><Button variant={interval==='month'?'default':'outline'} aria-pressed={interval==='month'} disabled={!hasMonthly} onClick={()=>setInterval('month')}>Mensal</Button><Button variant={interval==='year'?'default':'outline'} aria-pressed={interval==='year'} onClick={()=>setInterval('year')}>Anual</Button></div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 max-w-[1080px] mx-auto">{shown.map(p=>{
        const PlanIcon=p.modules.length===1?icons[p.modules[0]!] : Layers;
        const highlights=p.modules.length===1?features[p.modules[0]!]??[]:[...p.modules.map(m=>'Inclui '+MODULES[m]),...(p.modules.includes('scale')?['Reforma Tributária inclusa na Escala 5x2']:[]),...(p.modules.includes('facil')?['NFS-e conforme habilitação e integração fiscal']:[])];
        return <article key={p.key} className={`pricing-card ${p.key==='scale'?'featured':''}`}>
          <div className="pricing-header"><span className="pricing-icon"><PlanIcon size={24}/></span><h3>{p.name}</h3></div>
          <CommercialPrice plan={p} interval={interval}/><p className="text-sm text-muted-foreground">{p.description}</p>
          <ul className="pricing-features">{highlights.map(f=><li key={f}><Check size={16}/>{f}</li>)}</ul>
          <button className="pricing-cta" onClick={()=>onAuth('signup',signUpKeys.has(p.key)?p.key:undefined)}>{catalog.data?.checkoutReady?(signUpKeys.has(p.key)?'Criar conta e escolher':'Criar conta para contratar'):'Conhecer o módulo'}</button>
        </article>;
      })}</div>
      {shown.length===0&&<p role="status">Nenhum plano disponível para este período.</p>}
    </>}
  </section>;
}
