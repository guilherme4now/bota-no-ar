import { Component, lazy, Suspense, useEffect, useState, useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import ModuleIntroduction from './ModuleIntroduction';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import { supabase } from './lib/supabase';
import { PrivacyPage, TermsPage } from './LegalPages';
import { apiFetch } from './lib/api';
const DemoSection = lazy(() => import('./DemoSection'));
import AppSidebar from './AppSidebar';
import HomeDashboard from './HomeDashboard';
import WorkspaceSearch from './WorkspaceSearch';
import { workspaceAreas, workspaceViewFromLocation } from '@/lib/module-destinations';
import { resolveIntroModule } from '@/lib/module-introduction';
import { validOnboardingPlan, readOnboardingDraft, writeOnboardingDraft, clearOnboardingDraft, rememberOnboardingView, takeOnboardingView } from '@/lib/onboarding-draft';
import PasswordUpdateScreen from './PasswordUpdateScreen';
import TokenBalanceModule, { LowBalanceAlert, useTokenBalance } from './TokenBalanceModule';

const ScaleNewsSidebarWidget = lazy(() => import('@/components/ScaleNewsSidebarWidget').then((m) => ({ default: m.ScaleNewsSidebarWidget })));
const AtentaiGuidedTour = lazy(() => import('@/components/AtentaiGuidedTour').then((m) => ({ default: m.AtentaiGuidedTour })));
const AlineOnboardingWizard = lazy(() => import('@/components/AlineOnboardingWizard').then((m) => ({ default: m.AlineOnboardingWizard })));
const FloatingSupportCopilot = lazy(() => import('@/components/FloatingSupportCopilot').then((m) => ({ default: m.FloatingSupportCopilot })));

const PlatformIntegrations = lazy(() => import('./PlatformIntegrations'));
const ScaleModule = lazy(() => import('./ScaleModule'));
const SupportModule = lazy(() => import('./SupportModule'));
const AgentModule = lazy(() => import('./AgentModule'));
const BolsoModule = lazy(() => import('./BolsoModule'));
const SubscriptionModule = lazy(() => import('./SubscriptionModule'));
const PlatformAdminPanel = lazy(() => import('./PlatformAdminPanel'));
const WhatsAppTestScreen = lazy(() => import('./WhatsAppTestScreen'));
const PlatformWhatsAppTab = lazy(() => import('./PlatformWhatsAppTab'));
const ProtegeModule = lazy(() => import('./protege/ProtegeModule'));
const NfseModule = lazy(() => import('./NfseModule'));
const MinhaContaModule = lazy(() => import('./MinhaContaModule'));
const CompanyAdminPanel = lazy(() => import('./CompanyAdminPanel'));

class ModuleErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    const msg = String(error?.message || error || '');
    const isChunk = /dynamically imported module|ChunkLoadError|Loading chunk|Failed to fetch/i.test(msg);
    if (isChunk && typeof window !== 'undefined') {
      const key = 'atentai:chunk-reloaded';
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    }
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="module-shell py-10">
          <div className="rounded-2xl border border-border/80 bg-card p-6 text-center shadow-[var(--shadow-subtle)] space-y-3">
            <h3 className="text-base font-semibold text-foreground m-0">Não foi possível abrir esta seção agora</h3>
            <p className="text-xs text-muted-foreground m-0">Tente recarregar esta página ou voltar para o Início.</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button size="sm" onClick={() => this.setState({ error: null })}>Tentar novamente</Button>
              {this.props.onGoHome && <Button size="sm" variant="outline" onClick={this.props.onGoHome}>Voltar ao Início</Button>}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Warm up only lightweight core chunks when the browser is idle so initial load stays ultra-fast.
let modulesPrefetched = false;
function prefetchModules(enabledKeys = []) {
  if (modulesPrefetched) return;
  modulesPrefetched = true;
  const run = () => {
    const loaders = [() => import('./MinhaContaModule')];
    if (enabledKeys.includes('wallet')) loaders.push(() => import('./BolsoModule'));
    if (enabledKeys.includes('scale')) loaders.push(() => import('./ScaleModule'));
    loaders.forEach((f) => f().catch(() => {}));
  };
  (window.requestIdleCallback || ((cb) => setTimeout(cb, 1500)))(run);
}

function Icon({ name, size = 20 }) {
  const paths = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9" /><path d="M9 20v-6h6v6" /></>,
    calculator: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h1M12 11h1M16 11h0M8 15h1M12 15h1M16 15h0M8 18h1M12 18h1M16 18h0" /></>,
    bolt: <path d="m13 2-9 11h7l-1 9 9-12h-7l1-8Z" />,
    wallet: <><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z" /><path d="M4 8h16M15 14h.01" /></>,
    headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><path d="M4 14h3v5H5a1 1 0 0 1-1-1v-4ZM20 14h-3v5h2a1 1 0 0 0 1-1v-4Z" /></>,
    search: <><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.5 8.5 0 0 1-4-.9L4 20l1.5-3.2A7.2 7.2 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></>,
    document: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 12h6M9 16h6" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" /></>,
    spark: <><path d="m12 3-1.2 5.8L5 10l5.8 1.2L12 17l1.2-5.8L19 10l-5.8-1.2L12 3ZM19 16l-.5 2.5L16 19l2.5.5L19 16Z" /></>,
    paperclip: <path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" />,
    send: <><path d="m22 2-7 20-4-9-9-4 20-7Z" /><path d="M22 2 11 13" /></>,
    chart: <><path d="M4 19V5M4 19h17" /><path d="m7 15 4-5 3 2 5-7" /></>,
    arrow: <path d="m9 18 6-6-6-6" />,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-6" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    trash: <><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" /></>,
    check: <path d="m5 12 5 5L20 7" />,
    x: <><path d="M18 6 6 18M6 6l12 12" /></>,
    building: <><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01M10 21v-3h4v3" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="8" r="3" /><path d="M14 20a6 6 0 0 0 6 0" /></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6l8-3Z" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    robot: <><rect x="5" y="8" width="14" height="12" rx="3" /><path d="M12 8V4M12 4a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM9 13h.01M15 13h.01M9 17h6" /><path d="M3 12h2M19 12h2M3 16h2M19 16h2" /></>,
    cpu: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 9h6v6H9z" /><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" /></>,
    zap: <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Brand({ compact = false }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}><img src={logoLight.url} alt="AtentAI" className="brand-logo" /></div>;
}

function CoverageSection() {
  const states = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
  return <section className="coverage-section public-section" id="cobertura"><div className="coverage-copy"><div className="section-label">Presença nacional</div><h2>Do seu estado para o Brasil inteiro.</h2><p>Empresas e equipes de todos os cantos podem organizar sua rotina com a mesma experiência simples, segura e inteligente.</p><div className="coverage-metric"><strong>27</strong><span>estados alcançados</span></div></div><div className="brazil-map" aria-label="Cobertura em todos os estados do Brasil">{states.map((state) => <span key={state}>{state}</span>)}</div></section>;
}

function TestimonialsSection() {
  const testimonials = [
    ['Mariana Costa', 'Gestora de operações', '“O Atentai tirou a complexidade da escala. Minha equipe entende o que precisa fazer sem depender de planilhas.”'],
    ['Rafael Mendes', 'Empreendedor', '“Finalmente consigo acompanhar meus gastos sem abrir cinco aplicativos. O resumo chega no momento certo.”'],
    ['Camila Oliveira', 'Coordenadora de loja', '“A implantação foi leve e o time aderiu rápido. A clareza do painel fez toda diferença.”'],
  ];
  return <section className="testimonials-section public-section" id="depoimentos"><div className="section-label">Quem usa, recomenda</div><h2>Clareza que aparece na rotina.</h2><div className="testimonials-grid">{testimonials.map(([name, role, quote]) => <article className="testimonial-card" key={name}><div className="testimonial-stars">★★★★★</div><p>{quote}</p><strong>{name}</strong><span>{role}</span></article>)}</div></section>;
}

function PublicSite({ onAuth }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="public-shell">
      <header className="public-header"><Brand /><nav className={menuOpen ? 'is-open' : ''} aria-label="Principal" onClick={() => setMenuOpen(false)}><a href="#modulos">Módulos</a><a href="#planos">Planos</a><a href="#depoimentos">Depoimentos</a><a href="#cobertura">Brasil</a></nav><div className="header-actions"><a className="header-login" href="/?auth=login">Entrar</a><button className="menu-toggle" aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name={menuOpen ? 'x' : 'menu'} size={20} /></button></div></header>
      <main>
        <section className="public-hero">
          <div className="public-copy">
            <h1>Organize sua equipe.<br /><em>Simplifique sua rotina.</em></h1>
            <p>Planeje escalas 5x2, acompanhe seus gastos e cuide da sua proteção em um só lugar. Conecte o WhatsApp quando o serviço estiver configurado.</p>
            <div className="public-actions">
              <button className="primary-cta" onClick={() => onAuth('signup')}>Criar minha conta <Icon name="arrow" size={18} /></button>
              <a className="secondary-cta" href="#modulos">Ver demonstração da escala</a>
            </div>
          </div>
          <div className="public-scale-preview" aria-label="Exemplo ilustrativo de escala 5x2">
            <div className="preview-heading"><span className="preview-icon"><Icon name="calendar" size={23} /></span><div><small>Exemplo de escala 5x2</small><strong>Uma semana organizada</strong></div></div>
            <div className="preview-week">
              {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((day, index) => (
                <div key={day}><span>{day}</span><span className={index < 5 ? 'preview-work' : 'preview-rest'} aria-label={day + ': ' + (index < 5 ? 'Turno' : 'Folga')}>{index < 5 ? <Icon name="check" size={19} /> : 'F'}</span></div>
              ))}
            </div>
            <div className="preview-summary"><span><i /> 5 dias de trabalho</span><span><i /> 2 folgas</span></div>
            <button type="button" className="preview-start" onClick={() => onAuth('signup', 'scale')}>Começar com Escala 5x2 <Icon name="arrow" size={18} /></button>
          </div>
        </section>

        <section className="wa2" aria-labelledby="wa-title"><div className="wa2-head"><span className="wa2-tag">WhatsApp-first</span><h2 id="wa-title">Mais praticidade<br/><em>nas conversas da equipe.</em></h2><p>Use o painel para configurar o serviço e conectar o WhatsApp. Consulte e gerencie suas informações conforme as funcionalidades habilitadas.</p></div><ol className="wa2-list"><li><span>01</span><strong>Painel online</strong><p>Gastos, saldos e escalas com uma mensagem.</p></li><li><span>02</span><strong>Alertas no tempo certo</strong><p>Orçamento, turnos e pendências no celular.</p></li><li><span>03</span><strong>Assistente digital</strong><p>Respostas e orientações quando o serviço estiver conectado e disponível.</p></li><li><span>04</span><strong>Equipe sincronizada</strong><p>Confirmações e pedidos de troca pelo chat; aprovação no painel.</p></li></ol><div className="wa2-cta"><button className="primary-cta" onClick={() => onAuth('signup')}>Testar grátis <Icon name="arrow" size={17} /></button><span>Configuração em minutos · Sem cartão</span></div></section>
        <section className="stats-strip"><div className="stat-item"><span className="stat-number">9 regimes</span><span className="stat-label">opções de jornada para configurar</span></div><div className="stat-divider" /><div className="stat-item"><span className="stat-number">WhatsApp</span><span className="stat-label">recursos após conexão</span></div><div className="stat-divider" /><div className="stat-item"><span className="stat-number">27</span><span className="stat-label">estados do Brasil</span></div></section>

        <Suspense fallback={<section id="modulos" className="public-section" role="status">Carregando demonstrações…</section>}><DemoSection onAuth={onAuth} /></Suspense>

        <section className="public-section public-protege-availability" id="nf-whatsapp" aria-labelledby="nf-soon-title"><div><span className="section-label">Em breve</span><h2 id="nf-soon-title">Emita NF através do WhatsApp</h2><p>Envie uma mensagem no WhatsApp e emita sua NFS-e Nacional em segundos, com envio automático do PDF para o seu cliente — sem abrir portais complexos.</p></div><Button variant="outline" onClick={() => onAuth('signup')}>Criar conta para receber novidade <Icon name="document" size={18} /></Button></section>

        <section className="public-section" id="planos"><div className="section-label">Planos</div><h2>Escolha o plano ideal para você</h2><p className="section-sub">Escolha o módulo que precisa. A utilização de IA depende do saldo de créditos disponível na sua conta.</p><div className="offer-banner"><strong>Combo Bolso + Escala (R$ 89/mês)</strong><span>Economize R$ 19/mês juntando Bolso e Escala 5x2. O Protege pode ser contratado separadamente.</span><button onClick={() => onAuth('signup', 'combo')}>Quero o combo</button></div><div className="pricing-grid"><div className="pricing-card"><div className="pricing-header"><span className="pricing-icon"><Icon name="wallet" size={24} /></span><h3>Atentai no Bolso</h3></div><div className="pricing-price"><span className="price-currency">R$</span><span className="price-value">49</span><span className="price-period">/mês</span></div><ul className="pricing-features"><li><Icon name="check" size={16} /> Controle de gastos por texto ou áudio</li><li><Icon name="check" size={16} /> Categorias, metas e reserva de emergência</li><li><Icon name="check" size={16} /> Orçamentos mensais</li><li><Icon name="check" size={16} /> Agente de IA com WhatsApp</li><li><Icon name="check" size={16} /> Alertas de gastos por categoria</li><li><Icon name="check" size={16} /> Relatórios e resumos automáticos</li><li><Icon name="check" size={16} /> Suporte por e-mail</li></ul><button className="pricing-cta" onClick={() => onAuth('signup', 'wallet')}>Assinar agora</button></div><div className="pricing-card featured"><div className="pricing-badge">Mais popular</div><div className="pricing-header"><span className="pricing-icon"><Icon name="calendar" size={24} /></span><h3>Atentai Escala 5x2</h3></div><div className="pricing-price"><span className="price-currency">R$</span><span className="price-value">59</span><span className="price-period">/mês</span></div><ul className="pricing-features"><li><Icon name="check" size={16} /> Escalas 5x2 mensais e semanais automáticas</li><li><Icon name="check" size={16} /> Estimativa de horas extras e alertas de jornada para revisão</li><li><Icon name="check" size={16} /> Calendário, férias, cadastro da equipe e solicitações pelo WhatsApp</li><li><Icon name="check" size={16} /> Configuração guiada de turnos por ramo de negócio</li><li><Icon name="check" size={16} /> Alertas de possíveis conflitos e revisão de convenções coletivas</li><li><Icon name="check" size={16} /> WhatsApp da equipe após conexão e configuração</li><li><Icon name="check" size={16} /> Bônus incluso: orientação sobre a reforma tributária com fontes oficiais (uso de IA conforme créditos)</li><li><Icon name="check" size={16} /> Suporte prioritário</li></ul><button className="pricing-cta featured" onClick={() => onAuth('signup', 'scale')}>Assinar agora</button></div><div className="pricing-card"><div className="pricing-badge">Novo</div><div className="pricing-header"><span className="pricing-icon"><Icon name="shield" size={24} /></span><h3>Atentai Protege</h3></div><div className="pricing-price"><span className="price-currency">R$</span><span className="price-value">49</span><span className="price-period">/mês</span></div><ul className="pricing-features"><li><Icon name="check" size={16} /> Diagnóstico de proteção patrimonial</li><li><Icon name="check" size={16} /> Cofre privado de bens e documentos</li><li><Icon name="check" size={16} /> Guias antigolpe e plano de emergência</li><li><Icon name="check" size={16} /> Alertas preventivos e recomendações</li><li><Icon name="check" size={16} /> Área pessoal isolada da empresa</li><li><Icon name="check" size={16} /> Analisador Antigolpe por sinais</li></ul><button className="pricing-cta" onClick={() => onAuth('signup', 'protege')}>Assinar agora</button></div><div className="pricing-card combo"><div className="pricing-badge combo-badge">Melhor valor</div><div className="pricing-header"><span className="pricing-icon"><Icon name="spark" size={24} /></span><h3>Combo Bolso + Escala</h3></div><div className="pricing-price"><span className="price-currency">R$</span><span className="price-value">89</span><span className="price-period">/mês</span></div><ul className="pricing-features"><li><Icon name="check" size={16} /> Tudo do Atentai no Bolso</li><li><Icon name="check" size={16} /> Tudo do Atentai Escala 5x2 + bônus de orientação tributária</li><li><Icon name="check" size={16} /> Dashboard unificado</li><li><Icon name="check" size={16} /> Agentes de IA para finanças e escala</li><li><Icon name="check" size={16} /> WhatsApp integrado para ambos</li><li><Icon name="check" size={16} /> Economia de R$ 19/mês</li></ul><button className="pricing-cta combo-cta" onClick={() => onAuth('signup', 'combo')}>Assinar combo</button></div></div></section>

        <section className="public-section public-protege-availability"><div><span className="section-label">Também no Atentai · R$ 49/mês</span><h2>Atentai Protege</h2><p>Antigolpe, documentos privados, seguros e passos para emergências por R$ 49/mês. Área pessoal independente da equipe, com total privacidade.</p></div><Button variant="outline" onClick={() => onAuth('signup', 'protege')}>Assinar Protege (R$ 49/mês) <Icon name="shield" size={18}/></Button></section>

        <CoverageSection />
        <TestimonialsSection />

        <section className="trust-strip" id="seguranca"><Icon name="lock" size={20} /><div><strong>Privacidade como base</strong><span>Seus dados pessoais não ficam disponíveis para administradores da empresa.</span></div><Icon name="arrow" size={18} /></section>

        <section className="public-section legal-section" id="privacidade"><div className="legal-cta"><div><div className="section-label">Transparência</div><h2>Seus dados e as regras de uso, sem letras miúdas</h2><p>Leia como protegemos suas informações e quais são as condições de uso do Atentai.</p></div><div className="public-actions"><a className="secondary-cta" href="/privacidade">Política de Privacidade</a><a className="secondary-cta" href="/termos">Termos de Uso</a></div></div></section>
      </main>
      <footer className="public-footer" id="contato"><Brand compact /><span>© 2026 AtentAI</span><a href="/privacidade">Política de Privacidade</a><a href="/termos">Termos de Uso</a><span>contato@atentai.com</span></footer>
    </div>
  );
}

