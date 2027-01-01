import { z } from 'zod';

export const MODULES = {
  wallet: 'Atentaí no Bolso',
  scale: 'Atentaí Escala 5x2',
  protege: 'Atentaí Protege',
  facil: 'Atentaí Fiscal',
} as const;
export const moduleKeys = ['wallet', 'scale', 'protege', 'facil'] as const;
export const intervalSchema = z.enum(['month', 'year']);
export type BillingInterval = z.infer<typeof intervalSchema>;
const planKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
const cents = z.number().int().min(100).max(100_000_000);
const planSchema = z.object({
  key: planKey,
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(2).max(240),
  modules: z.array(z.enum(moduleKeys)).min(1).max(4),
  monthlyCents: cents.nullable(),
  annualCents: cents.nullable(),
  active: z.boolean(),
}).strict();
export type CommercialPlan = z.infer<typeof planSchema>;
const campaignSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(80),
  plans: z.array(planKey).min(1).max(30),
  interval: z.enum(['month', 'year', 'both']),
  kind: z.enum(['percentage', 'fixed']),
  value: z.number().int().min(1).max(100_000_000),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/).nullable(),
  startsAt: z.string().datetime({ offset:true }),
  endsAt: z.string().datetime({ offset:true }),
  maxUses: z.number().int().min(1).max(1_000_000).nullable(),
  active: z.boolean(),
}).strict();
export type CommercialCampaign = z.infer<typeof campaignSchema>;

const builtInModules: Record<string, readonly (typeof moduleKeys[number])[]> = {
  wallet:['wallet'], scale:['scale'], protege:['protege'], facil:['facil'],
  combo:['wallet','scale'], combo_total:['wallet','scale','protege'],
};

export const catalogSchema = z.object({
  plans: z.array(planSchema).min(6).max(30),
  campaigns: z.array(campaignSchema).max(100),
}).strict().superRefine((catalog, ctx) => {
  const fail = (message: string) => ctx.addIssue({code:'custom',message});
  const keys = new Set<string>();
  for (const p of catalog.plans) {
    if (keys.has(p.key)) fail('Chave de plano duplicada.');
    keys.add(p.key);
    if (new Set(p.modules).size !== p.modules.length) fail('Módulos repetidos no plano.');
    const builtIn = Object.hasOwn(builtInModules,p.key) ? builtInModules[p.key] : undefined;
    if (builtIn) {
      if (builtIn.length !== p.modules.length || !builtIn.every(m=>p.modules.includes(m))) fail('Não é permitido alterar os módulos dos planos originais.');
    } else if (!p.key.startsWith('combo_') || p.modules.length < 2) fail('Novos planos precisam ser combos de pelo menos dois módulos.');
    if (p.active && p.monthlyCents===null && p.annualCents===null) fail('Defina pelo menos um preço para cada plano ativo.');
  }
  for(const key of Object.keys(builtInModules)) if(!keys.has(key)) fail('Os planos originais não podem ser excluídos; desative-os.');
  const codes = new Set<string>(), ids = new Set<string>();
  for (const c of catalog.campaigns) {
    if(ids.has(c.id)) fail('Promoção duplicada.');
    ids.add(c.id);
    if(c.code && codes.has(c.code)) fail('Código de cupom duplicado.');
    if(c.code) codes.add(c.code);
    if(!c.code && c.maxUses!==null) fail('Limite de uso é permitido apenas em cupons.');
    if(c.kind==='percentage' && c.value>90) fail('Desconto percentual máximo: 90%.');
    if(c.kind==='fixed' && c.value<100) fail('Desconto em reais deve ser de pelo menos R$ 1,00.');
    if(Date.parse(c.startsAt)>=Date.parse(c.endsAt)) fail('A data final deve ser posterior à inicial.');
    if(new Set(c.plans).size!==c.plans.length || c.plans.some(k=>!keys.has(k))) fail('Selecione planos válidos para a promoção.');
    for (const p of catalog.plans.filter(p=>c.plans.includes(p.key))) {
      const amounts = c.interval==='month'?[p.monthlyCents]:c.interval==='year'?[p.annualCents]:[p.monthlyCents,p.annualCents];
      for(const amount of amounts) if(c.active && amount!==null && discountedCents(amount,c)<100) fail('O preço final de uma promoção não pode ficar abaixo de R$ 1,00.');
    }
  }
});
export type CommercialCatalog = z.infer<typeof catalogSchema>;

