import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { eraseVault, type PurgeStorage } from './purge';
const admin=()=>supabaseAdmin as unknown as SupabaseClient;
export async function purgePersonalProtection(userId:string){
  // No client-supplied userId: caller passes the authenticated session identity.
  const preflight=await admin().rpc('purge_protege_personal_data',{p_user_id:userId,p_dry_run:true});
  if(preflight.error||preflight.data!==true)throw new Error('Exclusão completa ainda não está disponível. Nenhum dado foi excluído.');
  const revoked=await admin().from('protege_reminder_consents').delete().eq('user_id',userId);
  if(revoked.error)throw new Error('Não foi possível pausar os lembretes. Nenhum documento foi excluído.');
  const storage=admin().storage.from('protege-vault') as unknown as PurgeStorage;
  await eraseVault(storage,userId);
  const result=await admin().rpc('purge_protege_personal_data',{p_user_id:userId,p_dry_run:false});
  if(result.error||result.data!==true)throw new Error('Documentos removidos, mas a exclusão dos registros não foi confirmada. Tente novamente.');
  return {ok:true};
}
