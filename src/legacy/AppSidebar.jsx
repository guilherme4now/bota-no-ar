import { useState } from 'react';
import Icon from './Icon';
import logoLight from '@/assets/atentai-logo-light.webp.asset.json';
import './app-sidebar.css';

export default function AppSidebar({ navItems, view, isOpen, onNavigate, onSignOut }) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside className={`sidebar ${isOpen ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar-brand">
        <div className="sidebar-logo-wrap">
          <img src={logoLight.url} alt="AtentAI" className="sidebar-logo-full" />
          <img src="/favicon.png" alt="" aria-hidden="true" className="sidebar-logo-icon" />
        </div>
        <button className="sidebar-toggle" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} aria-expanded={!collapsed}>
          <Icon name="menu" size={18} />
        </button>
      </div>
      <nav className="main-nav" aria-label="Navegação principal">
        {navItems.map((item) => (
          <button key={item.view} title={item.label} className={`nav-item ${view === item.view ? 'active' : ''}`} onClick={() => onNavigate(item.view)}>
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="nav-separator" />
      <nav className="utility-nav" aria-label="Ferramentas">
        <button className="nav-item" title="Sair" onClick={onSignOut}>
          <Icon name="logout" size={18} />
          <span>Sair</span>
        </button>
      </nav>
    </aside>
  );
}
