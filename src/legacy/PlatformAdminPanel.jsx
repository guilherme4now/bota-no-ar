import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './lib/api';
import Icon from './Icon';
import PlatformUsersTab from './PlatformUsersTab';
import PlatformTokensTab from './PlatformTokensTab';
import PlatformWhatsAppTab from './PlatformWhatsAppTab';
import PlatformAiProvidersTab from './PlatformAiProvidersTab';
import PlatformIntegrations from './PlatformIntegrations';
import PlatformRevenueTab from './PlatformRevenueTab';
import PlatformSupportTab from './PlatformSupportTab';
import PlatformProtegeTab from './PlatformProtegeTab';
import PlatformCommercialTab from './PlatformCommercialTab';

const tabLabels = { commercial: 'Planos e Promoções', revenue: 'Receita e operação', integrations: 'Integrações', ai: 'IAs & Modelos', support: 'Suporte', whatsapp: 'WhatsApp', protege: 'Protege', users: 'Usuários', tokens: 'Tokens', organizations: 'Organizações', errors: 'Erros', audit: 'Auditoria' };

const groups = [
  {key:'overview',label:'Visão geral',tabs:['revenue']},
  {key:'commercial',label:'Comercial',tabs:['commercial','tokens']},
  {key:'customers',label:'Clientes',tabs:['users','organizations']},
  {key:'operations',label:'Operação',tabs:['integrations','ai','whatsapp','protege','support']},
  {key:'security',label:'Segurança',tabs:['errors','audit']},
];

export default function PlatformAdminPanel({ onSwitchView, onCommercialDirtyChange }) {
  const [tab, setTab] = useState('revenue');
  const [commercialVisited, setCommercialVisited] = useState(false);
  const chooseTab=(next)=>{if(next==='commercial')setCommercialVisited(true);setTab(next);};
  const group=groups.find(g=>g.tabs.includes(tab))||groups[0];
  return <div className="admin-panel">
    <div className="admin-header"><div><span className="admin-breadcrumb">Admin Global</span><h2>Administração do Atentaí</h2></div><button className="secondary-cta" onClick={onSwitchView}>Voltar ao painel</button></div>
    <nav aria-label="Áreas de administração" className="flex flex-wrap gap-2 mb-3 border-b border-border pb-3">{groups.map(g=><button type="button" key={g.key} aria-pressed={group.key===g.key} className={`rounded-lg px-4 py-2 text-sm font-medium ${group.key===g.key?'bg-primary text-primary-foreground':'border border-border text-foreground hover:bg-muted'}`} onClick={()=>chooseTab(g.tabs[0])}>{g.label}</button>)}</nav>
    {group.tabs.length>1&&<nav aria-label={group.label} className="flex flex-wrap gap-2 pb-4">{group.tabs.map(t=><button type="button" key={t} aria-pressed={tab===t} className={`px-3 py-1.5 rounded-md text-sm ${tab===t?'bg-primary/10 text-primary font-semibold':'text-muted-foreground hover:bg-muted'}`} onClick={()=>chooseTab(t)}>{tabLabels[t]}</button>)}</nav>}
    {commercialVisited&&<div hidden={tab!=='commercial'}><PlatformCommercialTab onDirtyChange={onCommercialDirtyChange}/></div>}
    {tab==='revenue'&&<PlatformRevenueTab/>}
    {tab==='integrations'&&<PlatformIntegrations/>}
    {tab==='ai'&&<PlatformAiProvidersTab/>}
    {tab==='support'&&<PlatformSupportTab/>}
    {tab==='whatsapp'&&<PlatformWhatsAppTab/>}
    {tab==='protege'&&<PlatformProtegeTab/>}
    {tab==='users'&&<PlatformUsersTab/>}
    {tab==='tokens'&&<PlatformTokensTab/>}
    {tab==='organizations'&&<OrganizationsTab/>}
    {tab==='errors'&&<ErrorsTab/>}
    {tab==='audit'&&<AuditTab/>}
  </div>;
}

