import { describe, expect, it } from 'vitest';
import { catalogSchema, DEFAULT_COMMERCIAL_CATALOG, publicCommercialPlans, quoteCommercialPlan, verifyCommercialSelection, type CommercialCampaign } from '../lib/billing/commercial-catalog';

const now=Date.parse('2027-01-01T15:00:00Z');
const promo:CommercialCampaign={id:'11111111-1111-4111-8111-111111111111',name:'Ano novo',plans:['protege'],interval:'month',kind:'percentage',value:20,code:null,startsAt:'2027-01-01T03:00:00Z',endsAt:'2027-01-02T03:00:00Z',maxUses:null,active:true};
const coupon:CommercialCampaign={...promo,id:'22222222-2222-4222-8222-222222222222',name:'Cupom',code:'CLUBE20',kind:'fixed',value:1000,maxUses:10};
function fresh(){return structuredClone(DEFAULT_COMMERCIAL_CATALOG);}
describe('catálogo comercial global',()=>{
  it('preserva mensalidades anteriores e não inventa valor anual ou Fácil',()=>{
    const catalog=catalogSchema.parse(fresh());
    expect(catalog.plans.map(p=>p.monthlyCents)).toEqual([4900,5900,4900,8900,11900,null]);
    expect(catalog.plans.every(p=>p.annualCents===null)).toBe(true);
    expect(publicCommercialPlans(catalog,now).map(p=>p.key)).not.toContain('facil');
  });
  it('calcula com centavos, escolhe melhor campanha e respeita vigência/intervalo',()=>{
    const catalog=fresh();catalog.campaigns=[promo,{...promo,id:'33333333-3333-4333-8333-333333333333',value:10}];
    expect(quoteCommercialPlan(catalog,'protege','month',now).priceCents).toBe(3920);
    expect(quoteCommercialPlan(catalog,'protege','month',Date.parse(promo.endsAt)).priceCents).toBe(4900);
    expect(quoteCommercialPlan(catalog,'wallet','month',now).priceCents).toBe(4900);
    expect(()=>quoteCommercialPlan(catalog,'protege','year',now)).toThrow();
  });
  it('cupons não são revelados ao público nem acumulados com campanha',()=>{
    const catalog=fresh();catalog.campaigns=[promo,coupon];
    const publicJson=JSON.stringify(publicCommercialPlans(catalog,now));
    expect(publicJson).not.toContain('CLUBE20');
    expect(publicJson).not.toContain('maxUses');
    expect(quoteCommercialPlan(catalog,'protege','month',now,'clube20')).toMatchObject({priceCents:3900,maxUses:10});
    expect(()=>quoteCommercialPlan(catalog,'wallet','month',now,'CLUBE20')).toThrow();
    expect(()=>quoteCommercialPlan(catalog,'protege','month',now,'INVALIDO')).toThrow();
  });
  it('rejeita preços inválidos, planos duplicados e alteração de módulos originais',()=>{
    const catalog=fresh();catalog.plans[0]!.monthlyCents=0;expect(catalogSchema.safeParse(catalog).success).toBe(false);
    const invalid=fresh();invalid.plans[1]!.modules=['protege'];expect(catalogSchema.safeParse(invalid).success).toBe(false);
    const duplicate=fresh();duplicate.plans.push(duplicate.plans[0]!);expect(catalogSchema.safeParse(duplicate).success).toBe(false);
    const over=fresh();over.campaigns=[{...promo,kind:'fixed',value:4900}];expect(catalogSchema.safeParse(over).success).toBe(false);
  });
  it('permite anual e combos personalizados sem modificar o catálogo anterior',()=>{
    const catalog=fresh();catalog.plans[2]!.annualCents=29900;catalog.plans.push({key:'combo_custom',name:'Protege e Bolso',description:'Dois módulos',monthlyCents:5900,annualCents:null,modules:['protege','wallet'],active:true});
    expect(catalogSchema.safeParse(catalog).success).toBe(true);
    expect(quoteCommercialPlan(catalog,'protege','year',now).priceCents).toBe(29900);
    expect(DEFAULT_COMMERCIAL_CATALOG.plans[2]!.annualCents).toBeNull();
  });
  it('bloqueia seleção de oferta desatualizada e plano desativado',()=>{
    const catalog=fresh();
    const selection={planId:'protege',interval:'month' as const,revision:1,expectedCents:4900};
    expect(verifyCommercialSelection(catalog,1,selection,now).priceCents).toBe(4900);
    expect(()=>verifyCommercialSelection(catalog,2,selection,now)).toThrow(/atualizado/);
    catalog.campaigns=[promo];expect(()=>verifyCommercialSelection(catalog,1,selection,now)).toThrow(/mudou/);
    catalog.plans[2]!.active=false;expect(()=>verifyCommercialSelection(catalog,1,selection,now)).toThrow(/disponível/);
  });
});
