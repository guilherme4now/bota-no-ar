import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { CalendarDays, ArrowLeft, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type StoredPlan } from '@/lib/scale-planning';
import { savedMonthResults, SCALE_RESULTS_START, SCALE_RESULTS_FIRST_MONTH } from '@/lib/scale-saved-results';
import { vacationOnDate } from '@/lib/scale-vacations';
import { apiFetch } from './lib/api';

interface Props { companyId: string; unitId: string; timezone: string; initialMonth?: string; onPlan: () => void }

export default function ScaleSavedResults({ companyId, unitId, timezone, initialMonth, onPlan }: Props) {
  const [month, setMonth] = useState(() => {
    const candidate = initialMonth || format(new Date(), 'yyyy-MM');
    return candidate >= SCALE_RESULTS_FIRST_MONTH ? candidate : SCALE_RESULTS_FIRST_MONTH;
  });
  const [employee, setEmployee] = useState('all');
  const [publishedOnly, setPublishedOnly] = useState(false);
  const query = useQuery<StoredPlan[]>({
    queryKey: ['scale-results', companyId, unitId, month],
    queryFn: async ({ signal }) => {
      const response = await apiFetch(`/scale/planning?company_id=${encodeURIComponent(companyId)}&unit_id=${encodeURIComponent(unitId)}&result_month=${encodeURIComponent(month)}`, { signal });
      const body = await response.json();
      if (!response.ok || !Array.isArray(body.data?.plans)) throw new Error(body.error || 'Não foi possível carregar as escalas salvas.');
      return body.data.plans;
    },
    retry: false,
  });
  const result = savedMonthResults(month, query.data ?? [], SCALE_RESULTS_START);
  const employees = result.employees.filter(e => employee === 'all' || employee === e.id);
  const monthLabel = parseISO(`${month}-01`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return <section className="scale-crm space-y-4">
    <header className="flex items-start justify-between flex-wrap gap-3">
      <div><h3 className="text-xl font-semibold tracking-tight">Minhas escalas</h3><p className="text-sm text-muted-foreground">Horários e folgas das escalas salvas desde 16/12/2026.</p></div>
      <Button type="button" variant="outline" onClick={onPlan}><ArrowLeft className="size-4" /> Planejar escala</Button>
    </header>
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
      <label className="text-sm font-medium">Mês<input aria-label="Mês das escalas salvas" className="admin-select block mt-1" type="month" min={SCALE_RESULTS_FIRST_MONTH} value={month} onChange={e => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) && e.target.value >= SCALE_RESULTS_FIRST_MONTH) { setMonth(e.target.value); setEmployee('all'); } }} /></label>
      <label className="text-sm font-medium">Funcionário<select aria-label="Filtrar funcionário" className="admin-select block mt-1" value={employee} onChange={e => setEmployee(e.target.value)}><option value="all">Todos os funcionários</option>{result.employees.map(e => <option value={e.id} key={e.id}>{e.name}</option>)}</select></label>
      <label className="flex items-center gap-2 text-sm min-h-10"><input type="checkbox" checked={publishedOnly} onChange={e => setPublishedOnly(e.target.checked)} />Somente publicadas</label>
      <Button type="button" variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="size-4" /> Atualizar</Button>
    </div>
    {query.isPending ? <p role="status">Carregando escalas salvas…</p> : query.error ? <div role="alert" className="rounded-xl border border-destructive/40 p-4 space-y-2"><p>{query.error.message}</p><Button onClick={() => void query.refetch()}>Tentar novamente</Button></div> : <>
      <div className="rounded-xl border border-border p-4 bg-card flex items-start justify-between flex-wrap gap-3">
        <div><h4 className="font-semibold capitalize">{monthLabel}</h4>
          <p className="text-sm text-muted-foreground">{result.dates[0] ? parseISO(result.dates[0]).toLocaleDateString('pt-BR') : ''} a {result.dates.at(-1) ? parseISO(result.dates.at(-1)!).toLocaleDateString('pt-BR') : ''} · {result.dates.length} dias</p>
          <p className="text-sm text-muted-foreground">{result.published} semana(s) publicada(s) · {result.drafts} em proposta · {result.missing} sem escala salva</p>
          {result.missing > 0 && <p className="text-sm text-muted-foreground mt-1">As semanas sem escala não representam folgas.</p>}
        </div>
        {result.published + result.drafts > 0 && <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="size-4" /> Imprimir / PDF</Button>}
      </div>
      {!result.published && !result.drafts ? <div className="border border-dashed rounded-xl p-6 text-center space-y-3"><CalendarDays className="size-7 mx-auto text-muted-foreground" /><p className="font-medium">Nenhuma escala salva neste mês.</p><p className="text-sm text-muted-foreground">Escolha outro mês ou gere e salve uma escala.</p><Button onClick={onPlan}>Gerar escala</Button></div> :
        <div className="scale-print-area rounded-xl border border-border overflow-hidden bg-card">
          <div className="overflow-x-auto" tabIndex={0} aria-label="Tabela mensal de horários e folgas">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-muted/50"><tr><th className="sticky left-0 bg-muted text-left px-3 py-3 min-w-32">Data</th><th className="text-left px-3 py-3 min-w-28">Situação</th>{employees.map(e => <th key={e.id} scope="col" className="text-left min-w-44 px-3 py-3">{e.name}</th>)}</tr></thead>
              <tbody>{result.weeks.flatMap(({ monday, dates, plan }) => dates.map((date, i) => {
                const shown = plan && (!publishedOnly || plan.status === 'published') ? plan : null;
                const context = shown?.summary?.context;
                const tz = context?.timezone || timezone;
                return <tr key={date} className={`border-t border-border ${i === 0 ? 'border-t-2' : ''}`}>
                  <th scope="row" className="sticky left-0 bg-card px-3 py-2 text-left whitespace-nowrap font-medium">{parseISO(date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', weekday: 'short' })}</th>
                  <td className="px-3 py-2 text-xs whitespace-nowrap"><span className={shown?.status === 'published' ? 'text-primary font-medium' : 'text-muted-foreground'}>{shown?.status === 'published' ? 'Publicada' : shown?.status === 'draft' ? 'Proposta' : plan ? 'Proposta oculta' : 'Sem escala'}</span>{i === 0 && <span className="block text-[10px] text-muted-foreground">{dates[0] === monday ? 'Semana ' : 'A partir de '}{dates[0]?.slice(8)}/{dates[0]?.slice(5,7)}</span>}</td>
                  {employees.map(e => {
                    const rows = shown?.assignments.filter(a => a.date === date && a.employee_id === e.id) ?? [];
                    const inTeam = context?.answers.employee_ids.includes(e.id);
                    const off = shown ? inTeam ? vacationOnDate(context?.vacations ?? [], e.id, date) ? 'Férias' : shown.status === 'draft' && (shown.summary?.issues?.length ?? 0) > 0 ? 'Sem turno · revisar' : 'Folga' : 'Sem registro' : '—';
                    return <td key={e.id} className="px-3 py-2 border-l border-border/40 align-top">{rows.length ? rows.map((a, index) => <div key={`${a.shift_id}-${index}`} className="space-y-0.5"><strong className="font-medium tabular-nums whitespace-nowrap">{formatInTimeZone(a.starts_at, tz, 'HH:mm')}–{formatInTimeZone(a.ends_at, tz, 'HH:mm')}{formatInTimeZone(a.ends_at, tz, 'yyyy-MM-dd') !== date ? ' (+1d)' : ''}</strong><span className="block text-xs text-muted-foreground">{context?.answers.shifts.find(sh => sh.id === a.shift_id)?.name || 'Turno'} · {a.break_minutes} min intervalo</span></div>) : <span className="text-muted-foreground">{off}</span>}</td>;
                  })}
                </tr>;
              }))}</tbody>
            </table>
          </div>
        </div>}
    </>}
  </section>;
}
