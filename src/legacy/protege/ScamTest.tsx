import { useState } from 'react';
import { CheckCircle, AlertTriangle, ArrowRight, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { scams } from '@/lib/protege/content';
import { useProtection } from './ProtectionContext';
import { ShareResult } from './ShareResult';
export function ScamTest(){
 const {data,save,saving,simulate,notify}=useProtection();const answers=data.state.quizAnswers;const [feedback,setFeedback]=useState<number|null>(null);
 const question=scams[answers.length];const score=answers.reduce((n,a,i)=>n+(scams[i]?.safe===a?1:0),0);
 async function choose(index:number){if(feedback!==null)return;await save({...data.state,quizAnswers:[...answers,index]});setFeedback(index);}
 const shown=feedback===null?question:scams[answers.length-1];
 if(!question&&feedback===null)return <section className="protection-diagnosis"><span className="protection-eyebrow">Central Antigolpe</span><h2>Você acertou {score} de {scams.length} situações.</h2><p>{score>=8?'Ótimo preparo':score>=5?'Bom começo':'Continue aprendendo'} · O teste é educativo, não garante que você reconhecerá todos os golpes.</p><div className="protection-actions"><ShareResult score={score} label="Teste do Golpe" quiz/><Button variant="outline" disabled={saving} onClick={()=>save({...data.state,quizAnswers:[]}).catch(e=>notify(e.message))}>Refazer teste</Button><Button variant="outline" disabled={saving} onClick={()=>simulate('quiz',`Teste do Golpe Atentai: ${score} de ${scams.length}. Você saberia identificar?`).catch(e=>notify(e.message))}><MessageCircle/>Simular resultado no WhatsApp</Button></div></section>;
 if(!shown)return null;
 return <section className="protection-diagnosis"><span className="protection-eyebrow">Teste do Golpe · {feedback===null?answers.length+1:answers.length} de {scams.length}</span><progress max={scams.length} value={feedback===null?answers.length:answers.length-1}/><h2>{shown.title}</h2><p className="protection-scenario">{shown.scenario}</p>{feedback===null?<div className="protection-options">{shown.options.map((o,i)=><Button key={o} variant="outline" className="protection-option" disabled={saving} onClick={()=>choose(i).catch(e=>notify(e.message))}>{o}</Button>)}</div>:<div className="protection-feedback">{feedback===shown.safe?<CheckCircle/>:<AlertTriangle/>}<h3>{feedback===shown.safe?'Escolha segura':'Esta escolha exige atenção'}</h3><p>{shown.explanation}</p><p>Ação segura: {shown.options[shown.safe]}</p><Button onClick={()=>setFeedback(null)}>{answers.length===scams.length?'Ver meu resultado':'Próxima situação'}<ArrowRight/></Button></div>}</section>;
}
