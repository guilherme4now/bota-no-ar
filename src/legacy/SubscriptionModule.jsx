import { useState, useEffect } from 'react';
import { apiFetch } from './lib/api';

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

export default function SubscriptionModule({ onNavigate }) {
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [plans, setPlans] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPlans, setShowPlans] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [subRes, usageRes, plansRes] = await Promise.all([
          apiFetch('/me/subscription'),
          apiFetch('/me/usage'),
          apiFetch('/plans'),
        ]);
        if (subRes.ok) setSubscription((await subRes.json()).data || null);
        if (usageRes.ok) setUsage((await usageRes.json()).summary || null);
        if (plansRes.ok) setPlans((await plansRes.json()).data || null);
      } catch {
        setError('Erro ao carregar dados da assinatura.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return <div className="module-shell"><p className="loading-text">Carregando assinatura...</p></div>;
  }

  const isTestMode = !subscription;
  const planInfo = subscription?.subscription_plans;
  const planName = planInfo?.name || 'Modo de homologação';
  const planPrice = planInfo?.price_cents || 0;
  const messageQuota = planInfo?.monthly_message_quota || 50;
  const tokenQuota = planInfo?.monthly_token_quota || 0;
  const messageCount = usage?.message_count || 0;
  const tokenCount = usage?.total_tokens || 0;
  const remainingMessages = Math.max(0, messageQuota - messageCount);
  const remainingTokens = Math.max(0, tokenQuota - tokenCount);
  const msgPercent = messageQuota > 0 ? Math.min(100, Math.round((messageCount / messageQuota) * 100)) : 0;
  const tokPercent = tokenQuota > 0 ? Math.min(100, Math.round((tokenCount / tokenQuota) * 100)) : 0;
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
              <span className="sub-status-price">{isTestMode ? 'Gratuito durante os testes' : formatBRL(planPrice) + '/mês'}</span>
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
                  <strong>{formatDate(subscription.current_period_start)}</strong>
                </div>
                <div className="sub-detail-row">
                  <span>Próxima cobrança</span>
                  <strong>{formatDate(subscription.current_period_end)}</strong>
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
        <h3 className="section-h3">Consumo do plano</h3>
        <div className="sub-usage-grid">
          <div className="sub-usage-card">
            <div className="sub-usage-header">
              <span className="sub-usage-label">Mensagens de IA</span>
              <span className="sub-usage-count">{messageCount} / {messageQuota}</span>
            </div>
            <div className="sub-usage-bar">
              <div className="sub-usage-fill" style={{ width: `${msgPercent}%` }} />
            </div>
            <span className="sub-usage-remaining">{remainingMessages} restantes neste período</span>
          </div>

          {tokenQuota > 0 && (
            <div className="sub-usage-card">
              <div className="sub-usage-header">
                <span className="sub-usage-label">Tokens processados</span>
                <span className="sub-usage-count">{tokenCount.toLocaleString('pt-BR')} / {tokenQuota.toLocaleString('pt-BR')}</span>
              </div>
              <div className="sub-usage-bar">
                <div className="sub-usage-fill" style={{ width: `${tokPercent}%` }} />
              </div>
              <span className="sub-usage-remaining">{remainingTokens.toLocaleString('pt-BR')} restantes</span>
            </div>
          )}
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
          <button className="sub-action-card" onClick={() => setShowPlans(true)}>
            <span className="sub-action-icon"><SubIcon name="bolt" size={20} /></span>
            <div>
              <strong>Ver planos disponíveis</strong>
              <span>Compare recursos e limites</span>
            </div>
            <SubIcon name="arrow" size={18} />
          </button>
          {isTestMode ? (
            <div className="sub-action-card sub-action-disabled">
              <span className="sub-action-icon"><SubIcon name="alert" size={20} /></span>
              <div>
                <strong>Cancelar assinatura</strong>
                <span>Não há assinatura ativa para cancelar</span>
              </div>
            </div>
          ) : (
            <div className="sub-action-card sub-action-disabled">
              <span className="sub-action-icon"><SubIcon name="alert" size={20} /></span>
              <div>
                <strong>Cancelar assinatura</strong>
                <span>Em breve</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {showPlans && <PlansModal plans={plans} currentPlanId={subscription?.plan_id} onClose={() => setShowPlans(false)} />}
    </div>
  );
}

function PlansModal({ plans, currentPlanId, onClose }) {
  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 520px)' }}>
        <button className="auth-close" onClick={onClose} aria-label="Fechar">×</button>
        <div className="auth-heading">
          <h2 style={{ fontSize: 20 }}>Planos disponíveis</h2>
          <p>Os pagamentos serão habilitados após o período de testes. Por enquanto, o modo de homologação continua liberado sem cobrança.</p>
        </div>
        <div className="admin-list">
          {plans?.map((p) => (
            <div key={p.id} className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <span className="row-title">{p.name}</span>
                  <span className="row-sub">{formatBRL(p.price_cents)}/mês · {p.monthly_message_quota} mensagens · {p.monthly_token_quota.toLocaleString('pt-BR')} tokens</span>
                </div>
                {currentPlanId === p.id && <span className="demo-status approved">Plano atual</span>}
              </div>
              {p.features?.length > 0 && (
                <ul style={{ margin: 0, padding: '0 0 0 16px', listStyle: 'disc', color: '#b8cad8', fontSize: 11, lineHeight: 1.6 }}>
                  {p.features.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              )}
            </div>
          ))}
          {(!plans || plans.length === 0) && <p className="empty-state">Nenhum plano disponível.</p>}
        </div>
      </section>
    </div>
  );
}
