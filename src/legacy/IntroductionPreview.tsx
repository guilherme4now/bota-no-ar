import { useState } from 'react';
import { Check, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { moduleIntroductions, type IntroModule } from '@/lib/module-introduction';
import { cn } from '@/lib/utils';
export interface IntroductionPreviewProps {moduleKey:IntroModule;onSeen:()=>void}
export function IntroductionPreview({moduleKey,onSeen}:IntroductionPreviewProps){
 const config=moduleIntroductions[moduleKey];const [selected,setSelected]=useState<number|null>(null);const [confirmed,setConfirmed]=useState(false);
 const sample=selected===null?null:config.samples[selected];
 return <div className="intro-preview"><div className="intro-agent"><img src="/favicon.png" alt="" width={34} height={34}/><div><strong>Assistente {moduleKey==='wallet'?'Bolso':moduleKey==='scale'?'Escala':'Protege'}</strong><span>Prévia demonstrativa · sem consumo de créditos</span></div></div><p className="intro-agent-response">{config.greeting}</p><div className="intro-sample-options">{config.samples.map((item,i)=><Button key={item.question} variant="outline" className={cn(selected===i&&'intro-selected')} onClick={()=>{setSelected(i);setConfirmed(false);onSeen();}}><MessageCircle/>{item.question}</Button>)}</div>{sample&&<div className="intro-exchange" role="status"><p className="intro-user-message">{sample.question}</p><p className="intro-agent-response">{sample.reply}</p>{sample.confirmation&&!confirmed&&<Button variant="outline" onClick={()=>setConfirmed(true)}><Check/>Confirmar na simulação</Button>}{confirmed&&<p className="intro-note">Confirmação simulada. Nenhum lançamento real foi criado.</p>}</div>}</div>;
}
