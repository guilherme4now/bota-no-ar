import { authenticateCronRequest } from '../../../integrations/supabase/cron-auth';
import { getAdminClient, getEvolutionConfig, evolutionFetch, encodeName } from '../evolution-api/common';
import { restRemindersEnabled, runRestReminderBatch } from '../shared/scale-rest-reminders';

export async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return Response.json({error:'Método não permitido'},{status:405});
  const denied=await authenticateCronRequest(request);
  if(denied) return denied;
  if(!restRemindersEnabled()) return Response.json({status:'disabled',message:'Automação de avisos não habilitada.'},{status:503});
  try {
    const admin=getAdminClient();
    const config=await getEvolutionConfig();
    const result=await runRestReminderBatch(admin,(permit,text)=>evolutionFetch(config,'POST','/message/sendText/'+encodeName(permit.instance_name),{number:permit.phone,text}));
    return Response.json({status:result.errors?'attention':'processed',...result},{status:result.errors?503:200});
  } catch {
    return Response.json({error:'Fila de avisos indisponível. Nenhum reenvio automático.'},{status:503});
  }
}
