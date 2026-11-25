import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import ScaleSetupWizard from './ScaleSetupWizard';
import type { SetupConfig } from '@/lib/scale-setup';
export interface ScaleSetupEntryProps { companyId:string;unitId:string;companyName:string;onComplete:()=>void;open?:boolean;onOpenChange?:(open:boolean)=>void }
export default function ScaleSetupEntry({companyId,unitId,companyName,onComplete,open:controlledOpen,onOpenChange}:ScaleSetupEntryProps){
 const [internalOpen,setInternalOpen]=useState(false);
 const open=controlledOpen??internalOpen;
 const setOpen=(v:boolean)=>{setInternalOpen(v);onOpenChange?.(v);};
 const query=useQuery<SetupConfig|null>({queryKey:['scale-setup',companyId,unitId],staleTime:30000,retry:false,queryFn:async()=>{const res=await apiFetch(`/scale/setup?company_id=${companyId}&unit_id=${unitId}`);const body=await res.json().catch(()=>({}));if(!res.ok)throw new Error(body.error||'Não foi possível consultar a configuração.');return body.data;}});
 if(open)return <div className="auth-backdrop"><div className="scale-crm scale-setup-dialog" role="dialog" aria-modal="true" aria-label="Configuração do Escala 5x2"><ScaleSetupWizard companyId={companyId} unitId={unitId} companyName={companyName} onClose={()=>setOpen(false)} onComplete={()=>{setOpen(false);onComplete();}}/></div></div>;
 return <section className="scale-crm flex flex-wrap items-center justify-between gap-4 border-b border-border py-5 mb-5 text-foreground"><div><strong>{query.data?.status==='completed'?'Configuração do Escala 5x2 concluída':'Vamos configurar sua escala 5x2 com IA'}</strong><p className="text-sm text-muted-foreground mt-1">{query.isPending?'Carregando configuração…':query.error?'Não foi possível consultar sua configuração.':query.data?.status==='completed'?`${query.data.answers.segment ? `Segmento: ${query.data.answers.segment.toUpperCase()} · ` : ''}${query.data.answers.sectors.length} setores · ${query.data.answers.shifts.length} turnos · ${query.data.answers.employee_ids.length} colaboradores`:'Perguntas-chave: segmento, horários de pico, almoço, setores e equipe'}</p></div><Button disabled={query.isPending||!!query.error} onClick={()=>setOpen(true)}><Settings2/>{query.data?.status==='completed'?'Revisar configuração':query.data?'Continuar configuração':'Começar configuração'}</Button>{query.error&&<Button variant="outline" onClick={()=>void query.refetch()}>Tentar novamente</Button>}</section>;
}
