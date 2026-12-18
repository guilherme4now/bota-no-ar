import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { REST_DAY_OPTIONS, restDayLabel } from './lib/scaleRestDays';
import ScaleCrmTab from './ScaleCrmTab';
import ScaleSetupEntry from './ScaleSetupEntry';
import ScaleLegalUpdatePanel from './ScaleLegalUpdatePanel';
import ScalePlanningTab from './ScalePlanningTab';
import ScaleVacationsTab from './ScaleVacationsTab';
import { ModuleNavigation } from './ModuleNavigation';
import { validSection } from '@/lib/module-destinations';
const AgentModule = lazy(() => import('./AgentModule'));

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [, m, d] = dateStr.split('-');
    return `${d}/${m}`;
  }
  return new Date(dateStr).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h${m}min` : `${h}h`;
}

const SHIFT_STATUS = {
  draft: 'Rascunho', proposed: 'Proposta', pending_confirmation: 'Aguardando confirmação',
  approved: 'Aprovada', published: 'Publicada', cancelled: 'Cancelada',
};

const TABS_MANAGER = [
  { key: 'overview', label: 'Início' },
  { key: 'planning', label: 'Planejar escala' },
  { key: 'crm', label: 'Equipe & Férias' },
  { key: 'chat', label: 'Assistente & WhatsApp' },
];

const ALL_MANAGER_SECTIONS = [
  { key: 'overview' }, { key: 'planning' }, { key: 'agenda' }, { key: 'shifts' },
  { key: 'conflicts' }, { key: 'rules' }, { key: 'versions' },
  { key: 'crm' }, { key: 'employees' }, { key: 'vacations' }, { key: 'requests' },
  { key: 'chat' }, { key: 'whatsapp' },
];

const PLANNING_PRIMARY_SUBTABS = [
  { key: 'planning', label: 'Gerar escala' },
  { key: 'agenda', label: 'Agenda' },
  { key: 'conflicts', label: 'Alertas' },
];

const PLANNING_ADVANCED_SUBTABS = [
  { key: 'shifts', label: 'Turnos' },
  { key: 'rules', label: 'Regras' },
  { key: 'versions', label: 'Histórico' },
];

const TEAM_SUBTABS = [
  { key: 'crm', label: 'Equipe' },
  { key: 'vacations', label: 'Férias' },
  { key: 'requests', label: 'Solicitações' },
];

const ASSISTANT_SUBTABS = [
  { key: 'chat', label: 'Assistente IA' },
  { key: 'whatsapp', label: 'WhatsApp' },
];

function groupForTab(tab) {
  if (['planning', 'agenda', 'shifts', 'conflicts', 'rules', 'versions'].includes(tab)) return 'planning';
  if (['crm', 'employees', 'vacations', 'requests'].includes(tab)) return 'crm';
  if (['chat', 'whatsapp'].includes(tab)) return 'chat';
  return 'overview';
}

const TABS_EMPLOYEE = [
  { key: 'my-shifts', label: 'Meus turnos' },
  { key: 'my-availability', label: 'Disponibilidade' },
  { key: 'my-requests', label: 'Minhas solicitações' },
];

export default function ScaleModule({ activeOrg, initialSection }) {
  const [tab, setTab] = useState(() => validSection(ALL_MANAGER_SECTIONS, initialSection, 'overview'));
  const [units, setUnits] = useState(null);
  const [selectedUnit, setSelectedUnit] = useState('');
  const [dataVersion, setDataVersion] = useState(0);
  const refreshData = () => setDataVersion((v) => v + 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAddShift, setShowAddShift] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showAddRequest, setShowAddRequest] = useState(false);
  const [showPublish, setShowPublish] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [scaleChatPrompt, setScaleChatPrompt] = useState('');
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [creatingUnit, setCreatingUnit] = useState(false);
  const [unitError, setUnitError] = useState('');
  const [deleteUnitTarget, setDeleteUnitTarget] = useState(null);
  const [deletingUnit, setDeletingUnit] = useState(false);
  const [deleteUnitError, setDeleteUnitError] = useState('');

  const companyId = activeOrg?.company_id;
  const isManager = activeOrg?.role === 'owner' || activeOrg?.role === 'admin' || activeOrg?.role === 'manager';
  const tabs = isManager ? TABS_MANAGER : TABS_EMPLOYEE;
  const selectedUnitObj = (units || []).find((u) => u.id === selectedUnit) || null;

  const loadUnits = useCallback(async () => {
    if (!companyId) return;
    try {
      const res = await apiFetch(`/org/units?company_id=${companyId}`);
      if (res.ok) {
        const data = await res.json();
        const nextList = data.data || [];
        setUnits(nextList);
        if (nextList.length > 0 && !nextList.some((u) => u.id === selectedUnit)) {
          setSelectedUnit(nextList[0].id);
        } else if (nextList.length === 0) {
          setSelectedUnit('');
        }
      }
    } catch { /* ignore */ }
  }, [companyId, selectedUnit]);

  async function handleCreateUnit(e) {
    e.preventDefault();
    const trimmed = newUnitName.trim();
    if (!trimmed || !companyId) return;
    setCreatingUnit(true);
    setUnitError('');
    try {
      const res = await apiFetch('/org/units', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, name: trimmed, timezone: 'America/Sao_Paulo' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível criar a empresa/unidade.');
      const createdId = typeof body?.data === 'string' ? body.data : body?.data?.id;
      setNewUnitName('');
      setShowAddUnit(false);
      await loadUnits();
      if (createdId) {
        setSelectedUnit(createdId);
        setSetupOpen(true);
      }
    } catch (err) {
      setUnitError(err instanceof Error ? err.message : 'Erro ao criar empresa/unidade.');
    } finally {
      setCreatingUnit(false);
    }
  }

  async function handleDeleteUnit() {
    if (!deleteUnitTarget || !companyId) return;
    setDeletingUnit(true);
    setDeleteUnitError('');
    try {
      const res = await apiFetch(
        `/org/units?id=${encodeURIComponent(deleteUnitTarget.id)}&company_id=${encodeURIComponent(companyId)}`,
        { method: 'DELETE' },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível excluir a empresa/unidade.');
      const remaining = (units || []).filter((u) => u.id !== deleteUnitTarget.id);
      setUnits(remaining);
      setSelectedUnit(remaining[0]?.id || '');
      setDeleteUnitTarget(null);
      refreshData();
    } catch (err) {
      setDeleteUnitError(err instanceof Error ? err.message : 'Erro ao excluir empresa/unidade.');
    } finally {
      setDeletingUnit(false);
    }
  }

  useEffect(() => { loadUnits(); }, [loadUnits]);

  if (!isManager) return <EmployeeView activeOrg={activeOrg} initialSection={initialSection} />;

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Gestão multi-empresas · Escala 5x2</span>
          <h2>Atentai Escala 5x2</h2>
        </div>
        <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
          {units && units.length > 0 && (
            <select
              aria-label="Selecionar empresa ou unidade"
              value={selectedUnit}
              onChange={(e) => setSelectedUnit(e.target.value)}
              className="admin-select w-full sm:w-auto min-h-9"
            >
              <option value="">Selecione a empresa/unidade...</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            size="sm"
            type="button"
            className="flex-1 sm:flex-initial"
            onClick={() => { setShowAddUnit((v) => !v); setUnitError(''); }}
          >
            + Nova empresa / unidade
          </Button>
          {selectedUnitObj && (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={`Excluir empresa/unidade ${selectedUnitObj.name}`}
              title={`Excluir ${selectedUnitObj.name}`}
              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              onClick={() => { setDeleteUnitError(''); setDeleteUnitTarget(selectedUnitObj); }}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              Excluir unidade
            </Button>
          )}
        </div>
      </div>

      <ScaleLegalUpdatePanel />

      {/* Multi-Company / Client Creation Drawer (for Accountants, Franchises & Multi-Store Owners) */}
      {showAddUnit && (
        <form
          onSubmit={handleCreateUnit}
          className="mb-4 rounded-xl border border-border bg-card p-4 space-y-3"
        >
          <div>
            <strong className="block text-sm text-foreground">Cadastrar nova empresa, cliente ou filial</strong>
            <span className="text-xs text-muted-foreground">
              Cada empresa/unidade tem sua própria escala 5x2, setores, turnos, funcionários e histórico 100% separados usando seu saldo de tokens.
              Para conectar um número extra de WhatsApp em outra empresa, faça upgrade ou conheça o plano Enterprise.
            </span>
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <input
              required
              value={newUnitName}
              onChange={(e) => setNewUnitName(e.target.value)}
              placeholder="Ex.: Padaria Central, Loja Shopping, Cliente Contabilidade 01..."
              className="h-10 w-full sm:flex-1 sm:min-w-[220px] rounded-lg border border-border bg-background px-3 text-sm text-foreground"
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" className="flex-1 sm:flex-initial h-10" disabled={creatingUnit}>
                {creatingUnit ? 'Criando…' : 'Criar e configurar escala'}
              </Button>
              <Button variant="ghost" size="sm" type="button" className="h-10" onClick={() => setShowAddUnit(false)}>
                Cancelar
              </Button>
            </div>
          </div>
          {unitError && <p className="auth-error" role="alert">{unitError}</p>}
        </form>
      )}

      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      {!selectedUnit && units && units.length === 0 && <p className="empty-state">Nenhuma empresa/unidade cadastrada. Clique em "+ Nova empresa / unidade" acima para começar.</p>}
      {selectedUnit && <>
        <ScaleSetupEntry key={selectedUnit} companyId={companyId} unitId={selectedUnit} companyName={`${activeOrg?.companies?.name || 'Sua empresa'} · ${units?.find(u => u.id === selectedUnit)?.name || 'Unidade'}`} open={setupOpen} onOpenChange={setSetupOpen} onComplete={() => { setSetupOpen(false); refreshData(); setTab('planning'); }} />
        <ModuleNavigation items={tabs} value={groupForTab(tab)} onSelect={setTab} label="Escala" />
        {groupForTab(tab) === 'planning' && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="bolso-pills">
              {PLANNING_PRIMARY_SUBTABS.map((sub) => (
                <Button variant="outline" key={sub.key} type="button" className={`bolso-pill ${tab === sub.key ? 'selected' : ''}`} onClick={() => setTab(sub.key)}>
                  {sub.label}
                </Button>
              ))}
            </div>
            <span className="hidden sm:inline-block h-4 w-px bg-border mx-1" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">Avançado:</span>
              {PLANNING_ADVANCED_SUBTABS.map((sub) => (
                <Button variant="ghost" size="sm" key={sub.key} type="button" className={`h-7 px-2.5 text-xs ${tab === sub.key ? 'bg-accent text-foreground font-semibold' : 'text-muted-foreground'}`} onClick={() => setTab(sub.key)}>
                  {sub.label}
                </Button>
              ))}
            </div>
          </div>
        )}
        {groupForTab(tab) === 'crm' && (
          <div className="bolso-pills" style={{ marginBottom: 14 }}>
            {TEAM_SUBTABS.map((sub) => (
              <Button variant="outline" key={sub.key} type="button" className={`bolso-pill ${tab === sub.key ? 'selected' : ''}`} onClick={() => setTab(sub.key)}>
                {sub.label}
              </Button>
            ))}
          </div>
        )}
        {groupForTab(tab) === 'chat' && (
          <div className="bolso-pills" style={{ marginBottom: 14 }}>
            {ASSISTANT_SUBTABS.map((sub) => (
              <Button variant="outline" key={sub.key} type="button" className={`bolso-pill ${tab === sub.key ? 'selected' : ''}`} onClick={() => setTab(sub.key)}>
                {sub.label}
              </Button>
            ))}
          </div>
        )}
        {tab === 'crm' && <ScaleCrmTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} />}
        {tab === 'chat' && <Suspense fallback={<p className="loading-text">Abrindo assistente…</p>}><AgentModule activeOrg={activeOrg} unitId={selectedUnit} scaleOnly compact initialContext="escala" initialInput={scaleChatPrompt} /></Suspense>}
        {tab === 'planning' && <ScalePlanningTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} onPublished={refreshData} onOpenSetup={() => setSetupOpen(true)} />}
        {tab === 'vacations' && <ScaleVacationsTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} />}

        {tab === 'overview' && (
          <div className="space-y-6">
            <ScaleOverviewTab key={dataVersion} selectedUnit={selectedUnit} onNavigate={(nextTab) => setTab(nextTab)} onOpenSetup={() => setSetupOpen(true)} />
            <form
              className="rounded-2xl border border-border/80 bg-card p-3 sm:p-3.5 shadow-[var(--shadow-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                setTab('chat');
              }}
            >
              <input
                type="text"
                value={scaleChatPrompt}
                onChange={(e) => setScaleChatPrompt(e.target.value)}
                placeholder="Pergunte ao Atentai Escala (ex.: analisar horas extras, folgas de domingo ou regra 42h)…"
                aria-label="Conversar com o Atentai Escala"
                className="h-10 w-full sm:flex-1 rounded-xl border border-transparent bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none"
              />
              <Button type="submit" size="sm" className="h-10 w-full sm:w-auto px-4 shrink-0">
                Perguntar à IA
              </Button>
            </form>
          </div>
        )}
        {tab === 'agenda' && <AgendaTab key={dataVersion} selectedUnit={selectedUnit} companyId={companyId} setShowAddShift={setShowAddShift} setShowPublish={setShowPublish} />}
        {tab === 'shifts' && <ShiftsTab key={dataVersion} selectedUnit={selectedUnit} companyId={companyId} setShowAddShift={setShowAddShift} />}
        {tab === 'rules' && <RulesTab selectedUnit={selectedUnit} companyId={companyId} setShowRules={setShowRules} />}
        {tab === 'conflicts' && <ConflictsTab selectedUnit={selectedUnit} />}
        {tab === 'requests' && <RequestsTab selectedUnit={selectedUnit} companyId={companyId} setShowAddRequest={setShowAddRequest} />}
        {tab === 'employees' && <ScaleCrmTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} />}
        {tab === 'versions' && <VersionsTab selectedUnit={selectedUnit} />}
        {tab === 'whatsapp' && <WhatsAppConnectWizard activeOrg={activeOrg} moduleKey="scale" />}
      </>}

      {showAddShift && <AddShiftModal selectedUnit={selectedUnit} companyId={companyId} onClose={() => setShowAddShift(false)} onSaved={() => { setShowAddShift(false); setError(''); refreshData(); }} />}
      {showAddEmployee && <AddEmployeeModal companyId={companyId} unitId={selectedUnit} onClose={() => setShowAddEmployee(false)} onSaved={() => { setShowAddEmployee(false); refreshData(); }} />}
      {showAddRequest && <AddRequestModal companyId={companyId} unitId={selectedUnit} onClose={() => setShowAddRequest(false)} onSaved={() => { setShowAddRequest(false); refreshData(); }} />}
      {showPublish && <PublishModal unitId={selectedUnit} companyId={companyId} onClose={() => setShowPublish(false)} onSaved={() => { setShowPublish(false); setError(''); refreshData(); }} />}
      {showRules && <RulesModal selectedUnit={selectedUnit} companyId={companyId} onClose={() => setShowRules(false)} onSaved={() => { setShowRules(false); refreshData(); }} />}
      <Dialog open={Boolean(deleteUnitTarget)} onOpenChange={(open) => { if (!open && !deletingUnit) { setDeleteUnitTarget(null); setDeleteUnitError(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir empresa/unidade?</DialogTitle>
            <DialogDescription>
              Você está prestes a excluir permanentemente{' '}
              <strong className="text-foreground">{deleteUnitTarget?.name}</strong>.
              Turnos, colaboradores, regras, configurações da escala 5x2 e histórico vinculados a esta unidade serão removidos e não poderão ser recuperados.
            </DialogDescription>
          </DialogHeader>
          {deleteUnitError && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
              {deleteUnitError}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deletingUnit}
              onClick={() => { setDeleteUnitTarget(null); setDeleteUnitError(''); }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingUnit}
              onClick={handleDeleteUnit}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              {deletingUnit ? 'Excluindo…' : 'Excluir permanentemente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScaleOverviewTab({ selectedUnit, onNavigate, onOpenSetup }) {
  const [data, setData] = useState({ employees: [], shifts: [], requests: [], conflicts: [] });
  const [loading, setLoading] = useState(true);
  const [showChecklist, setShowChecklist] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [employeesRes, shiftsRes, requestsRes, conflictsRes] = await Promise.all([
        apiFetch(`/scale/employees?unit_id=${selectedUnit}`),
        apiFetch(`/scale/shifts?unit_id=${selectedUnit}`),
        apiFetch(`/scale/requests?unit_id=${selectedUnit}`),
        apiFetch(`/scale/conflicts?unit_id=${selectedUnit}`),
      ]);
      const read = async (res) => {
        if (!res.ok) return [];
        const body = await res.json();
        return body.data || [];
      };
      const [employees, shifts, requests, conflicts] = await Promise.all([
        read(employeesRes), read(shiftsRes), read(requestsRes), read(conflictsRes),
      ]);
      setData({ employees, shifts, requests, conflicts });
    } finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadOverview(); }, [loadOverview]);

  const activeEmployees = data.employees.filter((employee) => employee.active).length;
  const pendingRequests = data.requests.filter((request) => request.status === 'pending').length;
  const openConflicts = data.conflicts.filter((conflict) => conflict.severity === 'error').length;
  const upcomingShifts = data.shifts.filter((shift) => new Date(shift.starts_at) >= new Date()).length;
  const isUnitActive = activeEmployees > 0 && upcomingShifts > 0;
  const hasPriority = pendingRequests > 0 || openConflicts > 0;

  if (loading) return <p className="loading-text">Preparando visão da equipe...</p>;

  return (
    <div className="space-y-4">
      {(!isUnitActive || showChecklist) ? (
        <section className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="module-kicker">Ativação rápida · 5 minutos</span>
              <h3 className="text-sm font-semibold text-foreground">Checklist para sua 1ª escala 5x2 pronta</h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {[activeEmployees > 0, upcomingShifts > 0].filter(Boolean).length + 1}/4 passos
              </span>
              {isUnitActive && (
                <button
                  type="button"
                  onClick={() => setShowChecklist(false)}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Ocultar
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button type="button" onClick={() => onOpenSetup?.()} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-xs transition hover:border-primary/50">
              <span><strong>1.</strong> Configurar turnos 5x2</span>
              <span className="text-primary font-medium shrink-0">Abrir →</span>
            </button>
            <button type="button" onClick={() => onNavigate('crm')} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-xs transition hover:border-primary/50">
              <span><strong>2.</strong> Equipe ({activeEmployees} ativo{activeEmployees === 1 ? '' : 's'})</span>
              <span className={activeEmployees > 0 ? 'text-emerald-600 dark:text-emerald-400 font-medium shrink-0' : 'text-primary font-medium shrink-0'}>{activeEmployees > 0 ? 'OK ✓' : 'Cadastrar →'}</span>
            </button>
            <button type="button" onClick={() => onNavigate('planning')} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-xs transition hover:border-primary/50">
              <span><strong>3.</strong> Gerar 1ª escala CLT</span>
              <span className={upcomingShifts > 0 ? 'text-emerald-600 dark:text-emerald-400 font-medium shrink-0' : 'text-primary font-medium shrink-0'}>{upcomingShifts > 0 ? 'Ativa ✓' : 'Gerar →'}</span>
            </button>
            <button type="button" onClick={() => onNavigate('whatsapp')} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-xs transition hover:border-primary/50">
              <span><strong>4.</strong> Conectar WhatsApp</span>
              <span className="text-primary font-medium shrink-0">Conectar →</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-2 text-xs">
          <span className="text-muted-foreground">Unidade configurada e com escala ativa.</span>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => onOpenSetup?.()} className="font-medium text-primary hover:underline">
              Reabrir configuração
            </button>
            <button type="button" onClick={() => setShowChecklist(true)} className="text-muted-foreground hover:text-foreground">
              Ver checklist
            </button>
          </div>
        </div>
      )}

      {/* KPIs principais em destaque */}
      <div className="rounded-2xl border border-border/80 bg-card shadow-[var(--shadow-subtle)] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-border/60 overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigate('employees')}
          className="p-5 text-left transition hover:bg-muted/30"
        >
          <span className="block text-xs font-medium text-muted-foreground">Equipe ativa</span>
          <strong className="mt-2 block text-3xl font-semibold tracking-tight text-foreground tabular-nums">{activeEmployees}</strong>
          <small className="mt-1 block text-[11px] text-muted-foreground">pessoas na unidade</small>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('agenda')}
          className="p-5 text-left transition hover:bg-muted/30"
        >
          <span className="block text-xs font-medium text-muted-foreground">Próximos turnos</span>
          <strong className="mt-2 block text-3xl font-semibold tracking-tight text-foreground tabular-nums">{upcomingShifts}</strong>
          <small className="mt-1 block text-[11px] text-muted-foreground">programados</small>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('requests')}
          className="p-5 text-left transition hover:bg-muted/30"
        >
          <span className="block text-xs font-medium text-muted-foreground">Solicitações</span>
          <strong className={`mt-2 block text-3xl font-semibold tracking-tight tabular-nums ${pendingRequests ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'}`}>
            {pendingRequests}
          </strong>
          <small className="mt-1 block text-[11px] text-muted-foreground">
            {pendingRequests ? 'aguardando decisão' : 'tudo em dia'}
          </small>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('conflicts')}
          className="p-5 text-left transition hover:bg-muted/30"
        >
          <span className="block text-xs font-medium text-muted-foreground">Alertas críticos</span>
          <strong className={`mt-2 block text-3xl font-semibold tracking-tight tabular-nums ${openConflicts ? 'text-destructive' : 'text-foreground'}`}>
            {openConflicts}
          </strong>
          <small className="mt-1 block text-[11px] text-muted-foreground">
            {openConflicts ? 'resolva antes de publicar' : 'nenhum conflito'}
          </small>
        </button>
      </div>

      {/* Próximas decisões + Equipe em foco */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.75fr] gap-3">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground m-0">Próximas decisões</h3>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                hasPriority
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {hasPriority ? 'Prioridade' : 'Em dia'}
            </span>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onNavigate(pendingRequests ? 'requests' : 'agenda')}
              className="group w-full flex items-center gap-3.5 rounded-xl border border-border/70 bg-background/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-muted/40"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  pendingRequests
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {pendingRequests ? <Clock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <strong className="block text-sm font-medium text-foreground leading-snug">
                  {pendingRequests ? `${pendingRequests} solicitação(ões) aguardando` : 'Sua operação está em dia'}
                </strong>
                <small className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">
                  {pendingRequests
                    ? 'Revise folgas, trocas e ajustes da equipe.'
                    : 'Confira a agenda e prepare a próxima publicação.'}
                </small>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate(openConflicts ? 'conflicts' : 'employees')}
              className="group w-full flex items-center gap-3.5 rounded-xl border border-border/70 bg-background/60 p-3.5 text-left transition hover:border-primary/40 hover:bg-muted/40"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  openConflicts
                    ? 'bg-destructive/15 text-destructive'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {openConflicts ? <AlertTriangle className="h-4 w-4" /> : <Users className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <strong className="block text-sm font-medium text-foreground leading-snug">
                  {openConflicts ? 'Resolver conflitos de jornada' : 'Mantenha os dados da equipe atualizados'}
                </strong>
                <small className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">
                  {openConflicts
                    ? 'O AtentAI encontrou pontos que merecem revisão.'
                    : 'Cadastre pessoas e deixe a escala pronta para crescer.'}
                </small>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground m-0">Equipe em foco</h3>
            <Button variant="ghost" size="sm" type="button" className="h-7 px-2 text-xs" onClick={() => onNavigate('employees')}>
              Ver equipe
            </Button>
          </div>

          {data.employees.length > 0 ? (
            <div className="divide-y divide-border/70">
              {data.employees.slice(0, 4).map((employee) => (
                <div className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0" key={employee.id}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-foreground">
                    {(employee.display_name || '?').slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="block text-sm font-medium text-foreground truncate">{employee.display_name}</strong>
                    <small className="block text-[11px] text-muted-foreground truncate">
                      {employee.active ? 'Disponível para escala' : 'Inativo'}
                    </small>
                  </div>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${employee.active ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`}
                    title={employee.active ? 'Ativo' : 'Inativo'}
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="py-4 text-xs text-muted-foreground">Cadastre a primeira pessoa da equipe.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function AgendaTab({ selectedUnit, companyId, setShowAddShift, setShowPublish }) {
  const [shifts, setShifts] = useState(null);
  const [view, setView] = useState('week');
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/shifts?unit_id=${selectedUnit}`);
      if (res.ok) setShifts((await res.json()).data);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  weekStart.setHours(0, 0, 0, 0);

  const days = view === 'week' ? Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); return d;
  }) : Array.from({ length: 30 }, (_, i) => {
    const d = new Date(now); d.setDate(now.getDate() + i); return d;
  });

  function shiftsForDay(date) {
    return (shifts || []).filter((s) => {
      const sd = new Date(s.starts_at);
      return sd.toDateString() === date.toDateString();
    });
  }

  return (
    <div className="module-content space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1">
          <button
            type="button"
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${view === 'week' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => setView('week')}
          >
            Semana
          </button>
          <button
            type="button"
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${view === 'month' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            onClick={() => setView('month')}
          >
            30 dias
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" type="button" onClick={() => setShowAddShift(true)}>
            + Turno
          </Button>
          <Button size="sm" type="button" onClick={() => setShowPublish(true)}>
            Publicar
          </Button>
        </div>
      </div>
      {loading && <p className="loading-text">Carregando...</p>}
      <div className="scale-agenda">
        {days.map((date) => {
          const dayShifts = shiftsForDay(date);
          return (
            <div key={date.toISOString()} className="scale-agenda-day">
              <span className="scale-day-label">{date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
              {dayShifts.length > 0 ? dayShifts.map((s) => (
                <div key={s.id} className={`scale-shift-card status-${s.status}`}>
                  <strong>{s.scale_employees?.display_name || 'Funcionário'}</strong>
                  <span>{new Date(s.starts_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}–{new Date(s.ends_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="scale-shift-status">{SHIFT_STATUS[s.status] || s.status}</span>
                </div>
              )) : <span className="scale-day-empty">sem turnos</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShiftsTab({ selectedUnit, companyId, setShowAddShift }) {
  const [shifts, setShifts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/shifts?unit_id=${selectedUnit}`);
      if (res.ok) setShifts((await res.json()).data);
    } catch { setError('Erro ao carregar turnos.'); }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleDelete(id) {
    if (!confirm('Excluir este turno?')) return;
    try {
      const res = await apiFetch(`/scale/shifts?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      loadData();
    } catch { setError('Não foi possível excluir.'); }
  }

  return (
    <div className="module-content space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" type="button" onClick={() => setShowAddShift(true)}>+ Novo turno</Button>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {loading && <p className="loading-text">Carregando...</p>}
      <div className="admin-list">
        {shifts?.map((s) => (
          <div key={s.id} className="admin-row">
            <div>
              <span className="row-title">{s.scale_employees?.display_name || 'Funcionário'}</span>
              <span className="row-sub">{formatDate(s.starts_at)} às {formatDate(s.ends_at)} · {SHIFT_STATUS[s.status] || s.status}{s.break_minutes > 0 ? ` · Pausa ${s.break_minutes}min` : ''}</span>
            </div>
            {s.status === 'draft' && <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => handleDelete(s.id)} title="Excluir"><IconTrash /></Button>}
          </div>
        ))}
        {shifts?.length === 0 && <p className="empty-state">Nenhum turno criado. Toque em "+ Novo turno" para começar.</p>}
      </div>
    </div>
  );
}

function RulesTab({ selectedUnit, companyId, setShowRules }) {
  const [rules, setRules] = useState(null);
  const [versions, setVersions] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, verRes] = await Promise.all([
        apiFetch(`/scale/rules?unit_id=${selectedUnit}`),
        apiFetch(`/scale/rule-versions?unit_id=${selectedUnit}`),
      ]);
      if (rulesRes.ok) setRules((await rulesRes.json()).data);
      if (verRes.ok) setVersions((await verRes.json()).data);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  if (loading) return <p className="loading-text">Carregando...</p>;
  if (!rules) return <div className="space-y-3"><p className="empty-state">Regras da jornada incompletas — revisão necessária.</p><Button size="sm" type="button" onClick={() => setShowRules(true)}>Configurar regras</Button></div>;

  return (
    <div className="module-content space-y-5">
      <div className="bolso-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="section-h3 m-0">Regras atuais (versão {rules.version_number})</h3>
          <Button variant="outline" size="sm" type="button" onClick={() => setShowRules(true)}>Editar regras</Button>
        </div>
        <div className="admin-list">
          <div className="admin-row"><div><span className="row-title">Jornada diária máxima</span><span className="row-sub">{formatDuration(rules.daily_max_minutes)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Jornada semanal máxima</span><span className="row-sub">{formatDuration(rules.weekly_max_minutes)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Intervalo entre jornadas</span><span className="row-sub">{formatDuration(rules.min_rest_minutes)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Pausa intrajornada mínima</span><span className="row-sub">{formatDuration(rules.min_intrajourney_break_minutes)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Repouso semanal</span><span className="row-sub">{formatDuration(rules.weekly_rest_minutes)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Dia de repouso</span><span className="row-sub">{restDayLabel(rules.rest_day)}</span></div></div>
          <div className="admin-row"><div><span className="row-title">Cobertura mínima</span><span className="row-sub">{rules.min_coverage} pessoa(s)</span></div></div>
          <div className="admin-row"><div><span className="row-title">Fonte</span><span className="row-sub">{rules.source === 'lei' ? 'Lei' : rules.source === 'acordo_coletivo' ? 'Acordo coletivo' : rules.source === 'contrato' ? 'Contrato' : 'Costume'} · Vigência: {rules.effective_from}{rules.effective_to ? ` a ${rules.effective_to}` : ' em diante'}</span></div></div>
          {rules.notes && <div className="admin-row"><div><span className="row-title">Observações</span><span className="row-sub">{rules.notes}</span></div></div>}
        </div>
      </div>
      {versions && versions.length > 0 && (
        <div className="bolso-section">
          <h3 className="section-h3">Histórico de versões</h3>
          <div className="admin-list">
            {versions.map((v) => (
              <div key={v.id} className="admin-row">
                <div><span className="row-title">Versão {v.version_number}</span><span className="row-sub">Jornada diária: {formatDuration(v.daily_max_minutes || 0)} · {v.source} · {new Date(v.archived_at).toLocaleDateString('pt-BR')}</span></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ConflictsTab({ selectedUnit }) {
  const [conflicts, setConflicts] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/conflicts?unit_id=${selectedUnit}`);
      if (res.ok) setConflicts(await res.json());
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  if (loading) return <p className="loading-text">Verificando...</p>;

  return (
    <div className="module-content">
      {conflicts && !conflicts.has_rules && (
        <div className="bolso-pending-banner mb-4">
          <span className="bolso-pending-icon">!</span>
          <div><strong>Regras da jornada incompletas — revisão necessária</strong><span>Configure as regras de jornada na aba "Regras" para validar as escalas.</span></div>
        </div>
      )}
      {conflicts?.data?.length > 0 ? (
        <div className="admin-list">
          {conflicts.data.map((c, i) => (
            <div key={i} className="admin-row">
              <div>
                <span className="row-title">{c.type === 'overlap' ? 'Conflito de horário' : c.type === 'insufficient_rest' ? 'Intervalo insuficiente' : c.type === 'daily_max_exceeded' ? 'Jornada diária excedida' : c.type === 'insufficient_break' ? 'Pausa insuficiente' : c.type === 'rules_missing' ? 'Regras ausentes' : c.type}</span>
                <span className="row-sub">{c.detail}</span>
              </div>
              <span className={`scale-conflict-badge ${c.severity}`}>{c.severity === 'error' ? 'Erro' : 'Aviso'}</span>
            </div>
          ))}
        </div>
      ) : conflicts?.data?.length === 0 ? (
        <p className="empty-state">Nenhum conflito detectado.</p>
      ) : <p className="empty-state">Verificando conflitos...</p>}
    </div>
  );
}

function RequestsTab({ selectedUnit, companyId, setShowAddRequest }) {
  const [requests, setRequests] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/requests?unit_id=${selectedUnit}`);
      if (res.ok) setRequests((await res.json()).data);
    } catch { setError('Erro ao carregar solicitações.'); }
    finally { setLoading(false); }
  }, [selectedUnit]);

  const [employees, setEmployees] = useState([]);
  const [swapTarget, setSwapTarget] = useState(null);
  const [swapSubId, setSwapSubId] = useState('');
  const [swapNotice, setSwapNotice] = useState('');

  useEffect(() => {
    loadData();
    apiFetch(`/scale/employees?unit_id=${selectedUnit}`)
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((body) => setEmployees((body.data || []).filter((e) => e.active)))
      .catch(() => {});
  }, [loadData, selectedUnit]);

  async function handleApprove(id, approved) {
    setError('');
    setSwapNotice('');
    try {
      const res = await apiFetch(`/scale/requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ approved }) });
      if (!res.ok) throw new Error();
      loadData();
    } catch { setError(approved ? 'Não foi possível aprovar.' : 'Não foi possível rejeitar.'); }
  }

  async function handleExecuteSwap(reqRow) {
    if (!swapSubId || !reqRow.target_shift_id) return;
    if (!confirm('Aprovar a troca, atualizar a escala publicada e avisar os colaboradores no WhatsApp?')) return;
    setError('');
    setSwapNotice('');
    try {
      const res = await apiFetch('/scale/execute-swap', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          unit_id: selectedUnit,
          target_shift_id: reqRow.target_shift_id,
          substitute_employee_id: swapSubId,
          request_id: reqRow.id,
          notify_whatsapp: true,
          confirmed: true,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível efetivar a troca.');
      setSwapTarget(null);
      setSwapSubId('');
      setSwapNotice(body.data?.message || 'Troca efetivada na escala publicada.');
      loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível efetivar a troca.');
    }
  }

  return (
    <div className="module-content space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" type="button" onClick={() => setShowAddRequest(true)}>+ Nova solicitação</Button>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {swapNotice && <p role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">{swapNotice}</p>}
      {loading && <p className="loading-text">Carregando...</p>}
      <div className="admin-list">
        {requests?.map((r) => (
          <div key={r.id} className="admin-row flex-wrap gap-2">
            <div>
              <span className="row-title">{r.request_type === 'time_off' ? 'Folga' : r.request_type === 'swap' ? 'Troca' : r.request_type === 'unavailability' ? 'Indisponibilidade' : 'Correção'}</span>
              <span className="row-sub">{r.scale_employees?.display_name || 'Funcionário'} · {r.status === 'pending' ? 'Pendente' : r.status === 'approved' ? 'Aprovada' : r.status === 'rejected' ? 'Rejeitada' : 'Cancelada'}{r.reason ? ` · ${r.reason}` : ''}</span>
            </div>
            {r.status === 'pending' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {r.request_type === 'swap' && r.target_shift_id && (
                  <Button
                    size="sm"
                    type="button"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setSwapTarget(swapTarget === r.id ? null : r.id);
                      const firstSub = employees.find((e) => e.id !== r.requester_employee_id);
                      setSwapSubId(firstSub?.id || '');
                    }}
                  >
                    Trocar na escala + WhatsApp
                  </Button>
                )}
                <Button size="sm" type="button" variant={r.request_type === 'swap' && r.target_shift_id ? 'outline' : 'default'} className="h-7 px-2.5 text-xs" onClick={() => handleApprove(r.id, true)}>Aprovar</Button>
                <Button variant="outline" size="sm" type="button" className="h-7 px-2.5 text-xs" onClick={() => handleApprove(r.id, false)}>Rejeitar</Button>
              </div>
            )}
            {swapTarget === r.id && (
              <div className="w-full flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                <select
                  className="admin-select text-xs"
                  aria-label="Selecionar substituto"
                  value={swapSubId}
                  onChange={(e) => setSwapSubId(e.target.value)}
                >
                  {employees
                    .filter((e) => e.id !== r.requester_employee_id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>{e.display_name}</option>
                    ))}
                </select>
                <Button size="sm" type="button" className="h-7 px-2.5 text-xs" disabled={!swapSubId} onClick={() => handleExecuteSwap(r)}>
                  Confirmar troca e avisar
                </Button>
              </div>
            )}
          </div>
        ))}
        {requests?.length === 0 && <p className="empty-state">Nenhuma solicitação registrada.</p>}
      </div>
    </div>
  );
}

function EmployeesTab({ selectedUnit, companyId, setShowAddEmployee }) {
  const [employees, setEmployees] = useState(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/employees?unit_id=${selectedUnit}`);
      if (res.ok) setEmployees((await res.json()).data);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleDelete(emp, mode = 'delete') {
    if (mode === 'delete') {
      if (!confirm('Deseja realmente excluir este colaborador? Esta ação não poderá ser desfeita.')) return;
    }
    setBusyId(emp.id);
    setFeedback(null);
    try {
      const query = mode === 'archive' ? `/scale/employees?id=${emp.id}&mode=archive` : `/scale/employees?id=${emp.id}`;
      const res = await apiFetch(query, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: body.error || 'Não foi possível excluir o colaborador.',
          canArchive: Boolean(body.can_archive),
          employee: emp,
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: body.message || (mode === 'archive' ? 'Colaborador arquivado com sucesso.' : 'Colaborador excluído com sucesso.'),
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível excluir o colaborador.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="module-content space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" type="button" onClick={() => setShowAddEmployee(true)}>+ Novo funcionário</Button>
      </div>
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-md border px-3 py-2 text-sm space-y-2 ${
            feedback.type === 'error'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-emerald-500/40 bg-emerald-500/10 text-foreground'
          }`}
        >
          <p>{feedback.text}</p>
          {feedback.canArchive && feedback.employee && (
            <Button
              size="sm"
              type="button"
              variant="outline"
              disabled={busyId === feedback.employee.id}
              onClick={() => handleDelete(feedback.employee, 'archive')}
            >
              Arquivar {feedback.employee.display_name} (preservar histórico)
            </Button>
          )}
        </div>
      )}
      {loading && <p className="loading-text">Carregando...</p>}
      <div className="admin-list">
        {employees?.map((emp) => (
          <div key={emp.id} className="admin-row">
            <div><span className="row-title">{emp.display_name}</span><span className="row-sub">{emp.active ? 'Ativo' : 'Inativo'}</span></div>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              disabled={busyId === emp.id}
              onClick={() => handleDelete(emp, 'delete')}
              title="Excluir colaborador"
              aria-label={`Excluir ${emp.display_name}`}
            >
              <IconTrash />
            </Button>
          </div>
        ))}
        {employees?.length === 0 && <p className="empty-state">Nenhum funcionário cadastrado.</p>}
      </div>
    </div>
  );
}

function VersionsTab({ selectedUnit }) {
  const [versions, setVersions] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/scale/versions?unit_id=${selectedUnit}`);
      if (res.ok) setVersions((await res.json()).data);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleCancel(id) {
    const reason = prompt('Motivo do cancelamento?');
    if (!reason) return;
    try {
      await apiFetch('/scale/versions/cancel', { method: 'POST', body: JSON.stringify({ version_id: id, reason }) });
      loadData();
    } catch { /* ignore */ }
  }

  return (
    <div className="module-content">
      {loading && <p className="loading-text">Carregando...</p>}
      <div className="admin-list">
        {versions?.map((v) => (
          <div key={v.id} className="admin-row">
            <div>
              <span className="row-title">{v.version_label}</span>
              <span className="row-sub">{formatDateShort(v.period_start)} a {formatDateShort(v.period_end)} · Publicada em {new Date(v.published_at).toLocaleString('pt-BR')}{v.cancelled_at ? ` · Cancelada: ${v.cancel_reason}` : ''}</span>
            </div>
            {!v.cancelled_at && <Button variant="outline" className="toggle-btn" style={{ fontSize: 11, padding: '5px 12px' }} onClick={() => handleCancel(v.id)}>Cancelar versão</Button>}
          </div>
        ))}
        {versions?.length === 0 && <p className="empty-state">Nenhuma versão publicada ainda.</p>}
      </div>
    </div>
  );
}

function EmployeeView({ activeOrg, initialSection }) {
  const [tab, setTab] = useState(() => validSection(TABS_EMPLOYEE, initialSection, 'my-shifts'));
  const [shifts, setShifts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [requests, setRequests] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [shiftsRes, reqRes] = await Promise.all([
        apiFetch('/scale/my-shifts'),
        apiFetch('/scale/requests?unit_id=' + (activeOrg?.unit_id || '')),
      ]);
      if (shiftsRes.ok) setShifts((await shiftsRes.json()).data);
      if (reqRes.ok) setRequests((await reqRes.json()).data);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [activeOrg]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleConfirm(shiftId, employeeId, companyId, unitId, response) {
    try {
      await apiFetch('/scale/confirmations', { method: 'POST', body: JSON.stringify({ shift_id: shiftId, employee_id: employeeId, company_id: companyId, unit_id: unitId, response }) });
      loadData();
    } catch { /* ignore */ }
  }

  return (
    <div className="module-shell">
      <div className="module-header">
        <div><span className="module-kicker">Minha escala</span><h2>Atentai Escala</h2></div>
      </div>
      <nav className="admin-tabs">{TABS_EMPLOYEE.map((t) => <Button variant="outline" key={t.key} className={`admin-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</Button>)}</nav>
      {loading && <p className="loading-text">Carregando...</p>}

      {tab === 'my-shifts' && (
        <div className="module-content">
          <div className="admin-list">
            {shifts?.map((s) => {
              const conf = s.scale_shift_confirmations?.[0];
              return (
                <div key={s.id} className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <span className="row-title">{formatDate(s.starts_at)} às {formatDate(s.ends_at)}</span>
                    <span className="row-sub">{SHIFT_STATUS[s.status] || s.status}{s.break_minutes > 0 ? ` · Pausa ${s.break_minutes}min` : ''}</span>
                  </div>
                  {s.status === 'pending_confirmation' && !conf && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Button variant="outline" className="toggle-btn on" style={{ fontSize: 11, padding: '5px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'available')}>Posso</Button>
                      <Button variant="outline" className="toggle-btn" style={{ fontSize: 11, padding: '5px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'unavailable')}>Não posso</Button>
                      <Button variant="outline" className="toggle-btn" style={{ fontSize: 11, padding: '5px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'swap')}>Quero propor troca</Button>
                      <Button variant="outline" className="toggle-btn" style={{ fontSize: 11, padding: '5px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'talk_manager')}>Falar com gestor</Button>
                    </div>
                  )}
                  {conf && <span className="scale-conflict-badge warning">Você respondeu: {conf.response === 'available' ? 'Posso' : conf.response === 'unavailable' ? 'Não posso' : conf.response === 'swap' ? 'Quero trocar' : 'Falar com gestor'}</span>}
                </div>
              );
            })}
            {shifts?.length === 0 && <p className="empty-state">Você não tem turnos atribuídos no momento.</p>}
          </div>
        </div>
      )}

      {tab === 'my-availability' && (
        <div className="module-content">
          <p className="empty-state">Disponibilidade semanal será configurável aqui em breve. Use "Minhas solicitações" para registrar indisponibilidades pontuais.</p>
        </div>
      )}

      {tab === 'my-requests' && (
        <div className="module-content">
          <div className="admin-list">
            {requests?.filter((r) => r.status === 'pending').map((r) => (
              <div key={r.id} className="admin-row">
                <div><span className="row-title">{r.request_type === 'time_off' ? 'Folga' : r.request_type === 'swap' ? 'Troca' : r.request_type === 'unavailability' ? 'Indisponibilidade' : 'Correção'}</span><span className="row-sub">{r.status === 'pending' ? 'Pendente' : r.status === 'approved' ? 'Aprovada' : 'Rejeitada'}{r.reason ? ` · ${r.reason}` : ''}</span></div>
              </div>
            ))}
            {(!requests || requests.filter((r) => r.status === 'pending').length === 0) && <p className="empty-state">Nenhuma solicitação pendente.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-card" style={{ width: 'min(100%, 440px)' }}>
        <Button variant="outline" className="auth-close" onClick={onClose} aria-label="Fechar">×</Button>
        <div className="auth-heading"><h2 style={{ fontSize: 20 }}>{title}</h2></div>
        {children}
      </section>
    </div>
  );
}

function IconTrash() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" /></svg>; }

function AddShiftModal({ selectedUnit, companyId, onClose, onSaved }) {
  const [employees, setEmployees] = useState(null);
  const [employeeId, setEmployeeId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [breakMinutes, setBreakMinutes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const res = await apiFetch(`/scale/employees?unit_id=${selectedUnit}`);
      if (res.ok) setEmployees((await res.json()).data);
    })();
  }, [selectedUnit]);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      if (!employeeId || !startsAt || !endsAt) throw new Error('Preencha todos os campos');
      const res = await apiFetch('/scale/shifts', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: selectedUnit, employee_id: employeeId, starts_at: startsAt, ends_at: endsAt, break_minutes: Number(breakMinutes) }) });
      if (!res.ok) throw new Error();
      onSaved();
    } catch { setError('Não foi possível criar o turno. Verifique conflitos de horário.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Novo turno" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Funcionário<select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="">Selecione...</option>{employees?.map((emp) => <option key={emp.id} value={emp.id}>{emp.display_name}</option>)}</select></label>
    <label>Início<input value={startsAt} onChange={(e) => setStartsAt(e.target.value)} type="datetime-local" /></label>
    <label>Fim<input value={endsAt} onChange={(e) => setEndsAt(e.target.value)} type="datetime-local" /></label>
    <label>Pausa (minutos)<input value={breakMinutes} onChange={(e) => setBreakMinutes(e.target.value)} type="number" min="0" max="1440" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar'}</Button>
  </form></Modal>;
}

function AddEmployeeModal({ companyId, unitId, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      if (!name.trim()) throw new Error('Informe o nome');
      const res = await apiFetch('/scale/employees', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: unitId, display_name: name.trim() }) });
      if (!res.ok) throw new Error();
      onSaved();
    } catch { setError('Não foi possível cadastrar.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Novo funcionário" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do colaborador" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar'}</Button>
  </form></Modal>;
}

function AddRequestModal({ companyId, unitId, onClose, onSaved }) {
  const [employees, setEmployees] = useState(null);
  const [employeeId, setEmployeeId] = useState('');
  const [requestType, setRequestType] = useState('time_off');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const res = await apiFetch(`/scale/employees?unit_id=${unitId}`);
      if (res.ok) setEmployees((await res.json()).data);
    })();
  }, [unitId]);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      if (!employeeId) throw new Error('Selecione o funcionário');
      const res = await apiFetch('/scale/requests', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: unitId, requester_employee_id: employeeId, request_type: requestType, requested_starts_at: startsAt || null, requested_ends_at: endsAt || null, reason: reason || null }) });
      if (!res.ok) throw new Error();
      onSaved();
    } catch { setError('Não foi possível enviar.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Nova solicitação" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Funcionário<select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="">Selecione...</option>{employees?.map((emp) => <option key={emp.id} value={emp.id}>{emp.display_name}</option>)}</select></label>
    <label>Tipo<select value={requestType} onChange={(e) => setRequestType(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="time_off">Folga</option><option value="swap">Troca</option><option value="unavailability">Indisponibilidade</option><option value="correction">Correção</option></select></label>
    <label>Início (opcional)<input value={startsAt} onChange={(e) => setStartsAt(e.target.value)} type="datetime-local" /></label>
    <label>Fim (opcional)<input value={endsAt} onChange={(e) => setEndsAt(e.target.value)} type="datetime-local" /></label>
    <label>Motivo (opcional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex: Motivo pessoal" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Enviando...' : 'Enviar'}</Button>
  </form></Modal>;
}

function PublishModal({ unitId, companyId, onClose, onSaved }) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      if (!start || !end) throw new Error('Informe o período');
      if (end < start) throw new Error('A data final não pode ser anterior à inicial.');
      const res = await apiFetch('/scale/versions/publish', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: unitId, period_start: start, period_end: end, version_label: label || undefined }) });
      if (!res.ok) throw new Error();
      onSaved();
    } catch { setError('Não foi possível publicar. Verifique as regras e conflitos antes.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Publicar escala" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Início do período<input value={start} onChange={(e) => setStart(e.target.value)} type="date" /></label>
    <label>Fim do período<input value={end} min={start} onChange={(e) => setEnd(e.target.value)} type="date" /></label>
    <label>Rótulo (opcional)<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex: Escala novembro" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Publicando...' : 'Publicar'}</Button>
  </form></Modal>;
}

function RulesModal({ selectedUnit, companyId, onClose, onSaved }) {
  const [dailyMax, setDailyMax] = useState(504);
  const [weeklyMax, setWeeklyMax] = useState(2520);
  const [minRest, setMinRest] = useState(660);
  const [minIntra, setMinIntra] = useState(60);
  const [weeklyRest, setWeeklyRest] = useState(1440);
  const [restDay, setRestDay] = useState('sabado_domingo');
  const [minCoverage, setMinCoverage] = useState(1);
  const [source, setSource] = useState('contrato');
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [effectiveTo, setEffectiveTo] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const res = await apiFetch('/scale/rules', { method: 'POST', body: JSON.stringify({
        company_id: companyId, unit_id: selectedUnit,
        daily_max_minutes: Number(dailyMax), weekly_max_minutes: Number(weeklyMax),
        min_rest_minutes: Number(minRest), min_intrajourney_break_minutes: Number(minIntra),
        weekly_rest_minutes: Number(weeklyRest), rest_day: restDay, min_coverage: Number(minCoverage),
        source, effective_from: effectiveFrom, effective_to: effectiveTo || null,
        notes: notes || undefined,
      }) });
      if (!res.ok) throw new Error();
      onSaved();
    } catch { setError('Não foi possível salvar as regras.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Configurar regras de jornada" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Jornada diária máxima (minutos)<input type="number" value={dailyMax} onChange={(e) => setDailyMax(e.target.value)} /></label>
    <label>Jornada semanal máxima (minutos)<input type="number" value={weeklyMax} onChange={(e) => setWeeklyMax(e.target.value)} /></label>
    <label>Intervalo entre jornadas (minutos)<input type="number" value={minRest} onChange={(e) => setMinRest(e.target.value)} /></label>
    <label>Pausa intrajornada mínima (minutos)<input type="number" value={minIntra} onChange={(e) => setMinIntra(e.target.value)} /></label>
    <label>Repouso semanal (minutos)<input type="number" value={weeklyRest} onChange={(e) => setWeeklyRest(e.target.value)} /></label>
    <label>Dia de repouso<select value={restDay} onChange={(e) => setRestDay(e.target.value)} className="admin-select" style={{ height: 40 }}>{REST_DAY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label>Cobertura mínima<input type="number" value={minCoverage} onChange={(e) => setMinCoverage(e.target.value)} min="1" /></label>
    <label>Fonte<select value={source} onChange={(e) => setSource(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="lei">Lei</option><option value="acordo_coletivo">Acordo coletivo</option><option value="contrato">Contrato</option><option value="costume">Costume</option></select></label>
    <label>Vigência desde<input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} /></label>
    <label>Vigência até (opcional)<input type="date" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} /></label>
    <label>Observações (opcional)<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex: Baseado no acordo coletivo 2026" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar regras'}</Button>
  </form></Modal>;
}

