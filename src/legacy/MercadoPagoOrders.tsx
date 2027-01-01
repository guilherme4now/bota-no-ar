import { useCallback, useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { getMercadoPagoAvailability, listMercadoPagoOrders, verifyMercadoPagoOrder } from '@/lib/billing/mercadopago.functions';
import type { PublicMpOrder } from '@/lib/billing/mercadopago-contract';

export function useMercadoPagoAvailability(){
  const fetchAvailability=useServerFn(getMercadoPagoAvailability);
  const [state,setState]=useState<{ready:boolean;mode:'test'|'live'|null;loading:boolean}>({ready:false,mode:null,loading:true});
  useEffect(()=>{let active=true;void fetchAvailability().then(result=>{if(active)setState({...result,loading:false});}).catch(()=>{if(active)setState({ready:false,mode:null,loading:false});});return()=>{active=false;};},[fetchAvailability]);
  return state;
}
// Retry the same click after an ambiguous network response. The server additionally
// reuses/locks pending purchases across tabs and devices; this ref is not a security boundary.
export function useMpRequestId(){
  const requests=useRef(new Map<string,string>());
  return (selection:object)=>{
    const key=JSON.stringify(selection);
    let id=requests.current.get(key);
    if(!id){id=crypto.randomUUID();requests.current.set(key,id);}
    return id;
  };
}
const statusLabels:Record<PublicMpOrder['status'],string>={
  reserved:'Pedido em preparação',pending:'Aguardando confirmação',paid:'Pago e liberado',
  failed:'Não aprovado',canceled:'Cancelado',expired:'Expirado',refunded:'Reembolso / contestação',
  review:'Em análise',test_paid:'Teste confirmado · sem saldo ou acesso real',
};
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export default function MercadoPagoOrders({kind,onConfirmed}:{kind:'subscription'|'token_pack';onConfirmed?:()=>void}){
  const list=useServerFn(listMercadoPagoOrders),verify=useServerFn(verifyMercadoPagoOrder);
  const [orders,setOrders]=useState<PublicMpOrder[]>([]),[loading,setLoading]=useState(true),[available,setAvailable]=useState(false);
  const [busy,setBusy]=useState<string|null>(null),[notice,setNotice]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);try{const result=await list();setOrders(result.orders.filter(o=>o.kind===kind));setAvailable(result.available);}
    catch{setAvailable(false);setOrders([]);}finally{setLoading(false);}
  },[list,kind]);
  useEffect(()=>{void load();},[load]);
  async function confirm(id:string){
    setBusy(id);setNotice('');
    try{
      const result=await verify({data:{orderId:id}});
      if(!result.ok)setNotice(result.message);
      else {setNotice(statusLabels[result.status]);if(result.status==='paid')onConfirmed?.();}
      await load();
    }catch{setNotice('Não foi possível consultar o pedido agora.');}finally{setBusy(null);}
  }
  return <section aria-label="Histórico Mercado Pago" className="space-y-3 rounded-2xl border border-border bg-card p-4 mt-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Meus pagamentos · Mercado Pago</h3><Button variant="outline" size="sm" disabled={loading||busy!==null} onClick={()=>void load()}>Atualizar</Button></div>
    <p className="text-xs text-muted-foreground">O retorno do checkout não comprova pagamento. O acesso e o saldo dependem da confirmação no servidor.</p>
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {loading?<p role="status" className="text-sm">Consultando pedidos…</p>:!available?<p className="text-sm text-muted-foreground">Histórico Mercado Pago ainda não disponível. Nenhuma confirmação será presumida.</p>:!orders.length?<p className="text-sm text-muted-foreground">Nenhum pedido registrado.</p>:<ul className="divide-y divide-border">{orders.map(o=><li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0"><strong className="text-sm">{o.title}</strong><p className="text-xs text-muted-foreground">{money(o.amountCents)} · {new Date(o.createdAt).toLocaleDateString('pt-BR')}{o.mode==='test'?' · Homologação':''}</p><p className="text-sm">{statusLabels[o.status]}</p></div>
      {o.canVerify&&<Button size="sm" variant="outline" disabled={busy!==null} onClick={()=>void confirm(o.id)}>{busy===o.id?'Conferindo…':'Conferir pagamento'}</Button>}
    </li>)}</ul>}
  </section>;
}
