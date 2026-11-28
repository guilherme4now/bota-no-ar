import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { questions } from '@/lib/protege/content';
import { answerSchema } from '@/lib/protege/schema';
import { protectionScore } from '@/lib/protege/score';
import { cn } from '@/lib/utils';
import { useProtection } from './ProtectionContext';
import { ShareResult } from './ShareResult';
export function Diagnosis(){
 const {data,save,saving,simulate,notify}=useProtection();
 const [editing,setEditing]=useState(!data.state.diagnosticCompleted);
 const [step,setStep]=useState(()=>Math.max(0,questions.findIndex(q=>!data.state.answers[q.id])));
 const question=questions[step];const report=protectionScore(data.state.answers,data.assets);
 if(!editing)return <section className="protection-diagnosis"><span className="protection-eyebrow">Seu diagnóstico educativo</span><h2>{report.score}/100 · {report.classification}</h2><p>Estimativa baseada nas respostas e nos bens cadastrados. Não mede a probabilidade de um incidente.</p><div className="protection-actions"><Button variant="outline" onClick={()=>{setStep(0);setEditing(true);}}>Editar respostas</Button><ShareResult score={report.score} label={report.classification}/><Button variant="outline" disabled={saving} onClick={()=>simulate('diagnosis',`Diagnóstico Atentai Protege: ${report.score}/100, ${report.classification}. Acesse seu plano no Atentai. Nenhum dado patrimonial é incluído.`).catch(e=>notify(e.message))}><MessageCircle/>Simular resumo no WhatsApp</Button></div><h3>Como seu score foi formado</h3><div className="protection-breakdown">{report.factors.map(f=><div key={f.label}><span>{f.label}</span><progress max={f.max} value={f.earned}/><strong>{f.earned}/{f.max}</strong></div>)}</div><h3>O que você já faz bem</h3>{report.well.length?report.well.map(f=><p key={f.label}><Check size={16}/>{f.label}</p>):<p>Seu plano começa com cuidados simples. Isso não significa que você esteja sofrendo um golpe.</p>}<h3>Três prioridades</h3>{report.risks.slice(0,3).map(r=><p key={r.id}>{r.title} · {r.time}</p>)}</section>;
 if(!question)return null;
 async function next(){if(!question)return;if(!data.state.answers[question.id])return;if(step===questions.length-1){await save({...data.state,diagnosticCompleted:true});setEditing(false);}else setStep(step+1);}
 return <section className="protection-diagnosis"><span className="protection-eyebrow">Diagnóstico de proteção</span><div className="protection-step"><span>Pergunta {step+1} de {questions.length}</span><span>Respostas salvas a cada escolha</span></div><progress max={questions.length} value={step+1}/><h2>{question.title}</h2><div className="protection-options">{question.options.map(option=><Button variant="outline" key={option.value} disabled={saving} className={cn('protection-option',data.state.answers[question.id]===option.value&&'is-selected')} onClick={()=>save({...data.state,answers:{...data.state.answers,[question.id]:answerSchema.parse(option.value)}}).catch(e=>notify(e.message))}>{option.label}{data.state.answers[question.id]===option.value&&<Check/>}</Button>)}</div><div className="protection-actions"><Button variant="ghost" disabled={step===0||saving} onClick={()=>setStep(step-1)}><ArrowLeft/>Voltar</Button><Button disabled={!data.state.answers[question.id]||saving} onClick={()=>next().catch(e=>notify(e.message))}>{saving?'Salvando…':step===questions.length-1?'Concluir diagnóstico':'Continuar'}<ArrowRight/></Button></div></section>;
}
