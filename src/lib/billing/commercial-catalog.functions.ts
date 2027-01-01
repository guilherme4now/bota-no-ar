import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { catalogSchema, intervalSchema, publicCommercialPlans, publicQuote, quoteCommercialPlan } from './commercial-catalog';

export const getPublicCommercialCatalog=createServerFn({method:'GET'}).handler(async()=>{
  const {loadCommercialCatalog,subscriptionCheckoutReady}=await import('./commercial-catalog.server');
  const state=await loadCommercialCatalog();
  return {revision:state.revision,referenceOnly:!state.writable||state.revision===0,checkoutReady:state.writable&&state.revision>0&&await subscriptionCheckoutReady(),plans:publicCommercialPlans(state.catalog,Date.now())};
});

export const getAdminCommercialCatalog=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {data:allowed,error}=await context.supabase.rpc('is_platform_admin');
  if(error||allowed!==true) throw new Error('Acesso restrito ao Admin Global.');
  const {loadCommercialCatalog,commercialHistory,subscriptionCheckoutReady}=await import('./commercial-catalog.server');
  const state=await loadCommercialCatalog();
  return {...state,history:state.writable?await commercialHistory():[],checkoutReady:state.writable&&state.revision>0&&await subscriptionCheckoutReady()};
});

export const saveAdminCommercialCatalog=createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
  .inputValidator(input=>z.object({expectedRevision:z.number().int().nonnegative(),catalog:catalogSchema,confirmed:z.literal(true)}).strict().parse(input))
  .handler(async({context,data})=>{
    const {data:allowed,error}=await context.supabase.rpc('is_platform_admin');
    if(error||allowed!==true) throw new Error('Acesso restrito ao Admin Global.');
    const {publishCommercialCatalog}=await import('./commercial-catalog.server');
    return publishCommercialCatalog(data.catalog,data.expectedRevision,context.userId);
  });

export const previewCommercialQuote=createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
  .inputValidator(input=>z.object({planId:z.string().max(40),interval:intervalSchema,couponCode:z.string().trim().max(32).optional()}).strict().parse(input))
  .handler(async({data})=>{
    const {loadCommercialCatalog,subscriptionCheckoutReady}=await import('./commercial-catalog.server');
    const state=await loadCommercialCatalog();
    const quote=quoteCommercialPlan(state.catalog,data.planId,data.interval,Date.now(),data.couponCode);
    return {revision:state.revision,quote:publicQuote(quote),checkoutReady:state.writable&&state.revision>0&&await subscriptionCheckoutReady()};
  });

// Legacy records are useful for operations, but are NOT proof of paid invoices.
export const getAdminCommercialSubscriptions=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {data:allowed,error}=await context.supabase.rpc('is_platform_admin');
  if(error||allowed!==true) throw new Error('Acesso restrito ao Admin Global.');
  const {data:rows,error:readError,count}=await context.supabase.from('user_subscriptions')
    .select('id,user_id,status,billing_period_start,billing_period_end,subscription_plans(name,price_cents)',{count:'exact'})
    .order('created_at',{ascending:false}).limit(100);
  if(readError||!rows)throw new Error('Não foi possível consultar os registros de assinatura.');
  return {rows,count};
});
