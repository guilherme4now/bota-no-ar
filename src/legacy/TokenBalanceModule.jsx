import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { apiFetch } from './lib/api';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { createAtentaiTokenCheckout } from '@/lib/billing/stripe-checkout.functions';
import { createAtentaiPixCheckout } from '@/lib/billing/pix-checkout.functions';

function formatTokens(n) {
  return Number(n ?? 0).toLocaleString('pt-BR');
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const TOKEN_PACKAGES = [
  { id: 'starter', name: 'Inicial', tokens: 50000, priceCents: 1900, desc: 'Para testar e comecar a usar' },
  { id: 'pro', name: 'Profissional', tokens: 500000, priceCents: 8900, desc: 'Uso regular do agente de IA', popular: true },
  { id: 'business', name: 'Empresarial', tokens: 5000000, priceCents: 44900, desc: 'Equipes com alto volume' },
  { id: 'enterprise', name: 'Corporativo', tokens: 50000000, priceCents: 349900, desc: 'Operacoes de larga escala' },
];

const LOW_BALANCE_THRESHOLD = 10000;

export function useTokenBalance() {
  const qc = useQueryClient();
  const { data: balance = null, isPending: loading } = useQuery({
    queryKey: ['me-tokens'],
    staleTime: 30_000,
    retry: 1,
    queryFn: async () => {
      const res = await apiFetch('/me/tokens');
      if (!res.ok) return null;
      return (await res.json()).data ?? null;
    },
  });

  const reload = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['me-tokens'] });
  }, [qc]);

  return { balance, loading, reload, isLow: balance && balance.balance_tokens <= LOW_BALANCE_THRESHOLD && !balance.is_suspended };
}

