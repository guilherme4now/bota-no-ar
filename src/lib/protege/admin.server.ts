import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { SupabaseClient } from '@supabase/supabase-js';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
const sources=[
 ['profiles','protege_profiles'],['assets','protege_assets'],['records','protege_records'],
 ['sos','protege_sos_dispatches'],['reminderConsents','protege_reminder_consents'],['reminders','protege_reminder_dispatches'],
 ['checkins','protege_checkins'],['antiscam','protege_antiscam_dispatches'],['breach','protege_breach_checks']
] as const;
export async function getProtegeOperations(){
 const counts=await Promise.all(sources.map(async ([key,table])=>{
  try{const result=await admin().from(table).select('*',{count:'exact',head:true});return [key,result.error?null:result.count] as const;}catch{return [key,null] as const;}
 }));
 const enabled={
  sos:process.env['PROTEGE_SOS_ENABLED']==='true',
  reminders:process.env['PROTEGE_REMINDERS_ENABLED']==='true',
  checkins:process.env['PROTEGE_CHECKIN_ENABLED']==='true',
  antiscam:process.env['PROTEGE_ANTISCAM_ENABLED']==='true',
  registration:process.env['PROTEGE_WHATSAPP_CADASTRO_ENABLED']==='true',
  breach:process.env['PROTEGE_BREACH_ENABLED']==='true',
 };
 // Only aggregate counts and flags, never raw records or config values.
 return {counts:Object.fromEntries(counts) as Record<typeof sources[number][0],number|null>,enabled,checkedAt:new Date().toISOString()};
}
