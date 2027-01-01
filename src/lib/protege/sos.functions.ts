import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { emptyState, stateSchema } from './schema';
import { sosSettingsSchema, sosRequestSchema } from './sos';

export const loadSos = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {data,error}=await context.supabase.from('protege_profiles').select('state,version').eq('user_id',context.userId).maybeSingle();
  if(error)throw new Error('Não foi possível abrir seus contatos de confiança.');
  const {loadSosStatus}=await import('./sos.server');
  return {settings:data?stateSchema.parse(data.state).sos:emptyState().sos,version:data?.version??0,...await loadSosStatus(context.userId)};
});

export const saveSos = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator((input:unknown)=>z.object({settings:sosSettingsSchema,version:z.number().int().min(0)}).strict().parse(input))
.handler(async({data,context})=>{
  const current=await context.supabase.from('protege_profiles').select('state,version').eq('user_id',context.userId).maybeSingle();
  if(current.error||(current.data?.version??0)!==data.version)throw new Error('Os dados mudaram. Atualize antes de salvar.');
  const state={...(current.data?stateSchema.parse(current.data.state):emptyState()),sos:data.settings};
  const values={user_id:context.userId,state};
  const result=data.version===0?await context.supabase.from('protege_profiles').insert(values).select('version').single():
    await context.supabase.from('protege_profiles').update(values).eq('user_id',context.userId).eq('version',data.version).select('version').maybeSingle();
  if(result.error||!result.data)throw new Error('Não foi possível salvar. Atualize e tente novamente.');
  return {version:result.data.version};
});

export const sendSos = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator((input:unknown)=>sosRequestSchema.parse(input))
.handler(async({data,context})=>{
  const {createSosLedger,dedicatedConfig}=await import('./sos.server');
  const {dispatchSos,sendViaDedicatedEvolution}=await import('./sos-dispatch');
  const ledger=createSosLedger();
  const previous=await ledger.find(context.userId,data.requestId);
  if(previous)return previous;
  const config=await dedicatedConfig(context.userId);
  if(!config)throw new Error('Envio automático não habilitado. Use o WhatsApp manualmente.');
  const profile=await context.supabase.from('protege_profiles').select('state').eq('user_id',context.userId).maybeSingle();
  if(profile.error||!profile.data)throw new Error('Contatos de confiança não encontrados.');
  const settings=stateSchema.parse(profile.data.state).sos;
  return dispatchSos(context.userId,settings,data,ledger,(phone,sender,location)=>sendViaDedicatedEvolution(config,phone,sender,location));
});
