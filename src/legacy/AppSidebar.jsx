import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ContextTooltip } from '@/components/ui/context-tooltip';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { PanelLeftClose, PanelLeftOpen, Search, ChevronsUpDown, X } from 'lucide-react';
import { readSidebarPreferences, sidebarPreferenceKey, writeSidebarPreferences } from '@/lib/sidebar-preferences';
import { workspaceAreas } from '@/lib/module-destinations';
import { searchWorkspace } from '@/lib/workspace-search';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import './app-sidebar.css';

const navDescriptions = {
  home: 'Veja os atalhos e novidades da sua conta.',
  bolso: 'Registre gastos, receitas e acompanhe seu orçamento.',
  protege: 'Organize seus bens, seguros e contatos de emergência.',
  scale: 'Planeje turnos, folgas e cobertura da equipe.',
  fiscal: 'Consulte orientações e fontes sobre a reforma tributária.',
  nfse: 'Prepare e acompanhe suas notas de serviço.',
  agents: 'Converse com os assistentes disponíveis.',
  'whatsapp-inbox': 'Acompanhe as conversas dos canais autorizados.',
  support: 'Encontre ajuda para usar o Atentaí.',
  profile: 'Atualize seus dados pessoais.',
  subscription: 'Confira seu plano e os recursos disponíveis.',
  tokens: 'Acompanhe seu saldo e as opções de recarga.',
  'company-admin': 'Gerencie usuários e configurações da organização.',
  'platform-admin': 'Acesse a administração global do Atentaí.',
};

export default function AppSidebar({ userId, organizationId, ...props }) {
  const preferenceKey = sidebarPreferenceKey(userId, organizationId);
  // Remount only the menu on a scope change; never carry a previous user's preference.
  return <SidebarContent key={preferenceKey || 'anonymous'} preferenceKey={preferenceKey} organizationId={organizationId} {...props} />;
}

