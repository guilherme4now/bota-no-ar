import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import { ScaleNewsSidebarWidget } from '@/components/ScaleNewsSidebarWidget';
import './app-sidebar.css';

export default function AppSidebar({ navItems, view, isOpen, onNavigate, onSignOut, canPublishNews = false }) {
  const [collapsed, setCollapsed] = useState(false);

  const primaryOrder = ['home', 'bolso', 'scale', 'protege', 'whatsapp-inbox'];
  const accountOrder = ['profile', 'company-admin', 'platform-admin'];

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
    <aside className={cn('sidebar', isOpen && 'is-open', collapsed && 'is-collapsed')}>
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
      </div>

      <nav className="main-nav" aria-label="Navegação principal">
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

      <ScaleNewsSidebarWidget collapsed={collapsed} canPublish={canPublishNews} />
    </aside>
  );
}
