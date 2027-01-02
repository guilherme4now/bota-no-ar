import { useState, useEffect } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { apiFetch } from './lib/api';
import { Button } from '@/components/ui/button';
import { useTokenBalance } from './TokenBalanceModule';
import { createAtentaiBillingPortal } from '@/lib/billing/stripe-checkout.functions';
import { createMercadoPagoCheckout } from '@/lib/billing/mercadopago.functions';
import MercadoPagoOrders, {useMercadoPagoAvailability,useMpRequestId} from './MercadoPagoOrders';
import { previewCommercialQuote } from '@/lib/billing/commercial-catalog.functions';
import { availableBillingInterval, MODULES } from '@/lib/billing/commercial-catalog';
import { commercialFocus, contextualPlans, rankContextualPlans, contextualCheckoutAllowed, contextualPlanKind, hasModuleAccess, publishedBundleSavings } from '@/lib/billing/module-recommendations';
import BusinessUpgradePreview from './BusinessUpgradePreview';
import { isBusinessUpgrade } from '@/lib/billing/subscription-upgrade';
import { CommercialPrice, useCommercialCatalog } from './CommercialPlans';
import { getEnterpriseContactUrl, getWhiteLabelContactUrl } from '@/lib/billing/commercial-contact';

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function SubIcon({ name, size = 24 }) {
  const paths = {
    check: <path d="m5 12 5 5L20 7" />,
    bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></>,
    arrow: <path d="m9 18 6-6-6-6" />,
    spark: <path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const STATUS_LABELS = {
  active: 'Ativo', trialing: 'Período de avaliação', past_due: 'Pagamento atrasado',
  canceled: 'Cancelado', expired: 'Expirado', incomplete: 'Incompleto',
};

export default function SubscriptionModule({ onNavigate, activeOrg, initialSection, enabledModules = [] }) {
  const { balance, loading: balanceLoading } = useTokenBalance();
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [planFocus, setPlanFocus] = useState(() => commercialFocus(initialSection));
  const [showPlans, setShowPlans] = useState(() => Boolean(commercialFocus(initialSection)));
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalNotice, setPortalNotice] = useState('');
  const openPortal = useServerFn(createAtentaiBillingPortal);

  async function handleOpenBillingPortal() {
    setPortalBusy(true);
    setPortalNotice('');
    try {
      const res = await openPortal({ data: { origin: window.location.origin } });
      if (res.ok && res.url) {
        window.location.assign(res.url);
        return;
      }
      setPortalNotice(res.message || 'Não foi possível abrir o portal da assinatura.');
    } catch {
      setPortalNotice('Não foi possível conectar ao portal agora.');
    } finally {
      setPortalBusy(false);
    }
  }

  async function loadSubscription() {
      setLoading(true);
      try {
        const [subRes, usageRes] = await Promise.all([
          apiFetch('/me/subscription'),
          apiFetch('/me/usage'),
        ]);
        if (subRes.ok) setSubscription((await subRes.json()).data || null);
        if (usageRes.ok) setUsage((await usageRes.json()).summary || null);
      } catch {
        setError('Erro ao carregar dados da assinatura.');
      } finally {
        setLoading(false);
      }
  }
  useEffect(() => { void loadSubscription(); }, []);

  if (loading) {
    return <div className="module-shell"><p className="loading-text">Carregando assinatura...</p></div>;
  }

  const isTestMode = !subscription;
  const planInfo = subscription?.subscription_plans;
  const planName = planInfo?.name || 'Modo de homologação';
  const planPrice = planInfo?.price_cents || 0;


  const messageCount = usage?.message_count || 0;
  const tokenCount = usage?.total_tokens || 0;




  const status = subscription?.status || (isTestMode ? 'trialing' : 'active');
  const statusLabel = STATUS_LABELS[status] || status;

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Sua conta</span>
          <h2>Minha assinatura</h2>
        </div>
      </div>

      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}

      <section className="sub-status-section">
        <div className="sub-status-card">
          <div className="sub-status-header">
            <div>
              <span className="sub-status-plan">{planName}</span>
              <span className="sub-status-price">{isTestMode ? 'Gratuito durante os testes' : formatBRL(planPrice) + ' registrado'}</span>
            </div>
            <span className={`sub-status-badge ${isTestMode ? 'test' : 'active'}`}>
              <span className="sub-status-dot" />
              {statusLabel}
            </span>
          </div>

          <div className="sub-status-details">
            {!isTestMode && (
              <>
                <div className="sub-detail-row">
                  <span>Início</span>
                  <strong>{formatDate(subscription.billing_period_start)}</strong>
                </div>
                <div className="sub-detail-row">
                  <span>Fim da vigência registrada</span>
                  <strong>{formatDate(subscription.billing_period_end)}</strong>
                </div>
              </>
            )}
            {isTestMode && (
              <div className="sub-test-banner">
                <span className="sub-test-icon"><SubIcon name="clock" size={20} /></span>
                <div>
                  <strong>Modo de homologação ativo</strong>
                  <span>Você está usando a plataforma sem cobrança. O pagamento será habilitado após os testes. Nenhum cartão é necessário agora.</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="sub-usage-section">
        <h3 className="section-h3">Saldo e consumo de IA</h3>
        <div className="workspace-snapshot">
          <dl><div><dt>Saldo disponível</dt><dd>{balanceLoading ? 'Consultando…' : balance == null ? 'Indisponível' : `${Number(balance.balance_tokens).toLocaleString('pt-BR')} tokens`}</dd></div><div><dt>Tokens usados neste mês</dt><dd>{tokenCount.toLocaleString('pt-BR')}</dd></div><div><dt>Mensagens neste mês</dt><dd>{messageCount}</dd></div></dl>
          <p>O uso da IA depende do saldo disponível, não de uma antiga quota mensal de mensagens. Quando o saldo acaba, é preciso recarregar para continuar.</p>
          <Button variant="outline" onClick={() => onNavigate('tokens')}>Ver saldo e recargas</Button>
          <small>Recargas são feitas pelo Mercado Pago quando habilitado. O saldo só muda após confirmação.</small>
        </div>
      </section>

      {!isTestMode && planInfo && (
        <section className="sub-features-section">
          <h3 className="section-h3">Recursos do plano</h3>
          <div className="sub-features-list">
            {planInfo.features?.map((f, i) => (
              <div key={i} className="sub-feature-row">
                <span className="sub-feature-icon"><SubIcon name="check" size={16} /></span>
                <span>{f}</span>
              </div>
            ))}
            {!planInfo.features?.length && <p className="empty-state">Sem recursos detalhados.</p>}
          </div>
        </section>
      )}

      <section className="sub-actions-section">
        <h3 className="section-h3">Ações</h3>
        <div className="sub-actions-grid">
          <button className="sub-action-card" onClick={() => { setPlanFocus(null); setShowPlans(true); }}>
            <span className="sub-action-icon"><SubIcon name="bolt" size={20} /></span>
            <div>
              <strong>Ver planos disponíveis</strong>
              <span>Compare recursos e limites</span>
            </div>
            <SubIcon name="arrow" size={18} />
          </button>
          {!isTestMode && <button className="sub-action-card" disabled={portalBusy} onClick={() => void handleOpenBillingPortal()}>
            <span className="sub-action-icon"><SubIcon name="alert" size={20} /></span>
            <div>
              <strong>{portalBusy ? 'Abrindo portal…' : 'Assinatura anterior pela Stripe'}</strong>
              <span>Somente para contratos antigos criados na Stripe</span>
            </div>
            <SubIcon name="arrow" size={18} />
          </button>}
        </div>
        {portalNotice && <div className="auth-message" style={{ marginTop: 12 }} role="status">{portalNotice}</div>}
      </section>

      <MercadoPagoOrders kind="subscription" onConfirmed={()=>void loadSubscription()} />

      {/* Enterprise & White Label Dedicated Commercial Plans */}
      <section className="mt-6 space-y-3">
        <div>
          <span className="module-kicker">Escala empresarial & Parcerias</span>
          <h3 className="section-h3">Enterprise e White Label</h3>
          <p className="text-xs text-muted-foreground">
            Precisa gerenciar várias empresas (escritório de contabilidade, franquias, redes de lojas/supermercados), conectar múltiplos números de WhatsApp ou lançar com a sua própria marca?
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-card to-card p-5">
            <div className="space-y-2">
              <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                Enterprise · Multi-Empresas
              </span>
              <h4 className="text-base font-bold text-foreground">Para Redes, Franquias e Escritórios de Contabilidade</h4>
              <ul className="space-y-1 text-xs text-muted-foreground list-disc pl-4">
                <li>Cadastre e gerencie 10, 50 ou mais empresas/clientes em um único painel</li>
                <li>Escalas 5x2, funcionários e histórico 100% isolados por empresa</li>
                <li>Múltiplos números de WhatsApp sob medida (upgrade dedicado por número)</li>
                <li>Pacotes corporativos de tokens em alto volume com desconto</li>
              </ul>
            </div>
            <a
              href={getEnterpriseContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              Falar com Consultor Enterprise
            </a>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5">
            <div className="space-y-2">
              <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-800">
                White Label · Sua Marca
              </span>
              <h4 className="text-base font-bold text-foreground">Implantação com o Logo da Sua Empresa</h4>
              <ul className="space-y-1 text-xs text-muted-foreground list-disc pl-4">
                <li>Plataforma Atentai com o seu logo, cores e domínio personalizado</li>
                <li>Implantação assistida para revender aos seus clientes</li>
                <li>Gestão completa de revenda de tokens e planos próprios</li>
                <li>Suporte técnico e comercial dedicado na implantação</li>
              </ul>
            </div>
            <a
              href={getWhiteLabelContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-emerald-600 bg-background px-4 text-xs font-bold text-emerald-700 transition hover:bg-emerald-50"
            >
              Solicitar Implantação White Label
            </a>
          </div>
        </div>
      </section>

      {showPlans && <PlansModal onClose={() => setShowPlans(false)} activeOrg={activeOrg} focus={planFocus} enabledModules={enabledModules} onNavigate={onNavigate} />}
    </div>
  );
}

export function PlansModal({ onClose, activeOrg, focus = null, enabledModules = [], onNavigate }) {
  const catalog=useCommercialCatalog();
  const previewQuote=useServerFn(previewCommercialQuote);
  const startCheckout=useServerFn(createMercadoPagoCheckout);
  const payment=useMercadoPagoAvailability();
  const requestId=useMpRequestId();
  const [preferredInterval,setInterval]=useState('month');
  const [showAll,setShowAll]=useState(!focus);
  const [coupon,setCoupon]=useState('');
  const [quote,setQuote]=useState(null);
  const [busy,setBusy]=useState(null);
  const [notice,setNotice]=useState('');
  const plans=catalog.data?.plans||[];
  const originTarget=commercialFocus(focus);
  const target=showAll?null:originTarget;
  const alreadyAvailable=target&&hasModuleAccess(enabledModules,target);
  const candidates=target?contextualPlans(plans,target,enabledModules):plans;
  const interval=availableBillingInterval(candidates,preferredInterval);
  const visible=target?rankContextualPlans(candidates,target,enabledModules,interval):plans.filter(p=>interval==='month'?p.monthly:p.annual);
  const canManage=Boolean(activeOrg?.company_id&&['owner','admin'].includes(activeOrg.role));
  const isContextPlan=(p)=>Boolean(originTarget&&p.modules.includes(originTarget));
  const canCheckout=(p)=>Boolean(payment.ready&&catalog.data&&!catalog.data.referenceOnly&&(!isContextPlan(p)||((payment.mode==='test'||catalog.data.checkoutReady)&&contextualCheckoutAllowed(p,originTarget,enabledModules,canManage))));
  const savings=(p)=>target&&contextualPlanKind(p,enabledModules)==='bundle'&&!catalog.data?.referenceOnly?publishedBundleSavings(p,plans,interval):null;
  const isFiscalOffer=target==='facil';
  const openModule=()=>{onClose();onNavigate?.(isFiscalOffer?'nfse':'scale',isFiscalOffer?'simulation':undefined);};
  const selectedQuote=(p)=>quote&&quote.revision===catalog.data?.revision&&quote.quote.planId===p.key&&quote.quote.interval===interval&&quote.couponCode===coupon.trim()?quote.quote:null;

  async function applyCoupon(p) {
    setBusy(p.key);setQuote(null);setNotice('');
    try {
      const result=await previewQuote({data:{planId:p.key,interval,couponCode:coupon.trim()||undefined}});
      if(result.revision!==catalog.data?.revision){setNotice('O catálogo mudou. Confira as ofertas atualizadas.');await catalog.refresh();return;}
      setQuote({...result,couponCode:coupon.trim()});
      setNotice('Valor simulado. Nenhum pagamento ou uso do cupom foi registrado.');
    } catch(e){setNotice(e instanceof Error?e.message:'Não foi possível simular o cupom.');}
    finally{setBusy(null);}
  }
  async function checkout(p) {
    if(!canCheckout(p)||busy!==null)return;
    const applied=selectedQuote(p);
    const offer=applied||(interval==='month'?p.monthly:p.annual);
    if(!offer)return;
    if(coupon.trim()&&!applied){setNotice('Confira o valor com o cupom antes de pagar.');return;}
    const business=p.modules.includes('scale')||p.modules.includes('facil');
    if(business&&(!activeOrg?.company_id||!['owner','admin'].includes(activeOrg.role))){setNotice('Selecione uma empresa da qual você seja responsável.');return;}
    const selection={kind:'subscription',planId:p.key,interval,revision:catalog.data.revision,expectedCents:offer.priceCents,couponCode:applied?quote.couponCode:undefined,companyId:business?activeOrg.company_id:undefined};
    setBusy(p.key);setNotice('');
    try{
      const response=await startCheckout({data:{...selection,requestId:requestId(selection)}});
      if(response.ok&&response.url){window.location.assign(response.url);return;}
      setNotice(response.message||'A oferta não pôde ser confirmada.');
      await catalog.refresh();setQuote(null);
    }catch{setNotice('Não foi possível confirmar o checkout.');}finally{setBusy(null);}
  }

  return <div className="auth-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section role="dialog" aria-modal="true" aria-label="Planos e assinatura" className="auth-card" style={{width:'min(100%, 680px)',maxHeight:'85dvh',overflowY:'auto'}}>
      <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
      <div className="auth-heading"><h2>{target ? (isFiscalOffer?'Adicione o Atentaí Fiscal':'Escala 5x2 + Reforma Tributária') : 'Planos e assinatura'}</h2><p>{target ? 'Compare o módulo individual e os combos disponíveis. Sua assinatura atual não será alterada ao consultar as ofertas.' : 'Compare os planos disponíveis para novas contratações.'}</p></div>
      {target && <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2 text-sm">
        <p>{isFiscalOffer?'Simule notas de serviço e conheça a formalização. A emissão oficial depende da habilitação e da integração fiscal.':'A Reforma Tributária está inclusa em qualquer plano com Escala 5x2, sem assinatura separada.'}</p>
        {isFiscalOffer&&<Button size="sm" variant="outline" onClick={openModule}>Experimentar simulação de nota</Button>}
        {!canManage&&<p className="text-xs text-muted-foreground">A contratação é realizada pelo responsável da empresa.</p>}
        <Button variant="ghost" size="sm" disabled={busy!==null} onClick={()=>{setShowAll(true);setQuote(null);setNotice('');}}>Comparar todos os planos</Button>
      </div>}
      {!target&&focus&&<Button variant="ghost" size="sm" disabled={busy!==null} onClick={()=>{setShowAll(false);setQuote(null);setNotice('');}}>Voltar às recomendações</Button>}
      {payment.loading?<p role="status">Consultando pagamentos…</p>:!payment.ready?<p className="rounded-lg border border-border p-3 text-sm">Mercado Pago em homologação. Nenhuma cobrança será iniciada.</p>:<p className="rounded-lg border border-border p-3 text-sm">{payment.mode==='test'?'Teste Mercado Pago: não libera acesso real.':'Pagamento único do período, sem renovação automática. Pix ou cartão conforme disponibilidade no Mercado Pago.'}</p>}
      {catalog.data?.referenceOnly&&<p className="text-xs text-muted-foreground">Valores de referência.</p>}
      {catalog.loading?<p role="status">Carregando ofertas…</p>:catalog.error?<div role="alert"><p>{catalog.error}</p><Button variant="outline" onClick={()=>void catalog.refresh()}>Tentar novamente</Button></div>:<>
        <div className="flex flex-wrap gap-2 my-3"><Button size="sm" variant={interval==='month'?'default':'outline'} aria-pressed={interval==='month'} disabled={busy!==null||!candidates.some(p=>p.monthly)} onClick={()=>{setInterval('month');setQuote(null);}}>Mensal</Button>{candidates.some(p=>p.annual)&&<Button size="sm" variant={interval==='year'?'default':'outline'} aria-pressed={interval==='year'} disabled={busy!==null} onClick={()=>{setInterval('year');setQuote(null);}}>Anual</Button>}</div>
        {!!visible.length&&<label className="block mb-3 text-sm">Tem cupom? <input className="w-full rounded-lg border border-border bg-background px-3 py-2" value={coupon} disabled={busy!==null} maxLength={32} placeholder="Código do cupom" onChange={e=>{setCoupon(e.target.value.toUpperCase());setQuote(null);setNotice('');}}/></label>}
        {notice&&<p role="status" className="auth-message">{notice}</p>}
        <div className="space-y-3">{visible.map(p=><article key={p.key} className="rounded-xl border border-border bg-card p-3 space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{p.name}</strong>{target&&<span className="text-xs font-medium text-primary">{contextualPlanKind(p,enabledModules)==='addition'?'Módulo individual':contextualPlanKind(p,enabledModules)==='comparison'?'Combo para comparar':'Plano combinado'}</span>}</div><p className="text-xs text-muted-foreground">{p.description}</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{p.modules.map(m=><li key={m}>✓ {MODULES[m]}</li>)}{p.modules.includes('scale')&&<li>✓ Reforma Tributária inclusa</li>}</ul>
          <CommercialPrice plan={p} interval={interval}/>
          {savings(p)!==null&&<p className="text-xs font-medium text-primary">{formatBRL(savings(p))} a menos que contratar esses módulos separadamente no mesmo período, pelos preços publicados.</p>}
          {isContextPlan(p)&&contextualPlanKind(p,enabledModules)==='comparison'&&<p className="text-xs text-muted-foreground">Este combo contém módulo já disponível na sua conta. O valor é do período integral; não há troca com cobrança proporcional automática. Compare para uma contratação futura.</p>}
          {isContextPlan(p)&&canManage&&catalog.data?.revision>0&&!catalog.data.referenceOnly&&isBusinessUpgrade(enabledModules.filter(m=>m==='scale'||m==='facil'),p.modules)&&<BusinessUpgradePreview key={`${activeOrg.company_id}:${p.key}:${interval}:${catalog.data.revision}:${(interval==='month'?p.monthly:p.annual)?.priceCents}`} companyId={activeOrg.company_id} plan={p} interval={interval} revision={catalog.data.revision} />}
          {selectedQuote(p)&&<p className="text-sm font-medium">Com cupom: {formatBRL(selectedQuote(p).priceCents)}/{interval==='month'?'mês':'ano'}</p>}
          <div className="flex flex-wrap gap-2">{coupon.trim()&&<Button size="sm" variant="outline" disabled={busy!==null} onClick={()=>void applyCoupon(p)}>Simular cupom</Button>}
          {canCheckout(p)&&<Button size="sm" disabled={busy!==null||!!coupon.trim()&&!selectedQuote(p)} onClick={()=>void checkout(p)}>{busy===p.key?'Preparando…':payment.mode==='test'?'Testar Mercado Pago':'Pagar com Mercado Pago'}</Button>}
          </div>{coupon.trim()&&!selectedQuote(p)&&<p className="text-xs text-muted-foreground">Simule o cupom neste plano antes de pagar.</p>}</article>)}</div>
        {!visible.length&&<p role="status">{alreadyAvailable?'Este módulo já está disponível para a sua empresa. Não é necessário contratá-lo novamente.':target?'Não há oferta publicada para este módulo no período selecionado. Você pode continuar usando os recursos disponíveis.':'Nenhuma oferta neste período.'}</p>}
        {alreadyAvailable&&!isFiscalOffer&&<Button variant="outline" onClick={openModule}>Abrir Escala 5x2</Button>}
      </>}
    </section>
  </div>;
}
