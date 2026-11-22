import { useCallback, useEffect, useState } from 'react';
import { apiFetch, evolutionApiFetch } from './lib/api';
import { BudgetOverview, monthRange, toIsoDate } from './BudgetOverview';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import './guided-start.css';

const WHATSAPP_PROMPT_KEY = 'atentai-whatsapp-prompt-dismissed';

export default function GuidedStart({ activeMembership, onNavigate }) {
  const companyId = activeMembership?.company_id;
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [whatsAppPromptOpen, setWhatsAppPromptOpen] = useState(false);
  const [testStatus, setTestStatus] = useState(null);
  const [testing, setTesting] = useState(false);

  const loadState = useCallback(async () => {
    const { start, end } = monthRange();
    const today = toIsoDate(new Date());
    const [instanceRes, budgetsRes, summaryRes] = await Promise.allSettled([
      evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=wallet`),
      apiFetch('/wallet/budgets'),
      apiFetch(`/wallet/summary?start=${start}&end=${end}`),
    ]);
    let whatsappConnected = false;
    let instanceId = null;
    if (instanceRes.status === 'fulfilled' && instanceRes.value.ok) {
      const instanceData = await instanceRes.value.json();
      whatsappConnected = instanceData?.instance?.connection_status === 'open';
      instanceId = instanceData?.instance?.id ?? null;
    }
    let budget = null;
    if (budgetsRes.status === 'fulfilled' && budgetsRes.value.ok) {
      const budgets = (await budgetsRes.value.json()).data ?? [];
      budget = budgets.find((b) => b.category_id === null && b.period_start <= today && today <= b.period_end) ?? null;
    }
    let spentCents = 0;
    if (summaryRes.status === 'fulfilled' && summaryRes.value.ok) {
      const summary = await summaryRes.value.json();
      spentCents = Number(summary.expense_cents ?? 0);
    }
    const next = { whatsappConnected, instanceId, budget, spentCents };
    setState(next);
    return next;
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    setError('');
    loadState()
      .then((next) => {
        // The module introduction now presents the assistant before WhatsApp.
        // Keep connection dialogs user-triggered rather than interrupting entry.
      })
      .catch(() => setError('Não conseguimos carregar seus primeiros passos. Atualize a página para tentar de novo.'));
  }, [companyId, loadState]);

  function dismissWhatsAppPrompt() {
    localStorage.setItem(WHATSAPP_PROMPT_KEY, '1');
    setWhatsAppPromptOpen(false);
    loadState().catch(() => setError('Não conseguimos atualizar seus dados agora.'));
  }

  async function testWhatsAppStatus() {
    setTesting(true);
    setTestStatus(null);
    try {
      const instRes = await evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=wallet`);
      if (!instRes.ok) throw new Error('Não foi possível obter a instância.');
      const instJson = await instRes.json();
      const inst = instJson?.instance;
      if (!inst?.id) {
        setTestStatus({ ok: false, message: 'Nenhuma instância de WhatsApp encontrada. Conecte primeiro.' });
        return;
      }
      const statusRes = await evolutionApiFetch(`/api/evolution/instances/${inst.id}/status`);
      if (!statusRes.ok) {
        const errBody = await statusRes.json().catch(() => ({}));
        throw new Error(errBody?.error || `Erro ${statusRes.status}`);
      }
      const statusJson = await statusRes.json();
      const rawStatus = statusJson?.connection_status || statusJson?.status || 'unknown';
      const phone = statusJson?.phone_number || inst?.phone_number || null;
      const profile = statusJson?.profile_name || inst?.profile_name || null;
      const isOpen = rawStatus === 'open';
      const parts = [`Status: ${isOpen ? 'Conectado' : rawStatus === 'connecting' ? 'Conectando' : rawStatus === 'close' || rawStatus === 'closed' ? 'Desconectado' : rawStatus}`];
      if (phone) parts.push(`Número: ${phone}`);
      if (profile) parts.push(`Perfil: ${profile}`);
      setTestStatus({ ok: isOpen, message: parts.join(' · ') });
      loadState().catch(() => {});
    } catch (e) {
      setTestStatus({ ok: false, message: e.message || 'Falha ao verificar o status.' });
    } finally {
      setTesting(false);
    }
  }

  if (error) return <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>;
  if (!state) return null;

  const steps = [];
  if (!state.whatsappConnected) steps.push({ key: 'whatsapp', text: 'Conecte seu WhatsApp para registrar gastos e receber alertas pelo celular.', cta: 'Conectar WhatsApp', action: () => setWhatsAppPromptOpen(true) });
  steps.push({ key: 'first-entry', text: 'Adicione seu primeiro lançamento para começar a acompanhar seus gastos.', cta: 'Ir para o Bolso', action: () => onNavigate('bolso') });
  if (steps.length === 1 && state.budget) {
    return (
      <section className="guided-start">
        <div className="home-card guided-start-card">
          <div className="home-card-header"><h3>Seu orçamento do mês</h3></div>
          <BudgetOverview limitCents={state.budget.limit_cents} spentCents={state.spentCents} />
        </div>
      </section>
    );
  }

  return (
    <section className="guided-start">
      {steps.map((step, i) => (
        <div key={step.key} className="home-card guided-start-card">
          <div className="home-card-header"><h3>{i === 0 ? 'Primeiro passo' : `Passo ${i + 1}`}</h3></div>
          <p className="guided-start-text">{step.text}</p>
          <button className="home-card-action" onClick={step.action}>{step.cta}</button>
          {step.key === 'whatsapp' && (
            <div className="whatsapp-test-area">
              <button className="home-card-action whatsapp-test-btn" onClick={testWhatsAppStatus} disabled={testing}>
                {testing ? 'Verificando...' : 'Testar status agora'}
              </button>
              {testStatus && (
                <div className={testStatus.ok ? 'whatsapp-test-result whatsapp-test-ok' : 'whatsapp-test-result whatsapp-test-err'}>
                  {testStatus.message}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      {state.budget && (
        <div className="home-card guided-start-card">
          <div className="home-card-header"><h3>Seu orçamento do mês</h3></div>
          <BudgetOverview limitCents={state.budget.limit_cents} spentCents={state.spentCents} />
        </div>
      )}
      {whatsAppPromptOpen && (
        <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) dismissWhatsAppPrompt(); }}>
          <section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="whatsapp-prompt-title" style={{ width: 'min(100%, 480px)' }}>
            <button className="auth-close" onClick={dismissWhatsAppPrompt} aria-label="Fechar">×</button>
            <div className="auth-heading"><span>Primeiro passo</span><h2 id="whatsapp-prompt-title">Conecte seu WhatsApp</h2><p>Assim o assistente passa a registrar seus gastos pelas mensagens e você recebe alertas no celular.</p></div>
            <WhatsAppConnectWizard activeOrg={activeMembership} moduleKey="wallet" onConnected={dismissWhatsAppPrompt} />
            <div className="auth-links" style={{ marginTop: 16 }}><button onClick={dismissWhatsAppPrompt}>Fazer depois</button></div>
          </section>
        </div>
      )}
    </section>
  );
}