function AuthPanel({ mode, onModeChange, onClose, plan, standalone = false, onAuthenticated }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => { setShowPassword(false); setError(''); setMessage(''); }, [mode]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const isSignup = mode === 'signup';
  const isRecovery = mode === 'recovery';

  async function handleSubmit(event) {
    event.preventDefault();
    setLoading(true); setMessage(''); setError('');
    try {
      if (!email.trim()) throw new Error('Informe seu e-mail.');
      if (isSignup && password.length < 6) { setError('A senha precisa ter pelo menos 6 caracteres.'); return; }
      if (isRecovery) {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (resetError) throw resetError;
        setMessage('Se esse e-mail estiver cadastrado, você receberá as instruções de recuperação.');
      } else if (isSignup) {
        const { data, error: signupError } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { onboarding_plan: validOnboardingPlan(plan) } } });
        if (signupError) throw signupError;
        setMessage(data.session ? 'Conta criada.' : 'Conta criada. Verifique seu e-mail para continuar.');
      } else {
        const { data, error: loginError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (loginError) throw loginError;
        if (!data?.session) throw new Error('Authentication returned no session');
        onAuthenticated(data.session);
      }
    } catch (caughtError) {
      const authMessage = caughtError?.message || '';
      if (authMessage.toLowerCase().includes('invalid login credentials')) {
        setError('E-mail ou senha incorretos. Confira os dados e tente novamente.');
      } else if (authMessage.toLowerCase().includes('user already registered')) {
        setError('Este e-mail já possui uma conta. Tente entrar.');
      } else if (authMessage.toLowerCase().includes('email not confirmed')) {
        setError('Confirme seu e-mail antes de entrar.');
      } else {
        setError('Não foi possível concluir agora. Confira os dados e tente novamente.');
      }
    } finally { setLoading(false); }
  }

  const kicker = isRecovery ? 'Recupere seu acesso' : isSignup ? (plan === 'wallet' ? 'Comece com o Bolso' : plan === 'scale' ? 'Comece com a Escala' : plan === 'protege' ? 'Comece com o Protege' : 'Comece pelo Atentai') : 'Bem-vindo de volta';
  const title = isRecovery ? 'Redefina sua senha.' : isSignup ? 'Crie sua conta.' : 'Entre na sua conta.';
  const description = isRecovery ? 'Enviaremos instruções de recuperação para o seu e-mail.' : isSignup ? 'Depois do cadastro, conheça seu assistente antes de conectar o WhatsApp.' : 'Acesse sua área privada com segurança.';
  const body = <><form onSubmit={handleSubmit} className="auth-form"><label>E-mail<input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="voce@empresa.com" /></label>{!isRecovery && <div className="auth-password-field"><label htmlFor="entry-password">Senha</label><div className="auth-password-input"><input id="entry-password" type={showPassword ? 'text' : 'password'} autoComplete={isSignup ? 'new-password' : 'current-password'} required minLength={isSignup ? 6 : undefined} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup ? 'Mínimo de 6 caracteres' : 'Sua senha'} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>{showPassword ? <EyeOff size={20} /> : <Eye size={20} />}</button></div></div>}{error && <div className="auth-error" role="alert">{error}</div>}{message && <div className="auth-message" role="status">{message}</div>}<Button type="submit" size="lg" disabled={loading}>{loading ? 'Aguarde...' : isRecovery ? 'Enviar instruções' : isSignup ? 'Criar conta' : 'Entrar'}</Button></form><div className="auth-links">{!isRecovery && !isSignup && <Button variant="link" onClick={() => onModeChange('recovery')}>Esqueci minha senha</Button>}{isRecovery && <Button variant="link" onClick={() => onModeChange('login')}>Voltar para entrar</Button>}{!isRecovery && <Button variant="link" onClick={() => onModeChange(isSignup ? 'login' : 'signup')}>{isSignup ? 'Já tenho uma conta' : 'Criar uma conta'}</Button>}</div></>;

  // Direct entry avoids relying on a portal/modal to reach authentication.
  if (standalone) return (
    <main className="auth-entry-page">
      <Brand compact />
      <section className="auth-card entry-dialog" aria-labelledby="auth-entry-title">
        <div className="auth-heading">
          <span className="intro-kicker">{kicker}</span>
          <h1 id="auth-entry-title">{title}</h1>
          <p>{description}</p>
        </div>
        {body}
        <a className="auth-entry-back" href="/">Voltar ao início</a>
      </section>
    </main>
  );

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="entry-dialog"><DialogHeader><span className="intro-kicker">{kicker}</span><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{body}</DialogContent></Dialog>;
}

