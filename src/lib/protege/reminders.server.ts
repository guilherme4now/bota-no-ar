import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { recordSchemas, type CentralRecord, type CentralAsset } from './central';
import { assetSchema } from './schema';
import { brazilDate, hasReminders, reminderCounts, reminderText } from './reminders';
import type { DedicatedEvolutionConfig, ProviderResult } from './sos-dispatch';

const admin=()=>supabaseAdmin as unknown as SupabaseClient;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function pilotPhones(raw:string|undefined):Map<string,string>{
  const pairs=new Map<string,string>(), phones=new Set<string>();
  if(!raw)return pairs;
  for(const pair of raw.split(',')){
    const [id,phone,...rest]=pair.trim().split('=');
    if(!id||!phone||rest.length||!uuid.test(id)||!/^55[1-9]\d{9,10}$/.test(phone)||pairs.has(id)||phones.has(phone)||pairs.size>=10)return new Map();
    pairs.set(id,phone);phones.add(phone);
  }
  return pairs;
}
const fingerprint=(phone:string)=>createHash('sha256').update('protege-reminders:'+phone).digest('hex');
async function config():Promise<DedicatedEvolutionConfig|null>{
  if(process.env['PROTEGE_REMINDERS_ENABLED']!=='true')return null;
  const url=process.env['PROTEGE_REMINDERS_EVOLUTION_URL']?.trim().replace(/\/+$/,'');
  const key=process.env['PROTEGE_REMINDERS_EVOLUTION_API_KEY']?.trim();
  const instance=process.env['PROTEGE_REMINDERS_EVOLUTION_INSTANCE']?.trim();
  if(!url||!key||!instance||!/^protege-reminders-[a-zA-Z0-9_-]{1,48}$/.test(instance)||instance===process.env['PROTEGE_EVOLUTION_INSTANCE']?.trim())return null;
  try{
    const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;
    const r=await admin().from('whatsapp_instances').select('id').eq('instance_name',instance).limit(1);
    if(r.error||r.data?.length)return null;
    return {url,key,instance};
  }catch{return null;}
}
export async function reminderStatus(userId:string){
  try{
    const phone=pilotPhones(process.env['PROTEGE_REMINDERS_VERIFIED_PHONES']).get(userId);
    const [consent,last,cfg]=await Promise.all([
      admin().from('protege_reminder_consents').select('phone_fingerprint').eq('user_id',userId).maybeSingle(),
      admin().from('protege_reminder_dispatches').select('day,status').eq('user_id',userId).order('day',{ascending:false}).limit(1).maybeSingle(),
      config(),
    ]);
    if(consent.error||last.error)throw new Error('unavailable');
    return {available:!!phone&&!!cfg,enabled:!!phone&&consent.data?.phone_fingerprint===fingerprint(phone),hasConsent:!!consent.data,maskedPhone:phone?`+55 •••• ${phone.slice(-4)}`:null,last:last.data as {day:string;status:string}|null};
  }catch{return {available:false,enabled:false,hasConsent:false,maskedPhone:null,last:null};}
}
export async function setReminderConsent(userId:string,enabled:boolean){
  if(!enabled){
    const r=await admin().from('protege_reminder_consents').delete().eq('user_id',userId);
    if(r.error)throw new Error('Não foi possível desativar. Tente novamente.');
  }else{
    const phone=pilotPhones(process.env['PROTEGE_REMINDERS_VERIFIED_PHONES']).get(userId);
    if(!phone||!await config())throw new Error('Canal de lembretes indisponível.');
    const r=await admin().from('protege_reminder_consents').upsert({user_id:userId,phone_fingerprint:fingerprint(phone),consented_at:new Date().toISOString()});
    if(r.error)throw new Error('Não foi possível ativar os lembretes.');
  }
  return reminderStatus(userId);
}
async function loadItems(userId:string){
  // Fail closed rather than sending from a truncated or malformed collection.
  const [rows,assets]=await Promise.all([
    admin().from('protege_records').select('id,kind,asset_id,details,updated_at',{count:'exact'}).eq('user_id',userId).range(0,999),
    admin().from('protege_assets').select('id,details',{count:'exact'}).eq('user_id',userId).range(0,999),
  ]);
  if(rows.error||assets.error||rows.count!==rows.data?.length||assets.count!==assets.data?.length)throw new Error('incomplete');
  const records:CentralRecord[]=(rows.data??[]).map(r=>{
    const kind=r.kind as keyof typeof recordSchemas;
    if(!Object.hasOwn(recordSchemas,kind))throw new Error('invalid kind');
    return {id:r.id,kind,assetId:r.asset_id,details:recordSchemas[kind].parse(r.details),updatedAt:r.updated_at} as CentralRecord;
  });
  const items:CentralAsset[]=(assets.data??[]).map(r=>{
    const a=assetSchema.parse(r.details);return {id:r.id,name:a.name,value:a.value,warrantyEnd:a.warrantyEnd,hasReceipt:a.files.some(f=>f.kind==='receipt')};
  });
  return {records,items};
}
export async function sendProtegeText(config:DedicatedEvolutionConfig,phone:string,message:string,fetcher:typeof fetch=fetch):Promise<ProviderResult>{
  try{
    const res=await fetcher(`${config.url}/message/sendText/${encodeURIComponent(config.instance)}`,{method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify({number:phone,text:message}),signal:AbortSignal.timeout(8000),redirect:'error'});
    if(!res.ok)return {status:[400,401,403,404,422].includes(res.status)?'rejected':'unconfirmed',providerMessageId:null};
    const data=await res.json();
    const id=data?.key?.id;
    return typeof id==='string'&&id.length>0&&id.length<=200?{status:'accepted',providerMessageId:id}:{status:'unconfirmed',providerMessageId:null};
  }catch{return {status:'unconfirmed',providerMessageId:null};}
}
export function sendReminder(config:DedicatedEvolutionConfig,phone:string,fetcher:typeof fetch=fetch){return sendProtegeText(config,phone,reminderText(),fetcher);}
export async function runReminders(now=new Date()){
  const cfg=await config();
  const phones=pilotPhones(process.env['PROTEGE_REMINDERS_VERIFIED_PHONES']);
  if(!cfg||!phones.size)return {available:false,accepted:0,errors:0,unconfirmed:0};
  const day=brazilDate(now);
  let accepted=0,errors=0,unconfirmed=0;
  for(const [userId,phone] of phones){
    try{
      const hash=fingerprint(phone);
      const {data:consent,error}=await admin().from('protege_reminder_consents').select('phone_fingerprint').eq('user_id',userId).maybeSingle();
      if(error)throw new Error('consent unavailable');
      if(consent?.phone_fingerprint!==hash)continue;
      const {records,items}=await loadItems(userId);
      if(!hasReminders(reminderCounts(records,items,day)))continue;
      const claim=await admin().rpc('claim_protege_reminder',{p_user_id:userId,p_day:day,p_phone_fingerprint:hash});
      if(claim.error)throw new Error('claim unavailable');
      if(claim.data!==true)continue;
      // A revoked consent or deleted reservation must not start a new send.
      const current=await admin().from('protege_reminder_consents').select('phone_fingerprint').eq('user_id',userId).maybeSingle();
      if(current.error||current.data?.phone_fingerprint!==hash)continue;
      const result=await sendReminder(cfg,phone);
      const write=await admin().from('protege_reminder_dispatches').update({status:result.status}).eq('user_id',userId).eq('day',day).select('day').maybeSingle();
      if(write.error||!write.data)throw new Error('result unavailable');
      if(result.status==='accepted')accepted++;else if(result.status==='unconfirmed')unconfirmed++;else errors++;
    }catch{errors++;}
  }
  return {available:true,accepted,errors,unconfirmed};
}
