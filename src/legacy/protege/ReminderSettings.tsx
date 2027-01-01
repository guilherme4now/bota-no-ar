import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadReminderStatus, saveReminderConsent } from '@/lib/protege/reminders.functions';
import { useProtection } from './ProtectionContext';
const statuses:Record<string,string>={reserved:'reservado; resultado não confirmado',accepted:'aceito pelo provedor (entrega não confirmada)',rejected:'rejeitado',unconfirmed:'resultado incerto'};
export function ReminderSettings(){
  const {data,notify}=useProtection();const load=useServerFn(loadReminderStatus),save=useServerFn(saveReminderConsent),qc=useQueryClient();
  const key=['protege-reminders',data.userId];const query=useQuery({queryKey:key,queryFn:()=>load(),retry:false});
  const [busy,setBusy]=useState(false);const [consent,setConsent]=useState(false);
  const status=query.data;
  async function toggle(enabled:boolean){
    setBusy(true);
    try{const next=await save({data:{enabled}});qc.setQueryData(key,next);setConsent(false);notify(enabled?'Consentimento salvo. Nenhuma mensagem enviada agora.':'Lembretes desativados.');}
    catch(e){notify(e instanceof Error?e.message:'Não foi possível salvar.');}
    finally{setBusy(false);}
  }
  return <section className="protection-privacy grid gap-3"><h3 className="flex items-center gap-2"><Bell size={18}/>Lembretes automáticos de vencimentos</h3><p>Seguros: antecedência cadastrada, 7 e 1 dia quando dentro dessa antecedência; garantias: 30, 7 e 1 dia; pagamentos: 7 e 1 dia. Também no vencimento e no dia seguinte. No máximo um aviso diário, sem valores ou dados de bens no WhatsApp.</p>
  {query.isPending?<p role="status">Consultando canal…</p>:query.isError||!status?<><p role="status">Não foi possível consultar o canal. Nenhuma ativação confirmada.</p><Button variant="outline" disabled={busy} onClick={()=>void toggle(false)}>Revogar consentimento de lembretes</Button></>:<>
    <p role="status">{status.enabled&&status.available?'Consentimento ativo · envio depende do agendador':status.hasConsent?'Consentimento registrado · canal indisponível ou número alterado':'Desativado'}{status.maskedPhone&&` · ${status.maskedPhone}`}</p>
    {!status.available&&<p className="text-muted-foreground">Piloto indisponível para esta conta. Os alertas da Central continuam funcionando na tela.</p>}
    {status.last&&<p>Última tentativa ({status.last.day}): {statuses[status.last.status]??'resultado desconhecido'}.</p>}
    {status.hasConsent||!status.available?<Button variant="outline" disabled={busy} onClick={()=>void toggle(false)}>Desativar lembretes</Button>:status.available&&<><label className="protection-checkbox"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Autorizo o envio de lembretes para meu número indicado acima. Posso cancelar nesta tela a qualquer momento.</label><Button disabled={!consent||busy} onClick={()=>void toggle(true)}>Ativar lembretes</Button></>}
  </>}
  </section>;
}
