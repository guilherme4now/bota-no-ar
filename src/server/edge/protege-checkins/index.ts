import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
import { runCheckins } from '@/lib/protege/checkin.server';
export async function handler(request:Request):Promise<Response>{
 if(request.method!=='POST')return Response.json({error:'Método não permitido'},{status:405});
 const denied=await authenticateCronRequest(request);if(denied)return denied;
 try{
  const result=await runCheckins();return Response.json(result,{status:!result.available||result.errors||result.unconfirmed?503:200});
 }catch{return Response.json({error:'Avisos de chegada indisponíveis.'},{status:503});}
}
