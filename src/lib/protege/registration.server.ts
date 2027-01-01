import { randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { stateSchema } from './schema';
import { buildRegistration, registrationMenu, registrationSummary, type RegistrationCommand } from './registration';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
export const registrationEnabled=()=>process.env['PROTEGE_WHATSAPP_CADASTRO_ENABLED']==='true';
export async function registrationReply(userId:string,phone:string,command:RegistrationCommand):Promise<string>{
 if(!registrationEnabled())return 'O cadastro pelo WhatsApp ainda não está habilitado. Use o Protege no celular.';
 const db=admin();
 const profile=await db.from('protege_profiles').select('state,version').eq('user_id',userId).maybeSingle();
 if(profile.error||!profile.data)return 'Não foi possível validar seu perfil.';
 const state=stateSchema.parse(profile.data.state);
 if(state.antiscamPhone!==phone||state.registrationPhone!==phone)return 'Autorize separadamente o cadastro pelo WhatsApp em Protege > Segurança Digital.';
 if(command.kind==='menu'||command.kind==='invalid')return registrationMenu;
 if(command.kind==='cancel'){
  const r=await db.from('protege_whatsapp_drafts').delete().eq('user_id',userId);
  return r.error?'Não foi possível confirmar o cancelamento.':'Cadastro pendente cancelado.';
 }
 if(command.kind==='confirm'){
  const r=await db.rpc('confirm_protege_whatsapp_draft',{p_user_id:userId,p_phone:phone,p_code:command.code});
  return r.error?'Não foi possível confirmar o cadastro. Consulte o aplicativo antes de tentar novamente.':r.data===true?'Cadastro salvo no seu Protege.':'Código inválido, expirado ou dados alterados. Inicie um novo cadastro.';
 }
 let draft;
 try{draft=buildRegistration(command,state.sos,randomUUID(),phone);}catch{return 'Dados inválidos, contato repetido ou limite de contatos atingido.\n'+registrationMenu;}
 const code=String(randomInt(100000,1000000));
 const result=await db.rpc('stage_protege_whatsapp_draft',{p_user_id:userId,p_phone:phone,p_version:profile.data.version,p_kind:draft.kind,p_payload:draft.payload,p_code:code});
 if(result.error||result.data!==true)return 'Não foi possível preparar o cadastro. Revise seu perfil no aplicativo.';
 return registrationSummary(draft)+'\nRevise e envie CONFIRMAR '+code+' em até 10 minutos. Para descartar, envie CANCELAR. Nada foi salvo no seu patrimônio ainda.';
}
