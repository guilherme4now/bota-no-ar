import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { assetSchema, emptyState, stateSchema, type ProtectionData } from './schema';
import { isPrivateAssetPath } from './privacy';

export const loadProtection = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async ({context}):Promise<ProtectionData> => {
 const [profile,assets]=await Promise.all([
 context.supabase.from('protege_profiles').select('state,version').eq('user_id',context.userId).maybeSingle(),
 context.supabase.from('protege_assets').select('id,details,updated_at').eq('user_id',context.userId).order('created_at',{ascending:false}),
 ]);
 if(profile.error||assets.error) throw new Error('Não foi possível carregar sua proteção. Tente novamente.');
 return {state:profile.data?stateSchema.parse(profile.data.state):emptyState(),version:profile.data?.version??0,userId:context.userId,assets:(assets.data??[]).map(a=>({...a,details:assetSchema.parse(a.details)}))};
});
export const saveProtection = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator((input:unknown)=>z.object({state:stateSchema,version:z.number().int().min(0)}).parse(input))
.handler(async({data,context})=>{
 if(data.state.diagnosticCompleted && Object.keys(data.state.answers).length!==12) throw new Error('Responda todas as perguntas antes de concluir.');
 const values={user_id:context.userId,state:data.state};
 const result=data.version===0
 ?await context.supabase.from('protege_profiles').insert(values).select('version').single()
 :await context.supabase.from('protege_profiles').update(values).eq('user_id',context.userId).eq('version',data.version).select('version').maybeSingle();
 if(result.error||!result.data) throw new Error('Os dados mudaram em outra janela ou não puderam ser salvos. Atualize a página antes de tentar novamente.');
 return {version:result.data.version};
});
export const saveProtectionAsset = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator((input:unknown)=>z.object({id:z.string().uuid().optional(),details:assetSchema}).parse(input))
.handler(async({data,context})=>{
 const id=data.id??crypto.randomUUID();
 for(const file of data.details.files) {
  if(!isPrivateAssetPath(file.path,context.userId,id)) throw new Error('Documento não pertence a este bem.');
 }
 const result=data.id
 ?await context.supabase.from('protege_assets').update({details:data.details}).eq('id',id).eq('user_id',context.userId).select('id').single()
 :await context.supabase.from('protege_assets').insert({id,user_id:context.userId,details:data.details}).select('id').single();
 if(result.error) throw new Error('Não foi possível salvar o bem. Tente novamente.');
 return result.data;
});
export const deleteProtectionAsset = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator((input:unknown)=>z.object({id:z.string().uuid()}).parse(input))
.handler(async({data,context})=>{
 const row=await context.supabase.from('protege_assets').select('details').eq('id',data.id).eq('user_id',context.userId).single();
 if(row.error) throw new Error('Bem não encontrado.');
 const paths=assetSchema.parse(row.data.details).files.map(f=>f.path);
 if(paths.length){const removed=await context.supabase.storage.from('protege-vault').remove(paths);if(removed.error)throw new Error('Não foi possível excluir os documentos. Tente novamente.');}
 const result=await context.supabase.from('protege_assets').delete().eq('id',data.id).eq('user_id',context.userId);
 if(result.error)throw new Error('Não foi possível excluir o bem. Tente novamente.');
 return {ok:true};
});
export const clearProtection = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 // Remove the entire private prefix, including uploads interrupted before metadata save.
 const folders=await context.supabase.storage.from('protege-vault').list(context.userId,{limit:1000});
 if(folders.error)throw new Error('Não foi possível consultar os documentos para exclusão.');
 for(const folder of folders.data??[]){
  const files=await context.supabase.storage.from('protege-vault').list(`${context.userId}/${folder.name}`,{limit:1000});
  if(files.error)throw new Error('Não foi possível consultar os documentos.');
  const paths=(files.data??[]).map(f=>`${context.userId}/${folder.name}/${f.name}`);
  if(paths.length){const result=await context.supabase.storage.from('protege-vault').remove(paths);if(result.error)throw new Error('Exclusão incompleta. Tente novamente para remover os documentos restantes.');}
 }
 const assets=await context.supabase.from('protege_assets').delete().eq('user_id',context.userId);
 if(assets.error)throw new Error('Não foi possível excluir os bens.');
 const profile=await context.supabase.from('protege_profiles').delete().eq('user_id',context.userId);
 if(profile.error)throw new Error('Não foi possível excluir o diagnóstico.');
 return {ok:true};
});
