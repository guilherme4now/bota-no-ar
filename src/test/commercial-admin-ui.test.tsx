import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_COMMERCIAL_CATALOG, publicCommercialPlans } from '@/lib/billing/commercial-catalog';
const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),public:vi.fn()}));
vi.mock('@tanstack/react-start',()=>({useServerFn:(fn:unknown)=>fn}));
vi.mock('@/lib/billing/commercial-catalog.functions',()=>({
 getAdminCommercialCatalog:mocks.read,saveAdminCommercialCatalog:mocks.save,getPublicCommercialCatalog:mocks.public,getAdminCommercialSubscriptions:vi.fn(),
}));
import PlatformCommercialTab from '@/legacy/PlatformCommercialTab';
import PublicCommercialPlans from '@/legacy/CommercialPlans';
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.read.mockResolvedValue({revision:1,catalog:structuredClone(DEFAULT_COMMERCIAL_CATALOG),writable:true,actor_user_id:null,created_at:null,history:[],checkoutReady:false});
 mocks.save.mockResolvedValue({revision:2,created_at:'2027-01-01T15:00:00Z'});
 mocks.public.mockResolvedValue({revision:1,referenceOnly:false,checkoutReady:false,plans:publicCommercialPlans(DEFAULT_COMMERCIAL_CATALOG,Date.now())});
});
afterEach(cleanup);
describe('fluxo comercial na interface',()=>{
 it('edita Protege, mostra revisão e exige confirmação explícita de publicação',async()=>{
  render(<PlatformCommercialTab/>);
  const field=await screen.findByLabelText('Mensal (R$) · Atentaí Protege');
  fireEvent.change(field,{target:{value:'20'}});
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Revisar publicação'}));
  const review=screen.getByLabelText('Revisão das ofertas');
  expect(within(review).getByText(/20,00/)).toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(within(review).getByRole('button',{name:'Confirmar publicação'}));
  await screen.findByText(/Catálogo publicado/);
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.save.mock.calls[0]?.[0]?.data).toMatchObject({expectedRevision:1,confirmed:true,catalog:{plans:expect.arrayContaining([expect.objectContaining({key:'protege',monthlyCents:2000})])}});
 });
 it('não permite publicar quando o banco ainda não foi configurado',async()=>{
  mocks.read.mockResolvedValueOnce({revision:0,catalog:structuredClone(DEFAULT_COMMERCIAL_CATALOG),writable:false,actor_user_id:null,created_at:null,history:[],checkoutReady:false});
  render(<PlatformCommercialTab/>);
  fireEvent.change(await screen.findByLabelText('Mensal (R$) · Atentaí Protege'),{target:{value:'20'}});
  fireEvent.click(screen.getByRole('button',{name:'Revisar publicação'}));
  expect(screen.getByRole('button',{name:'Confirmar publicação'})).toBeDisabled();
  expect(mocks.save).not.toHaveBeenCalled();
 });
 it('a página pública reflete o catálogo publicado sem os valores antigos ou promessa de cobrança',async()=>{
  const changed=structuredClone(DEFAULT_COMMERCIAL_CATALOG);changed.plans[2]!.monthlyCents=2000;changed.plans[2]!.annualCents=18000;
  mocks.public.mockResolvedValueOnce({revision:2,referenceOnly:false,checkoutReady:false,plans:publicCommercialPlans(changed,Date.now())});
  render(<PublicCommercialPlans onAuth={vi.fn()}/>);
  const title=await screen.findByRole('heading',{name:'Atentaí Protege'});
  expect(title.closest('article')).toHaveTextContent(/20,00/);
  expect(title.closest('article')).not.toHaveTextContent(/49,00/);
  fireEvent.click(screen.getByRole('button',{name:'Anual'}));
  expect(title.closest('article')).toHaveTextContent(/180,00/);
  expect(screen.queryByRole('button',{name:'Assinar agora'})).not.toBeInTheDocument();
 });
 it('permite revisar a primeira publicação sem alterar o preço',async()=>{
  mocks.read.mockResolvedValueOnce({revision:0,catalog:structuredClone(DEFAULT_COMMERCIAL_CATALOG),writable:true,actor_user_id:null,created_at:null,history:[],checkoutReady:false});
  render(<PlatformCommercialTab/>);
  fireEvent.click(await screen.findByRole('button',{name:'Revisar catálogo inicial'}));
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Confirmar publicação'}));
  await screen.findByText(/Catálogo publicado/);
  expect(mocks.save.mock.calls[0]?.[0]?.data).toMatchObject({expectedRevision:0,confirmed:true,catalog:DEFAULT_COMMERCIAL_CATALOG});
 });
 it('abre automaticamente o período anual se nenhuma oferta mensal estiver ativa',async()=>{
  const changed=structuredClone(DEFAULT_COMMERCIAL_CATALOG);
  for(const p of changed.plans){p.monthlyCents=null;p.active=p.key==='protege';p.annualCents=p.active?48000:null;}
  mocks.public.mockResolvedValueOnce({revision:2,referenceOnly:false,checkoutReady:false,plans:publicCommercialPlans(changed,Date.now())});
  render(<PublicCommercialPlans onAuth={vi.fn()}/>);
  const title=await screen.findByRole('heading',{name:'Atentaí Protege'});
  expect(title.closest('article')).toHaveTextContent(/480,00/);
  expect(screen.getByRole('button',{name:'Anual'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('button',{name:'Mensal'})).toBeDisabled();
 });
 it('preserva o rascunho ao alternar áreas e sinaliza alteração pendente',async()=>{
  const onDirtyChange=vi.fn();
  render(<PlatformCommercialTab onDirtyChange={onDirtyChange}/>);
  fireEvent.change(await screen.findByLabelText('Mensal (R$) · Atentaí Protege'),{target:{value:'23'}});
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole('button',{name:'Promoções e cupons'}));
  fireEvent.click(screen.getByRole('button',{name:'Planos e combos'}));
  expect(screen.getByLabelText('Mensal (R$) · Atentaí Protege')).toHaveValue(23);
  fireEvent.click(screen.getByRole('button',{name:'Descartar alterações'}));
  expect(screen.getByLabelText('Mensal (R$) · Atentaí Protege')).toHaveValue(49);
  expect(onDirtyChange).toHaveBeenLastCalledWith(false);
 });

});
