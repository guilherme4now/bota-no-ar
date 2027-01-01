import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, MessageCircle, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadBreach,checkBreach } from '@/lib/protege/breach.functions';
import { loadScamChannel,setScamConsent,setRegistrationConsent } from '@/lib/protege/antiscam.functions';
import { useProtection } from './ProtectionContext';
export function DigitalSafety(){
 const {data,refresh,notify}=useProtection();
 const load=useServerFn(loadBreach),check=useServerFn(checkBreach),loadChannel=useServerFn(loadScamChannel),consent=useServerFn(setScamConsent),registration=useServerFn(setRegistrationConsent);
 const query=useQuery({queryKey:['protege-breach',data.userId],queryFn:()=>load(),retry:false});
 const channel=useQuery({queryKey:['protege-antiscam',data.userId],queryFn:()=>loadChannel(),retry:false});
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[optIn,setOptIn]=useState(false),[channelBusy,setChannelBusy]=useState(false);
 const [registrationConsent,setRegistrationChecked]=useState(false);
 const [result,setResult]=useState<{status:'found'|'not_found';names:string[]}|null>(null);
 async function run(){if(!confirmed||busy)return;setBusy(true);setResult(null);try{setResult(await check({data:{confirmed:true}}));}catch(e){notify(e instanceof Error?e.message:'Consulta indisponível.');}finally{setBusy(false);setConfirmed(false);}}
 async function toggle(enabled:boolean){setChannelBusy(true);try{await consent({data:{enabled}});await refresh();setOptIn(false);notify(enabled?'Consentimento salvo. O canal depende da ativação do webhook.':'Consentimento revogado.');}catch(e){notify(e instanceof Error?e.message:'Não foi possível salvar.');}finally{setChannelBusy(false);}}
 async function toggleRegistration(enabled:boolean){setChannelBusy(true);try{await registration({data:{enabled}});await refresh();setRegistrationChecked(false);notify(enabled?'Cadastro autorizado. Envie CADASTRAR no canal verificado.':'Cadastro desativado.');}catch(e){notify(e instanceof Error?e.message:'Não foi possível salvar.');}finally{setChannelBusy(false);}}
 return <div className="grid gap-4"><section className="rounded-xl border border-border bg-card p-4 grid gap-3"><h3 className="font-semibold flex items-center gap-2"><MessageCircle size={18}/>Tina Antigolpe no WhatsApp</h3><p className="text-sm text-muted-foreground">Piloto separado para análise de texto por sinais. Não abre URLs, não armazena o texto e não verifica a autenticidade. Prints e áudios precisam ser transcritos.</p>
 {channel.data?.available?<p className="text-sm">Número verificado no piloto: {channel.data.maskedPhone}. A configuração não confirma entrega.</p>:<p className="text-sm text-muted-foreground">Canal não habilitado ou indisponível. Use o analisador no início do Protege.</p>}
 {data.state.antiscamPhone?<Button variant="outline" disabled={channelBusy} onClick={()=>void toggle(false)}>Desativar Tina no WhatsApp</Button>:channel.data?.available&&<><label className="protection-checkbox"><input type="checkbox" checked={optIn} onChange={e=>setOptIn(e.target.checked)}/>Autorizo respostas educativas às mensagens que eu enviar neste canal.</label><Button disabled={!optIn||channelBusy} onClick={()=>void toggle(true)}>Autorizar canal de texto</Button></>}
 {data.state.antiscamPhone&&<div className="border-t border-border pt-3 grid gap-2"><h4 className="font-medium">Cadastro pelo WhatsApp</h4><p className="text-sm text-muted-foreground">Cadastre bens e contatos autorizados por texto. Nada é gravado sem confirmação. Anexos ficam no cofre do aplicativo.</p>
 {data.state.registrationPhone?<><p className="text-sm">Envie CADASTRAR no canal verificado. Não envie documentos ou senhas.</p><Button variant="outline" disabled={channelBusy} onClick={()=>void toggleRegistration(false)}>Desativar cadastro</Button></>:channel.data?.registrationAvailable?<><label className="protection-checkbox"><input type="checkbox" checked={registrationConsent} onChange={e=>setRegistrationChecked(e.target.checked)}/>Autorizo o processamento dos dados de cadastro que eu enviar por WhatsApp.</label><Button disabled={!registrationConsent||channelBusy} onClick={()=>void toggleRegistration(true)}>Autorizar cadastro</Button></>:<p className="text-sm text-muted-foreground">Cadastro por WhatsApp indisponível.</p>}
 </div>}
 </section>
 <section className="rounded-xl border border-border bg-card p-4 grid gap-3"><h3 className="font-semibold flex items-center gap-2"><ShieldCheck size={18}/>Exposição de e-mail</h3><p className="text-sm text-muted-foreground">Consulte vazamentos conhecidos do e-mail confirmado da sua conta. A consulta não comprova que a conta está segura. Não solicitamos senhas.</p>
 {query.data?.available?<><label className="protection-checkbox"><input type="checkbox" checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setResult(null);}}/>Autorizo enviar meu e-mail cadastrado ao Have I Been Pwned para esta consulta única.</label><Button disabled={!confirmed||busy} onClick={()=>void run()}>{busy?'Consultando…':'Consultar meu e-mail'}</Button></>:<p className="text-sm text-muted-foreground">Consulta integrada indisponível. Você pode usar o serviço externo diretamente.</p>}
 {result&&<div role="status" className="rounded-lg border border-border p-3"><strong>{result.status==='found'?'Exposição conhecida encontrada':'Nenhum resultado publicamente disponível'}</strong>{result.names.length>0&&<ul className="text-sm list-disc ml-5">{result.names.map(n=><li key={n}>{n}</li>)}</ul>}<p className="text-sm">Revise senhas reutilizadas, ative a autenticação em dois fatores e confira a segurança pelo canal oficial de cada serviço.</p></div>}
 <Button variant="outline" asChild><a href="https://haveibeenpwned.com/" target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Consultar e configurar alertas no serviço externo</a></Button><p className="text-xs text-muted-foreground">Fonte: Have I Been Pwned. Alertas recorrentes são gerenciados pelo serviço externo; não há monitoramento automático interno nesta versão.</p>
 </section></div>;
}
