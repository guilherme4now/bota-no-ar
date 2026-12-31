import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, MessageCircle, Pencil, Trash2, Archive, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { apiFetch } from './lib/api';
import { CRM_STAGES, extractCrmMeta, getEmployeeLifecycleStatus } from './lib/scaleCrm';
import ScaleCrmEditor, { type CrmContact } from './ScaleCrmEditor';
import type { SetupConfig } from '@/lib/scale-setup';
import { defaultRegimeFor } from './ScaleSetupFields';
import { ScaleSmartImport } from './ScaleSmartImport';
import PlatformWhatsAppTab from './PlatformWhatsAppTab';

export interface ScaleCrmTabProps { companyId: string; unitId: string; onContinue?: () => void }

interface DeleteTarget {
  contact: CrmContact;
  blockedReason?: string;
  canArchive?: boolean;
}

export default function ScaleCrmTab({ companyId, unitId, onContinue }: ScaleCrmTabProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [editor, setEditor] = useState<{ contact: CrmContact | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [conversation, setConversation] = useState<CrmContact | null>(null);

  const queryKey = ['scale-crm', companyId, unitId];
  const invalidateScaleQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: ['scale-setup', companyId, unitId] }),
      queryClient.invalidateQueries({ queryKey: ['scale-planning', companyId, unitId] }),
      queryClient.invalidateQueries({ queryKey: ['scale-setup-team', companyId, unitId] }),
    ]);
  };

  const { data = [], isPending, error, refetch } = useQuery<CrmContact[]>({
    queryKey,
    staleTime: 30000,
    queryFn: async () => {
      const res = await apiFetch(`/scale/crm?company_id=${companyId}&unit_id=${unitId}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível carregar a equipe.');
      return body.data;
    },
  });

  const { data: setup, isPending: setupPending, isFetching: setupFetching, isFetchedAfterMount: setupFresh, error: setupError, refetch: refetchSetup } = useQuery<SetupConfig | null>({
    queryKey: ['scale-setup', companyId, unitId],
    staleTime: 15000,
    refetchOnMount: 'always',
    retry: false,
    queryFn: async () => {
      const res = await apiFetch(`/scale/setup?company_id=${companyId}&unit_id=${unitId}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível consultar a configuração.');
      return body.data;
    },
  });

  const save = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const res = await apiFetch('/scale/crm', { method: 'POST', body: JSON.stringify({ ...values, company_id: companyId, unit_id: unitId }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível salvar.');
      return { values, body };
    },
    onSuccess: async ({ values, body }) => {
      await invalidateScaleQueries();
      setEditor(null);
      if (body.warning) {
        setFeedback({ type: 'error', text: body.warning });
      } else if (body.setup_sync === 'not_configured') {
        setFeedback({ type: 'success', text: 'Ficha salva. A jornada ficará disponível ao configurar a escala desta unidade.' });
      } else if (values['regime_scope'] === 'review_unapproved') {
        setFeedback({
          type: 'success',
          text: 'Ficha e jornada atualizadas! As novas escalas já usarão a jornada atualizada. Revise eventuais rascunhos futuros ainda não aprovados na aba Planejar Escala.',
        });
      } else {
        setFeedback({ type: 'success', text: 'Ficha do colaborador salva e sincronizada com o gerador de escalas.' });
      }
    },
  });

  const removeEmployee = useMutation({
    mutationFn: async ({ employeeId, mode }: { employeeId: string; mode: 'delete' | 'archive' }) => {
      const qs = mode === 'archive' ? `employee_id=${employeeId}&mode=archive` : `employee_id=${employeeId}`;
      const res = await apiFetch(`/scale/crm?${qs}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, body, mode };
    },
    onSuccess: async (result) => {
      if (result.ok) {
        await invalidateScaleQueries();
        setDeleteTarget(null);
        setFeedback({
          type: 'success',
          text: result.body.message || (result.mode === 'archive' ? 'Colaborador arquivado com sucesso.' : 'Colaborador excluído com sucesso.'),
        });
        return;
      }
      if (result.body.can_archive && deleteTarget) {
        setDeleteTarget({
          ...deleteTarget,
          blockedReason: result.body.error || 'Este colaborador possui vínculos históricos que impedem a exclusão definitiva.',
          canArchive: true,
        });
        return;
      }
      setDeleteTarget(null);
      setFeedback({ type: 'error', text: result.body.error || 'Não foi possível excluir o colaborador.' });
    },
    onError: (err) => {
      setDeleteTarget(null);
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Não foi possível excluir o colaborador.' });
    },
  });

  function getEmployeeSector(c: CrmContact): string {
    return setup?.answers.employees_config?.[c.id]?.sector || extractCrmMeta(c.scale_crm_records?.[0]?.notes || '').sector || 'Geral';
  }

  function getEmployeeRegime(c: CrmContact): string {
    const config = setup?.answers.employees_config?.[c.id];
    const meta = extractCrmMeta(c.scale_crm_records?.[0]?.notes || '');
    const code = config?.regime || meta.regime || '5x2_8h24';
    if (code === '5x2_8h48') return '5x2 (44h · Histórico)';
    if (code === '5x2_8h24') return '5x2 (42h)';
    if (code === '5x2_8h') return '5x2 (40h)';
    if (code === '5x2_36h') return '5x2 (36h)';
    if (code === 'scale_6x1') return '6x1 (CCT)';
    if (code === 'alternating_6x1_4x3') return '6x1 / 4x3';
    if (code === 'scale_6h') return '6h diárias';
    if (code === 'part_time_26h') return 'Parcial 26h';
    if (code === 'part_time_30h') return 'Parcial 30h';
    if (code === 'scale_4x3_36h') return '4x3 (36h)';
    if (code === 'scale_12x36') return '12x36';
    if (code === 'custom') {
      const hours = config || meta.customHours;
      return hours ? `Personalizada (${hours.weekly_hours}h/sem · ${hours.daily_hours}h/dia)` : 'Personalizada (revisar horas)';
    }
    return '5x2 (42h)';
  }

  function getStatusLabel(c: CrmContact): string {
    const lifecycle = getEmployeeLifecycleStatus(c);
    if (lifecycle === 'archived') return 'Arquivado';
    const rawStage = c.scale_crm_records?.[0]?.stage || (c.active ? 'active' : 'inactive');
    return CRM_STAGES[rawStage as keyof typeof CRM_STAGES] || (c.active ? 'Ativo' : 'Inativo');
  }

  const allSectors = Array.from(new Set(data.map(getEmployeeSector))).filter(Boolean);
  const activeCount = data.filter((c) => getEmployeeLifecycleStatus(c) === 'active').length;
  const inactiveCount = data.filter((c) => getEmployeeLifecycleStatus(c) === 'inactive').length;
  const archivedCount = data.filter((c) => getEmployeeLifecycleStatus(c) === 'archived').length;

  const rows = data.filter((c) => {
    const empSector = getEmployeeSector(c);
    const lifecycle = getEmployeeLifecycleStatus(c);
    const rawStage = c.scale_crm_records?.[0]?.stage || (c.active ? 'active' : 'inactive');
    const matchesSearch = `${c.display_name} ${c.phone || ''} ${c.job_title} ${empSector}`.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'));
    const matchesStage =
      stage === 'all'
        ? lifecycle !== 'archived'
        : stage === 'archived'
          ? lifecycle === 'archived'
          : lifecycle !== 'archived' && (stage === 'active_all' ? lifecycle === 'active' : rawStage === stage);
    const matchesSector = sectorFilter === 'all' || empSector.toLowerCase() === sectorFilter.toLowerCase();
    return matchesSearch && matchesStage && matchesSector;
  });

  if (conversation) return <div className="scale-crm"><div className="flex flex-wrap items-center gap-3 mb-4"><Button variant="outline" onClick={() => setConversation(null)}>Voltar à equipe</Button><h3>{conversation.display_name}</h3></div><PlatformWhatsAppTab companyId={companyId} moduleKey="scale" contactPhone={conversation.phone} /></div>;

  return <section className="scale-crm text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3 mb-5">
      <div>
        <h3 className="text-xl font-semibold tracking-tight">Sua equipe</h3>
        <p className="text-sm text-muted-foreground">Cadastre os funcionários que participarão das escalas.</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={() => setShowImport(true)}>Importar CSV</Button>
        <Button onClick={() => { setFeedback(null); setEditor({ contact: null }); }}><Plus className="size-4" />Novo funcionário</Button>
      </div>
    </header>

    {onContinue && activeCount > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 mb-5">
      <div><strong className="text-sm">{activeCount} funcionário(s) ativo(s)</strong><p className="text-sm text-muted-foreground">Próximo passo: confira os turnos e a cobertura da unidade.</p></div>
      <Button type="button" onClick={onContinue}>Continuar para escala <ArrowRight className="size-4" /></Button>
    </div>}
    <div className="grid grid-cols-3 gap-2 mb-5">
      <Button variant="outline" className={cn('h-auto items-start flex-col p-3', stage === 'active_all' && 'ring-1 ring-ring')} onClick={() => setStage(stage === 'active_all' ? 'all' : 'active_all')}>
        <span>Ativos</span>
        <strong className="text-xl">{activeCount}</strong>
        
      </Button>
      <Button variant="outline" className={cn('h-auto items-start flex-col p-3', stage === 'inactive' && 'ring-1 ring-ring')} onClick={() => setStage(stage === 'inactive' ? 'all' : 'inactive')}>
        <span>Inativos</span>
        <strong className="text-xl">{inactiveCount}</strong>
        
      </Button>
      <Button variant="outline" className={cn('h-auto items-start flex-col p-3', stage === 'archived' && 'ring-1 ring-ring')} onClick={() => setStage(stage === 'archived' ? 'all' : 'archived')}>
        <span>Arquivados</span>
        <strong className="text-xl">{archivedCount}</strong>
        
      </Button>
    </div>

    {feedback && (
      <div
        role={feedback.type === 'error' ? 'alert' : 'status'}
        className={cn(
          'mb-4 rounded-md border px-3 py-2 text-sm flex items-center justify-between gap-3',
          feedback.type === 'error'
            ? 'border-destructive/40 bg-destructive/10 text-destructive'
            : 'border-emerald-500/40 bg-emerald-500/10 text-foreground',
        )}
      >
        <span>{feedback.text}</span>
        <Button variant="ghost" size="sm" onClick={() => setFeedback(null)}>Fechar</Button>
      </div>
    )}

    <div className="flex flex-wrap gap-3 mb-4">
      <label className="flex flex-1 items-center gap-2 border border-border rounded-md px-3 py-2 bg-background"><Search size={16} /><input className="w-full min-w-0 bg-background text-foreground" aria-label="Buscar funcionário" placeholder="Buscar nome, setor, cargo ou WhatsApp" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <select className="admin-select" aria-label="Filtrar por setor" value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
        <option value="all">Todos os setores</option>
        {allSectors.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <select className="admin-select" aria-label="Filtrar situação" value={stage} onChange={(e) => setStage(e.target.value)}>
        <option value="all">Equipe (ativos e inativos)</option>
        <option value="active_all">Ativos</option>
        {Object.entries(CRM_STAGES).filter(([key]) => key !== 'attention' || data.some((c) => c.scale_crm_records?.[0]?.stage === 'attention')).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        <option value="archived">Arquivados</option>
      </select>
    </div>

    {isPending && <p role="status">Carregando equipe…</p>}{error && <div role="alert"><p>{error.message}</p><Button variant="outline" onClick={() => void refetch()}>Tentar novamente</Button></div>}

    <div className="scale-crm-table"><table className="w-full text-sm"><thead><tr><th>Funcionário</th><th>Setor</th><th>Escala</th><th>WhatsApp</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{rows.map((c) => {
      const lifecycle = getEmployeeLifecycleStatus(c);
      return <tr key={c.id}>
        <td><button type="button" className="font-semibold text-left hover:underline" onClick={() => { setFeedback(null); setEditor({ contact: c }); }}>{c.display_name}</button><small className="block text-muted-foreground">{c.job_title || 'Sem cargo'}</small></td>
        <td><span className="font-medium text-foreground">{getEmployeeSector(c)}</span></td>
        <td><span className="inline-block bg-muted px-2 py-0.5 rounded text-xs">{getEmployeeRegime(c)}</span></td>
        <td>{c.phone ? `+${c.phone}` : 'Não cadastrado'}</td>
        <td>{getStatusLabel(c)}</td>
        <td>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" aria-label={`Editar ${c.display_name}`} title="Editar ficha" onClick={() => { setFeedback(null); setEditor({ contact: c }); }}><Pencil /></Button>
            <Button variant="ghost" size="icon" aria-label={`Conversas de ${c.display_name}`} title="Conversas no WhatsApp" disabled={!c.phone} onClick={() => setConversation(c)}><MessageCircle /></Button>
            {lifecycle !== 'archived' && (
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-destructive"
                aria-label={`Excluir ${c.display_name}`}
                title="Excluir colaborador"
                onClick={() => { setFeedback(null); setDeleteTarget({ contact: c }); }}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </td>
      </tr>;
    })}</tbody></table></div>

    {!isPending && !error && rows.length === 0 && <p className="empty-state">{data.length ? 'Nenhum funcionário corresponde ao filtro atual.' : 'Nenhum funcionário cadastrado nesta unidade.'}</p>}

    {deleteTarget && (
      <div className="auth-backdrop">
        <section role="dialog" aria-modal="true" aria-labelledby="delete-employee-title" className="scale-crm-editor bg-card text-card-foreground border border-border max-w-md space-y-4">
          <h3 id="delete-employee-title">
            {deleteTarget.canArchive ? 'Colaborador possui vínculos históricos' : 'Excluir colaborador'}
          </h3>
          {deleteTarget.blockedReason ? (
            <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground space-y-2">
              <p>{deleteTarget.blockedReason}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Deseja realmente excluir este colaborador? Esta ação não poderá ser desfeita.
            </p>
          )}
          <p className="text-sm font-medium">{deleteTarget.contact.display_name}</p>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" disabled={removeEmployee.isPending} onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            {deleteTarget.canArchive ? (
              <Button
                type="button"
                disabled={removeEmployee.isPending}
                onClick={() => removeEmployee.mutate({ employeeId: deleteTarget.contact.id, mode: 'archive' })}
              >
                <Archive className="h-4 w-4 mr-1.5" />
                {removeEmployee.isPending ? 'Arquivando…' : 'Arquivar colaborador'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                disabled={removeEmployee.isPending}
                onClick={() => removeEmployee.mutate({ employeeId: deleteTarget.contact.id, mode: 'delete' })}
              >
                <Trash2 className="h-4 w-4 mr-1.5" />
                {removeEmployee.isPending ? 'Excluindo…' : 'Confirmar exclusão'}
              </Button>
            )}
          </div>
        </section>
      </div>
    )}

    {editor && (setupPending || (!setupFresh && setupFetching)) && <p role="status">Carregando jornada do colaborador…</p>}
    {editor && setupError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">Não foi possível consultar a jornada atual. <Button type="button" variant="outline" onClick={() => void refetchSetup()}>Tentar novamente</Button><Button type="button" variant="ghost" onClick={() => setEditor(null)}>Cancelar</Button></div>}
    {editor && !setupPending && (setupFresh || !setupFetching) && !setupError && <ScaleCrmEditor contact={editor.contact} saving={save.isPending} unitSectors={setup?.answers.sectors} unitJobs={setup?.answers.jobs} segment={setup?.answers.segment} customSegment={setup?.answers.segment_custom} defaultRegime={setup ? defaultRegimeFor(setup.answers) : undefined} configuredSector={editor.contact ? setup?.answers.employees_config?.[editor.contact.id]?.sector : undefined} configuredContract={editor.contact ? setup?.answers.employees_config?.[editor.contact.id] : undefined} configuredSex={editor.contact ? setup?.answers.unit_rules?.sex?.[editor.contact.id] : undefined} onClose={() => setEditor(null)} onSave={async (values) => { await save.mutateAsync(values); }} />}
    <ScaleSmartImport open={showImport} onOpenChange={setShowImport} companyId={companyId} unitId={unitId} existingContacts={data} onImported={() => void invalidateScaleQueries()} />
  </section>;
}