import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_COMMERCIAL_CATALOG, publicCommercialPlans, type CommercialCatalog } from '@/lib/billing/commercial-catalog';
import { commercialFocus, contextualPlans, contextualCheckoutAllowed, rankContextualPlans, publishedBundleSavings } from '@/lib/billing/module-recommendations';
import ModuleGrowthCard from '@/legacy/ModuleGrowthCard';
import { PlansModal } from '@/legacy/SubscriptionModule';

const mocks=vi.hoisted(()=>({
  public:vi.fn(),quote:vi.fn(),checkout:vi.fn(),upgrade:vi.fn(),payment:{ready:false,loading:false,mode:null as 'live'|'test'|null},
}));
vi.mock('@tanstack/react-start',()=>({useServerFn:(fn:unknown)=>fn}));
vi.mock('@/lib/billing/commercial-catalog.functions',()=>({getPublicCommercialCatalog:mocks.public,previewCommercialQuote:mocks.quote}));
vi.mock('@/lib/billing/subscription-upgrade.functions',()=>({previewBusinessUpgrade:mocks.upgrade}));
vi.mock('@/lib/billing/mercadopago.functions',()=>({createMercadoPagoCheckout:mocks.checkout}));
vi.mock('@/lib/billing/stripe-checkout.functions',()=>({createAtentaiBillingPortal:vi.fn()}));
vi.mock('@/legacy/MercadoPagoOrders',()=>({default:()=>null,useMercadoPagoAvailability:()=>mocks.payment,useMpRequestId:()=>()=> 'request-id'}));
vi.mock('@/legacy/TokenBalanceModule',()=>({useTokenBalance:()=>({balance:null,loading:false})}));
vi.mock('@/legacy/lib/api',()=>({apiFetch:vi.fn()}));

const now = Date.parse('2027-01-01T15:00:00Z');
function catalogWithFiscal() {
  const catalog:CommercialCatalog=structuredClone(DEFAULT_COMMERCIAL_CATALOG);
  const fiscal=catalog.plans.find(p=>p.key==='facil')!;
  fiscal.active=true;fiscal.monthlyCents=2000;
  catalog.plans.push({key:'combo_business',name:'Atentaí Empresa',description:'Escala e Fiscal',modules:['facil','scale'],monthlyCents:6900,annualCents:69000,active:true});
  return catalog;
}
const org={company_id:'company-a',role:'owner'};
const renderModal=(focus:'scale'|'facil',enabledModules:string[],role='owner')=>{
  const onNavigate=vi.fn();
  render(<PlansModal onClose={vi.fn()} onNavigate={onNavigate} activeOrg={{...org,role}} focus={focus} enabledModules={enabledModules}/>);
  return onNavigate;
};
beforeEach(()=>{
  vi.clearAllMocks();
  Object.assign(mocks.payment,{ready:false,loading:false,mode:null});
  mocks.public.mockResolvedValue({revision:4,referenceOnly:false,checkoutReady:false,plans:publicCommercialPlans(catalogWithFiscal(),now)});
});
afterEach(cleanup);

describe('Recomendação comercial a partir de módulos ativos',()=>{
 it('mantém Reforma como benefício da Escala e Fiscal fora da venda padrão',()=>{
   const plans=publicCommercialPlans(DEFAULT_COMMERCIAL_CATALOG,now);
   expect(contextualPlans(plans,'facil',['scale'])).toEqual([]);
   expect(commercialFocus('fiscal')).toBeNull();
   expect(commercialFocus('facil')).toBe('facil');
   expect(plans.find(p=>p.key==='scale')?.modules).toEqual(['scale']);
 });
 it('prefere o complemento individual e depois o combo empresarial, sem esconder o preço integral',()=>{
   const plans=publicCommercialPlans(catalogWithFiscal(),now);
   const ranked=rankContextualPlans(plans,'facil',['scale'],'month');
   expect(ranked.map(p=>p.key)).toEqual(['facil','combo_business']);
   expect(contextualCheckoutAllowed(ranked[0]!,'facil',['scale'],true)).toBe(true);
   expect(contextualCheckoutAllowed(ranked[1]!,'facil',['scale'],true)).toBe(false);
   expect(contextualCheckoutAllowed(ranked[0]!,'facil',['scale'],false)).toBe(false);
   expect(contextualPlans(plans,'facil',['scale','facil'])).toEqual([]);
   expect(contextualPlans(plans,'facil',['nfse'])).toEqual([]);
 });
 it('calcula redução apenas quando todos os preços de referência do período existem',()=>{
   const plans=publicCommercialPlans(catalogWithFiscal(),now);
   const bundle=plans.find(p=>p.key==='combo_business')!;
   expect(publishedBundleSavings(bundle,plans,'month')).toBe(1000);
   expect(publishedBundleSavings(bundle,plans,'year')).toBeNull();
   expect(publishedBundleSavings(bundle,plans.filter(p=>p.key!=='facil'),'month')).toBeNull();
 });
 it('respeita campanhas reais e não sugere economia se os individuais forem mais baratos',()=>{
   const catalog=catalogWithFiscal();
   catalog.campaigns.push({id:'11111111-1111-4111-8111-111111111111',name:'Campanha Fiscal',plans:['facil'],interval:'month',kind:'fixed',value:1500,code:null,startsAt:'2026-12-30T00:00:00Z',endsAt:'2027-01-03T00:00:00Z',maxUses:null,active:true});
   const plans=publicCommercialPlans(catalog,now);
   expect(publishedBundleSavings(plans.find(p=>p.key==='combo_business')!,plans,'month')).toBeNull();
 });
});

