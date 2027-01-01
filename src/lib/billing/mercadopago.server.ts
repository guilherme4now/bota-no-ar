import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { brlDecimal, parseBrlDecimal, mpOrderIdSchema, storedMpOrderSchema, validCheckoutUrl, checkoutPublicRow, type MpMode, type MpSnapshot, type StoredMpOrder } from './mercadopago-contract';

export type MpConfig={mode:MpMode;accessToken:string;webhookSecret:string;sellerId:string};
const api='https://api.mercadopago.com/v1/orders';
// Fixed, approved host — never accept a redirect URL or provider base URL from the browser.
const app='https://atentai.com.br';
export function mpConfig(mode:MpMode):MpConfig|null {
  const prefix=mode==='test'?'MERCADO_PAGO_TEST_':'MERCADO_PAGO_';
  const accessToken=process.env[prefix+'ACCESS_TOKEN']?.trim()||'';
  const webhookSecret=process.env[prefix+'WEBHOOK_SECRET']?.trim()||'';
  const sellerId=process.env[prefix+'SELLER_ID']?.trim()||'';
  if(!accessToken||!webhookSecret||!/^\d{1,20}$/.test(sellerId))return null;
  if(mode==='test'&&!accessToken.startsWith('TEST-'))return null;
  if(mode==='live'&&!accessToken.startsWith('APP_USR-'))return null;
  return {mode,accessToken,webhookSecret,sellerId};
}
export function requestedMpMode():MpMode|null {
  const mode=process.env['MERCADO_PAGO_MODE'];
  if(mode==='test')return 'test';
  if(mode==='live'&&process.env['MERCADO_PAGO_LIVE_ENABLED']==='true')return 'live';
  return null;
}
// New database functions are installed by Lovable, never by handwritten migrations.
// No provider call until the DB has an explicitly homologated version of this contract.
async function rpc(name:string,args:Record<string,unknown>):Promise<unknown> {
  const {data,error}=await supabaseAdmin.rpc(name as never,args as never);
  if(error)throw new Error('Conciliação comercial indisponível.');
  return data;
}
const readinessSchema=z.object({version:z.literal(1),ready:z.literal(true),atomicFulfillment:z.literal(true),couponReservation:z.literal(true),refundsAndExpiration:z.literal(true),scopeIsolation:z.literal(true)});
export async function mpReady(mode:MpMode):Promise<boolean> {
  if(!mpConfig(mode)||requestedMpMode()!==mode)return false;
  try{return readinessSchema.safeParse(await rpc('mp_billing_capabilities',{p_mode:mode})).success;}catch{return false;}
}
export async function reserveMpOrder(params:{
  userId:string;requestId:string;mode:MpMode;email:string;sellerId:string;snapshot:MpSnapshot
}):Promise<StoredMpOrder> {
  const row=storedMpOrderSchema.parse(await rpc('mp_reserve_checkout',{
    p_user_id:params.userId,p_request_id:params.requestId,p_mode:params.mode,p_payer_email:params.email,
    p_seller_id:params.sellerId,p_snapshot:params.snapshot,
  }));
  // the RPC must return only the requested purchaser and immutable selection, including the same provider account.
  if(row.userId!==params.userId||row.mode!==params.mode||row.sellerId!==params.sellerId
    || JSON.stringify(mpSnapshotComparable(row.snapshot))!==JSON.stringify(mpSnapshotComparable(params.snapshot)))throw new Error('Já existe um pedido diferente em aberto. Consulte seus pagamentos antes de continuar.');
  return row;
}
function mpSnapshotComparable(s:MpSnapshot) {
  // Stable comparison independent of JSONB property order.
  return [s.kind,s.itemId,s.title,s.amountCents,s.currency,s.interval,s.tokens,[...s.modules].sort(),s.companyId,s.revision,s.campaignId,s.maxUses,s.couponCode,s.tokenCouponId];
}
export function buildMpOrderBody(row:StoredMpOrder) {
  const amount=brlDecimal(row.snapshot.amountCents);
  const path=row.snapshot.kind==='token_pack'?'tokens':'subscription';
  const destination=`${app}/?mp_return=1#/${path}`;
  return {type:'online',processing_mode:'manual',capture_mode:'automatic_async',total_amount:amount,
    external_reference:row.id,expiration_time:'P1D',payer:{email:row.payerEmail},
    items:[{title:row.snapshot.title,quantity:1,unit_price:amount}],
    config:{online:{success_url:destination,failure_url:destination,pending_url:destination,auto_return:'all'}},
  };
}
const providerSchema=z.object({
  id:mpOrderIdSchema,external_reference:z.string().uuid(),type:z.literal('online'),processing_mode:z.literal('manual'),
  currency:z.literal('BRL'),country_code:z.literal('BRA'),user_id:z.string().regex(/^\d+$/),
  status:z.string(),status_detail:z.string(),total_amount:z.string(),total_paid_amount:z.string(),
  last_updated_date:z.string().datetime({offset:true}),checkout_url:z.string().optional(),
});
type MpProviderOrder=z.infer<typeof providerSchema>;
function assertBinding(row:StoredMpOrder,order:MpProviderOrder,config:MpConfig) {
  if(row.sellerId!==config.sellerId||row.mode!==config.mode||order.user_id!==row.sellerId||order.external_reference!==row.id||
    parseBrlDecimal(order.total_amount)!==row.snapshot.amountCents||(row.providerId&&row.providerId!==order.id)||
    (row.mode==='test'?!order.id.startsWith('ORDTST'):order.id.startsWith('ORDTST')))throw new Error('Dados do pedido não conferem.');
}
async function providerRequest(config:MpConfig,url:string,init:RequestInit={}):Promise<MpProviderOrder> {
  const res=await fetch(url,{...init,redirect:'error',headers:{Authorization:`Bearer ${config.accessToken}`,'Content-Type':'application/json',Accept:'application/json',...init.headers},signal:AbortSignal.timeout(10_000)});
  if(!res.ok)throw new Error('Não foi possível consultar o pedido no Mercado Pago. Confirme o estado antes de tentar novamente.');
  return providerSchema.parse(await res.json());
}
export async function createMpCheckout(row:StoredMpOrder,config:MpConfig):Promise<string> {
  if(row.status!=='reserved'&&row.status!=='pending')throw new Error('Pedido já encerrado. Consulte o histórico.');
  if(row.providerId){
    // Re-use the existing checkout only if the provider still says awaiting payment.
    const current=await providerRequest(config,`${api}/${row.providerId}`);
    assertBinding(row,current,config);
    await reconcileMpOrder(row,current,config);
    if(!(current.status==='created'||(current.status==='action_required'&&current.status_detail==='waiting_payment'))||!validCheckoutUrl(current.checkout_url,row.providerId))throw new Error('O pedido já está sendo processado ou foi encerrado. Consulte o histórico.');
    return current.checkout_url;
  }
  // Same durable UUID and exact same immutable payload on retry, even after a provider timeout.
  const order=await providerRequest(config,api,{method:'POST',headers:{'X-Idempotency-Key':row.id},body:JSON.stringify(buildMpOrderBody(row))});
  assertBinding(row,order,config);
  if(order.status!=='created'||!validCheckoutUrl(order.checkout_url,order.id))throw new Error('Pedido não está pronto para pagamento. Consulte o histórico.');
  const linked=await rpc('mp_bind_checkout',{p_order_id:row.id,p_provider_id:order.id,p_checkout_url:order.checkout_url,p_provider_updated_at:order.last_updated_date});
  if(linked!==true)throw new Error('Não foi possível registrar o pedido. Repita a confirmação sem criar outra compra.');
  return order.checkout_url;
}
export function verifyMpSignature(request:Request,secret:string,now=Date.now()):string|null {
  if(!secret)return null;
  const u=new URL(request.url);
  const ids=u.searchParams.getAll('data.id');
  const topics=u.searchParams.getAll('type');
  if(ids.length!==1||topics.length!==1||topics[0]!=='order'||!mpOrderIdSchema.safeParse(ids[0]).success)return null;
  const id=ids[0]!;
  const requestId=request.headers.get('x-request-id');
  const signature=request.headers.get('x-signature');
  if(!requestId||!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)||!signature)return null;
  const parts=signature.split(',').map(v=>v.trim());
  const tsParts=parts.filter(p=>p.startsWith('ts='));
  const v1Parts=parts.filter(p=>p.startsWith('v1='));
  if(tsParts.length!==1||v1Parts.length!==1)return null;
  const ts=tsParts[0]!.slice(3), v1=v1Parts[0]!.slice(3);
  if(!/^\d{10}(?:\d{3})?$/.test(ts)||!/^[a-fA-F0-9]{64}$/.test(v1))return null;
  const ms=Number(ts)*(ts.length===10?1000:1);
  // Idempotent reconciliation tolerates provider redelivery for days; timestamp prevents indefinite replay.
  if(ms>now+300_000||now-ms>8*86_400_000)return null;
  const expected=createHmac('sha256',secret).update(`id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`,'utf8').digest();
  return timingSafeEqual(expected,Buffer.from(v1,'hex'))?id:null;
}
const reconcileResult=z.object({status:z.enum(['reserved','pending','paid','failed','canceled','expired','refunded','review','test_paid']),committed:z.literal(true)});
export async function reconcileMpOrder(row:StoredMpOrder,order:MpProviderOrder,config:MpConfig) {
  assertBinding(row,order,config);
  const paidCents=parseBrlDecimal(order.total_paid_amount);
  if(paidCents===null)throw new Error('Valor pago inválido.');
  let outcome:'pending'|'paid'|'refunded'|'review'|'canceled'|'expired'|'failed'='pending';
  if(order.status==='processed'&&order.status_detail==='accredited'){
    outcome=paidCents===row.snapshot.amountCents?'paid':'review';
  } else if(order.status==='refunded'||order.status==='charged_back'||order.status_detail==='partially_refunded')outcome='refunded';
  else if(order.status==='canceled'||order.status==='expired'||order.status==='failed')outcome=order.status;
  else if(!['created','processing','action_required'].includes(order.status))outcome='review';
  // Fulfill, revoke/flag refunds, consume/release coupon and advance the provider version IN ONE TRANSACTION.
  // No webhook claim is written separately before fulfillment. Retry must be safe even after timeout.
  return reconcileResult.parse(await rpc('mp_reconcile_checkout',{
    p_order_id:row.id,p_provider_id:order.id,p_mode:row.mode,p_seller_id:order.user_id,
    p_currency:order.currency,p_total_cents:row.snapshot.amountCents,p_paid_cents:paidCents,
    p_provider_status:order.status,p_provider_detail:order.status_detail,p_outcome:outcome,
    p_provider_updated_at:order.last_updated_date,
  }));
}
export async function reconcileMpProviderId(id:string,config:MpConfig) {
  const providerId=mpOrderIdSchema.parse(id);
  const order=await providerRequest(config,`${api}/${providerId}`);
  if(order.id!==providerId)throw new Error('Identificador do pedido não confere.');
  // Reference comes from authenticated provider GET (not the webhook body).
  const raw=await rpc('mp_find_checkout',{p_order_id:order.external_reference,p_mode:config.mode});
  if(raw===null)return {ignored:true}; // Not an Atentaí order; never fulfill untracked purchases.
  const row=storedMpOrderSchema.parse(raw);
  if(row.id!==order.external_reference)throw new Error('Pedido interno não confere.');
  return reconcileMpOrder(row,order,config);
}
export async function getMpUserOrders(userId:string) {
  const rows=z.array(storedMpOrderSchema).max(50).parse(await rpc('mp_list_user_checkouts',{p_user_id:userId}));
  if(rows.some(row=>row.userId!==userId))throw new Error('Acesso ao pedido não autorizado.');
  return rows.map(checkoutPublicRow);
}
export async function getMpUserOrder(userId:string,id:string) {
  const raw=await rpc('mp_read_user_checkout',{p_user_id:userId,p_order_id:id});
  if(!raw)throw new Error('Pedido não encontrado.');
  const row=storedMpOrderSchema.parse(raw);
  if(row.userId!==userId||row.id!==id)throw new Error('Pedido não encontrado.');
  return row;
}

export async function getMpAdminSummary() {
  // Aggregation in the restricted DB ledger, live payments only. Never sum catalogue prices as revenue.
  return z.object({
    periodStart:z.string().date(),periodEnd:z.string().date(),
    paidOrders:z.number().int().nonnegative(),pendingOrders:z.number().int().nonnegative(),
    refundedOrders:z.number().int().nonnegative(),grossPaidCents:z.number().int().nonnegative().safe(),
    refundedCents:z.number().int().nonnegative().safe(),
  }).parse(await rpc('mp_admin_month_summary',{}));
}
