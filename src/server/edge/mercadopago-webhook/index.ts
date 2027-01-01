import { mpConfig, reconcileMpProviderId, verifyMpSignature } from '@/lib/billing/mercadopago.server';

export async function handler(request:Request):Promise<Response> {
  if(request.method!=='POST')return Response.json({error:'Method not allowed'},{status:405});
  const path=new URL(request.url).pathname;
  const mode=path.endsWith('/mercadopago-webhook/test')?'test':path.endsWith('/mercadopago-webhook/live')?'live':null;
  if(!mode)return Response.json({error:'Unknown mode'},{status:404});
  const config=mpConfig(mode);
  if(!config)return Response.json({error:'Webhook not configured'},{status:503});
  const id=verifyMpSignature(request,config.webhookSecret);
  if(!id)return Response.json({error:'Invalid signature'},{status:401});
  // Body is deliberately not trusted. Fetch provider order, reconcile atomically, then ACK.
  try{
    const result=await reconcileMpProviderId(id,config);
    return Response.json({received:true,ignored:'ignored' in result});
  }catch{
    return Response.json({error:'Reconciliation unavailable'},{status:503});
  }
}
