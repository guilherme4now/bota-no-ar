import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { AlertTriangle, Bell, CalendarDays, CalendarCheck2, CheckCircle2, ChevronRight, Clock, MessageCircle, RefreshCw, ShieldCheck, Sparkles, Trash2, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from './lib/api';
import WhatsAppConnectWizard from './WhatsAppConnectWizard';
import { REST_DAY_OPTIONS, restDayLabel } from './lib/scaleRestDays';
import ScaleCrmTab from './ScaleCrmTab';
import ScaleSetupEntry from './ScaleSetupEntry';
import ScaleLegalUpdatePanel from './ScaleLegalUpdatePanel';
import ScalePlanningTab from './ScalePlanningTab';
import ScaleSavedResults from './ScaleSavedResults';
import ScaleVacationsTab from './ScaleVacationsTab';
import { ModuleNavigation } from './ModuleNavigation';
import { scaleOverviewMetrics, readOverviewList } from '@/lib/scale/scale-overview';
import { reviewSwapCandidates } from '@/lib/scale/swap-review';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { manualShiftIssue } from '@/lib/scale/manual-validation';
import { formatUnitShift, resolveShiftTimezone } from '@/lib/scale/shift-display';
import { validSection } from '@/lib/module-destinations';
const AgentModule = lazy(() => import('./AgentModule'));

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
  { key: 'fiscal', label: 'Reforma tributária' },
];

const ALL_MANAGER_SECTIONS = [
  { key: 'overview' }, { key: 'planning' }, { key: 'results' }, { key: 'agenda' }, { key: 'shifts' },
  { key: 'conflicts' }, { key: 'rules' }, { key: 'versions' },
  { key: 'crm' }, { key: 'employees' }, { key: 'vacations' }, { key: 'requests' },
  { key: 'chat' }, { key: 'whatsapp' }, { key: 'fiscal' },
];

const PLANNING_PRIMARY_SUBTABS = [
  { key: 'planning', label: 'Gerar escala' },
  { key: 'results', label: 'Minhas escalas' },
  { key: 'agenda', label: 'Agenda' },
];

const PLANNING_ADVANCED_SUBTABS = [
  { key: 'conflicts', label: 'Alertas' },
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
  if (tab === 'fiscal') return 'fiscal';
  if (['planning', 'results', 'agenda', 'shifts', 'conflicts', 'rules', 'versions'].includes(tab)) return 'planning';
  if (['crm', 'employees', 'vacations', 'requests'].includes(tab)) return 'crm';
  if (['chat', 'whatsapp'].includes(tab)) return 'chat';
  return 'overview';
}

const TABS_EMPLOYEE = [
  { key: 'my-shifts', label: 'Meus turnos' },
  { key: 'my-availability', label: 'Disponibilidade' },
  { key: 'my-requests', label: 'Minhas solicitações' },
];

