import { useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useProtection } from './ProtectionContext';
export interface ShareResultProps {score:number;label:string;quiz?:boolean}
export function ShareResult({score,label,quiz=false}:ShareResultProps){
 const [open,setOpen]=useState(false);const ref=useRef<HTMLDivElement>(null);const {notify}=useProtection();
 const text=quiz?`Eu fiz o Teste do Golpe do Atentai e acertei ${score} de 10. Você saberia identificar?`:`Meu diagnóstico educativo Atentai Protege: ${score}/100 · ${label}.`;
 async function download(){
  const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=700;
  const c=canvas.getContext('2d');if(!c)return;
  const styles=getComputedStyle(ref.current??document.body);
  c.fillStyle=styles.getPropertyValue('--background').trim();c.fillRect(0,0,1000,700);
  c.fillStyle=styles.getPropertyValue('--foreground').trim();c.font='bold 46px Manrope, sans-serif';c.fillText('Atentai Protege',70,110);
  c.fillStyle=styles.getPropertyValue('--primary').trim();c.font='bold 130px Manrope, sans-serif';c.fillText(quiz?`${score}/10`:`${score}/100`,70,310);
  c.fillStyle=styles.getPropertyValue('--foreground').trim();c.font='32px Manrope, sans-serif';c.fillText(label,70,390);c.font='24px Manrope, sans-serif';c.fillText(quiz?'Você saberia identificar um golpe?':'Prevenção começa com informação.',70,470);
  c.fillText('Diagnóstico educativo • Não garante proteção ou indenização',70,605);
  const image=new Image();image.src='/favicon.png';
  try{await image.decode();c.drawImage(image,820,60,95,95);}catch{/* Brand text remains available if the logo fails. */}
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)return;
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='atentai-protege.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function share(){try{if(navigator.share){await navigator.share({title:'Atentai Protege',text});}else{await navigator.clipboard.writeText(text);notify('Resumo copiado, sem dados patrimoniais.');}}catch{notify('Compartilhamento cancelado ou indisponível. Você pode baixar o cartão.');}}
 return <><Button variant="outline" onClick={()=>setOpen(true)}><Share2/>Compartilhar resultado</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="protege"><DialogHeader><DialogTitle>Seu cartão de proteção</DialogTitle></DialogHeader><div ref={ref} className="protection-share"><img src="/favicon.png" alt="Atentai" width="48" height="48"/><h3>Atentai Protege</h3><strong>{score}/{quiz?10:100}</strong><p>{label}</p><p>{quiz?'Você saberia identificar um golpe?':'Prevenção começa com informação.'}</p><small>Resultado educativo, sem dados pessoais ou patrimoniais.</small></div><div className="protection-actions"><Button onClick={download}><Download/>Baixar cartão</Button><Button variant="outline" onClick={share}><Share2/>Compartilhar</Button></div></DialogContent></Dialog></>;
}
