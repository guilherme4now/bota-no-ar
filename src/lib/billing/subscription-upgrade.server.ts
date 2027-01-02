import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { upgradeBasisSchema } from './subscription-upgrade';

// This RPC is deliberately not emulated using legacy plans or payment order
// creation dates. Until installed and homologated by Lovable it fails closed.
export async function readVerifiedUpgradeBasis(purchaserId:string,companyId:string) {
  const {data,error}=await supabaseAdmin.rpc('mp_read_business_upgrade_basis' as never,{
    p_user_id:purchaserId,p_company_id:companyId,
  } as never);
  if(error || !data) throw new Error('Não há uma vigência paga e confirmada disponível para calcular o upgrade.');
  const basis=upgradeBasisSchema.parse(data);
  if(basis.companyId!==companyId || basis.purchaserId!==purchaserId) throw new Error('Contrato não autorizado.');
  return basis;
}
