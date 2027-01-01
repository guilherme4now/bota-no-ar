import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
const key=()=>process.env['PROTEGE_HIBP_API_KEY'];
const allowed=(id:string)=>process.env['PROTEGE_BREACH_ENABLED']==='true'&&!!key()&&!!process.env['PROTEGE_BREACH_ALLOWED_USERS']?.split(',').map(x=>x.trim()).includes(id);
export async function breachAvailability(userId:string){
 if(!allowed(userId))return {available:false};
 const r=await admin().from('protege_breach_checks').select('user_id',{head:true,count:'exact'}).eq('user_id',userId);
 return {available:!r.error};
}
export async function queryBreach(email:string,apiKey:string,fetcher:typeof fetch=fetch){
 const response=await fetcher('https://haveibeenpwned.com/api/v3/breachedaccount/'+encodeURIComponent(email)+'?truncateResponse=true&includeUnverified=false',{headers:{'hibp-api-key':apiKey,'user-agent':'Atentai-Protege'},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(response.status===404)return {status:'not_found' as const,names:[] as string[]};
 if(!response.ok)throw new Error('Consulta indisponível. Nenhum resultado confirmado.');
 const rows=z.array(z.object({Name:z.string().min(1).max(200)})).max(10000).parse(await response.json());
 return {status:'found' as const,names:[...new Set(rows.map(r=>r.Name))].sort().slice(0,100)};
}
export async function checkOwnEmail(userId:string){
 if(!allowed(userId))throw new Error('Consulta externa não habilitada para esta conta.');
 const u=await supabaseAdmin.auth.admin.getUserById(userId);
 if(u.error||!u.data.user?.email||!u.data.user.email_confirmed_at)throw new Error('Confirme o e-mail da sua própria conta antes de consultar.');
 const reservation=await admin().rpc('claim_protege_breach',{p_user_id:userId});
 if(reservation.error||reservation.data!==true)throw new Error('A consulta está indisponível ou o limite diário foi atingido.');
 try{return await queryBreach(u.data.user.email,key()!);}catch{throw new Error('Consulta indisponível. Nenhum resultado confirmado.');}
}
