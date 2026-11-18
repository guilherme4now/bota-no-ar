import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { completionIssues, setupAnswersSchema } from '../../../lib/scale-setup';
const scope = z.object({ company_id: z.string().uuid(), unit_id: z.string().uuid() });
const write = scope.extend({ answers: setupAnswersSchema, step: z.number().int().min(0).max(10), version: z.number().int().min(0), confirmed: z.boolean().default(false), preference_confirmed: z.boolean().default(false) });
export async function handleScaleSetup(req: Request, client: SupabaseClient): Promise<Response> {
 try {
  const url = new URL(req.url);
  const input = req.method==='GET' ? scope.parse(Object.fromEntries(url.searchParams)) : write.parse(await req.json());
  const { data: permitted, error: accessError } = await client.rpc('has_company_access',{p_company_id:input.company_id,p_unit_id:input.unit_id,p_manager_only:true});
  if(accessError || !permitted) return Response.json({error:'Apenas gestores autorizados desta unidade podem configurar a escala.'},{status:403});
  const {data:unit} = await client.from('company_units').select('id').eq('id',input.unit_id).eq('company_id',input.company_id).maybeSingle();
  if(!unit) return Response.json({error:'Unidade não encontrada.'},{status:404});
  if(req.method==='GET') {
   const {data,error}=await client.from('scale_setup_configs').select('*').eq('unit_id',input.unit_id).is('deleted_at',null).maybeSingle();
   if(error) throw error; return Response.json({data});
  }
  if(req.method!=='POST') return Response.json({error:'Método não permitido.'},{status:405});
  const body=write.parse(input);
  const {data:previous,error:previousError}=await client.from('scale_setup_configs').select('answers').eq('unit_id',body.unit_id).maybeSingle();
  if(previousError) throw previousError;
  if(JSON.stringify(previous?.answers?.preferences||{})!==JSON.stringify(body.answers.preferences)&&!body.preference_confirmed) return Response.json({error:'Confirme a preferência antes de salvar.'},{status:400});
  if(body.confirmed) { const issues=completionIssues(body.answers); if(issues.length) return Response.json({error:issues.join(' ')},{status:400}); }
  const allIds=[...new Set([...body.answers.employee_ids,...Object.keys(body.answers.preferences)])];
  if(allIds.length) {
   const {data:employees,error}=await client.from('scale_employees').select('id').eq('company_id',body.company_id).eq('unit_id',body.unit_id).in('id',allIds);
   if(error || employees?.length!==allIds.length) return Response.json({error:'Revise os colaboradores: todos devem pertencer a esta unidade.'},{status:400});
  }
  const values={company_id:body.company_id,unit_id:body.unit_id,answers:body.answers,step:body.step,status:body.confirmed?'completed':'draft'};
  // Compare-and-save prevents a second device overwriting newer answers silently.
  const query=body.version===0 ? client.from('scale_setup_configs').insert(values) : client.from('scale_setup_configs').update(values).eq('unit_id',body.unit_id).eq('version',body.version);
  const {data,error}=await query.select('*').maybeSingle();
  if(error?.code==='23505'||(!error&&!data)) return Response.json({error:'Esta configuração mudou em outra janela. Reabra para continuar com as respostas atuais.'},{status:409});
  if(error) throw error; return Response.json({data});
 } catch(error) { return Response.json({error:error instanceof z.ZodError ? error.issues[0]?.message : 'Não foi possível salvar a configuração. Tente novamente.'},{status:400}); }
}
