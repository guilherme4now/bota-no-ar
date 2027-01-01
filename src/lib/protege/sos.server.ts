import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sosHistorySchema, type SosHistory, type SosStatus } from './sos';
import { type DedicatedEvolutionConfig, type SosLedger } from './sos-dispatch';

// A new, service-only ledger is provisioned via Lovable. Generated DB types remain untouched.
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
function rowEntry(row:{request_id:unknown;created_at:unknown;has_location:unknown;recipients:unknown}):SosHistory{
  return sosHistorySchema.parse({requestId:row.request_id,createdAt:row.created_at,hasLocation:row.has_location,recipients:row.recipients});
}
export async function dedicatedConfig(userId:string):Promise<DedicatedEvolutionConfig|null>{
  // Explicit pilot authorization. No fallback to company/scale/wallet or shared credentials.
  if(process.env['PROTEGE_SOS_ENABLED']!=='true'||!process.env['PROTEGE_SOS_ALLOWED_USERS']?.split(',').map(s=>s.trim()).includes(userId))return null;
  const url=process.env['PROTEGE_EVOLUTION_URL']?.trim().replace(/\/+$/,'');
  const key=process.env['PROTEGE_EVOLUTION_API_KEY']?.trim();
  const instance=process.env['PROTEGE_EVOLUTION_INSTANCE']?.trim();
  if(!url||!key||!instance||!/^protege[-_][a-zA-Z0-9_-]{1,64}$/.test(instance))return null;
  try{
    const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;
    const result=await admin().from('whatsapp_instances').select('id').eq('instance_name',instance).limit(1);
    if(result.error||result.data?.length)return null;
    return {url,key,instance};
  }catch{return null;}
}
export function createSosLedger():SosLedger{return {
  async find(userId,requestId){
    const {data,error}=await admin().from('protege_sos_dispatches').select('request_id,created_at,has_location,recipients').eq('user_id',userId).eq('request_id',requestId).maybeSingle();
    if(error)throw new Error('Histórico SOS indisponível. Nenhum novo envio foi iniciado.');
    return data?rowEntry(data):null;
  },
  async claim(userId,entry){
    const {data,error}=await admin().rpc('claim_protege_sos_dispatch',{p_user_id:userId,p_request_id:entry.requestId,p_has_location:entry.hasLocation,p_recipients:entry.recipients});
    if(error||!data||typeof data!=='object')throw new Error('Não foi possível reservar o alerta. Nenhuma nova mensagem foi iniciada.');
    if(data.rate_limited)throw new Error('Limite de alertas atingido. Use o telefone ou o WhatsApp manualmente se precisar de ajuda.');
    if(typeof data.claimed!=='boolean'||!data.entry)throw new Error('Reserva SOS indisponível.');
    return {claimed:data.claimed,entry:rowEntry(data.entry)};
  },
  async update(userId,entry){
    const {data,error}=await admin().from('protege_sos_dispatches').update({recipients:entry.recipients}).eq('user_id',userId).eq('request_id',entry.requestId).select('request_id').maybeSingle();
    if(error||!data)throw new Error('Resultado do envio incerto. Consulte o histórico; não repita automaticamente.');
  },
};}
export async function loadSosStatus(userId:string):Promise<SosStatus>{
  try{
    const {data,error}=await admin().from('protege_sos_dispatches').select('request_id,created_at,has_location,recipients').eq('user_id',userId).order('created_at',{ascending:false}).limit(30);
    if(error)throw new Error('ledger unavailable');
    return {automaticAvailable:Boolean(await dedicatedConfig(userId)),historyAvailable:true,history:(data??[]).map(rowEntry)};
  }catch{return {automaticAvailable:false,historyAvailable:false,history:[]};}
}