function useAdminList(path, errorMessage) {
  const [items, setItems] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiFetch(path);
      if (!res.ok) throw new Error();
      const body = await res.json();
      if (!Array.isArray(body?.data)) throw new Error();
      setItems(body.data);
    } catch { setError(errorMessage); setItems([]); }
    finally { setLoading(false); }
  }, [path, errorMessage]);

  useEffect(() => { load(); }, [load]);
  return { items, loading, error, reload: load };
}

function OrganizationsTab() {
  const { items: orgs, loading, error, reload } = useAdminList('/platform/organizations', 'Não foi possível carregar as organizações.');
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [actionError, setActionError] = useState('');

  async function handleSuspend(org) {
    const suspend = org.status !== 'suspended';
    if (suspend && !suspendReason.trim()) { setActionError('Informe o motivo.'); return; }
    setActionError('');
    try {
      const res = await apiFetch('/platform/suspend', { method: 'POST', body: JSON.stringify({ company_id: org.id, reason: suspendReason.trim(), suspend }) });
      if (!res.ok) throw new Error();
      setSuspendReason(''); setSuspendTarget(null); reload();
    } catch { setActionError('Não foi possível alterar o status.'); }
  }

  return <div className="admin-section">{(error || actionError) && <div className="auth-error" style={{ marginBottom: 16 }}>{error || actionError}</div>}{loading && <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>}<div className="admin-list">{orgs?.map((org) => <div key={org.id} className="admin-row"><div><span className="row-title">{org.name}</span><span className="row-sub">{org.status === 'suspended' ? 'Suspensa' : 'Ativa'} · {new Date(org.created_at).toLocaleDateString('pt-BR')}</span></div>{suspendTarget === org.id ? <div className="suspend-form"><input value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} placeholder="Motivo (obrigatório para suspender)" /><button className="auth-submit" style={{ width: 'auto', padding: '0 12px', fontSize: 11 }} onClick={() => handleSuspend(org)}>{org.status === 'suspended' ? 'Reativar' : 'Suspender'}</button><button className="icon-btn" onClick={() => { setSuspendTarget(null); setSuspendReason(''); }}><Icon name="x" size={16} /></button></div> : <button className={`toggle-btn ${org.status === 'suspended' ? '' : 'on'}`} onClick={() => setSuspendTarget(org.id)}>{org.status === 'suspended' ? 'Suspensa' : 'Ativa'}</button>}</div>)}{orgs?.length === 0 && !error && <p className="empty-state">Nenhuma organização encontrada.</p>}</div></div>;
}

function ErrorsTab() {
  const { items, loading, error, reload } = useAdminList('/platform/errors', 'Não foi possível carregar os erros.');

  return <div className="admin-section"><div className="admin-header" style={{ marginBottom: 12 }}><h3>Erros recentes do WhatsApp</h3><button className="secondary-cta" style={{ borderRadius: 10, padding: '8px 14px', fontSize: 11 }} onClick={reload}>Atualizar</button></div>{error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}{loading && <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>}<div className="admin-list">{items?.map((ev) => <div key={ev.id} className="admin-row"><div><span className="row-title">{ev.event_type}{ev.instance_name ? ` · ${ev.instance_name}` : ''}</span><span className="row-sub">{ev.error_message || 'Sem detalhes'} · {new Date(ev.created_at).toLocaleString('pt-BR')}</span></div></div>)}{items?.length === 0 && !error && <p className="empty-state">Nenhum erro registrado.</p>}</div></div>;
}

function AuditTab() {
  const { items, loading, error } = useAdminList('/platform/audit', 'Não foi possível carregar a auditoria.');

  return <div className="admin-section">{error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}{loading && <p style={{ color: '#b7ccdb', fontSize: 13 }}>Carregando...</p>}<div className="admin-list">{items?.map((ev) => <div key={ev.id} className="admin-row"><div><span className="row-title">{ev.event_type.replace(/_/g, ' ')}</span><span className="row-sub">{new Date(ev.created_at).toLocaleString('pt-BR')}</span></div></div>)}{items?.length === 0 && !error && <p className="empty-state">Nenhum evento.</p>}</div></div>;
}
