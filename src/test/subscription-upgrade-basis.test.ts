import { beforeEach, describe, expect, it, vi } from 'vitest';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{rpc}}));
import { readVerifiedUpgradeBasis } from '@/lib/billing/subscription-upgrade.server';
const companyId='11111111-1111-4111-8111-111111111111',purchaserId='22222222-2222-4222-8222-222222222222';
const basis={version:1,state:'paid_active_unreversed',orderId:'33333333-3333-4333-8333-333333333333',companyId,purchaserId,interval:'month',modules:['scale'],paidCents:5900,periodStart:'2027-01-01T00:00:00Z',periodEnd:'2027-02-01T00:00:00Z'};
beforeEach(()=>rpc.mockReset());
describe('Origem do contrato proporcional',()=>{
 it('aceita apenas o contrato do comprador e da empresa solicitados',async()=>{
  rpc.mockResolvedValue({error:null,data:basis});
  expect(await readVerifiedUpgradeBasis(purchaserId,companyId)).toEqual(basis);
  expect(rpc).toHaveBeenCalledWith('mp_read_business_upgrade_basis',{p_user_id:purchaserId,p_company_id:companyId});
 });
 it.each(['companyId','purchaserId'])('recusa valor referente a outro %s',async(key)=>{
  rpc.mockResolvedValue({error:null,data:{...basis,[key]:'44444444-4444-4444-8444-444444444444'}});
  await expect(readVerifiedUpgradeBasis(purchaserId,companyId)).rejects.toThrow('Contrato não autorizado');
 });
 it('falha fechada quando o RPC não existe ou não há contrato',async()=>{
  rpc.mockResolvedValueOnce({error:{code:'PGRST202'},data:null});
  await expect(readVerifiedUpgradeBasis(purchaserId,companyId)).rejects.toThrow('vigência paga e confirmada');
  rpc.mockResolvedValueOnce({error:null,data:null});
  await expect(readVerifiedUpgradeBasis(purchaserId,companyId)).rejects.toThrow('vigência paga e confirmada');
 });
 it('não aceita plano de homologação ou contrato incompleto',async()=>{
  rpc.mockResolvedValueOnce({error:null,data:{...basis,state:'test_paid'}});
  await expect(readVerifiedUpgradeBasis(purchaserId,companyId)).rejects.toThrow();
  rpc.mockResolvedValueOnce({error:null,data:{...basis,paidCents:0}});
  await expect(readVerifiedUpgradeBasis(purchaserId,companyId)).rejects.toThrow();
 });
});
