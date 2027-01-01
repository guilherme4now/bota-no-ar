import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { stateSchema } from './schema';
import { dedicatedConfig } from './sos.server';
import { sendProtegeText } from './reminders.server';
import { checkinNotice, checkinStatusSchema, type Checkin, type StartCheckin } from './checkin';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
const hash=(phone:string)=>createHash('sha256').update('protege-checkin:'+phone).digest('hex');
const fields='id,contact_id,due_at,status';
function parse(row:{id:string;contact_id:string;due_at:string;status:unknown}):Checkin{return {id:row.id,contact_id:row.contact_id,due_at:row.due_at,status:checkinStatusSchema.parse(row.status)};}
async function config(userId:string){return process.env['PROTEGE_CHECKIN_ENABLED']==='true'?dedicatedConfig(userId):null;}
async function schedulerReady(now=Date.now()){
 const r=await admin().from('protege_checkin_runtime').select('last_run_at').eq('id',1).maybeSingle();
 const stamp=Date.parse(r.data?.last_run_at??'');return !r.error&&Number.isFinite(stamp)&&stamp<=now+10000&&now-stamp<=180000;
}
async function settings(userId:string){
 const r=await admin().from('protege_profiles').select('state').eq('user_id',userId).maybeSingle();
 if(r.error||!r.data)throw new Error('Contatos indisponíveis.');
 return stateSchema.parse(r.data.state).sos;
}
export async function checkinState(userId:string){
 try {
  const result=await admin().from('protege_checkins').select(fields).eq('user_id',userId).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(result.error)throw new Error('unavailable');
  return {available:!!await config(userId)&&await schedulerReady(),checkin:result.data?parse(result.data):null,historyAvailable:true};
 }catch{return {available:false,checkin:null,historyAvailable:false};}
}
export async function startCheckin(userId:string,input:StartCheckin){
 if(!await config(userId)||!await schedulerReady())throw new Error('Envio automático de chegada não habilitado. Combine o aviso diretamente com seu contato.');
 const s=await settings(userId),c=s.contacts.find(x=>x.id===input.contactId&&x.authorizedByUser);
 if(!c||!s.senderName)throw new Error('Contato autorizado não encontrado.');
 const r=await admin().rpc('start_protege_checkin',{p_user_id:userId,p_contact_id:c.id,p_phone_hash:hash(c.phone),p_minutes:input.minutes});
 if(r.error||!r.data)throw new Error('Não foi possível agendar. Pode existir um aviso ativo ou o limite diário foi atingido.');
 return parse(r.data);
}
export async function finishCheckin(userId:string,id:string,arrived:boolean){
 const r=await admin().from('protege_checkins').update({status:arrived?'arrived':'cancelled'}).eq('user_id',userId).eq('id',id).eq('status','waiting').select(fields).maybeSingle();
 if(r.error||!r.data)throw new Error('O aviso pode já ter iniciado. Atualize antes de tentar novamente.');
 return parse(r.data);
}
export async function runCheckins(now=new Date()){
 if(process.env['PROTEGE_CHECKIN_ENABLED']!=='true')return {available:false,accepted:0,errors:0,unconfirmed:0};
 const expired=await admin().from('protege_checkins').update({status:'expired'}).eq('status','waiting').lt('due_at',new Date(now.getTime()-30*60000).toISOString());
 if(expired.error)throw new Error('checkin unavailable');
 const r=await admin().from('protege_checkins').select('id,user_id,contact_id,phone_hash').eq('status','waiting').lte('due_at',now.toISOString()).order('due_at').limit(20);
 if(r.error)throw new Error('unavailable');
 let accepted=0,errors=0,unconfirmed=0;
 for(const row of r.data??[]){
  try{
   const cfg=await config(row.user_id);
   if(!cfg)continue;
   // Atomic compare-and-update only if still waiting and due; cancellation wins before reservation.
   const claim=await admin().from('protege_checkins').update({status:'reserved'}).eq('id',row.id).eq('user_id',row.user_id).eq('status','waiting').lte('due_at',now.toISOString()).select('id').maybeSingle();
   if(claim.error)throw new Error('claim failed');if(!claim.data)continue;
   const s=await settings(row.user_id),c=s.contacts.find(x=>x.id===row.contact_id&&x.authorizedByUser&&hash(x.phone)===row.phone_hash);
   const result=c&&s.senderName?await sendProtegeText(cfg,c.phone,checkinNotice(s.senderName)):{status:'rejected' as const};
   const saved=await admin().from('protege_checkins').update({status:result.status}).eq('id',row.id).eq('user_id',row.user_id).eq('status','reserved').select('id').maybeSingle();
   if(saved.error||!saved.data)throw new Error('result uncertain');
   if(result.status==='accepted')accepted++;else if(result.status==='unconfirmed')unconfirmed++;else errors++;
  }catch{errors++;}
 }
 if(!errors&&!unconfirmed){const heartbeat=await admin().from('protege_checkin_runtime').upsert({id:1,last_run_at:now.toISOString()});if(heartbeat.error)throw new Error('scheduler heartbeat unavailable');}
 return {available:true,accepted,errors,unconfirmed};
}
