import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import './app-sidebar.css';

export default function AppSidebar({ navItems, view, section, canAccessTax = false, isOpen, onClose, onNavigate, onSignOut }) {
  const [collapsed, setCollapsed] = useState(false);
  const sidebarRef = useRef(null);
  const closeRef = useRef(null);
  useEffect(() => {
    if (!isOpen || !window.matchMedia('(max-width: 800px)').matches) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const items = [...(sidebarRef.current?.querySelectorAll('button:not([disabled])') || [])].filter(el => el.getClientRects().length);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    const media = window.matchMedia('(max-width: 800px)');
    const onResize = (event) => { if (!event.matches) onClose(); };
    media.addEventListener('change', onResize);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      media.removeEventListener('change', onResize);
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isOpen, onClose]);

  const groupId = useId();
  const [expanded, setExpanded] = useState({});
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
  useEffect(() => {
    if (activeGroup) setExpanded((previous) => ({ ...previous, [activeGroup]: true }));
  }, [activeGroup, view]);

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
    {isOpen && <button type="button" className="sidebar-backdrop" aria-label="Fechar navegação" tabIndex={-1} onClick={onClose} />}
    <aside id="workspace-sidebar" ref={sidebarRef} className={cn('sidebar', isOpen && 'is-open', collapsed && 'is-collapsed')}>
      <div className="sidebar-brand">
        <div className="sidebar-logo-wrap">
          <img src={logoLight.url} alt="Atentai" className="sidebar-logo-full" />
          <img src="/favicon.png" alt="" aria-hidden="true" className="sidebar-logo-icon" />
        </div>
        <Button
          variant="ghost"
          className="sidebar-toggle"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!collapsed}
        >
          <Icon name="menu" size={18} />
        </Button>
        <Button ref={closeRef} variant="ghost" className="sidebar-close" onClick={onClose} aria-label="Fechar menu"><Icon name="x" size={22} /></Button>
      </div>

      <nav className="main-nav" aria-label="Navegação principal" data-tour="sidebar-nav">
        {itemsFor(['home']).map(renderItem)}
        {renderSection('Pessoal', personal)}
        {renderSection('Empresa', business)}
        <div className="nav-separator" />
        {groups.filter((group) => group.items.length > 0).map((group) => {
          const open = expanded[group.id] ?? activeGroup === group.id;
          return (
            <div className="nav-disclosure" key={group.id}>
              <Button variant="ghost" className={cn('nav-item nav-group-toggle', activeGroup === group.id && 'group-active')}
                title={group.title} aria-label={group.title} aria-expanded={open}
                aria-controls={`${groupId}-${group.id}`}
                onClick={() => setExpanded((previous) => ({ ...previous, [group.id]: !open }))}>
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
