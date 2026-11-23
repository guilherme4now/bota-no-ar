import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { recordSchemas, type CentralEvent, type CentralRecord, type RecordKind } from './central';

const kindSchema = z.enum(['policy','payment','claim','quote']);
function parseRecord(row:{id:string;kind:string;asset_id:string|null;details:unknown;updated_at:string}):CentralRecord|null {
  const kind = kindSchema.safeParse(row.kind); if (!kind.success) return null;
  const details = recordSchemas[kind.data].safeParse(row.details); if (!details.success) return null;
  return {id:row.id, kind:kind.data, assetId:row.asset_id, details:details.data, updatedAt:row.updated_at} as CentralRecord;
}

export const loadCentral = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async ({context}) => {
  const [records, events] = await Promise.all([
    context.supabase.from('protege_records').select('id,kind,asset_id,details,updated_at').eq('user_id',context.userId).order('created_at',{ascending:false}),
    context.supabase.from('protege_record_events').select('id,kind,action,created_at').eq('user_id',context.userId).order('created_at',{ascending:false}).limit(40),
  ]);
  if (records.error || events.error) throw new Error('Não foi possível carregar a central. Tente novamente.');
  return {
    records: (records.data ?? []).map(parseRecord).filter((r):r is CentralRecord => r !== null),
    events: (events.data ?? []) as CentralEvent[],
  };
});

export const saveCentralRecord = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
  .inputValidator((input:unknown) => {
    const base = z.object({id:z.string().uuid().optional(), kind:kindSchema, assetId:z.string().uuid().nullable(), details:z.unknown()}).parse(input);
    const details = recordSchemas[base.kind as RecordKind].parse(base.details);
    return {...base, details};
  })
  .handler(async ({data, context}) => {
    const values = {kind:data.kind, asset_id:data.assetId, details:data.details as never};
    const result = data.id
      ? await context.supabase.from('protege_records').update(values).eq('id',data.id).eq('user_id',context.userId).eq('kind',data.kind).select('id').single()
      : await context.supabase.from('protege_records').insert({...values, user_id:context.userId}).select('id').single();
    if (result.error) throw new Error('Não foi possível salvar. Verifique os dados e tente novamente.');
    return result.data;
  });

export const deleteCentralRecord = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
  .inputValidator((input:unknown) => z.object({id:z.string().uuid()}).parse(input))
  .handler(async ({data, context}) => {
    const result = await context.supabase.from('protege_records').delete().eq('id',data.id).eq('user_id',context.userId).select('id');
    if (result.error || !result.data?.length) throw new Error('Registro não encontrado ou já excluído.');
    return {ok:true};
  });