export function Onboarding({ session, pendingPlan: initialPlan, onCreated, onInviteAccept, onSignOut }) {
  const userId = session.user.id;
  const [draft] = useState(() => readOnboardingDraft(sessionStorage, userId, initialPlan));
  const [selectedPlan, setSelectedPlan] = useState(draft.plan);
  const [mode, setMode] = useState(draft.plan ? 'setup' : 'choose');
  const [displayName, setDisplayName] = useState(draft.displayName || '');
  const [companyName, setCompanyName] = useState(draft.companyName || '');
  const [unitName, setUnitName] = useState(draft.unitName || '');
  const [inviteToken, setInviteToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const plan = selectedPlan;

  useEffect(() => {
    writeOnboardingDraft(sessionStorage, userId, { plan, displayName, companyName, unitName });
  }, [userId, plan, displayName, companyName, unitName]);
  const planLabel = plan === 'wallet' ? 'Atentai no Bolso' : plan === 'scale' ? 'Atentai Escala' : (plan === 'combo' || plan === 'combo_total') ? 'Combo Bolso + Escala' : plan === 'protege' ? 'Atentai Protege' : null;

  async function createOrg(name, unit) {
    const res = await apiFetch('/scale/companies', { method: 'POST', body: JSON.stringify({ company_name: name, unit_name: unit }) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || 'Não foi possível criar sua organização. Tente novamente.');
    }
    const data = await res.json();
    const row = Array.isArray(data?.data) ? data.data[0] : data?.data;
    const companyId = row?.company_id || row?.id;
    if (!companyId) throw new Error('A organização foi criada mas não retornou um identificador válido. Tente novamente.');
    return companyId;
  }

  async function setModule(companyId, key, enabled) {
    const res = await apiFetch('/org/modules', { method: 'POST', body: JSON.stringify({ company_id: companyId, module_key: key, enabled }) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || `Não foi possível ${enabled ? 'ativar' : 'desativar'} o módulo ${key}.`);
    }
  }

  async function handleSetup() {
    setLoading(true); setError('');
    try {
      if (plan === 'protege') {
        clearOnboardingDraft(sessionStorage, userId);
        window.location.assign('/protege');
        return;
      }
      if (plan === 'wallet') {
        const companyId = await createOrg('Minha conta', 'Principal');
        await setModule(companyId, 'wallet', true);
        await setModule(companyId, 'scale', false);
        const profileRes = await apiFetch('/bolso/profile', { method: 'POST', body: JSON.stringify({ display_name: displayName.trim() || 'Eu', onboarding_completed: true, onboarding_step: 'done' }) });
        if (!profileRes.ok) throw new Error('Não conseguimos salvar seu nome. Tente novamente.');
        clearOnboardingDraft(sessionStorage, userId);
        onCreated('bolso');
      } else {
        if (!companyName.trim() || !unitName.trim()) throw new Error('Preencha os campos.');
        const companyId = await createOrg(companyName.trim(), unitName.trim());
        await setModule(companyId, 'scale', true);
        await setModule(companyId, 'wallet', plan === 'combo' || plan === 'combo_total');
        clearOnboardingDraft(sessionStorage, userId);
        onCreated(plan === 'scale' ? 'scale' : 'home');
      }
    } catch (err) { setError(err.message || 'Não foi possível configurar sua conta. Tente novamente.'); }
    finally { setLoading(false); }
  }

  async function handleAcceptInvite(event) {
    event.preventDefault();
    setLoading(true); setError('');
    try {
      if (inviteToken.trim().length < 32) throw new Error('Token inválido.');
      const res = await apiFetch('/org/invites/accept', { method: 'POST', body: JSON.stringify({ token: inviteToken.trim() }) });
      if (!res.ok) throw new Error();
      clearOnboardingDraft(sessionStorage, userId);
      onInviteAccept();
    } catch { setError('Convite inválido, expirado ou já utilizado.'); }
    finally { setLoading(false); }
  }

  function chooseAgain() { setSelectedPlan(null); setMode('choose'); setError(''); setInviteToken(''); }

  return <div className="loading-screen" style={{ minHeight: '100vh', alignItems: 'flex-start', paddingTop: 'clamp(20px, 6vw, 60px)' }}><div className="auth-card" style={{ width: 'min(100%, 460px)' }}><span className="auth-symbol"><Icon name="spark" size={24} /></span><div className="auth-heading"><span>Bem-vindo ao Atentai</span><h2>{planLabel ? `Você escolheu o ${planLabel}` : 'Configure seu acesso'}</h2><p>{planLabel ? 'Vamos preparar tudo para você começar agora.' : 'Escolha como deseja começar ou entre com um convite.'}</p></div>{mode === 'setup' && plan === 'protege' && <Button onClick={handleSetup} disabled={loading}>Conhecer o Protege</Button>}{mode === 'setup' && plan === 'wallet' && <form onSubmit={(e) => { e.preventDefault(); handleSetup(); }} className="auth-form"><label>Como você quer ser chamado?<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Seu nome" autoFocus /></label>{error && <div className="auth-error" role="alert">{error}</div>}<button className="auth-submit" disabled={loading}>{loading ? 'Preparando...' : 'Começar a usar o Bolso'}</button></form>}{mode === 'setup' && (plan === 'scale' || plan === 'combo' || plan === 'combo_total') && <form onSubmit={(e) => { e.preventDefault(); handleSetup(); }} className="auth-form"><label>Nome da organização<input required maxLength={150} autoComplete="organization" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Minha Empresa" autoFocus /></label><label>Nome da primeira unidade<input required maxLength={150} value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="Matriz" /></label>{error && <div className="auth-error" role="alert">{error}</div>}<button className="auth-submit" disabled={loading}>{loading ? 'Criando...' : 'Criar e começar'}</button></form>}{mode === 'choose' && <div className="onboarding-choices"><button className="plan-choice-card" disabled={loading} onClick={() => { setSelectedPlan('wallet'); setMode('setup'); }}><span className="plan-choice-icon"><Icon name="wallet" size={22} /></span><div className="plan-choice-text"><strong>Atentai no Bolso</strong><span>Controle financeiro pessoal com alertas no WhatsApp</span></div><Icon name="arrow" size={18} /></button><button className="plan-choice-card" disabled={loading} onClick={() => { setSelectedPlan('scale'); setMode('setup'); }}><span className="plan-choice-icon"><Icon name="calendar" size={22} /></span><div className="plan-choice-text"><strong>Atentai Escala</strong><span>Gestão de equipe e turnos 5x2 + bônus de reforma tributária</span></div><Icon name="arrow" size={18} /></button><button className="plan-choice-card" disabled={loading} onClick={() => { setSelectedPlan('protege'); setMode('setup'); }}><span className="plan-choice-icon"><Icon name="shield" size={22} /></span><div className="plan-choice-text"><strong>Atentai Protege</strong><span>Prevenção de golpes e patrimônio pessoal</span></div><Icon name="arrow" size={18} /></button><button className="plan-choice-card" disabled={loading} onClick={() => { setSelectedPlan(null); setError(''); setMode('accept'); }}><span className="plan-choice-icon"><Icon name="mail" size={22} /></span><div className="plan-choice-text"><strong>Tenho um convite</strong><span>Entre na organização de alguém</span></div><Icon name="arrow" size={18} /></button></div>}{mode === 'accept' && <form onSubmit={handleAcceptInvite} className="auth-form"><label>Código do convite<input required autoComplete="off" autoCapitalize="none" spellCheck={false} value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} placeholder="Cole o código recebido" /></label>{error && <div className="auth-error" role="alert">{error}</div>}<button className="auth-submit" disabled={loading}>{loading ? 'Aguarde...' : 'Aceitar convite'}</button></form>}{mode !== 'choose' && <div className="auth-links"><Button type="button" variant="link" disabled={loading} onClick={chooseAgain}>Escolher outro módulo ou usar convite</Button></div>}<div className="auth-links"><Button type="button" variant="link" disabled={loading} onClick={onSignOut}>Sair desta conta</Button></div></div></div>;
}

