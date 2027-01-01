import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, subMonths } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import { publishedRotationSummary, proposedRotationSummary, consecutiveWorkedSundays, type RotationSummary } from '@/lib/scale-rotation-history';
import type { PlanAssignment, PlanningContext, StoredPlan } from '@/lib/scale-planning';
import { SCALE_RESULTS_FIRST_MONTH } from '@/lib/scale-saved-results';

interface Props {companyId:string;unitId:string;month:string;dates:string[];rows:PlanAssignment[];context:PlanningContext;unknownDates:string[];historicalDates:string[];published:boolean}
const labels={worked:'Trabalho',off:'Folga',leave:'Ausência/férias',closed:'Fechado',unknown:'Sem registro'} as const;
function Summary({data}: {data:RotationSummary}) {
  return <div className="space-y-2 text-sm">
    <p>{data.worked} trabalhado(s) · {data.off} folga(s){data.leave>0?` · ${data.leave} ausência/férias`:''}{data.closed>0?` · ${data.closed} fechado(s)`:''}{data.unknown>0?` · ${data.unknown} sem registro`:''}</p>
    <div className="flex flex-wrap gap-1.5">{data.sundays.map(s=><span key={s.date} className="rounded-md border px-2 py-1 text-xs" title={s.date}>{format(parseISO(s.date),'dd/MM')} · {labels[s.state]}</span>)}{!data.sundays.length&&<span className="text-xs text-muted-foreground">Nenhum domingo no período.</span>}</div>
  </div>;
}
export default function ScaleRotationHistory({companyId,unitId,month,dates,rows,context,unknownDates,historicalDates,published}:Props){
  const [open,setOpen]=useState(false);
  const previous=format(subMonths(parseISO(month+'-01'),1),'yyyy-MM');
  const query=useQuery<StoredPlan[]>({queryKey:['scale-rotation-history',companyId,unitId,previous],enabled:open&&previous>=SCALE_RESULTS_FIRST_MONTH,retry:false,
    queryFn:async({signal})=>{
      const response=await apiFetch(`/scale/planning?company_id=${encodeURIComponent(companyId)}&unit_id=${encodeURIComponent(unitId)}&result_month=${previous}`,{signal});
      const body=await response.json();
      if(!response.ok||!Array.isArray(body.data?.plans))throw new Error('Não foi possível consultar o histórico publicado.');
      return body.data.plans;
    }});
  const team=context.employees.filter(e=>e.active&&context.answers.employee_ids.includes(e.id));
  return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)} className="rounded-xl border bg-card p-4 no-print">
    <summary className="cursor-pointer font-semibold"><CalendarDays className="inline size-4 mr-2 text-primary"/> Histórico de folgas e rodízio</summary>
    {open&&<div className="space-y-3 mt-3">
      <p className="text-sm text-muted-foreground">Compare o mês anterior publicado com o período atual. Datas sem registro, semanas não publicadas e colaboradores fora do cadastro histórico não contam como folga. A proposta não representa descanso realizado.</p>
      {previous<SCALE_RESULTS_FIRST_MONTH?<p className="text-sm">Não há período operacional anterior a dezembro de 2026.</p>:query.isPending?<p role="status">Consultando histórico publicado…</p>:query.isError?<div role="alert"><p>Histórico indisponível. Não é possível confirmar as folgas anteriores.</p><Button size="sm" variant="outline" onClick={()=>void query.refetch()}>Tentar novamente</Button></div>:null}
      {team.map(e=>{
        const past=query.isSuccess?publishedRotationSummary(previous,query.data,e.id):null;
        const present=proposedRotationSummary(dates,rows,context,e.id,unknownDates,historicalDates);
        const explicit=context.answers.employees_config[e.id]?.sunday_rotation_1x1===true;
        const female=context.answers.unit_rules?.sex?.[e.id]==='F';
        const limit=explicit?1:female?Math.max(0,Math.floor((context.answers.unit_rules?.sunday_off?.women_every_days??15)/7)-1):-1;
        const conflicts=consecutiveWorkedSundays(past,present,limit);
        return <div className="rounded-lg border p-3 space-y-2" key={e.id}>
          <strong>{e.display_name}</strong>
          {limit>=0&&<p className="text-xs text-muted-foreground">Rodízio configurado: máximo de {limit} domingo(s) consecutivo(s) trabalhado(s).</p>}
          {conflicts.length>0&&<p className="text-sm text-destructive">Revisar rodízio: {conflicts.map(d=>format(parseISO(d),'dd/MM')).join(', ')} ultrapassa o limite configurado nos registros conhecidos.</p>}
          <div className="grid sm:grid-cols-2 gap-3"><div><p className="text-xs font-medium text-muted-foreground">{previous.split('-').reverse().join('/')} · publicado</p>{past?<Summary data={past}/>:<p className="text-sm text-muted-foreground">Sem confirmação histórica</p>}</div><div><p className="text-xs font-medium text-muted-foreground">Período atual · {published?'publicado':'proposta'}</p><Summary data={present}/></div></div>
        </div>;
      })}
    </div>}
  </details>;
}
