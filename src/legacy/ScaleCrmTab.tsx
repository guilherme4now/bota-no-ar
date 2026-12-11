import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, MessageCircle, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { apiFetch } from './lib/api';
import { CRM_STAGES } from './lib/scaleCrm';
import ScaleCrmEditor, { type CrmContact } from './ScaleCrmEditor';
import { ScaleSmartImport } from './ScaleSmartImport';
import PlatformWhatsAppTab from './PlatformWhatsAppTab';
export interface ScaleCrmTabProps { companyId: string; unitId: string }
export default function ScaleCrmTab({ companyId, unitId }: ScaleCrmTabProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [editor, setEditor] = useState<{ contact: CrmContact | null } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [conversation, setConversation] = useState<CrmContact | null>(null);
  const queryKey = ['scale-crm', companyId, unitId];
  const { data = [], isPending, error, refetch } = useQuery<CrmContact[]>({ queryKey, staleTime: 30000, queryFn: async () => {
    const res = await apiFetch(`/scale/crm?company_id=${companyId}&unit_id=${unitId}`);
    const body = await res.json(); if (!res.ok) throw new Error(body.error || 'Não foi possível carregar a equipe.'); return body.data;
  } });
  const save = useMutation({ mutationFn: async (values: Record<string, unknown>) => {
    const res = await apiFetch('/scale/crm', { method: 'POST', body: JSON.stringify({ ...values, company_id: companyId, unit_id: unitId }) });
    const body = await res.json(); if (!res.ok) throw new Error(body.error || 'Não foi possível salvar.');
  }, onSuccess: async () => { await queryClient.invalidateQueries({ queryKey }); setEditor(null); } });

  function getEmployeeSector(c: CrmContact): string {
    const notes = c.scale_crm_records?.[0]?.notes || '';
    const match = notes.match(/\[Setor:\s*([^\]]+)\]/i);
    return match?.[1]?.trim() || 'Geral';
  }

  function getEmployeeRegime(c: CrmContact): string {
    const notes = c.scale_crm_records?.[0]?.notes || '';
    const match = notes.match(/\[Escala:\s*([^\]]+)\]/i);
    const code = match ? match[1]?.trim() : '5x2_8h48';
    if (code === '5x2_8h48') return '5x2 (44h)';
    if (code === '5x2_8h24') return '5x2 (42h)';
    if (code === '5x2_8h') return '5x2 (40h)';
    if (code === '5x2_36h') return '5x2 (36h)';
    if (code === 'scale_6h') return '6h diárias';
    if (code === 'part_time_26h') return 'Parcial 26h';
    if (code === 'part_time_30h') return 'Parcial 30h';
    if (code === 'scale_4x3_36h') return '4x3 (36h)';
    if (code === 'scale_12x36') return '12x36';
    if (code === 'custom') return 'Personalizada';
    return '5x2 Padrão';
  }

  const allSectors = Array.from(new Set(data.map(getEmployeeSector))).filter(Boolean);

  const rows = data.filter((c) => {
    const empSector = getEmployeeSector(c);
    const matchesSearch = `${c.display_name} ${c.phone || ''} ${c.job_title} ${empSector}`.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'));
    const matchesStage = stage === 'all' || (c.scale_crm_records?.[0]?.stage || (c.active ? 'active' : 'inactive')) === stage;
    const matchesSector = sectorFilter === 'all' || empSector.toLowerCase() === sectorFilter.toLowerCase();
    return matchesSearch && matchesStage && matchesSector;
  });

  if (conversation) return <div className="scale-crm"><div className="flex flex-wrap items-center gap-3 mb-4"><Button variant="outline" onClick={() => setConversation(null)}>Voltar ao CRM</Button><h3>{conversation.display_name}</h3></div><PlatformWhatsAppTab companyId={companyId} moduleKey="scale" contactPhone={conversation.phone} /></div>;
  return <section className="scale-crm text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3 mb-5"><div><span className="module-kicker">Relacionamento com a equipe</span><h3>CRM do Escala 5x2</h3></div><div className="flex items-center gap-2"><Button variant="outline" onClick={() => setShowImport(true)}>Importar CSV</Button><Button onClick={() => setEditor({ contact: null })}><Plus />Funcionário</Button></div></header>
    <div className="grid grid-cols-3 gap-3 mb-5">{Object.entries(CRM_STAGES).filter(([key]) => key !== 'attention' || data.some((c) => c.scale_crm_records?.[0]?.stage === 'attention')).map(([key, label]) => <Button variant="outline" className={cn('h-auto items-start flex-col p-3', stage === key && 'ring-1 ring-ring')} key={key} onClick={() => setStage(stage === key ? 'all' : key)}><span>{label}</span><strong className="text-xl">{data.filter((c) => (c.scale_crm_records?.[0]?.stage || (c.active ? 'active' : 'inactive')) === key).length}</strong></Button>)}</div>
    <div className="flex flex-wrap gap-3 mb-4">
      <label className="flex flex-1 items-center gap-2 border border-border rounded-md px-3 py-2 bg-background"><Search size={16} /><input className="w-full min-w-0 bg-background text-foreground" aria-label="Buscar funcionário" placeholder="Buscar nome, setor, cargo ou WhatsApp" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <select className="admin-select" aria-label="Filtrar por setor" value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
        <option value="all">Todos os setores</option>
        {allSectors.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <select className="admin-select" aria-label="Filtrar situação" value={stage} onChange={(e) => setStage(e.target.value)}>
        <option value="all">Todas as situações</option>
        {Object.entries(CRM_STAGES).filter(([key]) => key !== 'attention' || data.some((c) => c.scale_crm_records?.[0]?.stage === 'attention')).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {isPending && <p role="status">Carregando equipe…</p>}{error && <div role="alert"><p>{error.message}</p><Button variant="outline" onClick={() => void refetch()}>Tentar novamente</Button></div>}
    <div className="scale-crm-table"><table className="w-full text-sm"><thead><tr><th>Funcionário</th><th>Setor</th><th>Escala</th><th>WhatsApp</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{rows.map((c) => { const r = c.scale_crm_records?.[0]; return <tr key={c.id}><td><strong>{c.display_name}</strong><small className="block text-muted-foreground">{c.job_title || 'Sem cargo'}</small></td><td><span className="font-medium text-foreground">{getEmployeeSector(c)}</span></td><td><span className="inline-block bg-muted px-2 py-0.5 rounded text-xs">{getEmployeeRegime(c)}</span></td><td>{c.phone ? `+${c.phone}` : 'Não cadastrado'}</td><td>{CRM_STAGES[(r?.stage || (c.active ? 'active' : 'inactive')) as keyof typeof CRM_STAGES]}</td><td><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={`Editar ${c.display_name}`} title="Editar ficha" onClick={() => setEditor({ contact: c })}><Pencil /></Button><Button variant="ghost" size="icon" aria-label={`Conversas de ${c.display_name}`} title="Conversas no WhatsApp" disabled={!c.phone} onClick={() => setConversation(c)}><MessageCircle /></Button></div></td></tr>; })}</tbody></table></div>
    {!isPending && !error && rows.length === 0 && <p className="empty-state">{data.length ? 'Nenhum funcionário corresponde à busca.' : 'Nenhum funcionário cadastrado nesta unidade.'}</p>}
    {editor && <ScaleCrmEditor contact={editor.contact} saving={save.isPending} onClose={() => setEditor(null)} onSave={async (values) => { await save.mutateAsync(values); }} />}
    <ScaleSmartImport open={showImport} onOpenChange={setShowImport} companyId={companyId} unitId={unitId} existingContacts={data} onImported={() => void queryClient.invalidateQueries({ queryKey })} />
  </section>;
}