function LegacyInlineCompanyAdminPanelRemoved() { return null; }

function viewFromHash() {
  return workspaceViewFromLocation(window.location.pathname, window.location.hash);
}

function readCachedMe(userId) {
  try {
    const raw = sessionStorage.getItem(`atentai:me:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && Array.isArray(parsed.memberships) ? parsed : null;
  } catch { return null; }
}

function PrivateDashboard({ session, onSignOut, pendingPlan }) {
  const navigate = useNavigate();
  const [view, setView] = useState(() => takeOnboardingView(sessionStorage, session.user.id) || viewFromHash() || 'home');
  const [sectionTarget, setSectionTarget] = useState(() => window.location.hash.replace(/^#\/?/, '').split('/')[1]);
  const [scaleSidebarSection, setScaleSidebarSection] = useState(sectionTarget);
  const [scaleNavigationRequest, setScaleNavigationRequest] = useState(0);
  useEffect(() => {
    const onHashChange = () => { const next = viewFromHash(); if (next) { setView(next); setSectionTarget(window.location.hash.replace(/^#\/?/, '').split('/')[1]); } };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    if (view !== 'protege' && window.location.pathname !== '/protege' && viewFromHash() !== view) window.location.hash = `/${view}`;
  }, [view]);
  const initialCached = readCachedMe(session.user.id);
  const [profile, setProfile] = useState(initialCached);
  const [activeOrgId, setActiveOrgId] = useState(() => initialCached?.memberships?.[0]?.company_id ?? null);
  const [loadingProfile, setLoadingProfile] = useState(() => !initialCached);
  const [profileError, setProfileError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let mounted = true;
    const cached = readCachedMe(session.user.id);
    if (!cached) setLoadingProfile(true);
    setProfileError(false);
    (async () => {
      try {
        let res = await apiFetch('/me');
        if (res.status === 401) {
          await supabase.auth.refreshSession();
          res = await apiFetch('/me');
        }
        if (!res.ok) throw new Error('profile');
        const data = await res.json();
        if (mounted) {
          setProfile(data);
          try { sessionStorage.setItem(`atentai:me:${session.user.id}`, JSON.stringify(data)); } catch { /* ignore */ }
          if (data.memberships.length > 0 && !activeOrgId) setActiveOrgId(data.memberships[0].company_id);
          if (data.is_platform_admin && data.memberships.length === 0) setView('platform-admin');
        }
      } catch {
        if (mounted && !cached) setProfileError(true);
      } finally { if (mounted) setLoadingProfile(false); }
    })();
    return () => { mounted = false; };
  }, [reloadKey, session.user.id]);

  const activeMembership = profile?.memberships.find((m) => m.company_id === activeOrgId);

  const enabledModuleKeys = (profile?.modules ?? [])
    .filter((m) => m.company_id === activeOrgId && m.enabled)
    .map((m) => m.module_key);

  useEffect(() => {
    if (profile) prefetchModules(enabledModuleKeys);
  }, [profile]);

  const navItems = [
    { label: 'Início', icon: 'home', view: 'home' },
    { label: 'Atentai no Bolso', icon: 'wallet', view: 'bolso', moduleKey: 'wallet' },
    { label: 'Escala 5x2', icon: 'calendar', view: 'scale', moduleKey: 'scale' },
    { label: 'Atentaí Fiscal', icon: 'document', view: 'nfse' },
    { label: 'Atentai Protege', icon: 'shield', view: 'protege' },
    { label: 'Agentes IA', icon: 'spark', view: 'agents' },
    { label: 'Suporte', icon: 'headphones', view: 'support' },
    { label: 'Meu perfil', icon: 'user', view: 'profile' },
    { label: 'Minha assinatura', icon: 'bolt', view: 'subscription' },
    { label: 'Saldo de tokens', icon: 'zap', view: 'tokens' },
    { label: 'Teste WhatsApp', icon: 'chat', view: 'whatsapp-test' },
  ].filter((item) => !item.moduleKey || enabledModuleKeys.includes(item.moduleKey));
  if (activeMembership && (activeMembership.role === 'owner' || activeMembership.role === 'admin')) navItems.push({ label: 'Organização', icon: 'building', view: 'company-admin' });
  const canSeeInbox = profile?.is_platform_admin || (activeMembership && (activeMembership.role === 'owner' || activeMembership.role === 'admin'));
  if (canSeeInbox) navItems.splice(1, 0, { label: 'Chat WhatsApp', icon: 'chat', view: 'whatsapp-inbox' });
  if (profile?.is_platform_admin) { navItems.push({ label: 'Plataforma', icon: 'shield', view: 'platform-admin' }); }
  const canPublishNews = Boolean(profile?.is_platform_admin || (activeMembership && ['owner', 'admin'].includes(activeMembership.role)));
  const activeView = navItems.some((item) => item.view === view) ? view : 'home';
  const introModule = resolveIntroModule(activeView, activeMembership?.role);

  const canAccessTax = ['owner', 'admin', 'manager'].includes(activeMembership?.role);
  function handleNav(viewName, section) {
    if (viewName === 'scale') {
      setScaleSidebarSection(section);
      setScaleNavigationRequest((previous) => previous + 1);
    }
    setView(viewName);
    setSectionTarget(section);
    setSidebarOpen(false);
    const hash = `/${viewName}${section ? `/${section}` : ''}`;
    if (viewName === 'protege') navigate({ to: '/protege', hash });
    else if (window.location.pathname === '/protege') navigate({ to: '/', hash });
    else window.location.hash = hash;
  }

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const mobileMenu = <button className="mobile-menu" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? 'Fechar menu' : 'Abrir menu'} aria-expanded={sidebarOpen} aria-controls="workspace-sidebar" aria-haspopup="dialog"><Icon name="menu" size={22} /></button>;
  const [tourForceOpen, setTourForceOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  useEffect(() => { if (!introModule) setOnboardingOpen(false); }, [introModule]);
  const { balance: tokenBalance, loading: tokenLoading, reload: reloadTokens } = useTokenBalance();

  if (loadingProfile) return <div className="loading-screen"><Brand compact /><p>Carregando seu perfil...</p></div>;

  if (profileError) return <div className="loading-screen"><Brand compact /><p>Não foi possível carregar sua conta agora.</p><button className="auth-submit" onClick={() => setReloadKey((key) => key + 1)}>Tentar novamente</button></div>;

  if (profile && profile.memberships.length === 0 && !profile.is_platform_admin && activeView !== 'protege' && activeView !== 'profile') return <Onboarding session={session} pendingPlan={pendingPlan} onSignOut={onSignOut} onCreated={(targetView) => { if (targetView) rememberOnboardingView(sessionStorage, session.user.id, targetView); window.location.reload(); }} onInviteAccept={() => { window.location.reload(); }} />;

  if (activeView === 'company-admin' && activeMembership) return <div className="app-shell"><AppSidebar userId={session.user.id} organizationId={activeOrgId} navItems={navItems} view={activeView} section={scaleSidebarSection} canAccessTax={canAccessTax} isOpen={sidebarOpen} onClose={closeSidebar} onNavigate={handleNav} onSignOut={onSignOut} canPublishNews={canPublishNews} /><main className="main-content admin-content"><header className="admin-mobile-topbar">{mobileMenu}<strong>{activeView === 'company-admin' ? 'Organização' : 'Plataforma'}</strong></header><ModuleErrorBoundary resetKey={activeView} onGoHome={() => handleNav('home')}><Suspense fallback={<p className="loading-text">Carregando organização…</p>}><CompanyAdminPanel session={session} activeOrg={activeMembership} onSwitchView={() => handleNav('home')} /></Suspense></ModuleErrorBoundary><Suspense fallback={null}><FloatingSupportCopilot activeView={activeView} onNavigate={handleNav} onStartTour={() => { setView('home'); setTourForceOpen(true); }} /></Suspense></main></div>;

  if (activeView === 'platform-admin' && profile?.is_platform_admin) return <div className="app-shell"><AppSidebar userId={session.user.id} organizationId={activeOrgId} navItems={navItems} view={activeView} section={scaleSidebarSection} canAccessTax={canAccessTax} isOpen={sidebarOpen} onClose={closeSidebar} onNavigate={handleNav} onSignOut={onSignOut} canPublishNews={canPublishNews} /><main className="main-content admin-content"><header className="admin-mobile-topbar">{mobileMenu}<strong>{activeView === 'company-admin' ? 'Organização' : 'Plataforma'}</strong></header><ModuleErrorBoundary resetKey={activeView} onGoHome={() => handleNav('home')}><Suspense fallback={<p className="loading-text">Carregando plataforma…</p>}><PlatformAdminPanel onSwitchView={() => handleNav('home')} /></Suspense></ModuleErrorBoundary></main></div>;

  return <div className="app-shell"><AppSidebar userId={session.user.id} organizationId={activeOrgId} navItems={navItems} view={activeView} section={scaleSidebarSection} canAccessTax={canAccessTax} isOpen={sidebarOpen} onClose={closeSidebar} onNavigate={handleNav} onSignOut={onSignOut} canPublishNews={canPublishNews} /><main className="main-content"><header className="topbar">{mobileMenu}{profile && profile.memberships.length > 1 && <select value={activeOrgId || ''} onChange={(e) => setActiveOrgId(e.target.value)} className="org-selector" aria-label="Selecionar organização"><option value="">Selecione...</option>{profile.memberships.map((m) => <option key={m.company_id} value={m.company_id}>{m.companies?.name || m.company_id}</option>)}</select>}<div data-tour="topbar-search"><WorkspaceSearch items={workspaceAreas(navItems, ['owner', 'admin', 'manager'].includes(activeMembership?.role))} onNavigate={handleNav} /></div><div className="topbar-spacer" /><div data-tour="topbar-radar"><Suspense fallback={null}><ScaleNewsSidebarWidget variant="topbar" canPublish={canPublishNews} /></Suspense></div><Button variant="ghost" data-tour="topbar-profile" className="profile-area personal-profile-trigger" aria-label="Abrir meu perfil" title="Meu perfil" onClick={() => handleNav('profile')}><span className="avatar">{(profile?.display_name || profile?.email || 'AT').slice(0, 2).toUpperCase()}</span><span className="personal-profile-topbar"><strong>{profile?.display_name || 'Minha conta'}</strong><small>{profile?.email || session.user.email}</small></span></Button></header>{!tokenLoading && activeView !== 'protege' && <LowBalanceAlert balance={tokenBalance} onNavigate={handleNav} />}{introModule && <Suspense fallback={null}><AlineOnboardingWizard key={`${session.user.id}-${introModule}-${activeOrgId || 'personal'}`} userId={session.user.id} companyId={activeOrgId || ''} moduleKey={introModule} defaultUserName={profile?.display_name || ''} defaultCompanyName={activeMembership?.companies?.name || ''} autoOpen={!sectionTarget} onNavigate={handleNav} onOpenChange={setOnboardingOpen} /></Suspense>}<ModuleErrorBoundary resetKey={`${activeView}-${activeOrgId}`} onGoHome={() => handleNav('home')}><Suspense fallback={<div className="module-shell py-8"><div className="h-24 animate-pulse rounded-2xl bg-muted/60" /></div>}>{activeView === 'home' && <HomeDashboard key={`${session.user.id}-${activeOrgId}`} profile={profile} userId={session.user.id} activeMembership={activeMembership} onNavigate={handleNav} enabledModuleKeys={enabledModuleKeys} tokenBalance={tokenBalance} tokenLoading={tokenLoading} pendingPlan={pendingPlan} onUsageChange={reloadTokens} onStartTour={() => setTourForceOpen(true)} />}{activeView === 'bolso' && <BolsoModule key={`${session.user.id}-${sectionTarget || 'home'}`} activeOrg={activeMembership} userId={session.user.id} initialSection={sectionTarget} />}{activeView === 'scale' && <ScaleModule key={`${activeOrgId}-${sectionTarget || 'overview'}`} activeOrg={activeMembership} initialSection={sectionTarget} navigationRequest={scaleNavigationRequest} onSectionChange={setScaleSidebarSection} userId={session.user.id} />}{activeView === 'nfse' && <NfseModule key={`${activeOrgId || session.user.id}-${sectionTarget || 'start'}`} companyId={activeOrgId || ''} companyName={activeMembership?.companies?.name || profile?.display_name || 'Minha empresa'} initialSection={sectionTarget} />}{activeView === 'protege' && <ProtegeModule key={`${session.user.id}-${sectionTarget || 'overview'}`} userId={session.user.id} {...(sectionTarget ? { initialSection: sectionTarget } : {})} />}{activeView === 'agents' && <AgentModule activeOrg={activeMembership} />}{activeView === 'support' && <SupportModule activeOrg={activeMembership} />}{activeView === 'profile' && <MinhaContaModule userId={session.user.id} email={session.user.email || profile?.email || ''} activeOrg={activeMembership} onNavigate={handleNav} onSaved={(name) => setProfile((previous) => ({ ...previous, display_name: name }))} onSignOut={onSignOut} />}{activeView === 'subscription' && <SubscriptionModule onNavigate={handleNav} />}{activeView === 'tokens' && <TokenBalanceModule onNavigate={handleNav} />}{activeView === 'whatsapp-test' && <WhatsAppTestScreen activeOrg={activeMembership} />}{activeView === 'whatsapp-inbox' && <div style={{ padding: '16px 20px', maxWidth: 1280, margin: '0 auto', width: '100%' }}><PlatformWhatsAppTab onNavigate={handleNav} /></div>}</Suspense></ModuleErrorBoundary><Suspense fallback={null}><AtentaiGuidedTour userId={session.user.id} forceOpen={tourForceOpen} suppressed={onboardingOpen} onClose={() => setTourForceOpen(false)} /><FloatingSupportCopilot activeView={activeView} onNavigate={handleNav} onStartTour={() => setTourForceOpen(true)} /></Suspense></main></div>;
}

function App() {
  const [session, setSession] = useState(undefined);
  const [standaloneAuth, setStandaloneAuth] = useState(() => window.location.pathname === '/' && new URLSearchParams(window.location.search).get('auth') === 'login');
  const [authMode, setAuthMode] = useState(() => standaloneAuth ? 'login' : null);
  const [pendingPlan, setPendingPlan] = useState(null);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => { if (mounted) setSession(data.session); }).catch(() => { if (mounted) setSession((current) => current === undefined ? null : current); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') { setPendingPlan(null); setAuthMode(null); setRecovering(false); }
      setSession(nextSession);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!session || !standaloneAuth) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    setStandaloneAuth(false);
    setAuthMode(null);
  }, [session, standaloneAuth]);

  async function handleSignOut() {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith('atentai:me:') || k.startsWith('atentai:onboarding:') || k.startsWith('atentai:post-onboarding:') || ['atentai-onboarding-draft', 'atentai-selected-plan', 'atentai-post-onboarding-view'].includes(k))) sessionStorage.removeItem(k);
      }
    } catch { /* ignore */ }
    await supabase.auth.signOut();
  }

  if (window.location.pathname === '/privacidade') return <PrivacyPage />;
  if (window.location.pathname === '/termos') return <TermsPage />;
  if (session === undefined) return <div className="loading-screen"><Brand compact /><p>Preparando seu espaço...</p></div>;
  if (session && recovering) return <PasswordUpdateScreen onDone={() => setRecovering(false)} />;
  if (!session && standaloneAuth) return <AuthPanel mode={authMode || 'login'} onModeChange={setAuthMode} plan={pendingPlan} standalone onAuthenticated={setSession} />;
  return <>{session ? <Suspense fallback={<div className="loading-screen"><Brand compact /><p>Carregando...</p></div>}><PrivateDashboard key={session.user.id} session={session} onSignOut={handleSignOut} pendingPlan={validOnboardingPlan(session.user.user_metadata?.onboarding_plan)} /></Suspense> : <><PublicSite onAuth={(mode, p) => { setAuthMode(mode); setPendingPlan(validOnboardingPlan(p)); }} />{authMode && <AuthPanel mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} plan={pendingPlan} onAuthenticated={setSession} />}</>}</>;
}

export default App;


