import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { verifyCommercialSelection } from './commercial-catalog';
import { calculateUpgradePreview, upgradeSelectionSchema, type UpgradeResponse } from './subscription-upgrade';

export const previewBusinessUpgrade=createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
.inputValidator(input=>upgradeSelectionSchema.parse(input))
.handler(async({context,data}):Promise<UpgradeResponse>=>{
  // Never invoke Mercado Pago, reserve an order, apply a coupon or mutate access.
  try{
    const {data:member,error}=await context.supabase.from('company_members').select('role').eq('company_id',data.companyId).eq('user_id',context.userId).maybeSingle();
    if(error||!member||!['owner','admin'].includes(member.role))return {ok:false,message:'Apenas responsáveis pela empresa podem consultar esta troca.'};
    const {loadCommercialCatalog}=await import('./commercial-catalog.server');
    const state=await loadCommercialCatalog();
    if(!state.writable||state.revision<1)return {ok:false,message:'O catálogo comercial ainda não foi publicado.'};
    const {companyId,...selection}=data;
    let target;
    try{target=verifyCommercialSelection(state.catalog,state.revision,selection,Date.now());}
    catch{return {ok:false,message:'A oferta mudou. Atualize os planos antes de simular.'};}
    if(!target.modules.every(m=>m==='scale'||m==='facil')||target.modules.length!==2)return {ok:false,message:'Esta prévia cobre apenas a combinação empresarial Escala e Fiscal.'};
    const {readVerifiedUpgradeBasis}=await import('./subscription-upgrade.server');
    let basis;
    try{basis=await readVerifiedUpgradeBasis(context.userId,companyId);}
    catch{return {ok:false,message:'Ainda não foi possível confirmar uma contratação paga e a vigência atual. A troca proporcional permanece em homologação; nenhum valor será cobrado.'};}
    try{return {ok:true,preview:calculateUpgradePreview(basis,target,Date.now())};}
    catch(e){return {ok:false,message:e instanceof Error?e.message:'Não foi possível calcular a prévia.'};}
  }catch{return {ok:false,message:'Não foi possível consultar o upgrade agora. Nenhum pagamento foi iniciado.'};}
});
