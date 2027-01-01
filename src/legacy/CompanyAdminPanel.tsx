import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  History,
  Layers,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';

const ROLE_LABELS: Record<string, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  manager: 'Gestor',
  employee: 'Funcionário',
};

const ROLE_DESCRIPTIONS: Record<string, string> = {
  owner: 'Controle total da empresa, faturamento, equipe e módulos.',
  admin: 'Gerencia membros, unidades, convites, módulos e escalas.',
  manager: 'Opera escalas 5x2, férias, turnos e aprova solicitações da equipe.',
  employee: 'Visualiza próprios turnos, folgas e solicita trocas.',
};

const ROLE_BADGE_STYLES: Record<string, string> = {
  owner: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  admin: 'bg-blue-100 text-blue-800 border-blue-200',
  manager: 'bg-amber-100 text-amber-800 border-amber-200',
  employee: 'bg-slate-100 text-slate-700 border-slate-200',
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
  const [roleFilter, setRoleFilter] = useState('all');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('manager');
  const [unitName, setUnitName] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  const isAdmin = activeOrg?.role === 'owner' || activeOrg?.role === 'admin';
  const companyId = activeOrg?.company_id;
  const orgName = activeOrg?.companies?.name || activeOrg?.company_name || 'Minha Organização';
  const orgInitials = orgName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'AT';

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
      setActionNotice('Convite enviado com sucesso! O colaborador já pode aceitar pelo e-mail.');
      void loadData();
    } catch {
      setActionError('Não foi possível enviar o convite. Verifique o e-mail informado.');
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!confirm('Revogar este convite?')) return;
    setActionError('');
    try {
      const res = await apiFetch('/org/invites/revoke', { method: 'POST', body: JSON.stringify({ invite_id: inviteId }) });
      if (!res.ok) throw new Error();
      setActionNotice('Convite revogado.');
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
      setActionNotice('Papel atualizado com sucesso.');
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
      setActionNotice('Membro removido da organização.');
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
      setActionNotice(`Módulo ${enabled ? 'ativado' : 'desativado'} com sucesso.`);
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

  async function handleDeleteUnit(unit: { id: string; name: string }) {
    if (!companyId) return;
    if (!window.confirm(`Excluir permanentemente a unidade "${unit.name}" e todos os dados da Escala 5x2 vinculados a ela?`)) return;
    setActionError('');
    setActionNotice('');
    try {
      const res = await apiFetch(`/org/units?id=${encodeURIComponent(unit.id)}&company_id=${encodeURIComponent(companyId)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível excluir a unidade.');
      setActionNotice(`Unidade "${unit.name}" excluída com sucesso.`);
      void loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Não foi possível excluir a unidade.');
    }
  }

  function handleCopyCompanyId() {
    if (!companyId) return;
    navigator.clipboard?.writeText(companyId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  const pendingInvites = invites.filter((i) => !i.accepted_at && new Date(i.expires_at) >= new Date()).length;
  const enabledModulesCount = modules.filter((m) => m.enabled).length;
  const filteredMembers = members.filter((m) => {
    if (roleFilter !== 'all' && m.role !== roleFilter) return false;
    return `${ROLE_LABELS[m.role] || m.role} ${m.user_id || ''} ${m.email || ''}`
      .toLowerCase()
      .includes(memberSearch.trim().toLowerCase());
  });

  // Organization setup readiness checklist
  const checklist = [
    { key: 'units', label: 'Unidade / Filial criada', done: units.length > 0, targetTab: 'units' as const },
    { key: 'modules', label: 'Módulos Atentai ativos', done: enabledModulesCount > 0, targetTab: 'modules' as const },
    { key: 'team', label: 'Equipe ou convite cadastrado', done: members.length > 1 || invites.length > 0, targetTab: 'invites' as const },
    { key: 'audit', label: 'Trilha de auditoria ativa', done: audit.length > 0, targetTab: 'audit' as const },
  ];
  const readinessPct = Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100);

  return (
    <div className="module-shell space-y-6">
      {/* Modern Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/90 via-card to-card p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-lg font-bold text-white shadow-sm">
              {orgInitials}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Central da Organização
                </span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_STYLES[activeOrg?.role || 'employee'] || ROLE_BADGE_STYLES['employee']}`}>
                  {ROLE_LABELS[activeOrg?.role || ''] || 'Membro'}
                </span>
              </div>
              <h2 className="mt-0.5 truncate text-2xl font-bold tracking-tight text-foreground">{orgName}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>ID: {String(companyId || '').slice(0, 14)}…</span>
                <button
                  type="button"
                  onClick={handleCopyCompanyId}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-white/80 px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:bg-muted"
                >
                  {copiedId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copiedId ? 'Copiado!' : 'Copiar ID'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <Button size="sm" onClick={() => setTab('invites')}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Convidar membro
                </Button>
                <Button size="sm" variant="outline" onClick={() => setTab('units')}>
                  <Building2 className="h-3.5 w-3.5 mr-1" /> Nova unidade
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => void loadData()} disabled={loading} title="Atualizar dados">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
            <Button variant="outline" size="sm" onClick={onSwitchView}>
              Voltar ao painel
            </Button>
          </div>
        </div>

        {/* Readiness Progress Bar */}
        <div className="mt-5 rounded-xl border border-border/80 bg-white/80 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" /> Saúde da configuração empresarial
            </span>
            <strong className="text-emerald-700">{readinessPct}% concluído</strong>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${readinessPct}%` }}
            />
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {checklist.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.targetTab)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  item.done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-border bg-card text-muted-foreground hover:border-emerald-300 hover:text-foreground'
                }`}
              >
                <CheckCircle2 className={`h-3 w-3 ${item.done ? 'text-emerald-600' : 'text-muted-foreground/50'}`} />
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button type="button" onClick={() => setTab('members')} className="rounded-2xl border border-border bg-card p-4 text-left transition hover:border-emerald-300 hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Membros</span>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{members.length}</strong>
          <span className="text-[11px] text-muted-foreground">Pessoas com acesso</span>
        </button>

        <button type="button" onClick={() => setTab('invites')} className="rounded-2xl border border-border bg-card p-4 text-left transition hover:border-emerald-300 hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Convites ativos</span>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-600">
              <Mail className="h-4 w-4" />
            </span>
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{pendingInvites}</strong>
          <span className="text-[11px] text-muted-foreground">Aguardando aceite</span>
        </button>

        <button type="button" onClick={() => setTab('units')} className="rounded-2xl border border-border bg-card p-4 text-left transition hover:border-emerald-300 hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Unidades / Filiais</span>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-amber-600">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{units.length}</strong>
          <span className="text-[11px] text-muted-foreground">Locais de operação</span>
        </button>

        <button type="button" onClick={() => setTab('modules')} className="rounded-2xl border border-border bg-card p-4 text-left transition hover:border-emerald-300 hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Módulos ativos</span>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-purple-50 text-purple-600">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{enabledModulesCount}</strong>
          <span className="text-[11px] text-muted-foreground">Produtos liberados</span>
        </button>
      </div>

      {!isAdmin && (
        <div className="auth-error">Você não tem permissão administrativa nesta organização. Visualização somente leitura.</div>
      )}
      {actionError && <div className="auth-error">{actionError}</div>}
      {actionNotice && <div className="auth-message">{actionNotice}</div>}

      {/* Modern Pill Tabs */}
      <nav className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-muted/40 p-1.5" aria-label="Seções da organização">
        {[
          ['members', 'Equipe & Papéis', Users, members.length],
          ['invites', 'Convites', Mail, pendingInvites],
          ['units', 'Unidades / Filiais', Building2, units.length],
          ['modules', 'Módulos', Layers, enabledModulesCount],
          ['audit', 'Auditoria', History, audit.length],
        ].map(([key, label, IconComp, count]) => {
          const active = tab === key;
          const TabIcon = IconComp as typeof Users;
          return (
            <button
              key={String(key)}
              type="button"
              onClick={() => setTab(key as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-card text-foreground shadow-xs border border-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <TabIcon className={`h-3.5 w-3.5 ${active ? 'text-emerald-600' : ''}`} />
              <span>{String(label)}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>
                {String(count)}
              </span>
            </button>
          );
        })}
      </nav>

      {loading && <p className="loading-text">Sincronizando dados da organização…</p>}

      {/* EQUIPE & PAPÉIS */}
      {tab === 'members' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-1 min-w-[220px] items-center gap-2 rounded-xl border border-border bg-card px-3 py-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Buscar por cargo ou ID do membro…"
                className="w-full bg-transparent text-xs text-foreground outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                ['all', 'Todos'],
                ['owner', 'Proprietário'],
                ['admin', 'Admin'],
                ['manager', 'Gestor'],
                ['employee', 'Funcionário'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { if (key) setRoleFilter(key); }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    roleFilter === key
                      ? 'bg-emerald-600 text-white'
                      : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredMembers.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-emerald-200">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-700 border border-emerald-200">
                    {(ROLE_LABELS[m.role] || 'M').slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-sm text-foreground">{ROLE_LABELS[m.role] || m.role}</strong>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_STYLES[m.role] || ROLE_BADGE_STYLES['employee']}`}>
                        {m.role}
                      </span>
                    </div>
                    <span className="block text-xs text-muted-foreground">
                      ID: {String(m.user_id || '').slice(0, 14)}… · {ROLE_DESCRIPTIONS[m.role] || 'Acesso à organização'}
                    </span>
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
            {filteredMembers.length === 0 && <p className="empty-state">Nenhum membro encontrado com este filtro.</p>}
          </div>

          {/* Permissions Guide Card */}
          <div className="rounded-2xl border border-border bg-muted/30 p-4">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <Shield className="h-3.5 w-3.5 text-emerald-600" /> Guia rápido de permissões por cargo
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(ROLE_LABELS).map(([key, label]) => (
                <div key={key} className="rounded-xl border border-border bg-card p-3">
                  <strong className="block text-xs font-bold text-foreground">{label}</strong>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{ROLE_DESCRIPTIONS[key]}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CONVITES */}
      {tab === 'invites' && (
        <div className="space-y-4">
          {isAdmin && (
            <form onSubmit={(e) => void handleInvite(e)} className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div>
                <strong className="block text-sm font-semibold text-foreground">Convidar novo membro para a equipe</strong>
                <span className="text-xs text-muted-foreground">Envie um convite por e-mail já definindo o nível de acesso ideal.</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_180px_auto]">
                <input
                  required
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nome@empresa.com.br"
                  className="h-10 rounded-xl border border-border bg-background px-3.5 text-xs"
                />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="admin-select text-xs">
                  <option value="admin">Administrador</option>
                  <option value="manager">Gestor</option>
                  <option value="employee">Funcionário</option>
                </select>
                <Button type="submit">
                  <Plus className="h-4 w-4 mr-1" /> Enviar convite
                </Button>
              </div>
            </form>
          )}
          <div className="space-y-2.5">
            {invites.map((inv) => {
              const status = inv.accepted_at ? 'Aceito' : new Date(inv.expires_at) < new Date() ? 'Expirado' : 'Pendente';
              const statusStyle =
                status === 'Aceito'
                  ? 'bg-emerald-100 text-emerald-800'
                  : status === 'Expirado'
                  ? 'bg-slate-100 text-slate-600'
                  : 'bg-amber-100 text-amber-800';
              return (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-sm text-foreground">{inv.email}</strong>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusStyle}`}>{status}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Cargo: {ROLE_LABELS[inv.role] || inv.role}
                    </span>
                  </div>
                  {!inv.accepted_at && isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => void handleRevokeInvite(inv.id)}>
                      <Trash2 className="h-3.5 w-3.5 mr-1 text-destructive" /> Revogar
                    </Button>
                  )}
                </div>
              );
            })}
            {invites.length === 0 && <p className="empty-state">Nenhum convite enviado ainda.</p>}
          </div>
        </div>
      )}

      {/* UNIDADES / FILIAIS */}
      {tab === 'units' && (
        <div className="space-y-4">
          {isAdmin && (
            <form onSubmit={(e) => void handleCreateUnit(e)} className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div>
                <strong className="block text-sm font-semibold text-foreground">Cadastrar nova unidade ou filial</strong>
                <span className="text-xs text-muted-foreground">Cada unidade pode ter sua própria escala 5x2, turnos e equipe dedicada.</span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <input
                  required
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  placeholder="Ex.: Matriz Centro, Filial Shopping, Cozinha Produção..."
                  className="h-10 flex-1 min-w-[220px] rounded-xl border border-border bg-background px-3.5 text-xs"
                />
                <Button type="submit">
                  <Plus className="h-4 w-4 mr-1" /> Criar unidade
                </Button>
              </div>
            </form>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {units.map((u) => (
              <div key={u.id} className="rounded-2xl border border-border bg-card p-4 space-y-2 transition hover:border-emerald-300">
                <div className="flex items-start justify-between gap-2">
                  <strong className="flex items-center gap-2 text-sm text-foreground">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                      <Building2 className="h-4 w-4" />
                    </span>
                    {u.name}
                  </strong>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Ativa
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Fuso horário: <strong className="font-medium text-foreground">{u.timezone || 'America/Sao_Paulo'}</strong>
                  </span>
                  {isAdmin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={() => void handleDeleteUnit(u)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> Excluir
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {units.length === 0 && <p className="empty-state">Nenhuma unidade cadastrada ainda. Crie a primeira acima para liberar a Escala 5x2.</p>}
        </div>
      )}

      {/* MÓDULOS */}
      {tab === 'modules' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {modules.map((mod) => {
            const isWallet = mod.module_key === 'wallet';
            return (
              <div key={mod.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-emerald-300">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                      {isWallet ? <Wallet className="h-5 w-5" /> : <CalendarDays className="h-5 w-5" />}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${mod.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-muted text-muted-foreground'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${mod.enabled ? 'bg-emerald-600' : 'bg-slate-400'}`} />
                      {mod.enabled ? 'Ativo' : 'Desativado'}
                    </span>
                  </div>
                  <div>
                    <strong className="block text-base font-bold text-foreground">{isWallet ? 'Atentai no Bolso' : 'Atentai Escala 5x2'}</strong>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {isWallet
                        ? 'Consultor financeiro no WhatsApp, controle de gastos, metas, investimentos e alertas inteligentes.'
                        : 'Planejamento de turnos 5x2 (44h/42h/40h), auditoria CLT, férias e comunicação com a equipe.'}
                    </p>
                  </div>
                </div>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant={mod.enabled ? 'outline' : 'default'}
                    onClick={() => void handleToggleModule(mod.module_key, !mod.enabled)}
                    className="w-full"
                  >
                    {mod.enabled ? 'Desativar módulo' : 'Ativar módulo'}
                  </Button>
                )}
              </div>
            );
          })}
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  Privado · Pessoal
                </span>
              </div>
              <div>
                <strong className="block text-base font-bold text-foreground">Atentai Protege</strong>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Cofre pessoal, Tina Antigolpe, círculo de confiança e emergência. Dados e configurações pertencem à conta pessoal, não à empresa.
                </p>
              </div>
            </div>
            <span className="text-center text-[11px] font-medium text-muted-foreground">
              Gerenciado individualmente em cada conta
            </span>
          </div>
        </div>
      )}

      {/* AUDITORIA */}
      {tab === 'audit' && (
        <div className="space-y-2.5">
          {audit.map((ev) => (
            <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-xs">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                  <History className="h-4 w-4" />
                </span>
                <div>
                  <strong className="block text-foreground capitalize">
                    {String(ev.event_type || 'Evento').replace(/_/g, ' ')}
                  </strong>
                  <span className="text-[11px] text-muted-foreground">Registrado na trilha de segurança da organização</span>
                </div>
              </div>
              <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {new Date(ev.created_at).toLocaleString('pt-BR')}
              </span>
            </div>
          ))}
          {audit.length === 0 && <p className="empty-state">Nenhum evento de auditoria registrado ainda.</p>}
        </div>
      )}
    </div>
  );
}