describe('Links contextuais sem alterações de acesso ou cobrança',()=>{
 it.each(['scale','reform'] as const)('leva de %s à simulação e às ofertas do Fiscal',source=>{
   const nav=vi.fn();
   render(<ModuleGrowthCard source={source} enabledModules={['scale']} canManagePlan onNavigate={nav}/>);
   fireEvent.click(screen.getByRole('button',{name:'Simular uma nota'}));
   expect(nav).toHaveBeenLastCalledWith('nfse','simulation');
   fireEvent.click(screen.getByRole('button',{name:'Ver planos com Fiscal'}));
   expect(nav).toHaveBeenLastCalledWith('subscription','facil');
   expect(mocks.public).not.toHaveBeenCalled();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('não oferece recompra para quem já tem Fiscal ou Escala, nem oferta paga a colaboradores',()=>{
   const nav=vi.fn();const {rerender}=render(<ModuleGrowthCard source="scale" enabledModules={['scale','facil']} canManagePlan onNavigate={nav}/>);
   expect(screen.queryByRole('button',{name:'Ver planos com Fiscal'})).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Abrir Atentaí Fiscal'}));
   expect(nav).toHaveBeenLastCalledWith('nfse','start');
   rerender(<ModuleGrowthCard source="fiscal" enabledModules={['scale']} canManagePlan onNavigate={nav}/>);
   expect(screen.queryByRole('region',{name:'Complemento para sua empresa'})).toBeNull();
   rerender(<ModuleGrowthCard source="fiscal" enabledModules={[]} canManagePlan={false} onNavigate={nav}/>);
   expect(screen.queryByRole('button',{name:'Ver planos com Escala'})).toBeNull();
   rerender(<ModuleGrowthCard source="reform" enabledModules={['scale']} canManagePlan={false} onNavigate={nav}/>);
   expect(screen.getByRole('button',{name:'Simular uma nota'})).toBeVisible();
   expect(screen.queryByRole('button',{name:'Ver planos com Fiscal'})).toBeNull();
 });
 it('conecta o Fiscal à oferta de Escala com Reforma Tributária',()=>{
   const nav=vi.fn();
   render(<ModuleGrowthCard source="fiscal" enabledModules={[]} canManagePlan onNavigate={nav}/>);
   expect(screen.getByText(/Reforma Tributária está inclusa/)).toBeVisible();
   fireEvent.click(screen.getByRole('button',{name:'Ver planos com Escala'}));
   expect(nav).toHaveBeenCalledWith('subscription','scale');
 });
});

describe('Ofertas da assinatura com foco comercial',()=>{
 it('usa os preços do catálogo e oferece simulação mesmo com pagamentos desabilitados',async()=>{
   const nav=renderModal('facil',['scale']);
   const module=await screen.findByText('Módulo individual');
   expect(module.closest('article')).toHaveTextContent(/20,00/);
   const combo=screen.getByText('Combo para comparar').closest('article')!;
   expect(combo).toHaveTextContent(/69,00/);
   expect(combo).toHaveTextContent('Reforma Tributária inclusa');
   expect(combo).toHaveTextContent(/não há troca com cobrança proporcional automática/);
   expect(screen.queryByRole('button',{name:'Pagar com Mercado Pago'})).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Experimentar simulação de nota'}));
   expect(nav).toHaveBeenCalledWith('nfse','simulation');
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('não inventa oferta, desconto ou venda quando Fiscal está inativo',async()=>{
   mocks.public.mockResolvedValueOnce({revision:1,referenceOnly:true,checkoutReady:false,plans:publicCommercialPlans(DEFAULT_COMMERCIAL_CATALOG,now)});
   renderModal('facil',['scale']);
   expect(await screen.findByText(/Não há oferta publicada/)).toBeVisible();
   expect(screen.queryByText('Módulo individual')).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Comparar todos os planos'}));
   expect(await screen.findByText('Atentaí Escala 5x2',{selector:'strong'})).toBeVisible();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('mostra economia comprovada apenas para uma combinação sem módulos ativos sobrepostos',async()=>{
   renderModal('scale',[]);
   expect(await screen.findByText(/10,00 a menos que contratar/)).toBeVisible();
   const combo=screen.getByText(/10,00 a menos que contratar/).closest('article')!;
   expect(combo).toHaveTextContent('Atentaí Empresa');
   expect(within(combo).getByText('✓ Reforma Tributária inclusa')).toBeVisible();
 });
 it('não oferece checkout duplicado no combo quando a Escala já está disponível',async()=>{
   mocks.payment.ready=true;mocks.payment.mode='live';
   mocks.public.mockResolvedValueOnce({revision:5,referenceOnly:false,checkoutReady:true,plans:publicCommercialPlans(catalogWithFiscal(),now)});
   renderModal('facil',['scale']);
   const individual=(await screen.findByText('Módulo individual')).closest('article')!;
   const combo=screen.getByText('Combo para comparar').closest('article')!;
   expect(within(individual).getByRole('button',{name:'Pagar com Mercado Pago'})).toBeVisible();
   expect(within(combo).queryByRole('button',{name:'Pagar com Mercado Pago'})).toBeNull();
   fireEvent.click(screen.getByRole('button',{name:'Comparar todos os planos'}));
   const sameCombo=screen.getByText('Atentaí Empresa',{selector:'strong'}).closest('article')!;
   expect(within(sameCombo).queryByRole('button',{name:'Pagar com Mercado Pago'})).toBeNull();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('envia somente a seleção publicada e somente depois de clique explícito',async()=>{
   mocks.payment.ready=true;mocks.payment.mode='live';
   mocks.public.mockResolvedValue({revision:5,referenceOnly:false,checkoutReady:true,plans:publicCommercialPlans(catalogWithFiscal(),now)});
   mocks.checkout.mockResolvedValue({ok:false,message:'Teste sem cobrança'});
   renderModal('facil',['scale']);
   const individual=(await screen.findByText('Módulo individual')).closest('article')!;
   expect(mocks.checkout).not.toHaveBeenCalled();
   fireEvent.click(within(individual).getByRole('button',{name:'Pagar com Mercado Pago'}));
   await screen.findByText('Teste sem cobrança');
   expect(mocks.checkout).toHaveBeenCalledOnce();
   expect(mocks.checkout).toHaveBeenCalledWith({data:{kind:'subscription',planId:'facil',interval:'month',revision:5,expectedCents:2000,couponCode:undefined,companyId:'company-a',requestId:'request-id'}});
 });
 it('simula a mudança empresarial dentro do combo sem criar checkout ou alterar preço',async()=>{
   mocks.upgrade.mockResolvedValue({ok:true,preview:{currentPaidCents:5900,targetPeriodCents:6900,estimatedCents:500,periodEnd:'2027-02-01T00:00:00Z',remainingPercent:50,quotedAt:'2027-01-16T00:00:00Z',chargeable:false}});
   renderModal('facil',['scale']);
   const button=await screen.findByRole('button',{name:'Simular upgrade proporcional'});
   expect(mocks.upgrade).not.toHaveBeenCalled();
   fireEvent.click(button);
   const result=await screen.findByText('Diferença proporcional estimada');
   expect(result.parentElement).toHaveTextContent(/5,00/);
   expect(mocks.upgrade).toHaveBeenCalledWith({data:{companyId:org.company_id,planId:'combo_business',interval:'month',revision:4,expectedCents:6900}});
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('mostra indisponibilidade da vigência sem inventar preço proporcional',async()=>{
   mocks.upgrade.mockResolvedValue({ok:false,message:'Vigência não confirmada'});
   renderModal('facil',['scale']);
   fireEvent.click(await screen.findByRole('button',{name:'Simular upgrade proporcional'}));
   expect(await screen.findByText('Vigência não confirmada')).toBeVisible();
   expect(screen.queryByText('Diferença proporcional estimada')).toBeNull();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('bloqueia a oferta focada de pagamento para usuário sem poder comercial',async()=>{
   mocks.payment.ready=true;mocks.payment.mode='live';
   mocks.public.mockResolvedValueOnce({revision:5,referenceOnly:false,checkoutReady:true,plans:publicCommercialPlans(catalogWithFiscal(),now)});
   renderModal('facil',[],'manager');
   await screen.findByText('Módulo individual');
   expect(screen.queryByRole('button',{name:'Pagar com Mercado Pago'})).toBeNull();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
 it('não recomenda compra de módulo já disponível',async()=>{
   renderModal('scale',['scale']);
   expect(await screen.findByText(/Não é necessário contratá-lo novamente/)).toBeVisible();
   expect(screen.queryByText('Módulo individual')).toBeNull();
   expect(mocks.checkout).not.toHaveBeenCalled();
 });
});
