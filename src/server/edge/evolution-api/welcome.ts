import type { AdminClient, EvolutionConfig, InstanceRow } from './common';
import { encodeName, evolutionFetch, getEvolutionConfig, normalizePhone } from './common';

export type WelcomeState = 'sending' | 'sent' | 'failed' | null;
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {};
}
/** Identity comes from the connected provider, never a recipient supplied by the browser. */
export async function connectedIdentity(config: EvolutionConfig, name: string): Promise<{phone:string|null;profile:string|null}> {
  const result: unknown = await evolutionFetch(config, 'GET', `/instance/fetchInstances?instanceName=${encodeName(name)}`);
  const rows = Array.isArray(result) ? result.map(record) : [record(result)];
  const matches=rows.filter(row=>{
    const nested=record(row['instance']);
    const returnedName=row['name']??row['instanceName']??nested['instanceName'];
    return returnedName===name || (rows.length===1&&returnedName===undefined);
  });
  if(matches.length!==1)return{phone:null,profile:null};
  const first=matches[0]??{};
  const nested = record(first['instance']);
  const jid = first['ownerJid'] ?? nested['ownerJid'];
  const candidate = typeof jid === 'string' && /@(s\.whatsapp\.net|c\.us)$/.test(jid) ? jid.split('@')[0]?.split(':')[0] : null;
  let phone: string|null = null;
  try { if(candidate) phone=normalizePhone(candidate); } catch { /* Do not guess a recipient. */ }
  const profile = first['profileName'];
  return {phone,profile:typeof profile==='string'?profile:null};
}

/** A durable conditional claim prevents simultaneous polling/webhook sends and blind retries. */
export async function sendConnectionWelcome(admin:AdminClient,instance:InstanceRow):Promise<WelcomeState> {
  if(instance.connection_status!=='open'||!instance.phone_number||(instance.module_key!=='wallet'&&instance.module_key!=='scale')) return null;
  const phone=normalizePhone(instance.phone_number);
  const config=await getEvolutionConfig();
  const claim=await admin.from('whatsapp_instances').update({welcome_status:'sending',welcome_claimed_at:new Date().toISOString(),welcome_error:null}).eq('id',instance.id).eq('connection_status','open').is('welcome_status',null).select('id').maybeSingle();
  if(claim.error) throw claim.error;
  if(!claim.data){
    const existing=await admin.from('whatsapp_instances').select('welcome_status').eq('id',instance.id).maybeSingle();
    if(existing.error)throw existing.error;
    const status=existing.data?.welcome_status;
    return status==='sent'||status==='failed'||status==='sending'?status:null;
  }
  const text=instance.module_key==='wallet'
    ? 'Oi! Boas-vindas ao Atentai no Bolso. Seu WhatsApp está conectado. Sou seu assistente para organizar gastos, orçamento e dúvidas financeiras. Esta mensagem foi enviada para a sua conversa consigo mesmo. Antes de mudar dados, preciso da sua confirmação. Você também pode conversar comigo pelo painel.'
    : 'Oi! Boas-vindas ao Atentai Escala 5x2. Seu WhatsApp está conectado. Sou seu assistente para conferir turnos, folgas e organização da equipe. Esta mensagem foi enviada para a sua conversa consigo mesmo. As alterações precisam da aprovação do gestor, e cada funcionário consulta apenas seus próprios turnos publicados.';
  let sent:unknown;
  try { sent=await evolutionFetch(config,'POST',`/message/sendText/${encodeName(instance.instance_name)}`,{number:phone,text}); }
  catch {
    // No automatic replay: a lost response does not establish that nothing was sent.
    const failed=await admin.from('whatsapp_instances').update({welcome_status:'failed',welcome_error:'Não foi possível confirmar o envio. Confira a conversa consigo mesmo antes de tentar outra conexão.'}).eq('id',instance.id);
    if(failed.error)throw failed.error;
    return 'failed';
  }
  const messageId=record(record(sent)['key'])['id'];
  if(typeof messageId!=='string'||!messageId){
    // Keep the reservation unresolved instead of sending a duplicate.
    return 'sending';
  }
  const identity=await admin.from('whatsapp_instances').update({welcome_message_id:messageId}).eq('id',instance.id);
  if(identity.error)throw identity.error;
  const saved=await admin.from('whatsapp_messages').upsert({tenant_id:instance.company_id,instance_id:instance.id,message_id:messageId,direction:'outbound',remote_phone:phone,body:text,status:'sent'},{onConflict:'message_id',ignoreDuplicates:true});
  if(saved.error)throw saved.error;
  const completed=await admin.from('whatsapp_instances').update({welcome_status:'sent',welcome_sent_at:new Date().toISOString(),welcome_error:null}).eq('id',instance.id);
  if(completed.error)throw completed.error;
  return 'sent'; // Provider acceptance, not proof of delivery to the handset.
}
