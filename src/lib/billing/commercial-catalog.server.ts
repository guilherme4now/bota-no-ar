import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { catalogSchema, DEFAULT_COMMERCIAL_CATALOG, type CommercialCatalog } from './commercial-catalog';

type Revision = { revision:number; catalog:CommercialCatalog; actor_user_id:string|null; created_at:string|null };
type CatalogState = Revision & { writable:boolean };

export async function loadCommercialCatalog():Promise<CatalogState> {
  const {data,error}=await supabaseAdmin.from('commercial_catalog_versions' as never)
    .select('revision,catalog,actor_user_id,created_at').order('revision',{ascending:false}).limit(1).maybeSingle();
  // Missing database contract: preserve existing reference prices but never allow publishing or charging.
  if(error) {
    if(error.code==='42P01'||error.code==='PGRST205') return {revision:0,catalog:DEFAULT_COMMERCIAL_CATALOG,writable:false,actor_user_id:null,created_at:null};
    throw new Error('Não foi possível consultar o catálogo comercial.');
  }
  if(!data) return {revision:0,catalog:DEFAULT_COMMERCIAL_CATALOG,writable:true,actor_user_id:null,created_at:null};
  const row=data as unknown as Revision;
  if(!Number.isSafeInteger(row.revision)||row.revision<1) throw new Error('Versão do catálogo inválida.');
  return {...row,catalog:catalogSchema.parse(row.catalog),writable:true};
}

export async function publishCommercialCatalog(catalog:CommercialCatalog, expectedRevision:number, actor:string) {
  const validated=catalogSchema.parse(catalog);
  const latest=await loadCommercialCatalog();
  if(!latest.writable) throw new Error('O banco comercial ainda não foi habilitado no Lovable.');
  if(latest.revision!==expectedRevision) throw new Error('Outro gestor alterou o catálogo. Recarregue antes de publicar.');
  // The primary key is an atomic compare-and-insert protection against a concurrent publisher.
  const {data,error}=await supabaseAdmin.from('commercial_catalog_versions' as never).insert({
    revision:expectedRevision+1,catalog:validated,actor_user_id:actor,
  } as never).select('revision,created_at').single();
  if(error?.code==='23505') throw new Error('Outro gestor publicou primeiro. Recarregue antes de publicar.');
  if(error||!data) throw new Error('Não foi possível confirmar a publicação do catálogo.');
  const row=data as unknown as {revision:number;created_at:string};
  if(row.revision!==expectedRevision+1||!row.created_at) throw new Error('Publicação sem confirmação. Recarregue o catálogo.');
  return row;
}

export async function commercialHistory() {
  const {data,error}=await supabaseAdmin.from('commercial_catalog_versions' as never)
    .select('revision,catalog,actor_user_id,created_at').order('revision',{ascending:false}).limit(30);
  if(error) throw new Error('Não foi possível carregar o histórico comercial.');
  return (data??[] as unknown[]).map(raw=>{
    const row=raw as unknown as Revision;
    return {revision:row.revision,actor_user_id:row.actor_user_id,created_at:row.created_at,catalog:catalogSchema.parse(row.catalog)};
  });
}

// Existing subscription webhooks do not atomically associate a paid checkout with
// an immutable purchase/entitlement. Keep new subscription payments disabled until
// that separate contract is implemented and verified; token purchases are independent.
export function subscriptionCheckoutReady():boolean { return false; }
