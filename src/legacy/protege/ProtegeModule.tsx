import { Component, Suspense, lazy, useState, type ReactNode } from 'react';
import { useSuspenseQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ShieldCheck, LayoutDashboard, FolderKanban, ClipboardCheck, Package, ScanEye, Siren, ListChecks, MessageCircle, HeartHandshake, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { loadProtection, saveProtection } from '@/lib/protege/protege.functions';
import { simulateMessage } from '@/lib/protege/whatsapp';
import type { ProtectionData, ProtectionState } from '@/lib/protege/schema';
import { ProtectionContext, type ProtectionSection } from './ProtectionContext';
import { Overview } from './Overview';
import { Central } from './Central';
import { Diagnosis } from './Diagnosis';
import { Assets } from './Assets';
import { ScamTest } from './ScamTest';
import { Emergency } from './Emergency';
import { EmergencyQuickAccess } from './EmergencyQuickAccess';
import { Recommendations } from './Recommendations';
const Family=lazy(()=>import('./Family').then(m=>({default:m.Family})));
const DigitalSafety=lazy(()=>import('./DigitalSafety').then(m=>({default:m.DigitalSafety})));
import { WhatsApp } from './WhatsApp';
import { ModuleNavigation } from '../ModuleNavigation';
const tabs=[{id:'overview',label:'Visão geral',icon:LayoutDashboard},{id:'scams',label:'Antigolpe',icon:ScanEye},{id:'digital',label:'Segurança digital',icon:ShieldCheck},{id:'family',label:'Família',icon:HeartHandshake},{id:'assets',label:'Meus bens',icon:Package},{id:'central',label:'Central',icon:FolderKanban},{id:'diagnosis',label:'Diagnóstico',icon:ClipboardCheck},{id:'emergency',label:'Emergência',icon:Siren},{id:'recommendations',label:'Recomendações',icon:ListChecks},{id:'whatsapp',label:'WhatsApp',icon:MessageCircle}] as const;
const primaryTabs=[{key:'overview',label:'Início',icon:LayoutDashboard},{key:'scams',label:'Antigolpe & Emergência',icon:ScanEye},{key:'assets',label:'Meus Bens & Central',icon:Package},{key:'family',label:'Família',icon:HeartHandshake},{key:'whatsapp',label:'WhatsApp',icon:MessageCircle}];
const subTabsByGroup:Record<string,{key:ProtectionSection;label:string}[]>={
 overview:[{key:'overview',label:'Visão geral'},{key:'diagnosis',label:'Diagnóstico'},{key:'recommendations',label:'Plano e Recomendações'}],
 scams:[{key:'scams',label:'Teste do golpe'},{key:'digital',label:'Segurança digital'},{key:'emergency',label:'Modo Emergência'}],
 assets:[{key:'assets',label:'Meus bens'},{key:'central',label:'Central de documentos'}],
 family:[],
 whatsapp:[],
};
function protegeGroupFor(s:ProtectionSection){if(s==='scams'||s==='emergency'||s==='digital')return 'scams';if(s==='assets'||s==='central')return 'assets';if(s==='whatsapp'||s==='family')return s;return 'overview';}
export interface ProtegeModuleProps {userId:string;initialSection?:string}
class ProtectionBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 override state={failed:false};static getDerivedStateFromError(){return {failed:true};}
 override render(){if(this.state.failed)return <div className="protection-empty"><h2>Não foi possível abrir sua proteção.</h2><p>Seus dados não foram alterados. O botão Emergência continua disponível acima.</p><Button onClick={()=>window.location.reload()}>Tentar novamente</Button></div>;return this.props.children;}
}
function ProtectionWorkspace({userId,initialSection,section,setSection}:ProtegeModuleProps & {section:ProtectionSection;setSection:(section:ProtectionSection)=>void}){
 const queryClient=useQueryClient();const load=useServerFn(loadProtection);const persist=useServerFn(saveProtection);const queryKey=['protege',userId];
 const {data}=useSuspenseQuery({queryKey,queryFn:()=>load(),staleTime:60_000});
 const [message,setMessage]=useState('');
 const mutation=useMutation({mutationFn:async(state:ProtectionState)=>{const current=queryClient.getQueryData<ProtectionData>(queryKey);if(!current)throw new Error('Atualize a página.');const result=await persist({data:{state,version:current.version}});queryClient.setQueryData<ProtectionData>(queryKey,{...current,state,version:result.version});}});
 async function save(state:ProtectionState){await mutation.mutateAsync(state);}
 async function refresh(){await queryClient.invalidateQueries({queryKey});}
 async function simulate(kind:ProtectionState['mockMessages'][number]['kind'],text:string){await save(simulateMessage(data.state,kind,text));setMessage('Mensagem simulada. Nenhum envio real foi realizado.');}
 const views={overview:<Overview/>,central:<Central initialView={initialSection?.split(':')[1]??'painel'}/>,diagnosis:<Diagnosis/>,assets:<Assets/>,scams:<ScamTest/>,emergency:<Emergency/>,recommendations:<Recommendations/>,whatsapp:<WhatsApp/>,family:<Family/>,digital:<DigitalSafety/>};
 const currentGroup=protegeGroupFor(section);const subTabs=subTabsByGroup[currentGroup]??[];
 return (
  <ProtectionContext.Provider value={{data,saving:mutation.isPending,save,refresh,navigate:setSection,notify:setMessage,simulate}}>
   <>
    <ModuleNavigation items={primaryTabs} value={currentGroup} onSelect={key=>{const target=tabs.find(t=>t.id===key);if(target)setSection(target.id);}} label="Protege" />
    {subTabs.length>0&&(
     <div className="bolso-pills mb-3.5">
      {subTabs.map(sub=><button key={sub.key} type="button" className={`bolso-pill ${section===sub.key?'selected':''}`} onClick={()=>setSection(sub.key)}>{sub.label}</button>)}
     </div>
    )}
    {message&&<div className="protection-notice" role="status"><span>{message}</span><Button variant="ghost" size="icon" aria-label="Fechar aviso" onClick={()=>setMessage('')}><X/></Button></div>}
    <section className="protection-content" aria-label="Conteúdo do Protege">{views[section]}</section>
    <footer className="protection-footer">Orientação educativa. Não garante proteção absoluta, cobertura de seguro ou recuperação de dinheiro.</footer>
    <nav className="protection-mobile-nav" aria-label="Acesso rápido Protege">{tabs.filter(t=>['overview','central','family','emergency'].includes(t.id)).map(t=><Button variant="ghost" key={t.id} className={cn(section===t.id&&'is-selected')} onClick={()=>{setSection(t.id);window.scrollTo({top:0,behavior:'instant'});}}><t.icon/><span>{t.label}</span></Button>)}</nav>
   </>
  </ProtectionContext.Provider>
 );
}
export default function ProtegeModule(props:ProtegeModuleProps){
 const [section,setSection]=useState<ProtectionSection>(()=>tabs.find(t=>t.id===props.initialSection?.split(':')[0])?.id??'overview');
 return <div className="protege protege-workspace">
   <header className="protection-heading">
    <div><ShieldCheck/><h1>Atentai <strong>Protege</strong></h1></div>
    <div className="flex flex-wrap items-center gap-2">
     <Button type="button" variant="outline" onClick={()=>setSection('scams')}><ScanEye className="mr-1.5 h-3.5 w-3.5"/>Testar golpe</Button>
     <EmergencyQuickAccess userId={props.userId} onChecklist={()=>{setSection('emergency');window.scrollTo({top:0,behavior:'instant'});}}/>
    </div>
   </header>
  <ProtectionBoundary>
   <Suspense fallback={<div className="protection-empty" role="status"><ShieldCheck size={36}/><p>Carregando sua proteção… Você ainda pode usar o botão Emergência acima.</p></div>}>
    <ProtectionWorkspace {...props} section={section} setSection={setSection}/>
   </Suspense>
  </ProtectionBoundary>
 </div>;
}
