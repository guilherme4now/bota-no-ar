import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import './app-sidebar.css';

export default function AppSidebar({ navItems, view, isOpen, onClose, onNavigate, onSignOut }) {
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

  const primaryOrder = ['home', 'bolso', 'scale', 'protege', 'nfse', 'whatsapp-inbox', 'agents', 'support'];
  const accountOrder = ['profile', 'subscription', 'tokens', 'company-admin', 'platform-admin'];

  const primary = primaryOrder
    .map((key) => navItems.find((item) => item.view === key))
    .filter(Boolean);

  const account = accountOrder
    .map((key) => navItems.find((item) => item.view === key))
    .filter(Boolean);

  const renderItem = (item) => (
    <Button
      key={item.view}
      variant="ghost"
      title={item.label}
      aria-current={view === item.view ? 'page' : undefined}
      className={cn('nav-item', view === item.view && 'active')}
      onClick={() => onNavigate(item.view)}
    >
      <Icon name={item.icon} size={18} />
      <span>{item.label}</span>
    </Button>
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
        {primary.map(renderItem)}
      </nav>

      <div className="nav-separator" />

      <nav className="utility-nav" aria-label="Minha conta e gestão">
        {account.map(renderItem)}
        <Button variant="ghost" className="nav-item" title="Sair" onClick={onSignOut}>
          <Icon name="logout" size={18} />
          <span>Sair</span>
        </Button>
      </nav>
    </aside>
    </>
  );
}
