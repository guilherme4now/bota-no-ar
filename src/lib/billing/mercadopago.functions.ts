import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { mpSelectionSchema, mpSnapshotSchema, tokenPacks, tokenDiscountCents, type MpSnapshot } from './mercadopago-contract';
import { verifyCommercialSelection } from './commercial-catalog';

export const getMercadoPagoAvailability=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {requestedMpMode,mpReady}=await import('./mercadopago.server');
  const mode=requestedMpMode();
  if(!mode)return {ready:false,mode:null};
  if(mode==='test'){
    const {data,error}=await context.supabase.rpc('is_platform_admin');
    if(error||data!==true)return {ready:false,mode:null};
  }
  return {ready:await mpReady(mode),mode};
});

export const createMercadoPagoCheckout=createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator(input=>mpSelectionSchema.parse(input))
.handler(async({context,data})=>{
  const {requestedMpMode,mpReady,mpConfig,reserveMpOrder,createMpCheckout}=await import('./mercadopago.server');
  const mode=requestedMpMode();
  const unavailable={ok:false as const,message:'Pagamento pelo Mercado Pago em homologação. Nenhuma cobrança foi iniciada.'};
  if(!mode)return unavailable;
  if(mode==='test'){
    const {data:admin,error}=await context.supabase.rpc('is_platform_admin');
    if(error||admin!==true)return unavailable;
  }
  const config=mpConfig(mode);
  if(!config||!await mpReady(mode))return unavailable;
  let snapshot:MpSnapshot;
  try{
    if(data.kind==='subscription'){
      const {loadCommercialCatalog}=await import('./commercial-catalog.server');
      const current=await loadCommercialCatalog();
      if(!current.writable||current.revision<1)throw new Error('O catálogo comercial ainda não foi publicado.');
      const quote=verifyCommercialSelection(current.catalog,current.revision,{planId:data.planId,interval:data.interval,couponCode:data.couponCode,revision:data.revision,expectedCents:data.expectedCents},Date.now());
      const business=quote.modules.includes('scale')||quote.modules.includes('facil');
      let companyId:string|null=null;
      if(business){
        if(!data.companyId)throw new Error('Selecione a empresa que receberá o plano.');
        const {data:membership,error}=await context.supabase.from('company_members').select('role').eq('company_id',data.companyId).eq('user_id',context.userId).maybeSingle();
        if(error||!membership||!['owner','admin'].includes(membership.role))throw new Error('Somente responsáveis da empresa podem contratar este plano.');
        companyId=data.companyId;
      }
      snapshot={kind:'subscription',itemId:quote.planId,title:`${quote.name} · ${quote.interval==='month'?'1 mês':'1 ano'}`,amountCents:quote.priceCents,currency:'BRL',
        interval:quote.interval,tokens:0,modules:quote.modules,companyId,revision:current.revision,campaignId:quote.promotionId,maxUses:quote.maxUses,couponCode:quote.couponCode,tokenCouponId:null};
    }else{
      const p=tokenPacks[data.packId];
      let amount=p.priceCents as number,couponId:string|null=null,couponCode:string|null=null;
      if(data.couponCode){
        const {data:coupons,error}=await context.supabase.rpc('validate_token_coupon',{p_code:data.couponCode.toUpperCase()});
        if(error||!coupons||coupons.length!==1)throw new Error('Cupom inválido ou vencido.');
        const c=coupons[0]!;
        amount=tokenDiscountCents(p.priceCents,c.discount_percent);
        couponId=c.id;couponCode=c.code;
      }
      if(amount!==data.expectedCents)throw new Error('O valor da recarga mudou. Revise o preço.');
      snapshot={kind:'token_pack',itemId:data.packId,title:p.name,amountCents:amount,currency:'BRL',interval:null,tokens:p.tokens,modules:[],companyId:null,revision:null,campaignId:null,maxUses:null,couponCode,tokenCouponId:couponId};
    }
    snapshot=mpSnapshotSchema.parse(snapshot);
  }catch(e){return {ok:false as const,message:e instanceof Error?e.message:'Oferta indisponível.'};}
  // Auth email is verified, and only then sent to the hosted provider. Do not accept payer identity from UI.
  const {data:auth,error:authError}=await context.supabase.auth.getUser();
  const email=auth.user?.email;
  if(authError||auth.user?.id!==context.userId||!email||!auth.user.email_confirmed_at)return {ok:false as const,message:'Confirme seu e-mail antes de iniciar o pagamento.'};
  try{
    const row=await reserveMpOrder({userId:context.userId,requestId:data.requestId,snapshot,mode,email,sellerId:config.sellerId});
    const url=await createMpCheckout(row,config);
    return {ok:true as const,url,orderId:row.id,mode};
  }catch{
    return {ok:false as const,message:'Não foi possível concluir a abertura do pedido. Consulte seus pagamentos ou repita a mesma tentativa; não faça outro pagamento.'};
  }
});

export const listMercadoPagoOrders=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {getMpUserOrders}=await import('./mercadopago.server');
  try{return {available:true,orders:await getMpUserOrders(context.userId)};}catch{return {available:false,orders:[]};}
});
export const verifyMercadoPagoOrder=createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator(input=>z.object({orderId:z.string().uuid()}).strict().parse(input))
.handler(async({context,data})=>{
  const {getMpUserOrder,mpConfig,reconcileMpProviderId}=await import('./mercadopago.server');
  try{
    const order=await getMpUserOrder(context.userId,data.orderId);
    const config=mpConfig(order.mode);
    if(!config||!order.providerId)return {ok:false as const,message:'Pedido ainda sem identificação confirmada pelo Mercado Pago. Tente novamente mais tarde.'};
    const result=await reconcileMpProviderId(order.providerId,config);
    if('ignored' in result)return {ok:false as const,message:'Pedido não localizado no sistema.'};
    return {ok:true as const,status:result.status};
  }catch{return {ok:false as const,message:'Não foi possível confirmar o pagamento. Nenhuma liberação foi registrada por esta consulta.'};}
});

export const getAdminMercadoPagoSummary=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {data:admin,error}=await context.supabase.rpc('is_platform_admin');
  if(error||admin!==true)throw new Error('Acesso restrito ao Admin Global.');
  const {getMpAdminSummary}=await import('./mercadopago.server');
  try{return {available:true as const,summary:await getMpAdminSummary()};}catch{return {available:false as const,summary:null};}
});
