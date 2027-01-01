import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { readSidebarPreferences, sidebarPreferenceKey, writeSidebarPreferences } from '@/lib/sidebar-preferences';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import './app-sidebar.css';

export default function AppSidebar({ userId, organizationId, ...props }) {
  const preferenceKey = sidebarPreferenceKey(userId, organizationId);
  // Remount only the menu on a scope change; never carry a previous user's preference.
  return <SidebarContent key={preferenceKey || 'anonymous'} preferenceKey={preferenceKey} {...props} />;
}

function SidebarContent({ navItems, view, section, canAccessTax = false, isOpen, onClose, onNavigate, onSignOut, preferenceKey }) {
  const [preferences, setPreferences] = useState(() => readSidebarPreferences(preferenceKey));
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  const collapsed = preferences.collapsed && !mobile;
  const drawerOpen = mobile && isOpen;
  const sidebarRef = useRef(null);
  const closeRef = useRef(null);
  const groupId = useId();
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
      const items = [...(sidebarRef.current?.querySelectorAll('button:not([disabled])') || [])]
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
  const business = itemsFor(['scale', 'nfse']).flatMap((item) =>
    item.view === 'scale' && canAccessTax
      ? [item, { view: 'scale', section: 'fiscal', label: 'Reforma tributária', icon: 'calculator' }]
      : [item]);
  const groups = [
    { id: 'tools', title: 'Ferramentas', icon: 'spark', items: itemsFor(['agents', 'whatsapp-inbox']) },
    { id: 'account', title: 'Minha conta', icon: 'user', items: itemsFor(['profile', 'subscription', 'tokens']) },
    { id: 'admin', title: 'Administração', icon: 'building', items: itemsFor(['company-admin', 'platform-admin']) },
  ];
  const activeGroup = groups.find((group) => group.items.some((item) => item.view === view))?.id;
  // Active routes open automatically, but only explicit choices are remembered.
  useEffect(() => { setDismissedActiveRoute(null); }, [activeGroup, view]);

  const isCurrent = (item) => view === item.view &&
    (item.view !== 'scale' || (canAccessTax && section === 'fiscal' ? item.section === 'fiscal' : !item.section));

  const renderItem = (item) => (
    <Button
      key={item.section ? `${item.view}/${item.section}` : item.view}
      variant="ghost"
      title={item.label}
      aria-label={item.label}
      aria-current={isCurrent(item) ? 'page' : undefined}
      className={cn('nav-item', item.section && 'nav-subitem', isCurrent(item) && 'active')}
      onClick={() => item.section ? onNavigate(item.view, item.section) : onNavigate(item.view)}
    >
      <Icon name={item.icon} size={18} />
      <span className="nav-label">{item.label}</span>
    </Button>
  );

  const renderSection = (title, items) => items.length > 0 && (
    <section className="nav-section" aria-label={title}>
      <h2 className="nav-section-title">{title}</h2>
      {items.map(renderItem)}
    </section>
  );

  return (
    <>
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
        <Button
          variant="ghost"
          className="sidebar-toggle"
          hidden={mobile}
          tabIndex={mobile ? -1 : undefined}
          onClick={() => updatePreferences({ ...preferences, collapsed: !collapsed })}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </Button>
        <Button ref={closeRef} variant="ghost" className="sidebar-close" hidden={!mobile} tabIndex={!mobile ? -1 : undefined} onClick={onClose} aria-label="Fechar menu"><Icon name="x" size={22} /></Button>
      </div>

      <nav className="main-nav" aria-label="Navegação principal" data-tour="sidebar-nav">
        {itemsFor(['home']).map(renderItem)}
        {renderSection('Pessoal', personal)}
        {renderSection('Empresa', business)}
        <div className="nav-separator" />
        {groups.filter((group) => group.items.length > 0).map((group) => {
          const open = !collapsed && (preferences.groups[group.id] === true || (activeGroup === group.id && dismissedActiveRoute !== view));
          return (
            <div className="nav-disclosure" key={group.id}>
              <Button variant="ghost" className={cn('nav-item nav-group-toggle', activeGroup === group.id && 'group-active')}
                title={group.title} aria-label={group.title} aria-expanded={open}
                aria-controls={`${groupId}-${group.id}`}
                onClick={() => {
                  // Compact rail expands before showing a submenu so icons are never ambiguous.
                  const nextOpen = collapsed || !open;
                  if (activeGroup === group.id) setDismissedActiveRoute(nextOpen ? null : view);
                  updatePreferences({
                    collapsed: collapsed ? false : preferences.collapsed,
                    groups: { ...preferences.groups, [group.id]: nextOpen },
                  });
                }}>
                <Icon name={group.icon} size={18} />
                <span className="nav-label">{group.title}</span>
                <span className={cn('nav-chevron', open && 'is-expanded')}><Icon name="arrow" size={15} /></span>
              </Button>
              <div id={`${groupId}-${group.id}`} className="nav-group-items" hidden={!open}>
                {open && group.items.map(renderItem)}
              </div>
            </div>
          );
        })}
      </nav>

      <nav className="utility-nav sidebar-footer" aria-label="Ajuda e saída">
        {itemsFor(['support']).map(renderItem)}
        <Button variant="ghost" className="nav-item" title="Sair" aria-label="Sair" onClick={onSignOut}>
          <Icon name="logout" size={18} />
          <span className="nav-label">Sair</span>
        </Button>
      </nav>
    </aside>
    </>
  );
}