export default function ScaleModule({ activeOrg, initialSection, userId, navigationRequest, onSectionChange }) {
  const [tab, setTab] = useState(() => validSection(ALL_MANAGER_SECTIONS, initialSection, 'overview'));
  const [units, setUnits] = useState(null);
  const [unitLoadError, setUnitLoadError] = useState('');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [visitedPlanningUnit, setVisitedPlanningUnit] = useState('');
  const [resultMonth, setResultMonth] = useState(undefined);
  useEffect(() => { if (tab === 'planning' && selectedUnit) setVisitedPlanningUnit(selectedUnit); }, [tab, selectedUnit]);
  const [dataVersion, setDataVersion] = useState(0);
  const refreshData = () => setDataVersion((v) => v + 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAddShift, setShowAddShift] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [showAddRequest, setShowAddRequest] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupHandoff, setSetupHandoff] = useState('');
  const [calculationRequest, setCalculationRequest] = useState({ unit: '', sequence: 0 });
  useEffect(() => {
    if (!setupOpen && tab === 'planning' && setupHandoff === selectedUnit) {
      document.getElementById('scale-setup-handoff')?.scrollIntoView?.({ block: 'start' });
    }
  }, [setupOpen, tab, setupHandoff, selectedUnit]);
  const [scaleChatPrompt, setScaleChatPrompt] = useState('');
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [creatingUnit, setCreatingUnit] = useState(false);
  const [unitError, setUnitError] = useState('');
  const [deleteUnitTarget, setDeleteUnitTarget] = useState(null);
  const [deletingUnit, setDeletingUnit] = useState(false);
  const [deleteUnitError, setDeleteUnitError] = useState('');

  const companyId = activeOrg?.company_id;
  // A preference only, scoped by authenticated user and company. Authorization
  // still comes from the fresh server list, never from browser storage.
  const unitPreferenceKey = userId && companyId ? `atentai:scale:last-unit:${userId}:${companyId}` : null;
  const isManager = activeOrg?.role === 'owner' || activeOrg?.role === 'admin' || activeOrg?.role === 'manager';
  // Keep the sidebar aligned with in-module navigation, including repeated shortcuts.
  useEffect(() => {
    setTab(validSection(ALL_MANAGER_SECTIONS, initialSection, 'overview'));
  }, [initialSection, navigationRequest]);
  useEffect(() => {
    if (isManager) onSectionChange?.(tab);
  }, [isManager, tab, onSectionChange]);
  const tabs = isManager ? TABS_MANAGER : TABS_EMPLOYEE;
  const selectedUnitObj = (units || []).find((u) => u.id === selectedUnit) || null;
  const unitTimezone = selectedUnitObj?.timezone || 'America/Sao_Paulo';
  const askAssistant = (prompt) => { setScaleChatPrompt(prompt); setTab('chat'); };

  const loadUnits = useCallback(async () => {
    if (!companyId) return;
    setUnitLoadError('');
    try {
      const res = await apiFetch('/org/units?company_id=' + encodeURIComponent(companyId));
      if (!res.ok) throw new Error('Não foi possível carregar as unidades.');
      const body = await res.json();
      if (!Array.isArray(body.data)) throw new Error('Lista de unidades indisponível.');
      setUnits(body.data);
      let remembered = '';
      try { if (unitPreferenceKey) remembered = localStorage.getItem(unitPreferenceKey) || ''; } catch { /* unavailable storage */ }
      setSelectedUnit(current => body.data.some(unit => unit.id === current) ? current :
        body.data.some(unit => unit.id === remembered) ? remembered : (body.data[0]?.id || ''));
    } catch {
      setUnitLoadError('Não foi possível consultar as unidades. Tente novamente.');
    }
  }, [companyId, unitPreferenceKey]);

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
  useEffect(() => {
    if (!unitPreferenceKey || !units || !isManager) return;
    try {
      if (units.some(unit => unit.id === selectedUnit)) localStorage.setItem(unitPreferenceKey, selectedUnit);
      else if (units.length === 0) localStorage.removeItem(unitPreferenceKey);
    } catch { /* preference must never block planning */ }
  }, [unitPreferenceKey, units, selectedUnit, isManager]);

  if (!isManager) return <EmployeeView activeOrg={activeOrg} initialSection={initialSection} />;

  return (
    <div className="module-shell">
      <div className="module-header">
        <div>
          <span className="module-kicker">Gestão de equipe</span>
          <h2>Atentai Escala 5x2</h2>
        </div>
        <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
          {units && units.length > 0 && (
            <select
              aria-label="Selecionar empresa ou unidade"
              value={selectedUnit}
              onChange={(e) => {
                setShowAddShift(false); setShowAddEmployee(false); setShowAddRequest(false); setShowRules(false);
                setSetupOpen(false); setScaleChatPrompt(''); setResultMonth(undefined); setError('');
                setSelectedUnit(e.target.value);
              }}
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
            <details className="relative">
              <summary className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">Gerenciar unidade</summary>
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
            </details>
          )}
        </div>
      </div>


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
              A conexão do WhatsApp depende das configurações e dos limites da sua conta.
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

      {unitLoadError && <div className="mb-3 flex flex-wrap items-center gap-3" role="alert"><span className="text-sm text-destructive">{unitLoadError}</span><Button variant="outline" size="sm" onClick={() => void loadUnits()}>Recarregar unidades</Button></div>}
      {!units && !unitLoadError && <p role="status" className="loading-text">Carregando unidades…</p>}
      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      {!selectedUnit && units && units.length === 0 && <p className="empty-state">Nenhuma empresa/unidade cadastrada. Clique em "+ Nova empresa / unidade" acima para começar.</p>}
      {selectedUnit && <>
        <ScaleSetupEntry userId={userId} onPlan={() => setTab('planning')} showLauncher={tab === 'overview'} onImportTeam={() => setTab('crm')} key={selectedUnit} companyId={companyId} unitId={selectedUnit} companyName={`${activeOrg?.companies?.name || 'Sua empresa'} · ${units?.find(u => u.id === selectedUnit)?.name || 'Unidade'}`} open={setupOpen} onOpenChange={setSetupOpen} onComplete={(calculate) => { setSetupHandoff(selectedUnit); setCalculationRequest(previous => ({ unit: calculate ? selectedUnit : '', sequence: previous.sequence + 1 })); setSetupOpen(false); refreshData(); setTab('planning'); }} />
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
            <details open={PLANNING_ADVANCED_SUBTABS.some(sub => sub.key === tab) || undefined}>
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground px-2 py-1">Opções avançadas</summary>
              <div className="flex flex-wrap items-center gap-1.5">
              {PLANNING_ADVANCED_SUBTABS.map((sub) => (
                <Button variant="ghost" size="sm" key={sub.key} type="button" className={`h-7 px-2.5 text-xs ${tab === sub.key ? 'bg-accent text-foreground font-semibold' : 'text-muted-foreground'}`} onClick={() => setTab(sub.key)}>
                  {sub.label}
                </Button>
              ))}
              </div>
            </details>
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
        {tab === 'crm' && <ScaleCrmTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} onContinue={() => setTab('planning')} />}
        {tab === 'chat' && <Suspense fallback={<p className="loading-text">Abrindo assistente…</p>}><AgentModule key={`${companyId}:${selectedUnit}`} activeOrg={activeOrg} unitId={selectedUnit} scaleOnly compact initialContext="escala" initialInput={scaleChatPrompt} /></Suspense>}
        {tab === 'planning' && setupHandoff === selectedUnit && <div id="scale-setup-handoff" role="status" className="mb-4 rounded-xl border border-border bg-card p-4"><strong>Configuração salva</strong><p className="text-sm text-muted-foreground">O cálculo usa o período configurado. Revise a proposta antes de salvar ou publicar.</p></div>}
        {(tab === 'planning' || visitedPlanningUnit === selectedUnit) && <div hidden={tab !== 'planning'}><ScalePlanningTab active={tab === 'planning'} key={`${userId || ""}:${companyId}:${selectedUnit}:${calculationRequest.sequence}`} autoCalculate={calculationRequest.unit === selectedUnit} onAutoCalculateConsumed={() => setCalculationRequest(previous => ({ ...previous, unit: '' }))} companyId={companyId} unitId={selectedUnit} userId={userId} onPublished={refreshData} onOpenSetup={() => setSetupOpen(true)} onOpenTeam={() => setTab('crm')} onOpenAgenda={() => setTab('agenda')} onOpenResults={(month) => { setResultMonth(month); setTab('results'); }} /></div>}
        {tab === 'results' && <ScaleSavedResults key={`${companyId}:${selectedUnit}:${resultMonth || 'current'}`} companyId={companyId} unitId={selectedUnit} timezone={unitTimezone} initialMonth={resultMonth} onPlan={() => setTab('planning')} />}
        {tab === 'vacations' && <ScaleVacationsTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} />}

        {tab === 'overview' && (
          <div className="space-y-6">
            <ScaleOverviewTab key={`${selectedUnit}:${dataVersion}`} selectedUnit={selectedUnit} timezone={unitTimezone} onNavigate={(nextTab) => setTab(nextTab)} onOpenSetup={() => setSetupOpen(true)} />
            <form
              className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (scaleChatPrompt.trim()) askAssistant(scaleChatPrompt.trim());
              }}
            >
              <h3 className="flex items-center gap-2 text-base font-semibold"><Sparkles className="size-5 text-primary" aria-hidden="true" /> Assistente AtentAI</h3>
              <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
              <input
                type="text"
                value={scaleChatPrompt}
                onChange={(e) => setScaleChatPrompt(e.target.value)}
                placeholder="O que você precisa resolver hoje?"
                aria-label="Conversar com o Atentai Escala"
                className="h-10 w-full sm:flex-1 rounded-xl border border-transparent bg-background px-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/40 focus:outline-none"
              />
              <Button type="submit" className="min-h-11 w-full sm:w-auto px-4 shrink-0" disabled={!scaleChatPrompt.trim()}>
                Abrir conversa
              </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  ['Organizar folgas', 'Ajude-me a organizar as folgas da minha equipe. Que dados você precisa?'],
                  ['Encontrar substituto', 'Preciso encontrar um substituto para um turno. Pergunte qual turno e faça uma análise sem publicar alterações.'],
                ].map(([label, prompt]) => <Button type="button" key={label} variant="outline" className="min-h-10 h-auto whitespace-normal text-left" onClick={() => askAssistant(prompt)}>{label}</Button>)}
              </div>
            </form>
            <section className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-0"><h3 className="text-base font-semibold">Reforma tributária</h3><p className="text-sm text-muted-foreground">Orientação inclusa no plano Escala, com uso de IA conforme saldo.</p></div>
              <Button variant="outline" className="min-h-11" onClick={() => setTab('fiscal')}>Abrir orientação tributária</Button>
            </section>
            <details className="rounded-xl border border-border bg-card px-4 py-2"><summary className="cursor-pointer py-3 text-sm font-medium"><ShieldCheck className="inline size-4 mr-2 text-primary" aria-hidden="true" /> Legislação, sindicato e atualizações</summary><ScaleLegalUpdatePanel /></details>
          </div>
        )}
        {tab === 'fiscal' && (
            <section aria-label="Reforma tributária" className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
              <div className="space-y-1"><p className="text-xs font-medium text-primary">Incluso no plano Escala</p><h3 className="text-lg font-semibold">Reforma tributária, sem complicação</h3><p className="text-sm text-muted-foreground">Organize as dúvidas e os próximos passos da sua empresa. As respostas devem indicar fontes oficiais e data de consulta. Confirme as orientações com sua contabilidade antes de decidir.</p></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['Diagnóstico da minha empresa','Entenda o que precisa ser revisado','Pergunte meu regime tributário e atividade. Faça um checklist de adaptação à reforma tributária com fontes oficiais e data de consulta; não invente exigências.'],
                  ['Prazos e mudanças','Acompanhe as próximas etapas','Quais prazos e mudanças da reforma tributária afetam meu regime? Pergunte o regime primeiro, consulte fontes oficiais e informe a data.'],
                  ['Notas e cadastros','Revise preparativos para documentos fiscais','Ajude a revisar os preparativos para notas e cadastro fiscal na reforma tributária. Pergunte meu regime e operação; cite fontes e não emita documentos.'],
                  ['Simular cenários','Compare premissas com a contabilidade','Quero comparar cenários da reforma tributária de forma educativa. Pergunte regime, atividade e valores; explicite premissas e limites e cite fontes oficiais. Não afirme alíquotas sem verificação.'],
                ].map(([label,description,prompt])=><button key={label} type="button" className="text-left rounded-xl border border-border p-4 hover:border-primary focus-visible:outline-primary" onClick={()=>askAssistant(prompt)}><strong className="block text-sm text-foreground">{label}</strong><span className="block text-xs text-muted-foreground mt-1">{description}</span></button>)}
              </div>
              <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-10 h-auto whitespace-normal" onClick={()=>askAssistant('Reforma tributária: quais mudanças preciso acompanhar na minha empresa? Consulte fontes oficiais, indique a data da informação e pergunte meu regime tributário se necessário.')}>Consultar reforma tributária</Button><Button variant="outline" asChild><a href="https://www.cgibs.gov.br/noticias" target="_blank" rel="noopener noreferrer">Notícias oficiais do IBS</a></Button></div>
              <p className="text-xs text-muted-foreground">Uso de IA conforme saldo. Pelo WhatsApp conectado da Escala: envie “Reforma tributária”.</p>
            </section>
        )}
        {tab === 'agenda' && <AgendaTab key={`${selectedUnit}:${dataVersion}`} selectedUnit={selectedUnit} timezone={unitTimezone} companyId={companyId} setShowAddShift={setShowAddShift} onPlan={() => setTab('planning')} />}
        {tab === 'shifts' && <ShiftsTab key={`${selectedUnit}:${dataVersion}`} selectedUnit={selectedUnit} timezone={selectedUnitObj?.timezone} companyId={companyId} setShowAddShift={setShowAddShift} />}
        {tab === 'rules' && <RulesTab key={selectedUnit + ':' + dataVersion} selectedUnit={selectedUnit} companyId={companyId} setShowRules={setShowRules} />}
        {tab === 'conflicts' && <ConflictsTab key={`${selectedUnit}:${dataVersion}`} selectedUnit={selectedUnit} />}
        {tab === 'requests' && <RequestsTab key={`${selectedUnit}:${dataVersion}`} selectedUnit={selectedUnit} companyId={companyId} timezone={unitTimezone} setShowAddRequest={setShowAddRequest} onPlan={() => setTab('planning')} onAsk={askAssistant} />}
        {tab === 'employees' && <ScaleCrmTab key={selectedUnit} companyId={companyId} unitId={selectedUnit} onContinue={() => setTab('planning')} />}
        {tab === 'versions' && <VersionsTab key={selectedUnit} selectedUnit={selectedUnit} />}
        {tab === 'whatsapp' && <div className="space-y-4"><WhatsAppConnectWizard activeOrg={activeOrg} moduleKey="scale" /><RestReminderStatus key={selectedUnit} companyId={companyId} unitId={selectedUnit} /></div>}
      </>}

      {showAddShift && <AddShiftModal key={selectedUnit} timezone={unitTimezone} selectedUnit={selectedUnit} companyId={companyId} onClose={() => setShowAddShift(false)} onSaved={() => { setShowAddShift(false); setError(''); refreshData(); }} />}
      {showAddEmployee && <AddEmployeeModal companyId={companyId} unitId={selectedUnit} onClose={() => setShowAddEmployee(false)} onSaved={() => { setShowAddEmployee(false); refreshData(); }} />}
      {showAddRequest && <AddRequestModal key={selectedUnit} timezone={unitTimezone} companyId={companyId} unitId={selectedUnit} onClose={() => setShowAddRequest(false)} onSaved={() => { setShowAddRequest(false); refreshData(); }} />}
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