export function LowBalanceAlert({ balance, onNavigate }) {
  if (!balance || balance.is_suspended || balance.balance_tokens > LOW_BALANCE_THRESHOLD) return null;
  const isZero = balance.balance_tokens <= 0;
  return (
    <div className="token-alert-banner" role="alert">
      <Icon name="bolt" size={20} />
      <div>
        <strong>{isZero ? 'Seus tokens acabaram' : 'Seus tokens estao acabando'}</strong>
        <span>{isZero ? 'Voce precisa de tokens para conversar com os agentes de IA.' : 'Saldo atual: ' + formatTokens(balance.balance_tokens) + ' tokens.'} Recarregue para continuar usando.</span>
      </div>
      <button onClick={() => { onNavigate('tokens'); setTimeout(() => document.getElementById('token-packages')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }}>Recarregar</button>
    </div>
  );
}

export default function TokenBalanceModule({ onNavigate }) {
  const { balance, loading, reload } = useTokenBalance();
  const [ledger, setLedger] = useState(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [error, setError] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [buyingPackId, setBuyingPackId] = useState(null);
  const [checkoutNotice, setCheckoutNotice] = useState('');
  const startCheckout = useServerFn(createAtentaiTokenCheckout);
  const startPixCheckout = useServerFn(createAtentaiPixCheckout);

  async function handleBuyPackage(pkgId, method = 'stripe') {
    setBuyingPackId(`${method}:${pkgId}`);
    setCheckoutNotice('');
    try {
      const res = method === 'pix'
        ? await startPixCheckout({
            data: {
              kind: 'token_pack',
              itemId: pkgId,
              couponCode: coupon?.code || couponCode.trim() || undefined,
              origin: window.location.origin,
            },
          })
        : await startCheckout({
            data: {
              packId: pkgId,
              couponCode: coupon?.code || couponCode.trim() || undefined,
              origin: window.location.origin,
            },
          });
      if (res.ok && res.url) {
        window.location.assign(res.url);
        return;
      }
      setCheckoutNotice(res.message || 'Não foi possível iniciar o pagamento.');
    } catch {
      setCheckoutNotice('Não foi possível conectar ao checkout agora.');
    } finally {
      setBuyingPackId(null);
    }
  }

  const loadLedger = useCallback(async () => {
    setLedgerLoading(true);
    try {
      const res = await apiFetch('/me/tokens/ledger');
      if (res.ok) setLedger((await res.json()).data);
    } catch { /* ignore */ }
    finally { setLedgerLoading(false); }
  }, []);

  useEffect(() => { loadLedger(); }, [loadLedger]);

  async function handleValidateCoupon() {
    if (!couponCode.trim()) { setCouponError('Digite um codigo.'); return; }
    setCouponLoading(true); setCouponError(''); setCoupon(null);
    try {
      const res = await apiFetch('/me/tokens/validate-coupon', { method: 'POST', body: JSON.stringify({ code: couponCode.trim() }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setCouponError(data?.error || 'Cupom invalido.'); return; }
      setCoupon(data.data);
    } catch { setCouponError('Nao foi possivel validar o cupom.'); }
    finally { setCouponLoading(false); }
  }

  function discountedPrice(pkg) {
    if (!coupon) return pkg.priceCents;
    return Math.round(pkg.priceCents * (1 - coupon.discount_percent / 100));
  }

  if (loading) return <div className="module-shell"><p className="loading-text">Carregando saldo...</p></div>;

  const currentBalance = balance?.balance_tokens ?? 0;
  const isSuspended = balance?.is_suspended;
  const isLow = currentBalance <= LOW_BALANCE_THRESHOLD;

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Sua conta</span>
          <h2>Saldo de tokens</h2>
        </div>
      </div>

      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}

      <section className="sub-status-section">
        <div className="sub-status-card">
          <div className="sub-status-header">
            <div>
              <span className="sub-status-plan">Tokens disponiveis</span>
              <span className="sub-status-price" style={{ fontSize: 28, fontWeight: 700 }}>{formatTokens(currentBalance)}</span>
            </div>
            <span className={'sub-status-badge ' + (isSuspended ? 'test' : isLow ? 'test' : 'active')}>
              <span className="sub-status-dot" />
              {isSuspended ? 'Conta suspensa' : isLow ? 'Saldo baixo' : 'Saldo ativo'}
            </span>
          </div>
          {isSuspended && (
            <div className="sub-test-banner">
              <span className="sub-test-icon"><Icon name="bolt" size={20} /></span>
              <div>
                <strong>Conta suspensa</strong>
                <span>Entre em contato com o administrador para reativar sua conta.</span>
              </div>
            </div>
          )}
          {!isSuspended && isLow && (
            <div className="sub-test-banner">
              <span className="sub-test-icon"><Icon name="bolt" size={20} /></span>
              <div>
                <strong>{currentBalance <= 0 ? 'Sem tokens' : 'Tokens acabando'}</strong>
                <span>{currentBalance <= 0 ? 'Voce precisa de tokens para conversar com os agentes.' : 'Restam apenas ' + formatTokens(currentBalance) + ' tokens.'} Escolha um pacote abaixo para recarregar.</span>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="sub-usage-section" id="token-packages">
        <h3 className="section-h3">Comprar pacotes de tokens</h3>
        <p className="section-sub" role="status">Escolha um pacote de tokens de IA para recarregar sua conta via Stripe Checkout (ou solicite recarga manual ao administrador).</p>
        {checkoutNotice && <div className="auth-message" style={{ marginBottom: 16 }} role="status">{checkoutNotice}</div>}

        <div className="coupon-input-row" style={{ marginBottom: 20 }}>
          <input
            value={couponCode}
            onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCoupon(null); setCouponError(''); }}
            placeholder="Tem um cupom? Digite aqui"
          />
          <button className="auth-submit" style={{ width: 'auto', padding: '0 16px', whiteSpace: 'nowrap' }} onClick={handleValidateCoupon} disabled={couponLoading}>
            {couponLoading ? '...' : 'Aplicar'}
          </button>
          {coupon && <span className="coupon-success">{coupon.discount_percent}% de desconto aplicado!</span>}
          {couponError && <span className="auth-error" style={{ fontSize: 11 }}>{couponError}</span>}
        </div>

        <div className="token-packages-grid">
          {TOKEN_PACKAGES.map((pkg) => {
            const finalPrice = discountedPrice(pkg);
            const hasDiscount = coupon && coupon.discount_percent > 0 && finalPrice < pkg.priceCents;
            return (
              <div key={pkg.id} className={'token-package-card ' + (pkg.popular ? 'popular' : '')}>
                {pkg.popular && <span className="token-package-badge">Mais popular</span>}
                <h4>{pkg.name}</h4>
                <span className="token-package-tokens">{formatTokens(pkg.tokens)} tokens</span>
                {hasDiscount ? (
                  <span className="token-package-price">
                    <span className="token-package-price-original">{formatBRL(pkg.priceCents)}</span>
                    <span className="token-package-price-discounted">{formatBRL(finalPrice)}</span>
                  </span>
                ) : (
                  <span className="token-package-price">{formatBRL(pkg.priceCents)}</span>
                )}
                <p>{pkg.desc}</p>
                <div className="flex flex-col gap-2 w-full">
                  <Button
                    variant={pkg.popular ? 'default' : 'outline'}
                    disabled={buyingPackId !== null}
                    onClick={() => void handleBuyPackage(pkg.id, 'pix')}
                  >
                    {buyingPackId === `pix:${pkg.id}` ? 'Gerando PIX…' : 'Pagar no PIX'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={buyingPackId !== null}
                    onClick={() => void handleBuyPackage(pkg.id, 'stripe')}
                  >
                    {buyingPackId === `stripe:${pkg.id}` ? 'Abrindo cartão…' : 'Cartão (Stripe)'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="sub-usage-section">
        <h3 className="section-h3">Historico de recargas e uso</h3>
        {ledgerLoading && <p className="loading-text">Carregando historico...</p>}
        <div className="admin-list">
          {ledger?.map((en) => (
            <div key={en.id} className="admin-row">
              <div>
                <span className="row-title">
                  {en.kind === 'recharge' ? 'Recarga' : en.kind === 'usage' ? 'Uso do agente' : 'Ajuste'}
                  {' - '}
                  {en.tokens > 0 ? '+' : ''}{formatTokens(en.tokens)} tokens
                </span>
                <span className="row-sub">
                  Saldo apos: {formatTokens(en.balance_after)} - {formatDate(en.created_at)}{en.note ? ' - ' + en.note : ''}{en.agent_slug ? ' - ' + en.agent_slug : ''}
                </span>
              </div>
            </div>
          ))}
          {ledger?.length === 0 && !ledgerLoading && <p className="empty-state">Nenhum lancamento ainda.</p>}
        </div>
      </section>
    </div>
  );
}
