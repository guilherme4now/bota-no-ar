import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { vacationInputSchema } from '../../../lib/scale-vacations';
const scope=z.object({company_id:z.string().uuid(),unit_id:z.string().uuid()});
const input=scope.extend({action:z.enum(['approve','cancel']),confirmed:z.boolean(),vacation:vacationInputSchema.optional(),id:z.string().uuid().optional(),version:z.number().int().min(1).optional()});
export async function handleScaleVacations(req:Request,client:SupabaseClient):Promise<Response>{
 try{
  const raw=req.method==='GET'?Object.fromEntries(new URL(req.url).searchParams):await req.json();const s=scope.parse(raw);
  const access=await client.rpc('has_company_access',{p_company_id:s.company_id,p_unit_id:s.unit_id,p_manager_only:true});
  if(access.error||!access.data)return Response.json({error:'Apenas gestores autorizados desta unidade.'},{status:403});
  if(req.method==='GET'){
   const [vacations,employees]=await Promise.all([client.from('scale_vacations').select('*').eq('company_id',s.company_id).eq('unit_id',s.unit_id).order('start_date',{ascending:false}).limit(500),client.from('scale_employees').select('id,display_name,active').eq('company_id',s.company_id).eq('unit_id',s.unit_id)]);
   if(vacations.error||employees.error)throw new Error('Não foi possível consultar férias e equipe.');return Response.json({data:{vacations:vacations.data,employees:employees.data}});
  }
  if(req.method!=='POST')return Response.json({error:'Método não permitido.'},{status:405});
  const b=input.parse(raw);if(!b.confirmed)return Response.json({error:'Confirme a ação antes de alterar férias.'},{status:400});
  if(b.action==='approve'){
   if(!b.vacation)throw new Error('Informe colaborador e período.');
   const result=await client.from('scale_vacations').insert({...s,...b.vacation,status:'approved'}).select('id').single();
   if(result.error)throw new Error(result.error.message.includes('Published shift')?'Há turnos publicados nesse período. Revise a escala antes de aprovar férias.':result.error.message.includes('Overlapping vacation')?'Já há férias aprovadas nesse período.':'Não foi possível aprovar as férias. Confira o colaborador e as datas.');
   return Response.json({data:result.data});
  }
  if(!b.id||!b.version)throw new Error('Reabra as férias antes de cancelar.');
  const result=await client.from('scale_vacations').update({status:'cancelled'}).eq('id',b.id).eq('company_id',s.company_id).eq('unit_id',s.unit_id).eq('version',b.version).eq('status','approved').select('id').maybeSingle();
  if(result.error||!result.data)throw new Error('Este registro mudou. Atualize a lista.');return Response.json({data:result.data});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Confira colaborador, datas e período de férias.':e instanceof Error?e.message:'Não foi possível alterar férias.'},{status:400});}
}