function ScaleOverviewTab({ selectedUnit, timezone, onNavigate, onOpenSetup }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true); setLoadError(''); setData(null);
    Promise.all(['employees','shifts','requests','conflicts'].map(async resource =>
      readOverviewList(await apiFetch('/scale/' + resource + '?unit_id=' + encodeURIComponent(selectedUnit)))
    )).then(([employees,shifts,requests,conflicts]) => {
      if (current) setData({employees,shifts,requests,conflicts});
    }).catch(() => { if (current) setLoadError('Não foi possível atualizar a visão da equipe. Nenhum indicador foi confirmado.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [selectedUnit,retry]);
  if (loading) return <p className="loading-text" role="status">Atualizando a visão da equipe…</p>;
  if (loadError || !data) return <section className="rounded-xl border border-border bg-card p-4 space-y-2"><p role="alert" className="text-sm text-destructive">{loadError || 'Dados indisponíveis.'}</p><Button variant="outline" size="sm" onClick={() => setRetry(v => v+1)}>Tentar novamente</Button></section>;
  let metrics;
  try { metrics = scaleOverviewMetrics(data, timezone); }
  catch { return <p role="alert" className="text-sm text-destructive">Não foi possível calcular a agenda no fuso da unidade. Revise a configuração.</p>; }
  const {activeEmployees, scheduledToday, todayShifts, pendingRequests, criticalAlerts, upcomingShifts} = metrics;
  const dateLabel = metrics.today.split('-').reverse().join('/');
  const cards = [
    { label:'Equipe ativa', value:activeEmployees, detail:'Pessoas cadastradas', target:'crm', icon:Users },
    { label:'Escalados hoje', value:scheduledToday, detail:todayShifts + ' turno(s) publicado(s)', target:'agenda', icon:CalendarCheck2 },
    { label:'Pedidos pendentes', value:pendingRequests, detail:'Revisar folgas e trocas', target:'requests', icon:Bell, alert:pendingRequests>0 },
    { label:'Alertas críticos', value:criticalAlerts, detail:'Alertas registrados', target:'conflicts', icon:AlertTriangle, alert:criticalAlerts>0 },
  ];
  return (
    <section className="space-y-4" aria-label="Visão da equipe">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-lg font-semibold text-foreground">Sua equipe hoje</h3><p className="text-xs text-muted-foreground">{dateLabel} · horário da unidade</p></div>
        <Button variant="outline" className="min-h-11" onClick={() => setRetry(v => v+1)}><RefreshCw className="size-4" aria-hidden="true" /> Atualizar</Button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        {cards.map(card => <button key={card.target} type="button" onClick={() => onNavigate(card.target)} className="rounded-xl border border-border bg-card p-3 sm:p-4 text-left hover:bg-muted/30 focus-visible:outline focus-visible:outline-primary">
          <span className="flex items-start justify-between gap-1 text-sm font-medium text-muted-foreground">{card.label}<card.icon className={'size-4 shrink-0 ' + (card.alert?'text-amber-600 dark:text-amber-400':'text-primary')} aria-hidden="true" /></span>
          <strong className={'block mt-1 text-3xl font-semibold tabular-nums ' + (card.alert?'text-amber-600 dark:text-amber-400':'text-foreground')}>{card.value}</strong>
          <span className="block mt-1 text-xs text-muted-foreground">{card.detail}</span>
        </button>)}
      </div>
      <p className="text-xs text-muted-foreground">Os indicadores refletem os registros retornados pelo sistema. Escalados hoje não significa presença confirmada ou folga dos demais.</p>
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h3 className="text-base font-semibold">O que precisa da sua atenção</h3>
        {criticalAlerts > 0 && <Button variant="outline" className="w-full justify-between whitespace-normal h-auto py-3 text-left" onClick={() => onNavigate('conflicts')}>Revisar {criticalAlerts} alerta(s) de escala <ChevronRight className="h-4 w-4 shrink-0" /></Button>}
        {pendingRequests > 0 && <Button variant="outline" className="w-full justify-between whitespace-normal h-auto py-3 text-left" onClick={() => onNavigate('requests')}>Analisar {pendingRequests} pedido(s) de folga ou troca <ChevronRight className="h-4 w-4 shrink-0" /></Button>}
        {!criticalAlerts && !pendingRequests && <p className="text-sm text-muted-foreground">Nenhum pedido pendente ou alerta crítico retornado nesta consulta.</p>}
        </div>
      <div className="grid gap-2 sm:grid-cols-2">
          <Button className="min-h-11 h-auto py-3 whitespace-normal" onClick={() => onNavigate(activeEmployees?'planning':'crm')}><CalendarDays className="size-4" aria-hidden="true" />{!activeEmployees?'Cadastrar equipe':!upcomingShifts?'Gerar primeira escala':'Revisar próxima escala'}</Button>
          <Button variant="outline" className="min-h-11 h-auto py-3 whitespace-normal" onClick={() => onNavigate('results')}><CalendarCheck2 className="size-4" aria-hidden="true" /> Minhas escalas</Button>
          <Button variant="outline" className="min-h-11 h-auto py-3 whitespace-normal" onClick={() => onNavigate('whatsapp')}><MessageCircle className="size-4" aria-hidden="true" /> WhatsApp da equipe</Button>
          <Button variant="outline" className="min-h-11" onClick={() => onNavigate('crm')}><UserPlus className="size-4" aria-hidden="true" /> Gerenciar funcionários</Button>
          <Button variant="outline" className="min-h-11" onClick={() => onNavigate('vacations')}>Férias e ausências</Button>
          <Button variant="ghost" className="min-h-11 sm:col-span-2" onClick={() => onOpenSetup?.()}>Configuração da jornada</Button>
      </div>
    </section>
  );
}

function AgendaTab({ selectedUnit, timezone, setShowAddShift, onPlan }) {
  const [shifts, setShifts] = useState(null);
  const [view, setView] = useState('week');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadData = useCallback(async () => {
    setLoading(true); setError(''); setShifts(null);
    try {
      const rows = await readOverviewList(await apiFetch('/scale/shifts?unit_id=' + encodeURIComponent(selectedUnit)));
      if (rows.length >= 1000) throw new Error('Lista possivelmente incompleta.');
      setShifts(rows);
    } catch { setError('Não foi possível confirmar os turnos da agenda. Tente novamente.'); }
    finally { setLoading(false); }
  }, [selectedUnit]);
  useEffect(() => { loadData(); }, [loadData]);
  let today;
  try { today = formatInTimeZone(new Date(), timezone, 'yyyy-MM-dd'); }
  catch { return <p role="alert">Fuso horário da unidade inválido. Revise a configuração.</p>; }
  const count = view === 'week' ? 7 : 30;
  const base = view === 'week' ? startOfWeek(parseISO(today), { weekStartsOn: 1 }) : parseISO(today);
  const days = Array.from({ length: count }, (_, i) => format(addDays(base, offset * count + i), 'yyyy-MM-dd'));
  const label = (day) => parseISO(day).toLocaleDateString('pt-BR', { weekday:'short', day:'2-digit', month:'2-digit' });
  const time = (value) => formatInTimeZone(new Date(value), timezone, 'HH:mm');
  function shiftsForDay(day) {
    const start = +fromZonedTime(day + 'T00:00:00', timezone);
    const end = +fromZonedTime(format(addDays(parseISO(day), 1), 'yyyy-MM-dd') + 'T00:00:00', timezone);
    return (shifts || []).filter(s => +new Date(s.starts_at) < end && +new Date(s.ends_at) > start && s.status !== 'cancelled');
  }
  return (
    <section className="space-y-4" aria-label="Agenda da unidade">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold">Agenda da equipe</h3><p className="text-sm text-muted-foreground">Horário da unidade · {timezone}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" onClick={() => setShowAddShift(true)}>+ Turno</Button>
          <Button className="min-h-11" disabled={loading || !!error} onClick={onPlan}>Planejar e publicar</Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        {['week','month'].map(mode => <Button key={mode} type="button" variant={view===mode?'default':'outline'} aria-pressed={view===mode} className="min-h-11" onClick={()=>{setView(mode);setOffset(0);}}>{mode==='week'?'Semana':'30 dias'}</Button>)}
        <Button variant="outline" className="min-h-11" aria-label="Período anterior" onClick={()=>setOffset(v=>v-1)}>‹</Button>
        <Button variant="outline" className="min-h-11" onClick={()=>setOffset(0)}>Hoje</Button>
        <Button variant="outline" className="min-h-11" aria-label="Próximo período" onClick={()=>setOffset(v=>v+1)}>›</Button>
        <span className="text-sm text-muted-foreground" aria-live="polite">{formatDateShort(days[0])} – {formatDateShort(days[days.length-1])}</span>
      </div>
      {loading ? <p role="status" className="loading-text">Carregando agenda…</p> : error ? <div role="alert" className="rounded-xl border border-destructive/30 p-4 space-y-2"><p>{error}</p><Button variant="outline" onClick={loadData}>Tentar novamente</Button></div> : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {days.map(day => {
            const dayShifts = shiftsForDay(day);
            return <div key={day} className={'rounded-xl border bg-card p-3 space-y-2 min-w-0 ' + (day===today?'border-primary ring-1 ring-primary/20':'border-border')}>
              <h4 className="font-medium text-sm flex items-center justify-between">{label(day)}{day===today&&<span className="text-primary">Hoje</span>}</h4>
              {dayShifts.length ? dayShifts.map(s=><div key={s.id} className="rounded-lg bg-muted/50 p-2.5 text-sm space-y-1">
                <strong className="block break-words">{s.scale_employees?.display_name || 'Funcionário'}</strong>
                <span className="block">{time(s.starts_at)} – {time(s.ends_at)}{formatInTimeZone(new Date(s.starts_at),timezone,'yyyy-MM-dd')!==formatInTimeZone(new Date(s.ends_at),timezone,'yyyy-MM-dd')?' · atravessa meia-noite':''}</span>
                <span className={'text-xs font-medium ' + (s.status==='published'?'text-primary':'text-muted-foreground')}>{SHIFT_STATUS[s.status] || s.status}</span>
              </div>):<p className="text-sm text-muted-foreground">Nenhum turno registrado</p>}
            </div>;
          })}
        </div>
      )}
    </section>
  );
}

function ShiftsTab({ selectedUnit, companyId, timezone, setShowAddShift }) {
  const [shifts, setShifts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true); setError(''); setShifts(null);
    try {
      const res = await apiFetch(`/scale/shifts?unit_id=${selectedUnit}`);
      setShifts(await readOverviewList(res));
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
      {error && <div role="alert" className="space-y-2"><p className="auth-error">{error}</p><Button variant="outline" onClick={loadData}>Tentar novamente</Button></div>}
      {loading && <p className="loading-text" role="status">Carregando...</p>}
      <div className="admin-list">
        {shifts?.map((s) => (
          <div key={s.id} className="admin-row">
            <div>
              <span className="row-title">{s.scale_employees?.display_name || 'Funcionário'}</span>
              <span className="row-sub">{formatUnitShift(s.starts_at, timezone)} às {formatUnitShift(s.ends_at, timezone)} · {resolveShiftTimezone(timezone).label} · {SHIFT_STATUS[s.status] || s.status}{s.break_minutes > 0 ? ` · Pausa ${s.break_minutes}min` : ''}</span>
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true); setError(''); setRules(null); setVersions(null);
    try {
      const [rulesRes, verRes] = await Promise.all([
        apiFetch(`/scale/rules?unit_id=${selectedUnit}`),
        apiFetch(`/scale/rule-versions?unit_id=${selectedUnit}`),
      ]);
      if (!rulesRes.ok || !verRes.ok) throw new Error();
      setRules((await rulesRes.json()).data);
      setVersions((await verRes.json()).data);
    } catch { setError('Não foi possível consultar as regras e o histórico.'); }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  if (loading) return <p className="loading-text">Carregando...</p>;
  if(error)return <div role="alert" className="space-y-2"><p>{error}</p><Button variant="outline" onClick={loadData}>Tentar novamente</Button></div>;
  if (!rules) return <div className="space-y-3"><p className="empty-state">Regras da jornada incompletas — revisão necessária.</p><Button size="sm" type="button" onClick={() => setShowRules(true)}>Configurar regras</Button></div>;

  return (
    <div className="module-content space-y-5">
      <div className="bolso-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="section-h3 m-0">Regras atuais (versão {rules.version_number})</h3>
          <span className="text-xs text-muted-foreground">Edição com histórico requer atualização segura</span>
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true); setConflicts(null); setError(false);
    try {
      const res = await apiFetch(`/scale/conflicts?unit_id=${selectedUnit}`);
      if (!res.ok) throw new Error();
      const result=await res.json();
      if (!Array.isArray(result?.data)) throw new Error();
      setConflicts(result);
    } catch { setError(true); }
    finally { setLoading(false); }
  }, [selectedUnit]);

  useEffect(() => { loadData(); }, [loadData]);

  if (loading) return <p className="loading-text">Verificando...</p>;

  if (error) return <div role="alert" className="space-y-2"><p>Não foi possível verificar os conflitos.</p><Button variant="outline" onClick={loadData}>Tentar novamente</Button></div>;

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
        <p className="empty-state">Nenhum conflito detectado nesta consulta. Revise a semana no planejamento antes de publicar.</p>
      ) : <p className="empty-state">Verificando conflitos...</p>}
    </div>
  );
}

