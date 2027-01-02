import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { Button } from '@/components/ui/button';
import { getAdminCommercialCatalog, saveAdminCommercialCatalog, getAdminCommercialSubscriptions } from '@/lib/billing/commercial-catalog.functions';
import { catalogSchema, formatCommercialMoney, MODULES, moduleKeys, publicCommercialPlans, type CommercialCatalog, type CommercialCampaign, type CommercialPlan } from '@/lib/billing/commercial-catalog';

type AdminState=Awaited<ReturnType<typeof getAdminCommercialCatalog>>;
const ZONE='America/Sao_Paulo';
const inputClass='w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';
// Templates create inactive drafts; pricing and publication remain a global-admin decision.
const comboTemplates: ReadonlyArray<Pick<CommercialPlan,'name'|'description'|'modules'> & {label:string}> = [
  {label:'Pessoal',name:'Atentaí Pessoal',description:'Finanças pessoais e proteção patrimonial em um plano.',modules:['wallet','protege']},
  {label:'Empresa',name:'Atentaí Empresa',description:'Escala 5x2 com Reforma Tributária inclusa, formalização e área fiscal para NFS-e conforme habilitação.',modules:['scale','facil']},
  {label:'Completo',name:'Atentaí Completo',description:'Bolso, Escala 5x2, Protege e Fiscal em uma assinatura.',modules:[...moduleKeys]},
];
const sameModules=(a:CommercialPlan['modules'],b:CommercialPlan['modules'])=>a.length===b.length&&a.every(m=>b.includes(m));

function localDate(iso:string) {
  return Number.isFinite(Date.parse(iso))?formatInTimeZone(iso,ZONE,"yyyy-MM-dd'T'HH:mm"):'';
}
function toIso(value:string) {
  const date=fromZonedTime(value,ZONE);
  return Number.isFinite(date.getTime())?date.toISOString():'';
}

