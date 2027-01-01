import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMERCIAL_CATALOG } from '@/lib/billing/commercial-catalog';
const mock=vi.hoisted(()=>({from:vi.fn(),read:vi.fn(),insert:vi.fn(),saved:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:mock.from}}));
import {loadCommercialCatalog,publishCommercialCatalog,subscriptionCheckoutReady} from '@/lib/billing/commercial-catalog.server';
const chain={select:()=>chain,order:()=>chain,limit:()=>chain,maybeSingle:()=>mock.read(),insert:(value:unknown)=>{mock.insert(value);return chain;},single:()=>mock.saved()};
beforeEach(()=>{
 vi.clearAllMocks();
 mock.from.mockReturnValue(chain);
 mock.read.mockResolvedValue({data:null,error:null});
 mock.saved.mockResolvedValue({data:{revision:1,created_at:'2027-01-01T00:00:00Z'},error:null});
});
describe('persistência comercial',()=>{
 it('usa referência somente em ausência de tabela e bloqueia publicação',async()=>{
  mock.read.mockResolvedValue({data:null,error:{code:'PGRST205'}});
  expect(await loadCommercialCatalog()).toMatchObject({revision:0,writable:false});
  await expect(publishCommercialCatalog(DEFAULT_COMMERCIAL_CATALOG,0,'actor')).rejects.toThrow(/Lovable/);
  expect(mock.insert).not.toHaveBeenCalled();
 });
 it('não substitui preços por defaults quando houver erro inesperado',async()=>{
  mock.read.mockResolvedValue({data:null,error:{code:'42501'}});
  await expect(loadCommercialCatalog()).rejects.toThrow();
 });
 it('grava revisão imutável e bloqueia outro gestor com versão vencida',async()=>{
  await expect(publishCommercialCatalog(DEFAULT_COMMERCIAL_CATALOG,0,'actor')).resolves.toMatchObject({revision:1});
  expect(mock.insert).toHaveBeenCalledWith({revision:1,catalog:DEFAULT_COMMERCIAL_CATALOG,actor_user_id:'actor'});
  mock.read.mockResolvedValue({data:{revision:1,catalog:DEFAULT_COMMERCIAL_CATALOG,actor_user_id:'actor',created_at:'2027-01-01T00:00:00Z'},error:null});
  await expect(publishCommercialCatalog(DEFAULT_COMMERCIAL_CATALOG,0,'other')).rejects.toThrow(/Outro gestor/);
  expect(mock.insert).toHaveBeenCalledTimes(1);
 });
 it('trata concorrência atômica sem sobrescrever versão e impede cobranças prematuras',async()=>{
  mock.saved.mockResolvedValue({data:null,error:{code:'23505'}});
  await expect(publishCommercialCatalog(DEFAULT_COMMERCIAL_CATALOG,0,'other')).rejects.toThrow(/Outro gestor/);
  await expect(subscriptionCheckoutReady()).resolves.toBe(false);
 });
});
