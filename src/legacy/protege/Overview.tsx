import { ArrowRight, ClipboardCheck, ShieldCheck, Plus, MessageCircle, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { protectionScore } from '@/lib/protege/score';
import { money } from '@/lib/protege/schema';
import { useProtection } from './ProtectionContext';
import { WhatsAppPhoneSimulator } from '@/components/WhatsAppPhoneSimulator';
export function Overview(){
 const {data,navigate}=useProtection();const report=protectionScore(data.state.answers,data.assets);
 const pending=report.risks.filter(r=>!data.state.completed.includes(r.id));
 return <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
 <div className="min-w-0 space-y-6">
 <section className="rounded-2xl border border-border bg-card p-4 space-y-2.5" aria-label="Chat IA do Atentai Protege">
   <div className="flex flex-wrap items-center justify-between gap-2">
     <div>
       <span className="protection-eyebrow">Assistente conversacional</span>
       <h3 className="text-base font-semibold text-foreground">Chat IA do Atentai Protege</h3>
     </div>
     <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">Em breve</span>
   </div>
   <div className="flex flex-wrap gap-2">
     <input
       type="text"
       disabled
       placeholder="Em breve: converse aqui para analisar golpes, dúvidas e proteção patrimonial..."
       aria-label="Chat IA do Protege em breve"
       className="h-10 flex-1 min-w-[220px] rounded-lg border border-border bg-muted/40 px-3 text-sm text-muted-foreground cursor-not-allowed"
     />
     <Button type="button" variant="outline" disabled>Em breve</Button>
   </div>
 </section>
 <section className="protection-overview"><div><span className="protection-eyebrow"><ShieldCheck size={17}/>Minha proteção</span><h2>Mais preparo.<br/>Menos vulnerabilidades.</h2><p>Cuide do que é seu, um passo de cada vez.</p><div className="protection-actions"><Button onClick={()=>navigate('diagnosis')}><ClipboardCheck/>{data.state.diagnosticCompleted?'Revisar diagnóstico':'Fazer meu diagnóstico'}</Button><Button variant="outline" onClick={()=>navigate('assets')}><Plus/>Adicionar um bem</Button></div><span className="protection-private"><LockKeyhole size={14}/>Seus bens e documentos são privados.</span></div><div className="protection-score" aria-label={`Proteção ${data.state.diagnosticCompleted?report.score:'ainda não avaliada'}`}><ShieldCheck size={32}/><strong>{data.state.diagnosticCompleted?report.score:'—'}<small>/100</small></strong><span>{data.state.diagnosticCompleted?report.classification:'Diagnóstico pendente'}</span><progress max="100" value={data.state.diagnosticCompleted?report.score:0}/><small>Score demonstrativo, não é avaliação de seguro.</small></div></section>
 <section className="protection-metrics" aria-label="Resumo patrimonial">{[['Patrimônio cadastrado',money(report.total)],['Sem proteção informada',money(report.exposed)],['Ações pendentes',data.state.diagnosticCompleted?String(pending.length):'—'],['Plano concluído',`${data.state.completed.length}/${report.risks.length}`]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</section>
 <section className="protection-next"><div><span className="protection-eyebrow">{data.state.diagnosticCompleted?'Seu maior ponto de atenção':'Comece por aqui'}</span><h3>{data.state.diagnosticCompleted?(pending[0]?.title??'Mantenha seus cuidados em dia'):'Descubra seus pontos de atenção'}</h3><p>{data.state.diagnosticCompleted?(pending[0]?.why??'Revise seu diagnóstico quando algo mudar na sua rotina.'):'Responda 12 perguntas e receba um plano educativo para sua rotina.'}</p><Button variant="outline" onClick={()=>navigate(data.state.diagnosticCompleted?'recommendations':'diagnosis')}>Ver meu plano<ArrowRight/></Button></div><div><h3>Próximos passos</h3>{(data.state.diagnosticCompleted?pending.slice(0,3):report.risks.slice(0,3)).map((r,i)=><Button key={r.id} variant="ghost" className="protection-task" onClick={()=>navigate(r.section)}><span>{String(i+1).padStart(2,'0')}</span><span>{r.title}</span><ArrowRight/></Button>)}</div></section>
 <section className="protection-connection"><MessageCircle/><div><h3>WhatsApp do Protege</h3><p>{data.state.mockPhone?'Conexão demonstrativa · nenhum envio real':'Integração oficial aguardando configuração'}</p></div><Button variant="outline" onClick={()=>navigate('whatsapp')}>{data.state.mockPhone?'Ver preferências':'Conectar WhatsApp'}</Button></section>
 </div>
 <WhatsAppPhoneSimulator product="protege" className="xl:sticky xl:top-6" />
 </div>;
}
