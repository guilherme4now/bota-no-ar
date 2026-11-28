import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Building2, CalendarDays, History, Layers, Mail, Plus, Search, ShieldCheck, Trash2, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';

const ROLE_LABELS: Record<string, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  manager: 'Gestor',
  employee: 'Funcionário',
};

export default function CompanyAdminPanel({
  activeOrg,
  onSwitchView,
}: {
  session?: unknown;
  activeOrg: { company_id: string; company_name?: string; companies?: { name?: string }; role?: string };
  onSwitchView: () => void;
}) {
  const [tab, setTab] = useState<'members' | 'invites' | 'modules' | 'units' | 'audit'>('members');
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [modules, setModules] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('manager');
  const [unitName, setUnitName] = useState('');

  const isAdmin = activeOrg?.role === 'owner' || activeOrg?.role === 'admin';
  const companyId = activeOrg?.company_id;
  const orgName = activeOrg?.companies?.name || activeOrg?.company_name || 'Minha Organização';

  const loadData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setActionError('');
    try {
      const [membersRes, invitesRes, modulesRes, unitsRes, auditRes] = await Promise.all([
        apiFetch(`/org/members?company_id=${companyId}`),
        apiFetch(`/org/invites?company_id=${companyId}`),
        apiFetch(`/org/modules?company_id=${companyId}`),
        apiFetch(`/org/units?company_id=${companyId}`),
        apiFetch(`/org/audit?company_id=${companyId}`),
      ]);
      if (membersRes.ok) setMembers((await membersRes.json()).data || []);
      if (invitesRes.ok) setInvites((await invitesRes.json()).data || []);
      if (modulesRes.ok) setModules((await modulesRes.json()).data || []);
      if (unitsRes.ok) setUnits((await unitsRes.json()).data || []);
      if (auditRes.ok) setAudit((await auditRes.json()).data || []);
    } catch {
      setActionError('Não foi possível carregar os dados da organização.');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleInvite(event: FormEvent) {
    event.preventDefault();
    setActionError('');
    setActionNotice('');
    try {
      const res = await apiFetch('/org/invites', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, email: inviteEmail.trim(), role: inviteRole }),
      });
      if (!res.ok) throw new Error();
      setInviteEmail('');
      setActionNotice('Convite enviado com sucesso!');
      void loadData();
    } catch {
      setActionError('Não foi possível enviar o convite.');
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!confirm('Revogar este convite?')) return;
    setActionError('');
    try {
      const res = await apiFetch('/org/invites/revoke', { method: 'POST', body: JSON.stringify({ invite_id: inviteId }) });
      if (!res.ok) throw new Error();
      void loadData();
    } catch {
      setActionError('Não foi possível revogar o convite.');
    }
  }

  async function handleRoleChange(memberId: string, newRole: string) {
    setActionError('');
    try {
      const res = await apiFetch('/org/members/role', { method: 'POST', body: JSON.stringify({ member_id: memberId, new_role: newRole }) });
      if (!res.ok) throw new Error();
      setActionNotice('Papel atualizado.');
      void loadData();
    } catch {
      setActionError('Não foi possível alterar o papel.');
    }
  }

  async function handleRemoveMember(memberId: string) {
    if (!confirm('Remover este membro da organização?')) return;
    setActionError('');
    try {
      const res = await apiFetch('/org/members/remove', { method: 'POST', body: JSON.stringify({ member_id: memberId }) });
      if (!res.ok) throw new Error();
      void loadData();
    } catch {
      setActionError('Não foi possível remover o membro.');
    }
  }

  async function handleToggleModule(moduleKey: string, enabled: boolean) {
    setActionError('');
    try {
      const res = await apiFetch('/org/modules', { method: 'POST', body: JSON.stringify({ company_id: companyId, module_key: moduleKey, enabled }) });
      if (!res.ok) throw new Error();
      setActionNotice(`Módulo ${enabled ? 'habilitado' : 'desabilitado'}.`);
      void loadData();
    } catch {
      setActionError('Não foi possível alterar o módulo.');
    }
  }

  async function handleCreateUnit(event: FormEvent) {
    event.preventDefault();
    if (!unitName.trim()) return;
    setActionError('');
    try {
      const res = await apiFetch('/org/units', { method: 'POST', body: JSON.stringify({ company_id: companyId, name: unitName.trim() }) });
      if (!res.ok) throw new Error();
      setUnitName('');
      setActionNotice('Nova unidade criada com sucesso!');
      void loadData();
    } catch {
      setActionError('Não foi possível criar a unidade.');
    }
  }

  const pendingInvites = invites.filter((i) => !i.accepted_at && new Date(i.expires_at) >= new Date()).length;
  const enabledModulesCount = modules.filter((m) => m.enabled).length;
  const filteredMembers = members.filter((m) =>
    `${ROLE_LABELS[m.role] || m.role} ${m.user_id || ''}`.toLowerCase().includes(memberSearch.trim().toLowerCase()),
  );

  return (
    <div className="module-shell space-y-5">
      <div className="module-header">
        <div>
          <span className="module-kicker">Gestão empresarial</span>
          <h2>{orgName}</h2>
        </div>
        <Button variant="outline" size="sm" onClick={onSwitchView}>
          Voltar ao painel
        </Button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5 text-primary" /> Membros</span>
          <strong className="mt-1 block text-2xl font-bold text-foreground">{members.length}</strong>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Mail className="h-3.5 w-3.5 text-primary" /> Convites ativos</span>
          <strong className="mt-1 block text-2xl font-bold text-foreground">{pendingInvites}</strong>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Building2 className="h-3.5 w-3.5 text-primary" /> Unidades</span>
          <strong className="mt-1 block text-2xl font-bold text-foreground">{units.length}</strong>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Layers className="h-3.5 w-3.5 text-primary" /> Módulos ativos</span>
          <strong className="mt-1 block text-2xl font-bold text-foreground">{enabledModulesCount}</strong>
        </div>
      </div>

      {!isAdmin && (
        <div className="auth-error">Você não tem permissão administrativa nesta organização. Visualização somente leitura.</div>
      )}
      {actionError && <div className="auth-error">{actionError}</div>}
      {actionNotice && <div className="auth-message">{actionNotice}</div>}

      {/* Tabs */}
      <nav className="admin-tabs">
        {[
          ['members', 'Membros'],
          ['invites', 'Convites'],
          ['units', 'Unidades / Filiais'],
          ['modules', 'Módulos'],
          ['audit', 'Auditoria'],
        ].map(([key, label]) => (
          <button key={key} type="button" className={`admin-tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key as typeof tab)}>
            {label}
          </button>
        ))}
      </nav>

      {loading && <p className="loading-text">Carregando organização…</p>}

      {/* MEMBROS */}
      {tab === 'members' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Filtrar por papel ou ID…"
              className="w-full bg-transparent text-xs text-foreground outline-none"
            />
          </div>
          <div className="space-y-2">
            {filteredMembers.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {(ROLE_LABELS[m.role] || 'M').slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <strong className="block text-sm text-foreground">{ROLE_LABELS[m.role] || m.role}</strong>
                    <span className="text-xs text-muted-foreground">ID: {String(m.user_id || '').slice(0, 12)}…</span>
                  </div>
                </div>
                {isAdmin && m.role !== 'owner' && (
                  <div className="flex items-center gap-2">
                    <select value={m.role} onChange={(e) => void handleRoleChange(m.id, e.target.value)} className="admin-select text-xs">
                      <option value="admin">Administrador</option>
                      <option value="manager">Gestor</option>
                      <option value="employee">Funcionário</option>
                    </select>
                    <Button variant="ghost" size="icon" onClick={() => void handleRemoveMember(m.id)} title="Remover membro">
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {filteredMembers.length === 0 && <p className="empty-state">Nenhum membro encontrado.</p>}
          </div>
        </div>
      )}

      {/* CONVITES */}
      {tab === 'invites' && (
        <div className="space-y-4">
          {isAdmin && (
            <form onSubmit={(e) => void handleInvite(e)} className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_160px_auto]">
              <input
                required
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="E-mail do gestor ou colaborador"
                className="h-10 rounded-lg border border-border bg-background px-3 text-xs"
              />
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="admin-select text-xs">
                <option value="admin">Administrador</option>
                <option value="manager">Gestor</option>
                <option value="employee">Funcionário</option>
              </select>
              <Button type="submit">
                <Plus className="h-4 w-4" /> Convidar
              </Button>
            </form>
          )}
          <div className="space-y-2">
            {invites.map((inv) => {
              const status = inv.accepted_at ? 'Aceito' : new Date(inv.expires_at) < new Date() ? 'Expirado' : 'Pendente';
              return (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3.5">
                  <div>
                    <strong className="block text-sm text-foreground">{inv.email}</strong>
                    <span className="text-xs text-muted-foreground">{ROLE_LABELS[inv.role] || inv.role} · {status}</span>
                  </div>
                  {!inv.accepted_at && isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => void handleRevokeInvite(inv.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-destructive" /> Revogar
                    </Button>
                  )}
                </div>
              );
            })}
            {invites.length === 0 && <p className="empty-state">Nenhum convite enviado ainda.</p>}
          </div>
        </div>
      )}

      {/* UNIDADES */}
      {tab === 'units' && (
        <div className="space-y-4">
          {isAdmin && (
            <form onSubmit={(e) => void handleCreateUnit(e)} className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-4">
              <input
                required
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="Nome da unidade ou filial (ex.: Loja Centro, Filial Sul)"
                className="h-10 flex-1 min-w-[200px] rounded-lg border border-border bg-background px-3 text-xs"
              />
              <Button type="submit">
                <Plus className="h-4 w-4" /> Criar unidade
              </Button>
            </form>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {units.map((u) => (
              <div key={u.id} className="rounded-xl border border-border bg-card p-4 space-y-1">
                <strong className="flex items-center gap-2 text-sm text-foreground">
                  <Building2 className="h-4 w-4 text-primary" /> {u.name}
                </strong>
                <span className="block text-xs text-muted-foreground">Fuso horário: {u.timezone || 'America/Sao_Paulo'}</span>
              </div>
            ))}
          </div>
          {units.length === 0 && <p className="empty-state">Nenhuma unidade cadastrada.</p>}
        </div>
      )}

      {/* MÓDULOS */}
      {tab === 'modules' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {modules.map((mod) => {
            const isWallet = mod.module_key === 'wallet';
            return (
              <div key={mod.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-primary">
                    {isWallet ? <Wallet className="h-5 w-5" /> : <CalendarDays className="h-5 w-5" />}
                  </span>
                  <div>
                    <strong className="block text-sm text-foreground">{isWallet ? 'Atentai no Bolso' : 'Atentai Escala 5x2'}</strong>
                    <span className="text-xs text-muted-foreground">
                      {isWallet ? 'Consultor financeiro, gastos e investimentos' : 'Gestão de equipe, turnos 5x2 e auditoria CLT'}
                    </span>
                  </div>
                </div>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant={mod.enabled ? 'default' : 'outline'}
                    onClick={() => void handleToggleModule(mod.module_key, !mod.enabled)}
                  >
                    {mod.enabled ? 'Ativo' : 'Ativar'}
                  </Button>
                )}
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-primary">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <strong className="block text-sm text-foreground">Atentai Protege</strong>
                <span className="text-xs text-muted-foreground">Área pessoal privada (isolada da organização)</span>
              </div>
            </div>
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">Pessoal</span>
          </div>
        </div>
      )}

      {/* AUDITORIA */}
      {tab === 'audit' && (
        <div className="space-y-2">
          {audit.map((ev) => (
            <div key={ev.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-xs">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <History className="h-3.5 w-3.5 text-primary" /> {String(ev.event_type || '').replace(/_/g, ' ')}
              </span>
              <span className="text-muted-foreground">{new Date(ev.created_at).toLocaleString('pt-BR')}</span>
            </div>
          ))}
          {audit.length === 0 && <p className="empty-state">Nenhum evento de auditoria registrado.</p>}
        </div>
      )}
    </div>
  );
}
