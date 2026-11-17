import { useState, useEffect } from 'react';
import GuidedStart from './GuidedStart';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { apiFetch } from './lib/api';

function formatBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function HomeIcon({ name, size = 24 }) {
  const paths = {
    wallet: <><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z" /><path d="M4 8h16M15 14h.01" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    spark: <path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3Z" />,
    chat: <path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.5 8.5 0 0 1-4-.9L4 20l1.5-3.2A7.2 7.2 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z" />,
    check: <path d="m5 12 5 5L20 7" />,
    arrow: <path d="m9 18 6-6-6-6" />,
    bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
    chart: <><path d="M4 19V5M4 19h17" /><path d="m7 15 4-5 3 2 5-7" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-7 8-7s8 3 8 7" /></>,
    pin: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
    headset: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><path d="M4 14h3v5H4zM20 14h-3v5h3z" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function HomeDashboard({ profile, activeMembership, onNavigate }) {
  const [subscription, setSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [plans, setPlans] = useState(null);
  const [modules, setModules] = useState(null);
  const [bolsoSummary, setBolsoSummary] = useState(null);
  const [recentShifts, setRecentShifts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [scaleProgress, setScaleProgress] = useState(null);

  const companyId = activeMembership?.company_id;
  const companyName = activeMembership?.companies?.name || 'Minha organização';
  const companyInitials = companyName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const unitName = activeMembership?.company_units?.name || 'Unidade principal';
  const timezone = (activeMembership?.company_units?.timezone || 'America/Sao_Paulo').replace(/_/g, ' ');
  const roleLabel = activeMembership?.role === 'owner' ? 'Proprietário' : activeMembership?.role === 'admin' ? 'Administrador' : activeMembership?.role === 'manager' ? 'Gestor' : 'Funcionário';

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [subRes, usageRes, plansRes, modRes, bolsoRes] = await Promise.all([
          apiFetch('/me/subscription'),
          apiFetch('/me/usage'),
          apiFetch('/plans'),
          apiFetch(`/org/modules?company_id=${companyId}`),
          apiFetch('/bolso/summary'),
        ]);
        if (subRes.ok) setSubscription((await subRes.json()).data || null);
        if (usageRes.ok) setUsage((await usageRes.json()).summary || null);
        if (plansRes.ok) setPlans((await plansRes.json()).data || null);
        if (modRes.ok) setModules((await modRes.json()).data || null);
        if (bolsoRes.ok) setBolsoSummary(await bolsoRes.json());
      } catch {
        setError('Erro ao carregar dados.');
      } finally {
        setLoading(false);
      }
    }
    if (companyId) load();
    else setLoading(false);
  }, [companyId]);

  const isTestMode = !subscription;
  const planName = subscription?.subscription_plans?.name || (isTestMode ? 'Período de testes' : 'Gratuito');
  const planPrice = subscription?.subscription_plans?.price_cents || 0;
  const messageQuota = subscription?.subscription_plans?.monthly_message_quota || 50;
  const messageCount = usage?.message_count || 0;
  const remainingMessages = Math.max(0, messageQuota - messageCount);
  const usagePercent = messageQuota > 0 ? Math.min(100, Math.round((messageCount / messageQuota) * 100)) : 0;

  const walletModule = modules?.find((m) => m.module_key === 'wallet');
  const scaleModule = modules?.find((m) => m.module_key === 'scale');
  const isManager = activeMembership && (activeMembership.role === 'owner' || activeMembership.role === 'admin' || activeMembership.role === 'manager');

  useEffect(() => {
    if (!companyId || !scaleModule?.enabled || !isManager) return;
    (async () => {
      try {
        const unitsRes = await apiFetch(`/org/units?company_id=${companyId}`);
        if (!unitsRes.ok) return;
        const unitId = (await unitsRes.json()).data?.[0]?.id;
        if (!unitId) { setScaleProgress({ hasTeam: false, hasRules: false }); return; }
        const [empRes, rulesRes] = await Promise.all([apiFetch(`/scale/employees?unit_id=${unitId}`), apiFetch(`/scale/rules?unit_id=${unitId}`)]);
        const hasTeam = empRes.ok && (((await empRes.json()).data?.length) ?? 0) > 0;
        const hasRules = rulesRes.ok && !!(await rulesRes.json()).data;
        setScaleProgress({ hasTeam, hasRules });
      } catch {
        setScaleProgress(null);
      }
    })();
  }, [companyId, scaleModule?.enabled, isManager]);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Bom dia';
    if (h < 18) return 'Boa tarde';
    return 'Boa noite';
  })();

  const displayName = profile?.display_name || (profile?.email ? profile.email.split('@')[0] : 'você');

  if (loading) {
    return <div className="home-dashboard"><p className="loading-text">Carregando seu painel...</p></div>;
  }

  return (
    <div className="home-dashboard">
      <section className="home-greeting">
        <div className="home-greeting-text">
          <span className="home-greeting-label">Painel de {displayName}</span>
          <h1>{greeting}!</h1>
        </div>
        <div className={`home-plan-badge ${isTestMode ? 'test' : 'active'}`}>
          <span className="home-plan-status-dot" />
          <div>
            <strong>{planName}</strong>
            <span>{isTestMode ? 'Sem cobrança por enquanto' : formatBRL(planPrice) + '/mês'}</span>
          </div>
        </div>
      </section>

      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}

      {scaleProgress && !(scaleProgress.hasTeam && scaleProgress.hasRules) && (
        <section className="home-card" style={{ marginBottom: 16 }}>
          <div className="home-card-header">
            <h3>Primeiros passos da Escala</h3>
            <span>{[scaleProgress.hasTeam, scaleProgress.hasRules].filter(Boolean).length} de 2 concluídos</span>
          </div>
          <div style={{ height: 6, borderRadius: 3, background: 'rgba(124, 198, 231, .15)', overflow: 'hidden', margin: '8px 0 12px' }}>
            <div style={{ height: '100%', width: `${([scaleProgress.hasTeam, scaleProgress.hasRules].filter(Boolean).length / 2) * 100}%`, background: '#21e2bf', transition: 'width .3s ease' }} />
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', display: 'grid', gap: 8 }}>
            <li><HomeIcon name={scaleProgress.hasTeam ? 'check' : 'user'} size={16} /> Adicionar a equipe</li>
            <li><HomeIcon name={scaleProgress.hasRules ? 'check' : 'clock'} size={16} /> Confirmar a jornada 5x2</li>
          </ul>
          <button className="home-card-action" onClick={() => onNavigate('scale')}>Continuar na Escala</button>
        </section>
      )}

      <section className="home-org-panel">
        <div className="home-org-main">
          <span className="home-org-avatar" aria-hidden="true">{companyInitials}</span>
          <div className="home-org-identity">
            <span className="home-org-eyebrow">Organização ativa</span>
            <h3>{companyName}</h3>
          </div>
          <span className="home-org-role">{roleLabel}</span>
        </div>
        <div className="home-org-footer">
          <div className="home-org-meta">
            <span><HomeIcon name="pin" size={16} />{unitName}</span>
            <span><HomeIcon name="clock" size={16} />{timezone}</span>
          </div>
          <div className="home-org-modules">
            {walletModule?.enabled && <span className="home-org-chip">Bolso</span>}
            {scaleModule?.enabled && <span className="home-org-chip">Escala</span>}
            {!walletModule?.enabled && !scaleModule?.enabled && <span className="home-org-chip empty">Nenhum módulo ativo</span>}
          </div>
        </div>
      </section>

      <section className="home-command-center">
        <div className="home-command-heading">
          <div>
            <span className="home-command-kicker">Seu centro de comando</span>
            <h2>O que você quer fazer agora?</h2>
          </div>
          <span className="home-command-live"><span /> Tudo pronto para você</span>
        </div>
        <div className="home-command-grid">
          <article className="home-command-card home-command-whatsapp">
            <div className="home-command-card-top">
              <span className="home-command-icon"><HomeIcon name="chat" size={20} /></span>
              <span className="home-command-tag">Essencial</span>
            </div>
            <h3>Conectar WhatsApp</h3>
            <p>Leve seus agentes para o celular e receba respostas, alertas e orientações sem abrir o painel.</p>
            <WhatsAppConnectWizard activeOrg={activeMembership} moduleKey={walletModule?.enabled ? 'wallet' : 'scale'} />
          </article>
          <button className="home-command-card home-command-agent" onClick={() => onNavigate('agents')}>
            <div className="home-command-card-top">
              <span className="home-command-icon"><HomeIcon name="spark" size={20} /></span>
              <span className="home-command-tag">IA AtentAI</span>
            </div>
            <h3>Conversar com seus agentes</h3>
            <p>{walletModule?.enabled && scaleModule?.enabled ? 'Escolha entre o agente financeiro e o agente de escalas.' : walletModule?.enabled ? 'Seu agente financeiro está pronto para ajudar com seus gastos.' : 'Seu agente de escalas está pronto para ajudar sua equipe.'}</p>
            <span className="home-command-link">Abrir agentes <HomeIcon name="arrow" size={16} /></span>
          </button>
          <div className="home-command-modules">
            {walletModule?.enabled && <button className="home-module-command" onClick={() => onNavigate('bolso')}><span className="home-module-command-icon"><HomeIcon name="wallet" size={18} /></span><span><strong>Atentai no Bolso</strong><small>Finanças pessoais em ordem</small></span><HomeIcon name="arrow" size={16} /></button>}
            {scaleModule?.enabled && <button className="home-module-command" onClick={() => onNavigate('scale')}><span className="home-module-command-icon"><HomeIcon name="calendar" size={18} /></span><span><strong>Atentai Escala 5x2</strong><small>Equipe e turnos organizados</small></span><HomeIcon name="arrow" size={16} /></button>}
          </div>
        </div>
      </section>

      {walletModule?.enabled && <GuidedStart activeMembership={activeMembership} onNavigate={onNavigate} />}

      <section className="home-overview-grid">
        <div className="home-card home-card-plan">
          <div className="home-card-header">
            <span className="home-card-icon"><HomeIcon name="bolt" size={20} /></span>
            <h3>Sua assinatura</h3>
          </div>
          <div className="home-card-body">
            <div className="home-plan-info">
              <div className="home-plan-row">
                <span>Plano</span>
                <strong>{planName}</strong>
              </div>
              <div className="home-plan-row">
                <span>Status</span>
                <strong className={isTestMode ? 'text-warning' : 'text-success'}>
                  {isTestMode ? 'Em teste' : 'Ativo'}
                </strong>
              </div>
              <div className="home-plan-row">
                <span>Valor</span>
                <strong>{isTestMode ? 'Gratuito (teste)' : formatBRL(planPrice) + '/mês'}</strong>
              </div>
              {!isTestMode && subscription?.current_period_end && (
                <div className="home-plan-row">
                  <span>Próxima cobrança</span>
                  <strong>{formatDate(subscription.current_period_end)}</strong>
                </div>
              )}
            </div>
            <button className="home-card-action" onClick={() => onNavigate('subscription')}>
              Gerenciar assinatura <HomeIcon name="arrow" size={16} />
            </button>
          </div>
        </div>

        <div className="home-card home-card-usage">
          <div className="home-card-header">
            <span className="home-card-icon"><HomeIcon name="spark" size={20} /></span>
            <h3>Uso de agentes IA</h3>
          </div>
          <div className="home-card-body">
            <div className="home-usage-bar">
              <div className="home-usage-fill" style={{ width: `${usagePercent}%` }} />
            </div>
            <div className="home-usage-stats">
              <div className="home-usage-stat">
                <strong>{messageCount}</strong>
                <span>mensagens enviadas</span>
              </div>
              <div className="home-usage-stat">
                <strong>{remainingMessages}</strong>
                <span>restantes</span>
              </div>
            </div>
            <button className="home-card-action" onClick={() => onNavigate('agents')}>
              Conversar com agentes <HomeIcon name="arrow" size={16} />
            </button>
          </div>
        </div>

        <div className="home-card home-card-modules">
          <div className="home-card-header">
            <span className="home-card-icon"><HomeIcon name="check" size={20} /></span>
            <h3>Seus módulos</h3>
          </div>
          <div className="home-card-body">
            <div className="home-module-row">
              <span className="home-module-icon"><HomeIcon name="wallet" size={18} /></span>
              <div className="home-module-info">
                <strong>Atentai no Bolso</strong>
                <span>{walletModule?.enabled ? 'Habilitado' : 'Desabilitado'}</span>
              </div>
              <span className={`home-module-status ${walletModule?.enabled ? 'on' : 'off'}`} />
            </div>
            <div className="home-module-row">
              <span className="home-module-icon"><HomeIcon name="calendar" size={18} /></span>
              <div className="home-module-info">
                <strong>Atentai Escala</strong>
                <span>{scaleModule?.enabled ? 'Habilitado' : 'Desabilitado'}</span>
              </div>
              <span className={`home-module-status ${scaleModule?.enabled ? 'on' : 'off'}`} />
            </div>
          </div>
        </div>
      </section>

      <section className="home-shortcuts">
        <h3 className="home-section-title">Atalhos rápidos</h3>
        <div className="home-shortcut-grid">
          {walletModule?.enabled && (
            <button className="home-shortcut-card" onClick={() => onNavigate('bolso')}>
              <span className="home-shortcut-icon"><HomeIcon name="wallet" size={22} /></span>
              <div>
                <strong>Atentai no Bolso</strong>
                <span>Ver suas finanças</span>
              </div>
              <HomeIcon name="arrow" size={18} />
            </button>
          )}
          {scaleModule?.enabled && (
            <button className="home-shortcut-card" onClick={() => onNavigate('scale')}>
              <span className="home-shortcut-icon"><HomeIcon name="calendar" size={22} /></span>
              <div>
                <strong>Atentai Escala</strong>
                <span>Gerenciar turnos e equipe</span>
              </div>
              <HomeIcon name="arrow" size={18} />
            </button>
          )}
          <button className="home-shortcut-card" onClick={() => onNavigate('agents')}>
            <span className="home-shortcut-icon"><HomeIcon name="spark" size={22} /></span>
            <div>
              <strong>Agentes IA</strong>
              <span>Conversar com os agentes</span>
            </div>
            <HomeIcon name="arrow" size={18} />
          </button>
          <button className="home-shortcut-card" onClick={() => onNavigate('support')}>
            <span className="home-shortcut-icon"><HomeIcon name="headset" size={22} /></span>
            <div>
              <strong>Suporte</strong>
              <span>Abrir um ticket</span>
            </div>
            <HomeIcon name="arrow" size={18} />
          </button>
        </div>
      </section>

      <section className="home-snapshot">
        <h3 className="home-section-title">Resumo rápido</h3>
        <div className="home-snapshot-grid">
          {walletModule?.enabled && (
            <div className="home-snapshot-card">
              <span className="home-snapshot-label">Bolso — Saldo atual</span>
              <span className="home-snapshot-value">{bolsoSummary ? formatBRL(bolsoSummary.balance_cents) : '...'}</span>
              {bolsoSummary?.is_demo && <span className="home-snapshot-note">Dados de demonstração</span>}
              {!bolsoSummary?.is_demo && bolsoSummary && <span className="home-snapshot-note">Entradas: {formatBRL(bolsoSummary.income_cents)} · Despesas: {formatBRL(bolsoSummary.expense_cents)}</span>}
            </div>
          )}
          {scaleModule?.enabled && isManager && (
            <div className="home-snapshot-card">
              <span className="home-snapshot-label">Escala — Próximos passos</span>
              <span className="home-snapshot-value">Gerenciar equipe</span>
              <span className="home-snapshot-note">Crie turnos, defina regras de jornada e publique escalas</span>
            </div>
          )}
          {isTestMode && (
            <div className="home-snapshot-card home-snapshot-alert">
              <span className="home-snapshot-label"><HomeIcon name="alert" size={16} /> Período de testes</span>
              <span className="home-snapshot-value">{remainingMessages} mensagens disponíveis</span>
              <span className="home-snapshot-note">Você está testando sem cobrança. O pagamento será habilitado após os testes.</span>
            </div>
          )}
        </div>
      </section>

      <section className="home-coming-soon">
        <div className="home-coming-heading"><div><span className="home-command-kicker">Próximas possibilidades</span><h2>Mais inteligência chegando ao seu painel</h2></div><span>Em breve</span></div>
        <div className="home-coming-grid">
          <div className="home-coming-card"><span className="home-coming-icon"><HomeIcon name="chart" size={18} /></span><div><strong>Relatórios inteligentes</strong><small>Visões automáticas para você decidir melhor.</small></div><span className="home-coming-badge">Em breve</span></div>
          <div className="home-coming-card"><span className="home-coming-icon"><HomeIcon name="bolt" size={18} /></span><div><strong>Automações personalizadas</strong><small>Deixe o AtentAI cuidar das tarefas repetitivas.</small></div><span className="home-coming-badge">Em breve</span></div>
          <div className="home-coming-card"><span className="home-coming-icon"><HomeIcon name="headset" size={18} /></span><div><strong>Integrações conectadas</strong><small>Traga suas ferramentas para um único lugar.</small></div><span className="home-coming-badge">Em breve</span></div>
        </div>
      </section>

      <section className="home-help">
        <div className="home-help-card">
          <span className="home-help-icon"><HomeIcon name="chat" size={22} /></span>
          <div>
            <strong>Precisa de ajuda?</strong>
            <span>Abra um ticket na central de suporte ou converse com os agentes de IA.</span>
          </div>
          <button className="home-help-btn" onClick={() => onNavigate('support')}>Ir para o suporte</button>
        </div>
      </section>
    </div>
  );
}
