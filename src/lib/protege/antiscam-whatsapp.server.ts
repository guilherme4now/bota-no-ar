import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { pilotPhones,sendProtegeText } from './reminders.server';
import { stateSchema, emptyState } from './schema';
import { parseRegistration } from './registration';
import { registrationEnabled,registrationReply } from './registration.server';
import { scamReply } from './antiscam';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
export function validScamSignature(raw:string,signature:string|null,secret:string):boolean{
 if(!secret||secret.length<32||!signature||!/^sha256=[0-9a-f]{64}$/i.test(signature))return false;
 const expected=createHmac('sha256',secret).update(raw).digest();
 return timingSafeEqual(expected,Buffer.from(signature.slice(7),'hex'));
}
export type ScamInbound={id:string;phone:string;text:string;kind:'text'|'media';timestamp:number;forwarded?:boolean};
export function parseScamInbound(payload:unknown,instance:string,now=Date.now()):ScamInbound|null{
 if(!payload||typeof payload!=='object')return null;
 const p=payload as Record<string,unknown>;
 if(p['instance']!==instance||typeof p['event']!=='string'||p['event'].toLowerCase().replace(/_/g,'.')!=='messages.upsert')return null;
 // Only single direct user-authored inbound message; never group, bot echo or status.
 const item=p['data'] as {key?:{id?:unknown;remoteJid?:unknown;fromMe?:unknown};messageTimestamp?:unknown;message?:{conversation?:unknown;extendedTextMessage?:{text?:unknown;contextInfo?:{isForwarded?:boolean;forwardingScore?:number}};imageMessage?:unknown;audioMessage?:unknown}}|undefined;
 if(!item||Array.isArray(item)||item.key?.fromMe!==false||typeof item.key.id!=='string'||!item.key.id||item.key.id.length>200||typeof item.key.remoteJid!=='string')return null;
 const match=/^(55[1-9]\d{9,10})@s\.whatsapp\.net$/.exec(item.key.remoteJid);
 if(!match)return null;
 const timestamp=Number(item.messageTimestamp)*1000;
 if(!Number.isFinite(timestamp)||timestamp<now-300000||timestamp>now+10000)return null;
 const text=item.message?.conversation??item.message?.extendedTextMessage?.text;
 if(typeof text==='string'&&text.trim()&&text.length<=8000)return{id:item.key.id,phone:match[1]!,text,kind:'text',timestamp,forwarded:!!item.message?.extendedTextMessage?.contextInfo?.isForwarded||!!item.message?.extendedTextMessage?.contextInfo?.forwardingScore};
 if(item.message?.imageMessage||item.message?.audioMessage)return{id:item.key.id,phone:match[1]!,text:'',kind:'media',timestamp};
 return null;
}
async function config(){
 if(process.env['PROTEGE_ANTISCAM_ENABLED']!=='true')return null;
 const url=process.env['PROTEGE_ANTISCAM_EVOLUTION_URL']?.trim().replace(/\/+$/,'');
 const key=process.env['PROTEGE_ANTISCAM_EVOLUTION_API_KEY']?.trim();
 const instance=process.env['PROTEGE_ANTISCAM_EVOLUTION_INSTANCE']?.trim();
 const secret=process.env['PROTEGE_ANTISCAM_WEBHOOK_SECRET'];
 if(!url||!key||!instance||!secret||secret.length<32||!/^protege-antiscam-[a-zA-Z0-9_-]{1,48}$/.test(instance)||instance===process.env['PROTEGE_EVOLUTION_INSTANCE']||instance===process.env['PROTEGE_REMINDERS_EVOLUTION_INSTANCE'])return null;
 try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;
 const r=await admin().from('whatsapp_instances').select('id').eq('instance_name',instance).limit(1);
 return r.error||r.data?.length?null:{url,key,instance,secret};}catch{return null;}
}
export async function scamChannelStatus(userId:string){
 const cfg=await config(),phone=pilotPhones(process.env['PROTEGE_ANTISCAM_VERIFIED_PHONES']).get(userId);
 if(!cfg||!phone)return {available:false,maskedPhone:null,registrationAvailable:false};
 const {error}=await admin().from('protege_antiscam_dispatches').select('user_id',{head:true,count:'exact'}).eq('user_id',userId);
 const registration=registrationEnabled()&&!error?await admin().from('protege_whatsapp_drafts').select('user_id',{head:true,count:'exact'}).eq('user_id',userId):null;
 return {available:!error,registrationAvailable:!!registration&&!registration.error,maskedPhone:`+55 •••• ${phone.slice(-4)}`};
}
async function optedIn(userId:string,phone:string):Promise<boolean>{
 const r=await admin().from('protege_profiles').select('state').eq('user_id',userId).maybeSingle();
 if(r.error||!r.data)return false;
 return stateSchema.parse(r.data.state).antiscamPhone===phone;
}
export async function handleScamWebhook(request:Request):Promise<Response>{
 if(request.method!=='POST')return new Response(null,{status:405});
 const cfg=await config();if(!cfg)return new Response(null,{status:503});
 try {
 const reader=request.body?.getReader();if(!reader)return new Response(null,{status:400});
 const decoder=new TextDecoder();let raw='',length=0;
 for(;;){const next=await reader.read();if(next.done)break;length+=next.value.byteLength;if(length>65536){await reader.cancel();return new Response(null,{status:413});}raw+=decoder.decode(next.value,{stream:true});}raw+=decoder.decode();
 if(!validScamSignature(raw,request.headers.get('x-protege-signature'),cfg.secret))return new Response(null,{status:401});
 const inbound=parseScamInbound(JSON.parse(raw),cfg.instance);
 if(!inbound)return new Response(null,{status:204});
 const userId=[...pilotPhones(process.env['PROTEGE_ANTISCAM_VERIFIED_PHONES'])].find(([,p])=>p===inbound.phone)?.[0];
 if(!userId||!await optedIn(userId,inbound.phone))return new Response(null,{status:204});
 const fingerprint=createHash('sha256').update(cfg.instance+'|'+inbound.id).digest('hex');
 const claim=await admin().rpc('claim_protege_antiscam',{p_user_id:userId,p_fingerprint:fingerprint});
 if(claim.error)return new Response(null,{status:503});if(claim.data!==true)return new Response(null,{status:204});
 if(!await optedIn(userId,inbound.phone))return new Response(null,{status:204});
 const command=inbound.kind==='text'&&!inbound.forwarded?parseRegistration(inbound.text):null;
 const response=command?await registrationReply(userId,inbound.phone,command):inbound.kind==='media'?'Tina Antigolpe: não analiso arquivos, prints ou áudios automaticamente neste canal. Envie somente o texto ou transcrição, sem dados pessoais, links clicáveis ou códigos de acesso.':scamReply(inbound.text);
 const result=await sendProtegeText(cfg,inbound.phone,response);
 const update=await admin().from('protege_antiscam_dispatches').update({status:result.status}).eq('user_id',userId).eq('fingerprint',fingerprint).select('fingerprint').maybeSingle();
 return new Response(null,{status:update.error||!update.data?503:204});
 }catch{return new Response(null,{status:400});}
}
// A phone is selected from operator-verified mappings, never supplied by the user.
export async function updateScamConsent(userId:string,enabled:boolean){
 const phone=enabled?pilotPhones(process.env['PROTEGE_ANTISCAM_VERIFIED_PHONES']).get(userId):null;
 if(enabled&&(!phone||!(await scamChannelStatus(userId)).available))throw new Error('Canal indisponível.');
 const r=await admin().from('protege_profiles').select('state,version').eq('user_id',userId).maybeSingle();
 if(r.error)throw new Error('Não foi possível consultar seu perfil.');
 if(!r.data&&!enabled)return {enabled:false};
 const state={...(r.data?stateSchema.parse(r.data.state):emptyState()),antiscamPhone:phone??null};
 if(!enabled||state.registrationPhone!==phone)state.registrationPhone=null;
 const saved=r.data?await admin().from('protege_profiles').update({state}).eq('user_id',userId).eq('version',r.data.version).select('version').maybeSingle():await admin().from('protege_profiles').insert({user_id:userId,state}).select('version').single();
 if(saved.error||!saved.data)throw new Error('Dados alterados em outra janela. Atualize e tente novamente.');
 return {enabled:!!phone};
}

export async function updateRegistrationConsent(userId:string,enabled:boolean){
 const phone=pilotPhones(process.env['PROTEGE_ANTISCAM_VERIFIED_PHONES']).get(userId);
 if(enabled&&(!phone||!(await scamChannelStatus(userId)).registrationAvailable))throw new Error('Cadastro indisponível.');
 const r=await admin().from('protege_profiles').select('state,version').eq('user_id',userId).maybeSingle();
 if(r.error||!r.data)throw new Error('Perfil indisponível.');
 const state=stateSchema.parse(r.data.state);
 if(enabled&&state.antiscamPhone!==phone)throw new Error('Autorize primeiro o canal de texto.');
 const saved=await admin().from('protege_profiles').update({state:{...state,registrationPhone:enabled?phone:null}}).eq('user_id',userId).eq('version',r.data.version).select('version').maybeSingle();
 if(saved.error||!saved.data)throw new Error('Dados alterados. Atualize e tente novamente.');
 if(!enabled)await admin().from('protege_whatsapp_drafts').delete().eq('user_id',userId);
 return {enabled};
}