function PriceField({label,cents,onChange}:{label:string;cents:number|null;onChange:(value:number|null)=>void}) {
  return <label className="space-y-1 text-xs font-medium"><span>{label}</span>
    <input className={inputClass} type="number" min="1" max="1000000" step="0.01" placeholder="Não oferecido" defaultValue={cents===null?'':cents/100}
      onChange={e=>onChange(e.target.value===''?null:Math.round(e.target.valueAsNumber*100))}/>
  </label>;
}
export default function PlatformCommercialTab({onDirtyChange}:{onDirtyChange?:(dirty:boolean)=>void} = {}) {
  const read=useServerFn(getAdminCommercialCatalog);
  const save=useServerFn(saveAdminCommercialCatalog);
  const [state,setState]=useState<AdminState|null>(null);
  const [draft,setDraft]=useState<CommercialCatalog|null>(null);
  const [tab,setTab]=useState<'plans'|'campaigns'|'history'|'subscriptions'>('plans');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [review,setReview]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [formKey,setFormKey]=useState(0);
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{const result=await read();setState(result);setDraft(structuredClone(result.catalog));setFormKey(k=>k+1);setReview(false);}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar o catálogo.');}
    finally{setLoading(false);}
  },[read]);
  useEffect(()=>{void load();},[load]);
  const dirty=!!state&&!!draft&&JSON.stringify(state.catalog)!==JSON.stringify(draft);
  const canPublishInitial=!!state?.writable&&state.revision===0;
  const hasPendingPublication=dirty||canPublishInitial;
  useEffect(()=>{onDirtyChange?.(dirty);return()=>onDirtyChange?.(false);},[dirty,onDirtyChange]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const validation=draft?catalogSchema.safeParse(draft):null;
  const changePlan=(key:string,patch:Partial<CommercialPlan>)=>{setReview(false);setDraft(d=>d?{...d,plans:d.plans.map(p=>p.key===key?{...p,...patch}:p)}:d);};
  const changeCampaign=(id:string,patch:Partial<CommercialCampaign>)=>{setReview(false);setDraft(d=>d?{...d,campaigns:d.campaigns.map(c=>c.id===id?{...c,...patch}:c)}:d);};
  const addCombo=(template?:Pick<CommercialPlan,'name'|'description'|'modules'>)=>{
    setReview(false);
    setDraft(d=>{
      if(!d||d.plans.length>=30||(template&&d.plans.some(p=>sameModules(p.modules,template.modules))))return d;
      return {...d,plans:[...d.plans,{key:'combo_'+crypto.randomUUID().replaceAll('-','').slice(0,16),name:template?.name??'Novo combo',description:template?.description??'Escolha os módulos incluídos.',modules:template?[...template.modules]:['wallet','protege'],monthlyCents:null,annualCents:null,active:false}]};
    });
  };
  const newCampaign=(coupon:boolean)=>{
    const now=new Date();
    setReview(false);setDraft(d=>d?{...d,campaigns:[...d.campaigns,{id:crypto.randomUUID(),name:coupon?'Novo cupom':'Nova promoção',plans:[(d.plans.find(p=>p.active)??d.plans[0]!).key],interval:'month',kind:'percentage',value:10,code:coupon?'NOVO_'+crypto.randomUUID().slice(0,8).toUpperCase():null,startsAt:now.toISOString(),endsAt:new Date(now.getTime()+7*86400000).toISOString(),maxUses:null,active:false}]}:d);
  };
  async function publish(){
    if(!draft||!state?.writable||!review||saving||!validation?.success)return;
    setSaving(true);setError('');setNotice('');
    try{
      const result=await save({data:{expectedRevision:state.revision,catalog:validation.data,confirmed:true}});
      setNotice('Catálogo publicado · versão '+result.revision+'. Nenhuma assinatura existente foi alterada.');
      await load();
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível publicar. O rascunho foi preservado.');setReview(false);}
    finally{setSaving(false);}
  }
  if(loading&&!state)return <p role="status" className="py-6 text-sm text-muted-foreground">Carregando catálogo comercial…</p>;
  if(!state||!draft)return <div className="space-y-3"><p role="alert">{error||'Catálogo indisponível.'}</p><Button variant="outline" onClick={()=>void load()}>Tentar novamente</Button></div>;
  const preview=validation?.success?publicCommercialPlans(validation.data,Date.now()):[];
  return <section className="space-y-5 text-foreground" aria-label="Planos e promoções">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-xl font-semibold">Planos e promoções</h3><p className="text-sm text-muted-foreground">Admin Global · {state.revision? 'Versão publicada '+state.revision:'Catálogo inicial'} · novos contratos</p></div>
      <Button variant="outline" size="sm" disabled={loading||saving||dirty} onClick={()=>void load()}>Atualizar</Button>
    </header>
    {!state.writable&&<div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-3 text-sm" role="status"><strong>Banco comercial ainda não habilitado.</strong> Você pode simular as alterações nesta tela. Para publicar, aplique o contrato de dados pelo Lovable.</div>}
    {!state.checkoutReady&&<div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">Mercado Pago em homologação. Alterar o catálogo não gera pagamentos nem modifica assinaturas existentes.</div>}
    {notice&&<p role="status" className="rounded-lg border border-primary/30 p-3 text-sm">{notice}</p>}
    {error&&<p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" aria-label="Situação comercial">
      <div className="rounded-lg border border-border p-3"><span className="text-xs text-muted-foreground">Ofertas no rascunho</span><strong className="block text-xl tabular-nums">{draft.plans.filter(p=>p.active).length}</strong></div>
      <div className="rounded-lg border border-border p-3"><span className="text-xs text-muted-foreground">Campanhas no rascunho</span><strong className="block text-xl tabular-nums">{draft.campaigns.filter(c=>c.active).length}</strong></div>
      <div className="rounded-lg border border-border p-3"><span className="text-xs text-muted-foreground">Cobranças reais</span><strong className="block text-sm">{state.checkoutReady?'Habilitadas no servidor':'Ainda não habilitadas'}</strong></div>
    </div>
    <nav aria-label="Áreas da gestão comercial" className="flex flex-wrap gap-2">
      {[['plans','Planos e combos'],['campaigns','Promoções e cupons'],['subscriptions','Assinaturas'],['history','Histórico']].map(([key,label])=><Button key={key} variant={tab===key?'default':'outline'} size="sm" aria-pressed={tab===key} onClick={()=>setTab(key as typeof tab)}>{label}</Button>)}
    </nav>
    <fieldset disabled={saving||loading} className="min-w-0 space-y-4" key={formKey}>
    {tab==='plans'&&<>
      <section aria-label="Criar combos" className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold">Criar combo</h4>
          <Button variant="outline" size="sm" type="button" onClick={()=>addCombo()} disabled={draft.plans.length>=30}>Personalizado</Button>
        </div>
        <p className="text-sm text-muted-foreground">Escolha um modelo ou combine os módulos. O combo nasce como rascunho, sem preço e fora de venda, até sua revisão.</p>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {comboTemplates.map(template=>{
            const exists=draft.plans.some(p=>sameModules(p.modules,template.modules));
            return <article key={template.label} className="flex flex-col gap-2 rounded-xl border border-border p-3">
              <strong>{template.name}</strong>
              <p className="flex-1 text-sm text-muted-foreground">{template.modules.map(m=>MODULES[m]).join(' + ')}</p>
              <Button type="button" variant="outline" size="sm" className="w-full" disabled={exists||draft.plans.length>=30} onClick={()=>addCombo(template)}>
                {exists?'Já existe no catálogo':'Criar combo '+template.label.toLowerCase()}
              </Button>
            </article>;
          })}
        </div>
      </section>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {draft.plans.map(p=><article key={p.key} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold text-base">{p.name}</h4><p className="text-xs text-muted-foreground">{p.modules.map(m=>MODULES[m]).join(' · ')}</p></div><label className="flex items-center gap-1 text-xs whitespace-nowrap"><input type="checkbox" checked={p.active} onChange={e=>changePlan(p.key,{active:e.target.checked})}/> À venda</label></div>
        <div className="grid grid-cols-2 gap-2">
          <PriceField label={'Mensal (R$) · '+p.name} cents={p.monthlyCents} onChange={monthlyCents=>changePlan(p.key,{monthlyCents})}/>
          <PriceField label={'Anual (R$) · '+p.name} cents={p.annualCents} onChange={annualCents=>changePlan(p.key,{annualCents})}/>
        </div>
        {p.key.startsWith('combo_')&&p.key!=='combo_total'&&<div className="space-y-2"><label className="block text-xs">Nome do combo<input className={inputClass} maxLength={100} value={p.name} onChange={e=>changePlan(p.key,{name:e.target.value})}/></label><label className="block text-xs">Descrição<input className={inputClass} maxLength={240} value={p.description} onChange={e=>changePlan(p.key,{description:e.target.value})}/></label><div className="flex flex-wrap gap-2">{moduleKeys.map(m=><label key={m} className="flex gap-1 items-center text-xs"><input type="checkbox" checked={p.modules.includes(m)} onChange={e=>changePlan(p.key,{modules:e.target.checked?[...p.modules,m]:p.modules.filter(x=>x!==m)})}/>{MODULES[m]}</label>)}</div></div>}
        <p className="text-xs text-muted-foreground">{p.active?'Oferta visível quando publicada.':'Não disponível para novas contratações.'}</p>
      </article>)}
      </div>
    </>}
    {tab==='campaigns'&&<>
      <p className="text-sm text-muted-foreground">Descontos não acumulam. A campanha automática mais vantajosa é exibida; ao informar cupom, aplica-se apenas o cupom selecionado. Vigência em horário de Brasília.</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={draft.campaigns.length>=100} onClick={()=>newCampaign(false)}>+ Nova promoção</Button><Button variant="outline" disabled={draft.campaigns.length>=100} onClick={()=>newCampaign(true)}>+ Novo cupom</Button></div>
      {draft.campaigns.length===0&&<p className="text-sm text-muted-foreground">Nenhuma campanha cadastrada.</p>}
      {draft.campaigns.map(c=><article key={c.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap justify-between gap-2"><strong>{c.code!==null?'Cupom':'Promoção'} · {c.name}</strong><label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={c.active} onChange={e=>changeCampaign(c.id,{active:e.target.checked})}/> Ativa</label></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-xs">Nome<input maxLength={80} className={inputClass} value={c.name} onChange={e=>changeCampaign(c.id,{name:e.target.value})}/></label>
          {c.code!==null&&<label className="text-xs">Código<input maxLength={32} className={inputClass} value={c.code} onChange={e=>changeCampaign(c.id,{code:e.target.value.toUpperCase()})}/></label>}
          <label className="text-xs">Tipo de desconto<select className={inputClass} value={c.kind} onChange={e=>changeCampaign(c.id,{kind:e.target.value as CommercialCampaign['kind'],value:e.target.value==='fixed'?1000:10})}><option value="percentage">Percentual (%)</option><option value="fixed">Valor fixo (R$)</option></select></label>
          <label className="text-xs">{c.kind==='percentage'?'Percentual':'Valor em reais'}<input className={inputClass} type="number" min={1} step={c.kind==='percentage'?1:0.01} max={c.kind==='percentage'?90:1000000} key={c.kind} defaultValue={c.kind==='percentage'?c.value:c.value/100} onChange={e=>changeCampaign(c.id,{value:Math.round(e.target.valueAsNumber*(c.kind==='fixed'?100:1))})}/></label>
          <label className="text-xs">Período<select className={inputClass} value={c.interval} onChange={e=>changeCampaign(c.id,{interval:e.target.value as CommercialCampaign['interval']})}><option value="month">Mensal</option><option value="year">Anual</option><option value="both">Ambos</option></select></label>
          {c.code!==null&&<label className="text-xs">Limite de usos (a homologar)<input className={inputClass} type="number" min="1" step="1" placeholder="Sem limite" value={c.maxUses??''} onChange={e=>changeCampaign(c.id,{maxUses:e.target.value===''?null:e.target.valueAsNumber})}/></label>}
          <label className="text-xs">Início<input className={inputClass} type="datetime-local" value={localDate(c.startsAt)} onChange={e=>changeCampaign(c.id,{startsAt:toIso(e.target.value)})}/></label>
          <label className="text-xs">Fim<input className={inputClass} type="datetime-local" value={localDate(c.endsAt)} onChange={e=>changeCampaign(c.id,{endsAt:toIso(e.target.value)})}/></label>
        </div>
        <div><p className="text-xs font-medium mb-2">Planos participantes</p><div className="flex flex-wrap gap-2">{draft.plans.map(p=><label className="flex items-center gap-1 text-xs" key={p.key}><input type="checkbox" checked={c.plans.includes(p.key)} onChange={e=>changeCampaign(c.id,{plans:e.target.checked?[...c.plans,p.key]:c.plans.filter(k=>k!==p.key)})}/>{p.name}</label>)}</div></div>
        <Button variant="ghost" size="sm" onClick={()=>{setReview(false);setDraft(d=>d?{...d,campaigns:d.campaigns.filter(x=>x.id!==c.id)}:d);}}>Retirar do rascunho</Button>
      </article>)}
    </>}
    {tab==='subscriptions'&&<CommercialSubscriptions/>}
    {tab==='history'&&<div className="space-y-2">
      {state.history.length===0&&<p className="text-sm text-muted-foreground">Nenhuma revisão publicada.</p>}
      {state.history.map(h=><div key={h.revision} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"><div><strong>Versão {h.revision}</strong><p className="text-xs text-muted-foreground">{h.created_at?new Date(h.created_at).toLocaleString('pt-BR',{timeZone:ZONE}):''} · {h.catalog.plans.length} planos · {h.catalog.campaigns.length} campanhas{h.actor_user_id?' · Admin '+h.actor_user_id.slice(0,8):''}</p></div><Button variant="outline" size="sm" disabled={dirty||h.revision===state.revision} onClick={()=>{setDraft(structuredClone(h.catalog));setFormKey(k=>k+1);setReview(false);setTab('plans');}}>Usar como rascunho</Button></div>)}
    </div>}
    </fieldset>
    {dirty&&validation&&!validation.success&&<ul role="alert" className="list-disc pl-5 text-sm text-destructive">{[...new Set(validation.error.issues.map(issue=>issue.message))].slice(0,6).map(message=><li key={message}>{message}</li>)}</ul>}
    {review&&<section aria-label="Revisão das ofertas" className="space-y-3 rounded-xl border border-primary/40 p-4">
      <h4 className="font-semibold">Confirme as ofertas que serão publicadas</h4><p className="text-sm text-muted-foreground">Esta prévia considera as campanhas automáticas vigentes neste momento. Cupons não são divulgados. A publicação vale somente para novas contratações.</p>
      {preview.map(p=><div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-sm" key={p.key}><strong>{p.name}</strong><span>{p.monthly?formatCommercialMoney(p.monthly.priceCents)+'/mês':''}{p.monthly&&p.annual?' · ':''}{p.annual?formatCommercialMoney(p.annual.priceCents)+'/ano':''}</span></div>)}
      {preview.length===0&&<p className="text-sm">Nenhuma oferta ficará disponível.</p>}
      <div className="flex gap-2"><Button disabled={saving||!state.writable||!validation?.success} onClick={()=>void publish()}>{saving?'Publicando…':'Confirmar publicação'}</Button><Button variant="outline" disabled={saving} onClick={()=>setReview(false)}>Voltar à edição</Button></div>
    </section>}
    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background py-3">
      <span role="status" className="text-xs text-muted-foreground">{dirty?'Alterações ainda não publicadas':canPublishInitial?'Catálogo inicial pronto para revisão':'Nenhuma alteração pendente'}</span>
      <div className="flex gap-2"><Button variant="outline" disabled={!dirty||saving} onClick={()=>{setDraft(structuredClone(state.catalog));setFormKey(k=>k+1);setReview(false);setError('');}}>Descartar alterações</Button><Button disabled={saving||loading||!hasPendingPublication||!validation?.success||review} onClick={()=>setReview(true)}>{canPublishInitial&&!dirty?'Revisar catálogo inicial':'Revisar publicação'}</Button></div>
    </div>
  </section>;
}

function CommercialSubscriptions() {
  const read=useServerFn(getAdminCommercialSubscriptions);
  const [data,setData]=useState<Awaited<ReturnType<typeof getAdminCommercialSubscriptions>>|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{setData(await read());}catch{setError('Não foi possível carregar os registros de assinatura.');}finally{setLoading(false);}
  },[read]);
  useEffect(()=>{void load();},[load]);
  return <div className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2"><div><h4 className="font-semibold">Assinaturas registradas</h4><p className="text-xs text-muted-foreground">Registros legados, não comprovação de receita ou pagamento. Valores do plano associado, sem reprecificação.</p></div><Button size="sm" variant="outline" disabled={loading} onClick={()=>void load()}>Atualizar</Button></div>
    {loading?<p role="status">Carregando assinaturas…</p>:error?<p role="alert">{error}</p>:data&&<>
      <p className="text-sm">{data.count??data.rows.length} registros · até 100 mais recentes</p>
      <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead className="border-b border-border"><tr><th className="p-2">Cliente</th><th className="p-2">Plano</th><th className="p-2">Valor registrado</th><th className="p-2">Situação</th><th className="p-2">Vigência</th></tr></thead><tbody>{data.rows.map(row=><tr className="border-b border-border" key={row.id}><td className="p-2 font-mono text-xs" title={row.user_id}>{row.user_id.slice(0,8)}</td><td className="p-2">{row.subscription_plans?.name??'Não localizado'}</td><td className="p-2">{row.subscription_plans?formatCommercialMoney(row.subscription_plans.price_cents):'—'}</td><td className="p-2">{({active:'Ativa',past_due:'Em atraso',canceled:'Cancelada'} as Record<string,string>)[row.status]??row.status}</td><td className="p-2 whitespace-nowrap">{row.billing_period_start.split('-').reverse().join('/')} – {row.billing_period_end.split('-').reverse().join('/')}</td></tr>)}</tbody></table></div>
      {!data.rows.length&&<p>Nenhum registro de assinatura.</p>}
    </>}
  </div>;
}
