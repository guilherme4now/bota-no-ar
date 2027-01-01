import { useMemo, useState } from 'react';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Plus, Pencil, Trash2, Download, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { money } from '@/lib/protege/schema';
import { calendarItems, computeAlerts, summarize, toCSV, todayISO, type CentralAsset, type CentralRecord, type RecordKind } from '@/lib/protege/central';
import { patrimonyOpportunities } from '@/lib/protege/patrimony';
import { deleteCentralRecord, loadCentral } from '@/lib/protege/central.functions';
import { useProtection } from './ProtectionContext';
import { RecordEditor, kindTitles } from './RecordEditor';

const views=[{id:'painel',label:'Painel'},{id:'policy',label:'Seguros'},{id:'payment',label:'Pagamentos'},{id:'claim',label:'Sinistros'},{id:'quote',label:'Comparador'},{id:'calendar',label:'Calendário'},{id:'reports',label:'Relatórios'}] as const;
type View=typeof views[number]['id'];
const actionLabel={created:'criado',updated:'alterado',deleted:'excluído'} as const;

function describe(r:CentralRecord):[string,string]{
  switch(r.kind){
    case 'policy':return [`${r.details.type} · ${r.details.insurer}`,`Vigência até ${r.details.end} · segurado ${money(r.details.insuredValue)} · franquia ${money(r.details.deductible)}`];
    case 'payment':return [r.details.description,`${r.details.category} · vence ${r.details.due} · ${money(r.details.amount)} · ${r.details.paidAt?`pago em ${r.details.paidAt}`:'pendente'}`];
    case 'claim':return [r.details.title,`${r.details.kind} · ${r.details.status}${r.details.protocol?` · protocolo ${r.details.protocol}`:''}`];
    case 'quote':return [`${r.details.insurer} · ${r.details.type}`,`${money(r.details.premium)}/ano · franquia ${money(r.details.deductible)}`];
  }
}
function download(name:string,rows:Record<string,unknown>[]){
  const blob=new Blob([toCSV(rows)],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
}

export interface CentralProps { initialView?: string }
export function Central({initialView}:CentralProps){
  const {data,notify}=useProtection();const qc=useQueryClient();const load=useServerFn(loadCentral);const remove=useServerFn(deleteCentralRecord);
  const key=['protege-central',data.userId];
  const {data:central}=useSuspenseQuery({queryKey:key,queryFn:()=>load(),staleTime:30_000});
  const [view,setView]=useState<View>(()=>views.find(v=>v.id===initialView)?.id??'painel');const [editing,setEditing]=useState<{kind:RecordKind;record:CentralRecord|null}|null>(null);const [q,setQ]=useState('');
  const today=todayISO();
  const assets:CentralAsset[]=useMemo(()=>data.assets.map(a=>({id:a.id,name:a.details.name,value:a.details.value,warrantyEnd:a.details.warrantyEnd||undefined,hasReceipt:a.details.files.some(f=>f.kind==='receipt')})),[data.assets]);
  const alerts=useMemo(()=>computeAlerts(central.records,assets,today),[central.records,assets,today]);
  const s=summarize(central.records,today);
  const opportunities=useMemo(()=>patrimonyOpportunities(central.records,assets,today),[central.records,assets,today]);
  const policies=central.records.filter(r=>r.kind==='policy');
  const refresh=async()=>{await qc.invalidateQueries({queryKey:key});notify('Registro salvo.');};
  async function del(r:CentralRecord){if(!window.confirm('Excluir este registro? Essa ação não pode ser desfeita.'))return;try{await remove({data:{id:r.id}});await qc.invalidateQueries({queryKey:key});notify('Registro excluído.');}catch(e){notify(e instanceof Error?e.message:'Erro ao excluir.');}}
  const total=data.assets.reduce((n,a)=>n+a.details.value,0);

  const list=(kind:RecordKind)=>{
    const items=central.records.filter(r=>r.kind===kind&&describe(r).join(' ').toLocaleLowerCase('pt-BR').includes(q.toLocaleLowerCase('pt-BR')));
    return <section aria-label={kindTitles[kind]}>
      <div className="protection-section-title"><label className="flex items-center gap-2"><Search size={16}/><input aria-label="Buscar" placeholder="Buscar" value={q} onChange={e=>setQ(e.target.value)}/></label><Button onClick={()=>setEditing({kind,record:null})}><Plus/>Adicionar {kindTitles[kind]}</Button></div>
      {kind==='quote'&&items.length>1?<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">Critério</th>{items.map(i=><th key={i.id} className="text-left">{describe(i)[0]}</th>)}</tr></thead><tbody>{(['premium','deductible','insuredValue','coverages','exclusions','assistances','validUntil'] as const).map(k=><tr key={k} className="border-t border-border align-top"><td className="py-2 font-semibold">{({premium:'Preço/ano',deductible:'Franquia',insuredValue:'Valor segurado',coverages:'Coberturas',exclusions:'Exclusões',assistances:'Assistências',validUntil:'Validade'})[k]}</td>{items.map(i=>{const d=i.kind==='quote'?i.details:null;const v=d?.[k];const best=k==='premium'||k==='deductible'?Math.min(...items.map(x=>x.kind==='quote'?x.details[k]:Infinity)):null;return <td key={i.id} className={cn('py-2 pr-4 whitespace-pre-line',best!==null&&v===best&&'font-bold text-primary')}>{typeof v==='number'?money(v):(v||'—')}</td>;})}</tr>)}</tbody></table><p className="text-muted-foreground text-sm mt-2">Menor preço e menor franquia em destaque. Compare também coberturas e exclusões antes de decidir.</p></div>:null}
      {items.length===0?<p className="text-muted-foreground">Nenhum registro ainda.</p>:<ul className="grid gap-3">{items.map(r=>{const [t,d]=describe(r);const asset=data.assets.find(a=>a.id===r.assetId);return <li key={r.id} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-4"><div><strong>{t}</strong><p className="text-muted-foreground text-sm">{d}{asset?` · ${asset.details.name}`:''}</p></div><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label="Editar" onClick={()=>setEditing({kind,record:r})}><Pencil/></Button><Button variant="ghost" size="icon" aria-label="Excluir" onClick={()=>del(r)}><Trash2/></Button></div></li>;})}</ul>}
    </section>;
  };

  return <>
    <div className="protection-section-title"><div><span className="protection-eyebrow">Central de proteção</span><h2>Seguros, pagamentos e sinistros</h2><p>Seus seguros e registros organizados, em um só lugar e só visíveis para você.</p></div></div>
    <nav className="flex flex-wrap gap-2 mb-6" aria-label="Seções da central">{views.map(v=><Button key={v.id} size="sm" variant={view===v.id?'default':'outline'} aria-current={view===v.id?'page':undefined} onClick={()=>{setView(v.id);setQ('');}}>{v.label}</Button>)}</nav>
    {view==='painel'&&<>
      <section className="protection-metrics" aria-label="Resumo">{[['Patrimônio cadastrado',money(total)],['Valor total segurado',money(s.insuredTotal)],['Apólices vigentes',String(s.activePolicies)],['Vencendo / vencidas',`${s.expiring} / ${s.expired}`],['Pagamentos próximos (30d)',String(s.upcomingPayments)],['Pagamentos atrasados',String(s.overduePayments)],['Gasto no mês',money(s.monthSpend)],['Gasto no ano',money(s.yearSpend)]].map(([l,v])=><div key={l}><span>{l}</span><strong>{v}</strong></div>)}</section>
      <section className="rounded-xl border border-border bg-card p-4 mb-6"><h3 className="font-semibold">Inteligência patrimonial</h3><p className="text-sm text-muted-foreground">Oportunidades de revisão com base nos seus registros. Nenhuma contratação ou cancelamento automático.</p>{!opportunities.length?<p className="text-sm mt-3">Nenhuma oportunidade identificada nos dados cadastrados.</p>:<ul className="grid gap-2 mt-3">{opportunities.slice(0,8).map(o=><li key={o.id} className="border-t border-border pt-2"><strong className="text-sm">{o.title}</strong><p className="text-sm text-muted-foreground">{o.detail}</p></li>)}</ul>}{opportunities.length>8&&<p className="text-xs text-muted-foreground mt-2">Mostrando 8 de {opportunities.length}. Consulte também seguros e alertas.</p>}</section>
      <h3 className="font-semibold mb-3">Alertas ({alerts.length})</h3>
      {alerts.length===0?<p className="text-muted-foreground">Nenhum alerta. Cadastre seus seguros e pagamentos para receber avisos.</p>:<ul className="grid gap-2 mb-8">{alerts.map(a=><li key={a.id} className="rounded-lg border border-border bg-card p-3"><span className={cn('mr-2 rounded px-2 py-0.5 text-xs font-bold uppercase',a.level==='alta'?'bg-destructive text-destructive-foreground':a.level==='media'?'bg-secondary text-secondary-foreground':'bg-muted text-muted-foreground')}>{a.level==='media'?'média':a.level}</span><strong>{a.title}</strong><p className="text-muted-foreground text-sm">{a.detail}</p></li>)}</ul>}
      <h3 className="font-semibold mb-3">Histórico de alterações</h3>
      {central.events.length===0?<p className="text-muted-foreground">Sem alterações ainda.</p>:<ul className="text-sm text-muted-foreground grid gap-1">{central.events.slice(0,10).map(e=><li key={e.id}>{new Date(e.created_at).toLocaleString('pt-BR')} · {kindTitles[e.kind as RecordKind]??e.kind} {actionLabel[e.action]}</li>)}</ul>}
    </>}
    {(view==='policy'||view==='payment'||view==='claim'||view==='quote')&&list(view)}
    {view==='calendar'&&<ul className="grid gap-2">{calendarItems(central.records,assets).length===0?<p className="text-muted-foreground">Nenhuma data cadastrada.</p>:calendarItems(central.records,assets).map((c,i)=><li key={`${c.date}-${i}`} className={cn('flex gap-4 rounded-lg border border-border bg-card p-3',c.date<today&&'opacity-60')}><strong className="tabular-nums">{c.date.split('-').reverse().join('/')}</strong><span className="text-muted-foreground">{c.kind}</span><span>{c.label}</span></li>)}</ul>}
    {view==='reports'&&<div className="grid gap-3 sm:grid-cols-2">
      {([['Seguros','policy'],['Pagamentos','payment'],['Sinistros','claim'],['Propostas','quote']] as const).map(([label,kind])=><Button key={kind} variant="outline" onClick={()=>download(`atentai-protege-${kind}.csv`,central.records.filter(r=>r.kind===kind).map(r=>({...r.details,bem:data.assets.find(a=>a.id===r.assetId)?.details.name??''})))}><Download/>{label} (Excel/CSV)</Button>)}
      <Button variant="outline" onClick={()=>download('atentai-protege-patrimonio.csv',data.assets.map(a=>({nome:a.details.name,categoria:a.details.category,valor:a.details.value,aquisicao:a.details.acquired,garantia_ate:a.details.warrantyEnd,protegido:a.details.protected?'sim':'não'})))}><Download/>Patrimônio (Excel/CSV)</Button>
      <Button variant="outline" onClick={()=>window.print()}><Download/>Imprimir / salvar em PDF</Button>
    </div>}
    {editing&&<RecordEditor kind={editing.kind} record={editing.record} assets={data.assets.map(a=>({id:a.id,name:a.details.name}))} policies={policies} onClose={()=>setEditing(null)} onSaved={refresh}/>}
  </>;
}
