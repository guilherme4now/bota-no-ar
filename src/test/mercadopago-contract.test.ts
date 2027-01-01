import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import {createHmac} from 'node:crypto';
import {brlDecimal,parseBrlDecimal,validCheckoutUrl,mpSelectionSchema,tokenDiscountCents,type StoredMpOrder} from '@/lib/billing/mercadopago-contract';
const m=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{rpc:m.rpc}}));
import {buildMpOrderBody,createMpCheckout,mpReady,mpConfig,reconcileMpProviderId,reserveMpOrder,getMpUserOrders,verifyMpSignature} from '@/lib/billing/mercadopago.server';
import {handler} from '@/server/edge/mercadopago-webhook/index';
const id='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
const providerId='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
const url='https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+providerId;
const date='2027-01-01T15:00:00.000Z';
const row:StoredMpOrder={id,userId:user,mode:'test',payerEmail:'buyer@example.test',sellerId:'123456',status:'reserved',providerId:null,checkoutUrl:null,createdAt:date,snapshot:{
  kind:'token_pack',itemId:'starter',title:'Pacote Inicial',amountCents:1900,currency:'BRL',tokens:50000,interval:null,modules:[],companyId:null,revision:null,campaignId:null,maxUses:null,couponCode:null,tokenCouponId:null,
}};
const provider={id:providerId,external_reference:id,type:'online',processing_mode:'manual',user_id:'123456',currency:'BRL',country_code:'BRA',total_amount:'19.00',total_paid_amount:'0.00',status:'created',status_detail:'created',last_updated_date:date,checkout_url:url};
const fetchMock=vi.fn();
const rpcResult=(data:unknown)=>({data,error:null});
const config=()=>mpConfig('test')!;
function signedRequest(secret='test_secret',inputId=providerId,body:unknown={data:{id:'tampered'},status:'paid'},ts=String(Date.now())){
  const sig=createHmac('sha256',secret).update(`id:${inputId.toLowerCase()};request-id:req-1;ts:${ts};`,'utf8').digest('hex');
  return new Request(`https://atentai.com.br/api/public/fn/mercadopago-webhook/test?type=order&data.id=${inputId}`,{method:'POST',headers:{'x-signature':`ts=${ts},v1=${sig}`,'x-request-id':'req-1'},body:JSON.stringify(body)});
}
beforeEach(()=>{
  vi.stubEnv('MERCADO_PAGO_MODE','test');vi.stubEnv('MERCADO_PAGO_TEST_ACCESS_TOKEN','TEST-fixture');vi.stubEnv('MERCADO_PAGO_TEST_WEBHOOK_SECRET','test_secret');vi.stubEnv('MERCADO_PAGO_TEST_SELLER_ID','123456');
  fetchMock.mockReset();m.rpc.mockReset();vi.stubGlobal('fetch',fetchMock);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('Contrato de checkout Mercado Pago',()=>{
 it('converte centavos sem arredondar strings suspeitas',()=>{
   expect(brlDecimal(4912)).toBe('49.12');expect(parseBrlDecimal('49.12')).toBe(4912);expect(parseBrlDecimal('49')).toBe(4900);
   for(const bad of ['49.123','NaN','1e2','-1','1,00',49,undefined])expect(parseBrlDecimal(bad)).toBeNull();
   expect(tokenDiscountCents(1900,10)).toBe(1710);
 });
 it('não aceita campos de identidade, tokens ou preço de provedor do navegador',()=>{
   const selection={kind:'token_pack',requestId:id,packId:'starter',expectedCents:1900};
   expect(mpSelectionSchema.safeParse(selection).success).toBe(true);
   expect(mpSelectionSchema.safeParse({...selection,tokens:9_000_000,userId:user}).success).toBe(false);
 });
 it('valida o destino de checkout e identidade do pedido',()=>{
   expect(validCheckoutUrl(url,providerId)).toBe(true);
   for(const bad of [url.replace('www.mercadopago.com.br','mercadopago.com.br.fake.test'),url.replace('https:','http:'),url+'&order_id=evil','https://www.mercadopago.com.br/checkout/v1/redirect?order_id=ORDFAKE00000000000'])expect(validCheckoutUrl(bad,providerId)).toBe(false);
 });
 it('mantém compras desabilitadas quando contrato SQL ou credenciais não estão prontos',async()=>{
   m.rpc.mockResolvedValue({error:{code:'PGRST202'},data:null});
   expect(await mpReady('test')).toBe(false);expect(await mpReady('live')).toBe(false);
   m.rpc.mockResolvedValue(rpcResult({version:1,ready:true}));
   expect(await mpReady('test')).toBe(false);expect(fetchMock).not.toHaveBeenCalled();
   m.rpc.mockResolvedValue(rpcResult({version:1,ready:true,atomicFulfillment:true,couponReservation:true,refundsAndExpiration:true,scopeIsolation:true}));
   expect(await mpReady('test')).toBe(true);
 });
 it('recusa credenciais de produção em ambiente de testes',()=>{
   vi.stubEnv('MERCADO_PAGO_TEST_ACCESS_TOKEN','APP_USR-fixture');expect(mpConfig('test')).toBeNull();
 });
 it('reserva exatamente a oferta e rejeita pedido com outro usuário',async()=>{
   const params={userId:user,requestId:id,mode:'test' as const,email:row.payerEmail,sellerId:'123456',snapshot:row.snapshot};
   m.rpc.mockResolvedValueOnce(rpcResult(row));
   expect(await reserveMpOrder(params)).toEqual(row);
   m.rpc.mockResolvedValueOnce(rpcResult({...row,userId:id}));
   await expect(reserveMpOrder(params)).rejects.toThrow();
   expect(fetchMock).not.toHaveBeenCalled();
 });
 it('monta pedido com referência imutável, retorno fixo e valor exato',()=>{
   const body=buildMpOrderBody(row);
   expect(body).toMatchObject({external_reference:id,total_amount:'19.00',payer:{email:row.payerEmail},items:[{quantity:1,unit_price:'19.00'}]});
   expect(body.config.online.success_url).toBe('https://atentai.com.br/?mp_return=1#/tokens');
 });
 it('usa o mesmo payload e chave mesmo quando a primeira resposta se perde',async()=>{
   fetchMock.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(Response.json(provider));
   m.rpc.mockResolvedValue(rpcResult(true));
   await expect(createMpCheckout(row,config())).rejects.toThrow();
   expect(await createMpCheckout(row,config())).toBe(url);
   const [,init1]=fetchMock.mock.calls[0]!,[,init2]=fetchMock.mock.calls[1]!;
   expect(init1.body).toBe(init2.body);expect(init2.headers['X-Idempotency-Key']).toBe(id);
   expect(m.rpc).toHaveBeenCalledWith('mp_bind_checkout',expect.objectContaining({p_order_id:id,p_provider_id:providerId}));
 });
 it('não abre URL enquanto o vínculo no banco não estiver confirmado',async()=>{
   fetchMock.mockResolvedValue(Response.json(provider));m.rpc.mockResolvedValue(rpcResult(false));
   await expect(createMpCheckout(row,config())).rejects.toThrow();
 });
 it('não aceita resposta com valor ou vendedor diferentes',async()=>{
   fetchMock.mockResolvedValueOnce(Response.json({...provider,total_amount:'1.00'})).mockResolvedValueOnce(Response.json({...provider,user_id:'999999'}));
   await expect(createMpCheckout(row,config())).rejects.toThrow();await expect(createMpCheckout(row,config())).rejects.toThrow();
   expect(m.rpc).not.toHaveBeenCalled();
 });
 it('reutiliza pedido existente sem POST novo',async()=>{
   fetchMock.mockResolvedValue(Response.json(provider));m.rpc.mockResolvedValue(rpcResult({status:'pending',committed:true}));
   expect(await createMpCheckout({...row,providerId,status:'pending'},config())).toBe(url);
   expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.mercadopago.com/v1/orders/'+providerId);
   expect(fetchMock.mock.calls[0]?.[1].method).toBeUndefined();
 });
 it('não expõe outro comprador no histórico',async()=>{
   m.rpc.mockResolvedValue(rpcResult([{...row,userId:id}]));
   await expect(getMpUserOrders(user)).rejects.toThrow();
   m.rpc.mockResolvedValue(rpcResult([row]));
   const orders=await getMpUserOrders(user);
   expect(orders[0]).not.toHaveProperty('payerEmail');expect(orders[0]).not.toHaveProperty('sellerId');
 });
});
describe('Webhook Mercado Pago',()=>{
 function prepare(overrides:Record<string,unknown>={},result='test_paid'){
   fetchMock.mockImplementation(()=>Promise.resolve(Response.json({...provider,status:'processed',status_detail:'accredited',total_paid_amount:'19.00',...overrides})));
   m.rpc.mockImplementation((name:string)=>Promise.resolve(rpcResult(name==='mp_find_checkout'?row:{status:result,committed:true})));
 }
 it('verifica assinatura a partir da URL e recusa segredo inválido / timestamp antigo',()=>{
   expect(verifyMpSignature(signedRequest(),'test_secret')).toBe(providerId);
   expect(verifyMpSignature(signedRequest('wrong'),'test_secret')).toBeNull();
   expect(verifyMpSignature(signedRequest('test_secret',providerId,{},String(Date.now()-9*864e5)),'test_secret')).toBeNull();
 });
 it('rejeita notificação forjada sem consulta ao provedor',async()=>{
   expect((await handler(signedRequest('wrong'))).status).toBe(401);
   expect(fetchMock).not.toHaveBeenCalled();expect(m.rpc).not.toHaveBeenCalled();
 });
 it('ignora corpo adulterado e concilia a resposta autenticada do provedor',async()=>{
   prepare();
   expect((await handler(signedRequest())).status).toBe(200);
   expect(m.rpc).toHaveBeenCalledWith('mp_reconcile_checkout',expect.objectContaining({p_outcome:'paid',p_mode:'test',p_paid_cents:1900,p_provider_id:providerId}));
 });
 it('mantém crédito pendente para PIX não pago',async()=>{
   prepare({status:'action_required',status_detail:'waiting_payment',total_paid_amount:'0.00'},'pending');
   expect((await handler(signedRequest())).status).toBe(200);
   expect(m.rpc).toHaveBeenCalledWith('mp_reconcile_checkout',expect.objectContaining({p_outcome:'pending'}));
 });
 it('sinaliza revisão se total pago for menor do que o pedido',async()=>{
   prepare({total_paid_amount:'18.99'},'review');
   await reconcileMpProviderId(providerId,config());
   expect(m.rpc).toHaveBeenCalledWith('mp_reconcile_checkout',expect.objectContaining({p_outcome:'review',p_paid_cents:1899}));
 });
 it('reembolso ou chargeback não libera a compra',async()=>{
   prepare({status:'charged_back',status_detail:'reimbursed',total_paid_amount:'0.00'},'refunded');
   await handler(signedRequest());
   expect(m.rpc).toHaveBeenCalledWith('mp_reconcile_checkout',expect.objectContaining({p_outcome:'refunded'}));
 });
 it('não aceita moeda, referência ou vendedor divergente',async()=>{
   prepare({currency:'USD'});expect((await handler(signedRequest())).status).toBe(503);
   prepare({user_id:'99999'});expect((await handler(signedRequest())).status).toBe(503);
   expect(m.rpc.mock.calls.some(c=>c[0]==='mp_reconcile_checkout')).toBe(false);
 });
 it('falha no banco exige retry, nunca ACK prematuro',async()=>{
   prepare();
   m.rpc.mockImplementation((name:string)=>Promise.resolve(name==='mp_find_checkout'?rpcResult(row):{data:null,error:{code:'deadlock'}}));
   expect((await handler(signedRequest())).status).toBe(503);
   prepare();expect((await handler(signedRequest())).status).toBe(200);
 });
 it('entregas simultâneas usam exclusivamente o RPC transacional de conciliação',async()=>{
   prepare();const results=await Promise.all([handler(signedRequest()),handler(signedRequest())]);
   expect(results.map(r=>r.status)).toEqual([200,200]);
   const calls=m.rpc.mock.calls.filter(c=>c[0]==='mp_reconcile_checkout');
   expect(calls).toHaveLength(2);expect(calls[0]?.[1]).toEqual(calls[1]?.[1]);
 });
});
