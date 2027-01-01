import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMERCIAL_CATALOG } from '@/lib/billing/commercial-catalog';
const mocks=vi.hoisted(()=>({read:vi.fn(),history:vi.fn(),publish:vi.fn(),ready:vi.fn(()=>false)}));
vi.mock('@tanstack/react-start',()=>{
 const chain={middleware:()=>chain,inputValidator:()=>chain,handler:(fn:unknown)=>fn};
 return {createServerFn:()=>chain};
});
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/billing/commercial-catalog.server',()=>({loadCommercialCatalog:mocks.read,commercialHistory:mocks.history,publishCommercialCatalog:mocks.publish,subscriptionCheckoutReady:mocks.ready}));
import {getAdminCommercialCatalog,saveAdminCommercialCatalog,getPublicCommercialCatalog} from '@/lib/billing/commercial-catalog.functions';

type Context={userId:string;supabase:{rpc:(name:string)=>Promise<{data:boolean;error:unknown}>}};
const get=getAdminCommercialCatalog as unknown as (arg:{context:Context})=>Promise<unknown>;
const save=saveAdminCommercialCatalog as unknown as (arg:{context:Context;data:{catalog:typeof DEFAULT_COMMERCIAL_CATALOG;expectedRevision:number;confirmed:true}})=>Promise<unknown>;
const publicRead=getPublicCommercialCatalog as unknown as ()=>Promise<unknown>;
const context=(data:boolean,error:unknown=null):Context=>({userId:'admin-id',supabase:{rpc:vi.fn(async()=>({data,error}))}});
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.read.mockResolvedValue({revision:1,catalog:structuredClone(DEFAULT_COMMERCIAL_CATALOG),writable:true,actor_user_id:'private-id',created_at:'2027-01-01T00:00:00Z'});
 mocks.history.mockResolvedValue([]);
 mocks.publish.mockResolvedValue({revision:2,created_at:'2027-01-01T00:00:00Z'});
});

describe('autorização comercial de plataforma',()=>{
 it('nega acesso e gravação a usuários comuns e em caso de falha na verificação',async()=>{
  for(const ctx of [context(false),context(true,'falha')]){
   await expect(get({context:ctx})).rejects.toThrow('Admin Global');
   await expect(save({context:ctx,data:{catalog:DEFAULT_COMMERCIAL_CATALOG,expectedRevision:1,confirmed:true}})).rejects.toThrow('Admin Global');
  }
  expect(mocks.read).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled();
 });
 it('publica somente por administrador com ator da sessão verificada',async()=>{
  const ctx=context(true);
  await save({context:ctx,data:{catalog:DEFAULT_COMMERCIAL_CATALOG,expectedRevision:1,confirmed:true}});
  expect(ctx.supabase.rpc).toHaveBeenCalledWith('is_platform_admin');
  expect(mocks.publish).toHaveBeenCalledWith(DEFAULT_COMMERCIAL_CATALOG,1,'admin-id');
 });
 it('retorna ao público ofertas sem identificadores privados ou histórico',async()=>{
  const result=await publicRead();
  expect(JSON.stringify(result)).not.toContain('private-id');
  expect(result).toMatchObject({revision:1,checkoutReady:false,referenceOnly:false});
 });
});