function RequestsTab({ selectedUnit, companyId, timezone, setShowAddRequest, onPlan, onAsk }) {
  const [requests, setRequests] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('pending');
  const [review, setReview] = useState(null);
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [candidateData, setCandidateData] = useState(null);
  const [candidateError, setCandidateError] = useState('');
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [ruleAnalysis,setRuleAnalysis] = useState('');
  const [ruleAnalysisLoading,setRuleAnalysisLoading] = useState(false);
  const loadData = useCallback(async () => {
    setLoading(true); setError(''); setRequests(null);
    try {
      const rows = await readOverviewList(await apiFetch('/scale/requests?unit_id=' + encodeURIComponent(selectedUnit)));
      if (rows.length >= 1000) throw new Error('Lista possivelmente incompleta.');
      setRequests(rows);
    } catch { setError('Não foi possível consultar as solicitações.'); }
    finally { setLoading(false); }
  }, [selectedUnit]);
  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => {
    if (!review) return;
    let current = true;
    setCandidateLoading(true); setCandidateError(''); setCandidateData(null);
    setRuleAnalysis(''); setRuleAnalysisLoading(true);
    const query = new URLSearchParams({company_id:companyId,unit_id:selectedUnit,request_id:review.id});
    apiFetch('/scale/review-swap?'+query.toString()).then(async res=>{
      const body=await res.json();
      if(!res.ok||body.data?.read_only!==true||typeof body.data.analysis!=='string') throw new Error('Análise indisponível');
      if(current)setRuleAnalysis(body.data.analysis);
    }).catch(()=>{if(current)setRuleAnalysis('Não foi possível confirmar a análise completa. Consulte o planejamento antes de decidir.');})
    .finally(()=>{if(current)setRuleAnalysisLoading(false);});
    Promise.all(['employees','shifts'].map(resource => apiFetch('/scale/' + resource + '?unit_id=' + encodeURIComponent(selectedUnit)).then(readOverviewList)))
      .then(([employees, shifts]) => {
        if (current) setCandidateData(reviewSwapCandidates(review, employees, shifts));
      }).catch(() => { if(current) setCandidateError('Não foi possível consultar a equipe e os turnos.'); })
      .finally(() => { if(current) setCandidateLoading(false); });
    return () => { current = false; };
  }, [review, selectedUnit, companyId]);
  const date = (value) => {
    if(!value) return 'Data não informada';
    try { return formatInTimeZone(new Date(value), timezone, 'dd/MM/yyyy HH:mm'); }
    catch { return 'Data indisponível'; }
  };
  const typeLabel = (r) => ({time_off:'Folga',swap:'Troca de turno',unavailability:'Indisponibilidade',correction:'Correção'}[r.request_type] || 'Solicitação');
  const statusLabel = (r) => ({pending:'Pendente',approved:'Aprovada',rejected:'Rejeitada',cancelled:'Cancelada'}[r.status] || r.status);
  async function handleDecision() {
    if(!decision || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await apiFetch('/scale/requests/' + decision.row.id + '/decision', {method:'POST',body:JSON.stringify({approved:decision.approved})});
      if(!res.ok) throw new Error('Não foi possível salvar a decisão.');
      setNotice(decision.approved?'Solicitação aprovada. Confira a escala publicada e a comunicação com a equipe.':'Solicitação rejeitada.');
      setDecision(null); await loadData();
    } catch { setError('Não foi possível salvar a decisão. Consulte a solicitação antes de tentar novamente.'); setDecision(null); }
    finally { setBusy(false); }
  }
  const visible = (requests || []).filter(r=>filter==='all'||r.status===filter);
  return (
    <section className="space-y-4" aria-label="Solicitações de folga e troca">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold">Solicitações da equipe</h3><p className="text-sm text-muted-foreground">Revise o pedido antes de alterar a escala.</p></div>
        <Button className="min-h-11" onClick={setShowAddRequest}>+ Nova solicitação</Button>
      </header>
      {notice && <p role="status" className="rounded-lg border bg-card p-3">{notice}</p>}
      {error && <div role="alert" className="rounded-lg border border-destructive/30 p-3 space-y-2"><p className="text-destructive">{error}</p><Button variant="outline" disabled={busy} onClick={loadData}>Atualizar solicitações</Button></div>}
      {loading ? <p role="status">Carregando solicitações…</p> : requests && <>
        <div className="flex flex-wrap gap-2">
          {[['pending','Pendentes'],['approved','Aprovadas'],['all','Todas']].map(([value,label])=><Button key={value} variant={filter===value?'default':'outline'} aria-pressed={filter===value} className="min-h-11" onClick={()=>setFilter(value)}>{label}{value==='pending'?' ('+requests.filter(r=>r.status==='pending').length+')':''}</Button>)}
        </div>
        {!visible.length && <div className="rounded-xl border border-border bg-card p-5 text-center text-muted-foreground">Nenhuma solicitação neste filtro.</div>}
        {visible.map(r=><article key={r.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <div><h4 className="font-semibold">{r.scale_employees?.display_name || 'Funcionário'}</h4><p className="text-sm text-muted-foreground">{typeLabel(r)}</p></div>
            <span className={'self-start rounded-full border px-2.5 py-1 text-xs font-medium '+(r.status==='pending'?'border-amber-500/40 text-amber-700 dark:text-amber-300':'border-border text-muted-foreground')}>{statusLabel(r)}</span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2 text-sm">
            <div><dt className="text-muted-foreground">Início solicitado</dt><dd>{date(r.requested_starts_at)}</dd></div>
            <div><dt className="text-muted-foreground">Fim solicitado</dt><dd>{date(r.requested_ends_at)}</dd></div>
          </dl>
          {r.reason && <p className="text-sm break-words">{r.reason}</p>}
          {r.status==='pending' && <div className="grid gap-2 sm:grid-cols-2">
            {r.request_type==='swap' ? <Button className="min-h-11 h-auto whitespace-normal" onClick={()=>setReview(r)}>Revisar troca e possíveis substitutos</Button> : <Button className="min-h-11" disabled={busy} onClick={()=>setDecision({row:r,approved:true})}>Revisar aprovação</Button>}
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>setDecision({row:r,approved:false})}>Rejeitar pedido</Button>
          </div>}
        </article>)}
      </>}
      <Dialog open={!!review} onOpenChange={open=>{if(!open)setReview(null);}}>
        <DialogContent className="sm:max-w-lg max-h-[88dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Revisar troca de turno</DialogTitle><DialogDescription>{review?.scale_employees?.display_name || 'Funcionário'} · {date(review?.requested_starts_at)}</DialogDescription></DialogHeader>
          {candidateLoading && <p role="status">Consultando turnos e equipe…</p>}
          {candidateError && <p role="alert">{candidateError}</p>}
          {candidateData && <div className="space-y-3">
            <p className="text-sm">{candidateData.message}</p>
            {candidateData.target && <p className="text-sm font-medium">Turno atual: {date(candidateData.target.starts_at)} até {date(candidateData.target.ends_at)}</p>}
            {!!candidateData.candidates.length && <div className="rounded-lg border p-3 space-y-2"><h4 className="font-medium text-sm">Pessoas sem sobreposição nos turnos consultados</h4><ul className="space-y-1 text-sm">{candidateData.candidates.map(e=><li key={e.id}>{e.display_name}</li>)}</ul></div>}
            {!!candidateData.overlapping.length && <p className="text-sm text-muted-foreground">{candidateData.overlapping.length} pessoa(s) com outro turno no horário.</p>}
          </div>}
          <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2"><h4 className="font-medium text-sm">Análise de jornada e cobertura</h4>{ruleAnalysisLoading?<p role="status" className="text-sm">Verificando regras e folgas…</p>:<p className="text-sm whitespace-pre-line break-words" role="status">{ruleAnalysis}</p>}</div>
          <p className="text-sm rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">Esta é uma triagem, não uma autorização de substituição. Folgas, férias, jornada, cobertura e regras coletivas exigem revisão. A troca direta da escala publicada está pausada até que a validação e atualização do servidor sejam seguras. Nenhuma escala será modificada por esta tela.</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={()=>{setReview(null);onAsk('Analise possíveis alternativas para o pedido de troca de '+(review?.scale_employees?.display_name || 'um funcionário')+' em '+date(candidateData?.target?.starts_at || review?.requested_starts_at)+'. Não aprove, publique ou altere a escala.');}}>Analisar com assistente</Button>
            <Button onClick={()=>{setReview(null);onPlan();}}>Abrir planejamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!decision} onOpenChange={open=>{if(!open&&!busy)setDecision(null);}}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{decision?.approved?'Confirmar aprovação?':'Confirmar rejeição?'}</DialogTitle><DialogDescription>{decision?.row.scale_employees?.display_name || 'Funcionário'} · {decision ? typeLabel(decision.row):''}. {decision?.approved?'A decisão não comprova que houve substituição ou notificação. Revise a escala conforme necessário.':'O pedido será marcado como rejeitado.'}</DialogDescription></DialogHeader>
          <DialogFooter className="gap-2"><Button variant="outline" disabled={busy} onClick={()=>setDecision(null)}>Voltar</Button><Button disabled={busy} onClick={handleDecision}>{busy?'Salvando…':'Confirmar decisão'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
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
            {!v.cancelled_at && <span className="text-xs text-muted-foreground">Cancelamento integral ainda indisponível</span>}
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
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [confirming, setConfirming] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true); setLoadError('');
    setShifts(null); setRequests(null);
    try {
      const company = encodeURIComponent(activeOrg?.company_id || '');
      const [shiftsRes, reqRes] = await Promise.all([
        apiFetch('/scale/my-shifts?company_id=' + company),
        apiFetch('/scale/my-requests?company_id=' + company),
      ]);
      if (shiftsRes.ok) setShifts((await shiftsRes.json()).data);
      if (reqRes.ok) setRequests((await reqRes.json()).data);
      if (!shiftsRes.ok || !reqRes.ok) setLoadError('Não foi possível carregar todos os dados da sua escala.');
    } catch { setLoadError('Não foi possível carregar sua escala. Confira a conexão e tente novamente.'); }
    finally { setLoading(false); }
  }, [activeOrg]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleConfirm(shiftId, employeeId, companyId, unitId, response) {
    if (confirming) return;
    setConfirming(shiftId); setActionError(''); setActionMessage('');
    try {
      const result = await apiFetch('/scale/confirmations', { method: 'POST', body: JSON.stringify({ shift_id: shiftId, employee_id: employeeId, company_id: companyId, unit_id: unitId, response }) });
      if (!result.ok) throw new Error('Não foi possível registrar sua resposta.');
      setActionMessage('Resposta registrada. Uma troca ou mudança de horário depende do gestor.');
      await loadData();
    } catch { setActionError('Não foi possível registrar sua resposta. Tente novamente.'); }
    finally { setConfirming(null); }
  }

  return (
    <div className="module-shell">
      <div className="module-header">
        <div><span className="module-kicker">Minha escala</span><h2>Atentai Escala</h2></div>
      </div>
      <nav className="admin-tabs employee-tabs" aria-label="Minha escala">{TABS_EMPLOYEE.map((t) => <Button variant="outline" key={t.key} className={`admin-tab ${tab === t.key ? 'active' : ''}`} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</Button>)}</nav>
      {loading && <p className="loading-text" role="status">Carregando sua escala…</p>}

      {loadError && <div role="alert" className="auth-error">{loadError} <Button variant="outline" disabled={loading} onClick={loadData}>Tentar novamente</Button></div>}
      {actionError && <p role="alert" className="auth-error">{actionError}</p>}
      {actionMessage && <p role="status" className="auth-message">{actionMessage}</p>}
      {tab === 'my-shifts' && (
        <div className="module-content">
          <div className="admin-list">
            {shifts?.map((s) => {
              const conf = s.scale_shift_confirmations?.[0];
              return (
                <div key={s.id} className="admin-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <span className="row-title">{formatUnitShift(s.starts_at, s.company_units?.timezone)} às {formatUnitShift(s.ends_at, s.company_units?.timezone)}</span>
                    <span className="row-sub">{resolveShiftTimezone(s.company_units?.timezone).label} · {SHIFT_STATUS[s.status] || s.status}{s.break_minutes > 0 ? ` · Pausa ${s.break_minutes}min` : ''}</span>
                  </div>
                  {['published', 'pending_confirmation'].includes(s.status) && !conf && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Button variant="outline" className="toggle-btn on" disabled={Boolean(confirming)} style={{ fontSize: 13, minHeight: 44, padding: '8px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'available')}>Posso</Button>
                      <Button variant="outline" className="toggle-btn" disabled={Boolean(confirming)} style={{ fontSize: 13, minHeight: 44, padding: '8px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'unavailable')}>Não posso</Button>
                      <Button variant="outline" className="toggle-btn" disabled={Boolean(confirming)} style={{ fontSize: 13, minHeight: 44, padding: '8px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'swap')}>Sinalizar troca</Button>
                      <Button variant="outline" className="toggle-btn" disabled={Boolean(confirming)} style={{ fontSize: 13, minHeight: 44, padding: '8px 12px' }} onClick={() => handleConfirm(s.id, s.employee_id, s.company_id || activeOrg?.company_id, s.unit_id, 'talk_manager')}>Falar com gestor</Button>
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
          <p className="empty-state">O cadastro de disponibilidade ainda não está disponível aqui. Solicite ajustes ao seu gestor.</p>
        </div>
      )}

      {tab === 'my-requests' && (
        <div className="module-content">
          <div className="admin-list">
            {requests?.map((r) => (
              <div key={r.id} className="admin-row">
                <div><span className="row-title">{r.request_type === 'time_off' ? 'Folga' : r.request_type === 'swap' ? 'Troca' : r.request_type === 'unavailability' ? 'Indisponibilidade' : 'Correção'}</span><span className="row-sub">{r.status === 'pending' ? 'Pendente' : r.status === 'approved' ? 'Aprovada' : 'Rejeitada'}{r.reason ? ` · ${r.reason}` : ''}</span></div>
              </div>
            ))}
            {requests?.length === 0 && <p className="empty-state">Você ainda não tem solicitações registradas.</p>}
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

function AddShiftModal({ selectedUnit, companyId, timezone, onClose, onSaved }) {
  const [employees, setEmployees] = useState(null);
  const [employeeId, setEmployeeId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [breakMinutes, setBreakMinutes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    (async () => {
      try {
        const rows = await readOverviewList(await apiFetch(`/scale/employees?unit_id=${selectedUnit}`));
        if (current) setEmployees(rows.filter(emp => emp.active === true));
      } catch { if(current) setError('Não foi possível carregar os funcionários ativos. Feche e tente novamente.'); }
    })();
    return () => { current = false; };
  }, [selectedUnit]);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      if (!employees?.some(emp => emp.id === employeeId) || !startsAt || !endsAt) throw new Error('Selecione um funcionário ativo e informe início e fim.');
      const start = fromZonedTime(startsAt, timezone).toISOString(), end = fromZonedTime(endsAt, timezone).toISOString();
      const issue = manualShiftIssue(start, end, Number(breakMinutes));
      if (issue) throw new Error(issue);
      const res = await apiFetch('/scale/shifts', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: selectedUnit, employee_id: employeeId, starts_at: start, ends_at: end, break_minutes: Number(breakMinutes) }) });
      if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.error || 'Não foi possível criar o turno.'); }
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível criar o turno.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Novo turno" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <p className="text-sm text-muted-foreground">Rascunho avulso · horário da unidade ({timezone}). Este rascunho não será publicado. Para editar e publicar uma escala semanal, use Planejar escala.</p>
    <label>Funcionário<select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="">Selecione...</option>{employees?.map((emp) => <option key={emp.id} value={emp.id}>{emp.display_name}</option>)}</select></label>
    <label>Início<input value={startsAt} onChange={(e) => setStartsAt(e.target.value)} type="datetime-local" /></label>
    <label>Fim<input value={endsAt} onChange={(e) => setEndsAt(e.target.value)} type="datetime-local" /></label>
    <label>Pausa (minutos)<input value={breakMinutes} onChange={(e) => setBreakMinutes(e.target.value)} type="number" min="0" max="1440" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading || !employees?.length}>{loading ? 'Salvando...' : 'Salvar'}</Button>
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
      if (!res.ok) {
        if (res.status === 403) throw new Error('Você não tem permissão para cadastrar nesta unidade. Consulte o administrador da organização.');
        throw new Error('Não foi possível cadastrar. Tente novamente.');
      }
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível cadastrar.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Novo funcionário" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do colaborador" /></label>
    {error && <div className="auth-error" role="alert">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar'}</Button>
  </form></Modal>;
}

function AddRequestModal({ companyId, unitId, timezone, onClose, onSaved }) {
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
      const needsPeriod = requestType === 'time_off' || requestType === 'unavailability';
      if ((needsPeriod || startsAt || endsAt) && (!startsAt || !endsAt)) throw new Error('Informe início e fim da solicitação.');
      const start = startsAt ? fromZonedTime(startsAt,timezone).toISOString() : null;
      const end = endsAt ? fromZonedTime(endsAt,timezone).toISOString() : null;
      if (start && end && Date.parse(end) <= Date.parse(start)) throw new Error('O fim deve ser posterior ao início.');
      const res = await apiFetch('/scale/requests', { method: 'POST', body: JSON.stringify({ company_id: companyId, unit_id: unitId, requester_employee_id: employeeId, request_type: requestType, requested_starts_at: start, requested_ends_at: end, reason: reason || null }) });
      if (!res.ok) {const body=await res.json().catch(()=>({})); throw new Error(body.error || 'Não foi possível enviar.');}
      onSaved();
    } catch (err) { setError(err instanceof Error?err.message:'Não foi possível enviar.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Nova solicitação" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Funcionário<select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="">Selecione...</option>{employees?.filter(emp=>emp.active).map((emp) => <option key={emp.id} value={emp.id}>{emp.display_name}</option>)}</select></label>
    <label>Tipo<select value={requestType} onChange={(e) => setRequestType(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="time_off">Folga</option><option value="swap">Troca</option><option value="unavailability">Indisponibilidade</option><option value="correction">Correção</option></select></label>
    <label>Início · {timezone}<input required={requestType==='time_off'||requestType==='unavailability'||!!endsAt} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} type="datetime-local" /></label>
    <label>Fim · {timezone}<input required={requestType==='time_off'||requestType==='unavailability'||!!startsAt} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} type="datetime-local" /></label>
    <label>Motivo (opcional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex: Motivo pessoal" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Enviando...' : 'Enviar'}</Button>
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
      if (!res.ok) {const body=await res.json().catch(()=>({})); throw new Error(body.error || 'Não foi possível salvar as regras.');}
      onSaved();
    } catch (err) { setError(err instanceof Error?err.message:'Não foi possível salvar as regras.'); }
    finally { setLoading(false); }
  }

  return <Modal title="Configurar regras de jornada" onClose={onClose}><form onSubmit={handleSubmit} className="auth-form">
    <label>Jornada diária máxima (minutos)<input type="number" value={dailyMax} onChange={(e) => setDailyMax(e.target.value)} /></label>
    <label>Jornada semanal máxima (minutos)<input type="number" value={weeklyMax} onChange={(e) => setWeeklyMax(e.target.value)} /></label>
    <label>Intervalo entre jornadas (minutos)<input type="number" value={minRest} onChange={(e) => setMinRest(e.target.value)} /></label>
    <label>Pausa intrajornada mínima (minutos)<input type="number" value={minIntra} onChange={(e) => setMinIntra(e.target.value)} /></label>
    <label>Repouso semanal (minutos)<input type="number" value={weeklyRest} onChange={(e) => setWeeklyRest(e.target.value)} /></label>
    <label>Dia de repouso<select value={restDay} onChange={(e) => setRestDay(e.target.value)} className="admin-select" style={{ height: 40 }}>{REST_DAY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <label>Cobertura mínima<input type="number" value={minCoverage} onChange={(e) => setMinCoverage(e.target.value)} min="0" /></label>
    <label>Fonte<select value={source} onChange={(e) => setSource(e.target.value)} className="admin-select" style={{ height: 40 }}><option value="lei">Lei</option><option value="acordo_coletivo">Acordo coletivo</option><option value="contrato">Contrato</option><option value="costume">Costume</option></select></label>
    <label>Vigência desde<input required type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} /></label>
    <label>Vigência até (opcional)<input min={effectiveFrom} type="date" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} /></label>
    <label>Observações (opcional)<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex: Baseado no acordo coletivo 2026" /></label>
    {error && <div className="auth-error">{error}</div>}
    <Button variant="outline" className="auth-submit" disabled={loading}>{loading ? 'Salvando...' : 'Salvar regras'}</Button>
  </form></Modal>;
}



// Status is retrieved from the server, not inferred from a connected WhatsApp.
function RestReminderStatus({companyId,unitId}) {
  const [status,setStatus]=useState(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError(false);setStatus(null);
    const query=new URLSearchParams({company_id:companyId,unit_id:unitId});
    apiFetch('/scale/automation-status?'+query).then(async res=>{
      const body=await res.json();
      if(!res.ok||typeof body.data?.reminders_active!=='boolean')throw new Error('status');
      if(current)setStatus(body.data);
    }).catch(()=>{if(current)setError(true);}).finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[companyId,unitId,revision]);
  return <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3" aria-label="Avisos automáticos de folga">
    <div className="flex items-start justify-between gap-2"><div><h3 className="font-semibold flex items-center gap-2"><Bell className="size-4 text-primary" aria-hidden="true"/> Avisos de folga</h3><p className="text-sm text-muted-foreground">Lembretes individuais conforme a escala publicada, sem consumir IA.</p></div><Button aria-label="Atualizar situação dos avisos" variant="outline" size="sm" disabled={loading} onClick={()=>setRevision(v=>v+1)}><RefreshCw className="size-4" /></Button></div>
    {loading?<p role="status" className="text-sm">Conferindo automação…</p>:error?<p role="alert" className="text-sm text-muted-foreground">Não foi possível conferir a automação. Tente atualizar.</p>:status?.reminders_active?<div className="space-y-2"><p role="status" className="text-sm text-primary font-medium">Automação verificada</p><p className="text-sm">O colaborador pode enviar ATIVAR AVISOS DE FOLGA pelo WhatsApp da equipe e pausar quando desejar.</p>{status.consented_count!==null&&<p className="text-xs text-muted-foreground">{status.consented_count} colaborador(es) com consentimento registrado.</p>}</div>:<div className="rounded-lg bg-muted/40 p-3 text-sm space-y-1"><p className="font-medium">Ativação pendente</p><p className="text-muted-foreground">As consultas de turnos e folgas pelo WhatsApp continuam disponíveis quando conectado. Os lembretes automáticos exigem a ativação segura do serviço.</p></div>}
  </section>;
}