function SidebarContent({ navItems, view, section, canAccessTax = false, isOpen, onClose, onNavigate, onSignOut, preferenceKey, organizationId, organizations = [], onSwitchOrganization, displayName, accountRole }) {
  const [preferences, setPreferences] = useState(() => readSidebarPreferences(preferenceKey));
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  const collapsed = preferences.collapsed && !mobile;
  const drawerOpen = mobile && isOpen;
  const sidebarRef = useRef(null);
  const closeRef = useRef(null);
  const groupId = useId();
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const organizationName = organizations.find(item => item.id === organizationId)?.name;
  const displayAccount = displayName || 'Minha conta';
  const initials = displayAccount.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'AT';
  const results = searchWorkspace(workspaceAreas(navItems.filter(item => item.view !== 'whatsapp-test'), canAccessTax), query);
  const selectResult = (item) => {
    setQuery('');
    if (item.section) onNavigate(item.view, item.section);
    else onNavigate(item.view);
  };
  const [dismissedActiveRoute, setDismissedActiveRoute] = useState(null);

  function updatePreferences(next) {
    setPreferences(next);
    writeSidebarPreferences(preferenceKey, next);
  }

  useEffect(() => {
    const media = window.matchMedia('(max-width: 800px)');
    const onResize = (event) => setMobile(event.matches);
    media.addEventListener('change', onResize);
    return () => media.removeEventListener('change', onResize);
  }, []);

  useEffect(() => {
    if (!mobile && isOpen) onClose();
  }, [mobile, isOpen, onClose]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const main = sidebarRef.current?.parentElement?.querySelector(':scope > main');
    const wasInert = main?.hasAttribute('inert');
    document.body.style.overflow = 'hidden';
    main?.setAttribute('inert', '');
    closeRef.current?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...(sidebarRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]') || [])]
        .filter(el => el.getClientRects().length);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const outside = !sidebarRef.current?.contains(document.activeElement);
      if (event.shiftKey && (outside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (outside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      if (main && !wasInert) main.removeAttribute('inert');
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.closest("[inert]")) previousFocus.focus();
    };
  }, [drawerOpen, onClose]);

  const itemsFor = (keys) => keys.map((key) => navItems.find((item) => item.view === key)).filter(Boolean);
  const personal = itemsFor(['bolso', 'protege']);
  const business = [...itemsFor(['scale', 'nfse']), ...(canAccessTax && itemsFor(['scale']).length
    ? [{ view: 'scale', section: 'fiscal', label: 'Reforma tributária', icon: 'calculator' }] : [])];
  const tools = itemsFor(['agents', 'whatsapp-inbox']);
  const groups = [
    { id: 'account', title: 'Minha conta', icon: 'user', items: itemsFor(['profile', 'subscription', 'tokens']) },
    { id: 'admin', title: 'Administração', icon: 'building', items: itemsFor(['company-admin', 'platform-admin']) },
  ];
  const activeGroup = groups.find((group) => group.items.some((item) => item.view === view))?.id;
  // Active routes open automatically, but only explicit choices are remembered.
  useEffect(() => { setDismissedActiveRoute(null); }, [activeGroup, view]);

  const isCurrent = (item) => view === item.view &&
    (item.view !== 'scale' || (canAccessTax && section === 'fiscal' ? item.section === 'fiscal' : !item.section));

  const renderItem = (item) => (
    <ContextTooltip key={item.section ? `${item.view}/${item.section}` : item.view}
      title={item.label} description={navDescriptions[item.section || item.view] || 'Abra esta área do Atentaí.'} enabled={!mobile} side="right">
    <Button
      variant="ghost"
      aria-label={item.label}
      aria-current={isCurrent(item) ? 'page' : undefined}
      className={cn('nav-item', item.section && 'nav-subitem', isCurrent(item) && 'active')}
      onClick={() => item.section ? onNavigate(item.view, item.section) : onNavigate(item.view)}
    >
      <Icon name={item.icon} size={18} />
      <span className="nav-label">{item.label}</span>
    </Button>
    </ContextTooltip>
  );

  const renderSection = (title, items) => items.length > 0 && (
    <section className="nav-section" aria-label={title}>
      <h2 className="nav-section-title">{title}</h2>
      {items.map(renderItem)}
    </section>
  );

  const renderGroup = (group) => {
    const account = group.id === 'account';
    const open = !collapsed && (preferences.groups[group.id] === true || (activeGroup === group.id && dismissedActiveRoute !== view));
    return (
      <div className={cn('nav-disclosure', account && 'sidebar-account')} key={group.id}>
        <ContextTooltip title={group.title} description={account ? 'Perfil, assinatura, saldo e saída da conta.' : 'Acesse as áreas de gestão autorizadas.'} enabled={!mobile} side="right">
        <Button variant="ghost" className={cn('nav-item nav-group-toggle', account && 'sidebar-account-trigger', activeGroup === group.id && 'group-active')}
          aria-label={group.title} aria-expanded={open}
          aria-controls={`${groupId}-${group.id}`} data-tour={account ? 'sidebar-profile' : undefined}
          onClick={() => {
            const nextOpen = collapsed || !open;
            if (activeGroup === group.id) setDismissedActiveRoute(nextOpen ? null : view);
            updatePreferences({ collapsed: collapsed ? false : preferences.collapsed, groups: { ...preferences.groups, [group.id]: nextOpen } });
          }}>
          {account ? <span className="sidebar-account-avatar" aria-hidden="true">{initials}</span> : <Icon name={group.icon} size={18} />}
          {account ? <span className="nav-label sidebar-account-copy"><strong>{displayAccount}</strong>{accountRole && <small>{accountRole}</small>}</span> : <span className="nav-label">{group.title}</span>}
          <span className={cn('nav-chevron', open && 'is-expanded')}><Icon name="arrow" size={15} /></span>
        </Button>
        </ContextTooltip>
        <div id={`${groupId}-${group.id}`} className="nav-group-items" hidden={!open}>
          {open && group.items.map(renderItem)}
          {open && account && <Button variant="ghost" className="nav-item sidebar-signout" aria-label="Sair" onClick={onSignOut}><Icon name="logout" size={18} /><span className="nav-label">Sair</span></Button>}
        </div>
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={120}>
    {drawerOpen && <button type="button" className="sidebar-backdrop" aria-label="Fechar navegação" tabIndex={-1} onClick={onClose} />}
    <aside id="workspace-sidebar" ref={sidebarRef}
      role={drawerOpen ? 'dialog' : undefined}
      aria-label={drawerOpen ? 'Menu de navegação' : 'Menu do Atentaí'}
      aria-modal={drawerOpen ? true : undefined}
      aria-hidden={mobile && !isOpen ? true : undefined}
      inert={mobile && !isOpen ? true : undefined}
      className={cn('sidebar', drawerOpen && 'is-open', collapsed && 'is-collapsed')}>
      <div className="sidebar-brand">
        <div className="sidebar-logo-wrap">
          <img src={logoLight.url} alt="Atentai" className="sidebar-logo-full" />
          <img src="/favicon.png" alt="" aria-hidden="true" className="sidebar-logo-icon" />
        </div>
        <ContextTooltip title={collapsed ? 'Expandir menu' : 'Recolher menu'} description={collapsed ? 'Mostre os nomes e grupos do menu.' : 'Libere espaço mantendo os atalhos disponíveis.'} enabled={!mobile} side="right">
        <Button
          variant="ghost"
          className="sidebar-toggle"
          hidden={mobile}
          tabIndex={mobile ? -1 : undefined}
          onClick={() => updatePreferences({ ...preferences, collapsed: !collapsed })}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </Button>
        </ContextTooltip>
        <Button ref={closeRef} variant="ghost" className="sidebar-close" hidden={!mobile} tabIndex={!mobile ? -1 : undefined} onClick={onClose} aria-label="Fechar menu"><Icon name="x" size={22} /></Button>
      </div>

      <div className="sidebar-context">
        {collapsed ? <ContextTooltip title="Organização ativa" description="Expanda para conferir ou trocar a organização." side="right"><Button variant="ghost" className="nav-item" aria-label="Expandir organização" onClick={() => updatePreferences({ ...preferences, collapsed: false })}><Icon name="building" size={18} /></Button></ContextTooltip> :
          <div className="sidebar-org-card">
            <span className="sidebar-org-icon"><Icon name="building" size={19} /></span>
            <span className="sidebar-org-copy"><small>{organizationName ? 'Organização ativa' : 'Seu espaço'}</small><strong title={organizationName || 'Atentaí'}>{organizationName || 'Atentaí'}</strong></span>
            {organizations.length > 1 && onSwitchOrganization && <><ChevronsUpDown size={16} aria-hidden="true" /><select aria-label="Selecionar organização" value={organizationId || ''} onChange={event => onSwitchOrganization(event.target.value)}>
              {!organizationId && <option value="" disabled>Selecione...</option>}
              {organizations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></>}
          </div>}
        {collapsed ? <ContextTooltip title="Buscar no Atentaí" description="Encontre rapidamente as áreas disponíveis na sua conta." side="right"><Button variant="ghost" className="nav-item" data-tour="sidebar-search" aria-label="Buscar no Atentaí" onClick={() => { updatePreferences({ ...preferences, collapsed: false }); requestAnimationFrame(() => searchRef.current?.focus()); }}><Search size={18} /></Button></ContextTooltip> :
          <div className="sidebar-search" data-tour="sidebar-search">
            <Search size={17} aria-hidden="true" />
            <input ref={searchRef} aria-label="Buscar áreas do Atentai" placeholder="Buscar no Atentaí" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && results.length) { event.preventDefault(); selectResult(results[0]); } if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery(''); } }} />
            {query && <button type="button" aria-label="Limpar busca" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X size={15} /></button>}
          </div>}
      </div>
      <nav className="main-nav" aria-label="Navegação principal" data-tour="sidebar-nav">
        {query.trim() && !collapsed ? <section className="nav-section" aria-label="Resultados da busca"><h2 className="nav-section-title">Resultados</h2>
          {results.length ? results.map(item => <Button key={`${item.view}-${item.section || ''}`} variant="ghost" className="nav-item" onClick={() => selectResult(item)}><Search size={16} /><span className="nav-label">{item.label}</span></Button>) : <p className="sidebar-empty" role="status">Nenhuma área encontrada.</p>}
        </section> : <>
          {itemsFor(['home']).map(renderItem)}
          {renderSection('Pessoal', personal)}
          {renderSection('Empresa', business)}
          {renderSection('Ferramentas', tools)}
          {groups.filter(group => group.id === 'admin' && group.items.length > 0).map(renderGroup)}
        </>}
      </nav>

      <nav className="utility-nav sidebar-footer" aria-label="Ajuda e conta">
        {itemsFor(['support']).map(renderItem)}
        {renderGroup(groups[0])}
      </nav>
    </aside>
    </TooltipProvider>
  );
}
