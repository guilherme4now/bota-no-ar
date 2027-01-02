import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateUpgradePreview,isBusinessUpgrade,upgradeBasisSchema,upgradeSelectionSchema } from '@/lib/billing/subscription-upgrade';
import { DEFAULT_COMMERCIAL_CATALOG } from '@/lib/billing/commercial-catalog';
const mocks=vi.hoisted(()=>({catalog:vi.fn(),basis:vi.fn()}));
vi.mock('@tanstack/react-start',()=>{const chain={middleware:()=>chain,inputValidator:()=>chain,handler:(fn:unknown)=>fn};return {createServerFn:()=>chain};});
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/billing/commercial-catalog.server',()=>({loadCommercialCatalog:mocks.catalog}));
vi.mock('@/lib/billing/subscription-upgrade.server',()=>({readVerifiedUpgradeBasis:mocks.basis}));
import { previewBusinessUpgrade } from '@/lib/billing/subscription-upgrade.functions';

const companyId='11111111-1111-4111-8111-111111111111', purchaserId='22222222-2222-4222-8222-222222222222';
const periodStart='2027-01-01T00:00:00Z',periodEnd='2027-01-31T00:00:00Z';
const now=Date.parse('2027-01-16T00:00:00Z');
const basis=upgradeBasisSchema.parse({version:1,state:'paid_active_unreversed',orderId:'33333333-3333-4333-8333-333333333333',companyId,purchaserId,interval:'month',modules:['scale'],paidCents:5900,periodStart,periodEnd});
const target={modules:['scale','facil'],interval:'month' as const,priceCents:8900};
describe('Prévia proporcional sem efeitos financeiros',()=>{
  it('calcula a diferença por tempo restante, com centavos exatos',()=>{
    expect(calculateUpgradePreview(basis,target,now)).toMatchObject({currentPaidCents:5900,targetPeriodCents:8900,remainingPercent:50,estimatedCents:1500,chargeable:false});
    expect(calculateUpgradePreview(basis,target,Date.parse(periodStart)).estimatedCents).toBe(3000);
    expect(calculateUpgradePreview(basis,target,Date.parse(periodEnd)-1).estimatedCents).toBe(0);
    expect(calculateUpgradePreview(basis,{...target,priceCents:5901},now).estimatedCents).toBe(1);
  });
  it('usa o valor efetivamente pago e não cria crédito negativo',()=>{
    expect(calculateUpgradePreview({...basis,paidCents:4000},target,now).estimatedCents).toBe(2450);
    expect(calculateUpgradePreview(basis,{...target,priceCents:5000},now).estimatedCents).toBe(0);
  });
  it('recusa downgrade, repetição, mistura de escopo e periodicidade diferente',()=>{
    for(const modules of [['scale'],['facil'],['scale','scale'],['scale','facil','wallet']]){
      expect(isBusinessUpgrade(basis.modules,modules)).toBe(false);
      expect(()=>calculateUpgradePreview(basis,{...target,modules},now)).toThrow();
    }
    expect(()=>calculateUpgradePreview(basis,{...target,interval:'year'},now)).toThrow();
  });
  it('recusa vigência expirada, futura, incorreta e valores inválidos',()=>{
    expect(()=>calculateUpgradePreview(basis,target,Date.parse(periodEnd))).toThrow();
    expect(()=>calculateUpgradePreview(basis,target,Date.parse(periodStart)-1)).toThrow();
    expect(()=>calculateUpgradePreview({...basis,periodEnd:'2027-01-03T00:00:00Z'},target,now)).toThrow();
    expect(()=>calculateUpgradePreview(basis,{...target,priceCents:1},now)).toThrow();
  });
  it('rejeita a fonte legada, estorno, duplicatas e entradas financeiras do cliente',()=>{
    expect(upgradeBasisSchema.safeParse({...basis,state:'refunded'}).success).toBe(false);
    expect(upgradeBasisSchema.safeParse({...basis,modules:['scale','scale']}).success).toBe(false);
    expect(upgradeBasisSchema.safeParse({price_cents:5900,billing_period_start:periodStart,billing_period_end:periodEnd}).success).toBe(false);
    expect(upgradeSelectionSchema.safeParse({companyId,planId:'combo_business',interval:'month',revision:2,expectedCents:8900,paidCents:1,periodStart}).success).toBe(false);
  });
});
function context(role:string){const query={select:vi.fn(()=>query),eq:vi.fn(()=>query),maybeSingle:vi.fn(async()=>({data:{role},error:null}))};return {userId:purchaserId,supabase:{from:vi.fn(()=>query)}};}
const selection={companyId,planId:'combo_business',interval:'month',revision:2,expectedCents:8900};
const run=previewBusinessUpgrade as unknown as (input:{context:ReturnType<typeof context>;data:typeof selection})=>Promise<{ok:boolean;preview?:{chargeable:boolean};message?:string}>;
beforeEach(()=>{
  vi.clearAllMocks();
  const catalog=structuredClone(DEFAULT_COMMERCIAL_CATALOG);
  catalog.plans.push({key:'combo_business',name:'Atentaí Empresa',description:'Escala + Fiscal',modules:['scale','facil'],monthlyCents:8900,annualCents:null,active:true});
  mocks.catalog.mockResolvedValue({catalog,writable:true,revision:2});
  const start=new Date(Date.now()-15*86_400_000).toISOString(),end=new Date(Date.now()+15*86_400_000).toISOString();
  mocks.basis.mockResolvedValue({...basis,periodStart:start,periodEnd:end});
});
describe('Autorização e cotação do upgrade no servidor',()=>{
  it('nega colaboradores antes de consultar catálogo ou contrato',async()=>{
    expect(await run({context:context('employee'),data:selection})).toMatchObject({ok:false});
    expect(mocks.catalog).not.toHaveBeenCalled();expect(mocks.basis).not.toHaveBeenCalled();
  });
  it('valida revisão e preço publicado antes de consultar vigência',async()=>{
    expect(await run({context:context('owner'),data:{...selection,expectedCents:1}})).toMatchObject({ok:false});
    expect(await run({context:context('owner'),data:{...selection,revision:1}})).toMatchObject({ok:false});
    expect(mocks.basis).not.toHaveBeenCalled();
  });
  it('não calcula com contrato não comprovado ou ledger indisponível',async()=>{
    mocks.basis.mockRejectedValueOnce(new Error('rpc missing'));
    expect(await run({context:context('owner'),data:selection})).toMatchObject({ok:false,message:expect.stringContaining('nenhum valor será cobrado')});
  });
  it('retorna somente prévia autenticada, sem autorização de cobrar',async()=>{
    expect(await run({context:context('admin'),data:selection})).toMatchObject({ok:true,preview:{chargeable:false}});
    expect(mocks.basis).toHaveBeenCalledWith(purchaserId,companyId);
  });
});