export const DEFAULT_COMMERCIAL_CATALOG: CommercialCatalog = {
  plans:[
    {key:'wallet',name:'Atentaí no Bolso',description:'Finanças pessoais, WhatsApp e IA conforme créditos.',modules:['wallet'],monthlyCents:4900,annualCents:null,active:true},
    {key:'scale',name:'Atentaí Escala 5x2',description:'Escalas, CRM, WhatsApp e orientação sobre a reforma tributária.',modules:['scale'],monthlyCents:5900,annualCents:null,active:true},
    {key:'protege',name:'Atentaí Protege',description:'Antigolpe, proteção patrimonial e cofre privado.',modules:['protege'],monthlyCents:4900,annualCents:null,active:true},
    {key:'combo',name:'Combo Bolso + Escala',description:'Finanças pessoais e gestão da equipe.',modules:['wallet','scale'],monthlyCents:8900,annualCents:null,active:true},
    {key:'combo_total',name:'Combo Total',description:'Bolso, Escala 5x2 e Protege em um plano.',modules:['wallet','scale','protege'],monthlyCents:11900,annualCents:null,active:true},
    {key:'facil',name:'Atentaí Fiscal',description:'Orientação para formalização e emissão de notas.',modules:['facil'],monthlyCents:null,annualCents:null,active:false},
  ], campaigns:[],
};
export function formatCommercialMoney(cents: number) {
  return (cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
}
export function discountedCents(base: number,c: Pick<CommercialCampaign,'kind'|'value'>) {
  return c.kind==='percentage' ? Math.round(base*(100-c.value)/100) : base-c.value;
}
function eligible(c: CommercialCampaign,key:string,interval:BillingInterval,now:number) {
  return c.active && c.plans.includes(key) && (c.interval==='both'||c.interval===interval)
    && Date.parse(c.startsAt)<=now && now<Date.parse(c.endsAt);
}
export function quoteCommercialPlan(catalog:CommercialCatalog, planId:string, interval:BillingInterval, now:number, couponCode?:string) {
  const plan=catalog.plans.find(p=>p.key===planId&&p.active);
  const base=interval==='month'?plan?.monthlyCents:plan?.annualCents;
  if(!plan || base==null) throw new Error('Este plano ou período não está disponível.');
  const candidates=catalog.campaigns.filter(c=>eligible(c,planId,interval,now));
  const code=couponCode?.trim().toUpperCase();
  let promotion:CommercialCampaign|undefined;
  if(code) {
    promotion=candidates.find(c=>c.code===code);
    if(!promotion) throw new Error('Cupom inválido, vencido ou incompatível com este plano.');
  } else {
    promotion=candidates.filter(c=>c.code===null).sort((a,b)=>discountedCents(base,a)-discountedCents(base,b)||a.id.localeCompare(b.id))[0];
  }
  const priceCents=promotion?discountedCents(base,promotion):base;
  if(!Number.isSafeInteger(priceCents)||priceCents<100) throw new Error('Preço final inválido.');
  return {planId:plan.key,name:plan.name,modules:plan.modules,interval,baseCents:base,priceCents,promotionName:promotion?.name??null,promotionId:promotion?.id??null,couponCode:promotion?.code??null,maxUses:promotion?.maxUses??null};
}
export type CommercialQuote=ReturnType<typeof quoteCommercialPlan>;

export function publicCommercialPlans(catalog:CommercialCatalog, now:number) {
  return catalog.plans.filter(p=>p.active).map(({key,name,description,modules,monthlyCents,annualCents})=>({
    key,name,description,modules,
    monthly:monthlyCents===null?null:publicQuote(quoteCommercialPlan(catalog,key,'month',now)),
    annual:annualCents===null?null:publicQuote(quoteCommercialPlan(catalog,key,'year',now)),
  }));
}
export function publicQuote(q:CommercialQuote) {
  return {planId:q.planId,interval:q.interval,baseCents:q.baseCents,priceCents:q.priceCents,promotionName:q.promotionName};
}
export type PublicCommercialPlan=ReturnType<typeof publicCommercialPlans>[number];
export const commercialSelectionSchema=z.object({planId:planKey,interval:intervalSchema.default('month'),couponCode:z.string().trim().max(32).optional(),revision:z.number().int().nonnegative(),expectedCents:cents}).strict();

export function verifyCommercialSelection(catalog:CommercialCatalog, revision:number, selection:z.infer<typeof commercialSelectionSchema>,now:number) {
  if(revision!==selection.revision) throw new Error('O catálogo foi atualizado. Confira o novo preço antes de continuar.');
  const quote=quoteCommercialPlan(catalog,selection.planId,selection.interval,now,selection.couponCode);
  if(quote.priceCents!==selection.expectedCents) throw new Error('A oferta mudou. Revise o preço antes de continuar.');
  return quote;
}

// Keep an available billing period selected even if an administrator publishes annual-only plans.
export function availableBillingInterval(plans:PublicCommercialPlan[], preferred:BillingInterval):BillingInterval {
  const has=(period:BillingInterval)=>plans.some(p=>period==='month'?p.monthly!==null:p.annual!==null);
  return has(preferred)||!has(preferred==='month'?'year':'month')?preferred:preferred==='month'?'year':'month';
}
