import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({mode:vi.fn(),ready:vi.fn(),config:vi.fn(),reserve:vi.fn(),create:vi.fn(),summary:vi.fn(),load:vi.fn(),read:vi.fn(),reconcile:vi.fn()}));
vi.mock('@tanstack/react-start',()=>{
 const chain={middleware:()=>chain,inputValidator:()=>chain,handler:(fn:unknown)=>fn};
 return {createServerFn:()=>chain};
});
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/billing/mercadopago.server',()=>({requestedMpMode:mocks.mode,mpReady:mocks.ready,mpConfig:mocks.config,reserveMpOrder:mocks.reserve,createMpCheckout:mocks.create,getMpAdminSummary:mocks.summary,getMpUserOrder:mocks.read,reconcileMpProviderId:mocks.reconcile}));
vi.mock('@/lib/billing/commercial-catalog.server',()=>({loadCommercialCatalog:mocks.load}));
import {createMercadoPagoCheckout,getAdminMercadoPagoSummary,verifyMercadoPagoOrder} from '@/lib/billing/mercadopago.functions';
import { DEFAULT_COMMERCIAL_CATALOG } from '@/lib/billing/commercial-catalog';
const userId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const requestId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const companyId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function context(admin=false,role='employee',confirmed=true){
 const rpc=vi.fn(async()=>({data:admin,error:null}));
 const maybeSingle=vi.fn(async()=>({data:{role},error:null}));
 const query={select:()=>query,eq:()=>query,maybeSingle};
 return {userId,supabase:{rpc,from:vi.fn(()=>query),auth:{getUser:vi.fn(async()=>({data:{user:{id:userId,email:'test@example.com',email_confirmed_at:confirmed?'2027-01-01':null}},error:null}))}}};
}
type Context=ReturnType<typeof context>;
const checkout=createMercadoPagoCheckout as unknown as (arg:{context:Context;data:Record<string,unknown>})=>Promise<{ok:boolean;message?:string}>;
const adminSummary=getAdminMercadoPagoSummary as unknown as (arg:{context:Context})=>Promise<unknown>;
const verify=verifyMercadoPagoOrder as unknown as (arg:{context:Context;data:{orderId:string}})=>Promise<{ok:boolean}>;
const token={kind:'token_pack',packId:'starter',expectedCents:1900,requestId};
beforeEach(()=>{
 vi.resetAllMocks();
 mocks.mode.mockReturnValue('live');mocks.config.mockReturnValue({sellerId:'123'});mocks.ready.mockResolvedValue(true);
 mocks.load.mockResolvedValue({writable:true,revision:1,catalog:structuredClone(DEFAULT_COMMERCIAL_CATALOG)});
 mocks.reserve.mockResolvedValue({id:requestId});mocks.create.mockResolvedValue('https://www.mercadopago.com.br');
});
describe('limites de autorização do Mercado Pago',()=>{
 it('não abre pedidos sem conciliação homologada',async()=>{
  mocks.ready.mockResolvedValue(false);
  expect(await checkout({context:context(),data:token})).toMatchObject({ok:false});
  expect(mocks.reserve).not.toHaveBeenCalled();expect(mocks.create).not.toHaveBeenCalled();
 });
 it('testes restritos ao Admin Global',async()=>{
  mocks.mode.mockReturnValue('test');
  expect(await checkout({context:context(),data:token})).toMatchObject({ok:false});
  expect(mocks.ready).not.toHaveBeenCalled();expect(mocks.create).not.toHaveBeenCalled();
 });
 it('não aceita preço diferente ou e-mail não confirmado',async()=>{
  expect(await checkout({context:context(),data:{...token,expectedCents:1}})).toMatchObject({ok:false});
  expect(await checkout({context:context(false,'employee',false),data:token})).toMatchObject({ok:false});
  expect(mocks.reserve).not.toHaveBeenCalled();
 });
 it('não aceita usuário comum contratando módulo empresarial',async()=>{
  const plan=DEFAULT_COMMERCIAL_CATALOG.plans.find(p=>p.modules.includes('scale'))!;
  const ctx=context(false,'employee');
  expect(await checkout({context:ctx,data:{kind:'subscription',planId:plan.key,companyId,interval:'month',revision:1,expectedCents:plan.monthlyCents,requestId}})).toMatchObject({ok:false});
  expect(ctx.supabase.from).toHaveBeenCalledWith('company_members');expect(mocks.reserve).not.toHaveBeenCalled();
 });
 it('usa o comprador autenticado, não outro ID, e preço validado',async()=>{
  expect(await checkout({context:context(),data:token})).toMatchObject({ok:true});
  expect(mocks.reserve).toHaveBeenCalledWith(expect.objectContaining({userId,requestId,snapshot:expect.objectContaining({amountCents:1900})}));
 });
 it('não fornece resumo financeiro para usuário comum nem concilia pedido que não conseguiu ler',async()=>{
  const ctx=context();
  await expect(adminSummary({context:ctx})).rejects.toThrow('Admin Global');
  expect(mocks.summary).not.toHaveBeenCalled();
  mocks.read.mockRejectedValue(new Error('não encontrado'));
  expect(await verify({context:ctx,data:{orderId:requestId}})).toMatchObject({ok:false});
  expect(mocks.read).toHaveBeenCalledWith(userId,requestId);expect(mocks.reconcile).not.toHaveBeenCalled();
 });
});
