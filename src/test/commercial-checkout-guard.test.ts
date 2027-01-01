import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_COMMERCIAL_CATALOG } from '@/lib/billing/commercial-catalog';
const mocks=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('@tanstack/react-start',()=>{
 const chain={middleware:()=>chain,inputValidator:()=>chain,handler:(fn:unknown)=>fn};
 return {createServerFn:()=>chain};
});
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/billing/commercial-catalog.server',()=>({loadCommercialCatalog:mocks.load,subscriptionCheckoutReady:()=>false}));
import {createAtentaiPlanCheckout,createAtentaiTokenCheckout} from '@/lib/billing/stripe-checkout.functions';
import {createAtentaiPixCheckout} from '@/lib/billing/pix-checkout.functions';
const stripe=createAtentaiPlanCheckout as unknown as (args:{data:Record<string,unknown>})=>Promise<{ok:boolean;code?:string}>;
const pix=createAtentaiPixCheckout as unknown as (args:{data:Record<string,unknown>;context:{userId:string}})=>Promise<{ok:boolean;code?:string}>;
const token=createAtentaiTokenCheckout as unknown as (args:{data:Record<string,unknown>;context:{userId:string}})=>Promise<{ok:boolean;code?:string}>;
const external=vi.fn();
beforeEach(()=>{
 mocks.load.mockResolvedValue({catalog:DEFAULT_COMMERCIAL_CATALOG,revision:1});
 external.mockReset();
 vi.stubGlobal('fetch',external);
 vi.stubEnv('STRIPE_SECRET_KEY','test_mock_key');vi.stubEnv('ABACATEPAY_API_KEY','test_mock_key');
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.clearAllMocks();});
describe('proteções de checkout comercial',()=>{
 it('Stripe e PIX recusam seleção antiga ou preço adulterado sem chamar gateway',async()=>{
  expect(await stripe({data:{planId:'protege',interval:'month',revision:0,expectedCents:4900}})).toMatchObject({ok:false,code:'offer_changed'});
  expect(await pix({data:{kind:'subscription',itemId:'protege',interval:'month',revision:1,expectedCents:100},context:{userId:'test'}})).toMatchObject({ok:false,code:'offer_changed'});
  expect(external).not.toHaveBeenCalled();
 });
 it('mesmo com preço correto, não cobra assinatura sem ativação homologada',async()=>{
  expect(await stripe({data:{planId:'protege',interval:'month',revision:1,expectedCents:4900}})).toMatchObject({ok:false,code:'subscription_not_ready'});
  expect(await pix({data:{kind:'subscription',itemId:'protege',interval:'month',revision:1,expectedCents:4900},context:{userId:'test'}})).toMatchObject({ok:false,code:'subscription_not_ready'});
  expect(external).not.toHaveBeenCalled();
 });
 it('mantém recarga de tokens independente do novo catálogo',async()=>{
  external.mockResolvedValueOnce(new Response(JSON.stringify({url:'https://example.test/stripe'})));
  expect(await token({data:{packId:'starter'},context:{userId:'test'}})).toMatchObject({ok:true});
  external.mockResolvedValueOnce(new Response(JSON.stringify({data:{url:'https://example.test/pix'}})));
  expect(await pix({data:{kind:'token_pack',itemId:'starter'},context:{userId:'test'}})).toMatchObject({ok:true});
  expect(mocks.load).not.toHaveBeenCalled();
  expect(external).toHaveBeenCalledTimes(2);
 });
});
