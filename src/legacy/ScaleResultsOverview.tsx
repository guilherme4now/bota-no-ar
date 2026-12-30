import type { ReactNode } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { minimumCoveragePercent, netMinutes, type PlanResult, type PlanningContext } from '@/lib/scale-planning';
import { closedDate, coverageForDate } from '@/lib/scale-special-dates';
import { isShiftOpenOnDay } from '@/lib/scale-operating-engine';
import { isPlanningDate } from '@/lib/scale-planning-period';

type CoverageRow = PlanResult['coverage'][number];
export interface CoverageDay { date:string; minimum:number; fulfilled:number; missing:number; people:number; state:'gap'|'met'|'closed'|'unknown'|'no-minimum' }

/** Detect missing result rows without inventing allocations or changing the solver. */
export function expectedCoverageRows(c:PlanningContext,date:string) {
  const day=(parseISO(date).getDay()+6)%7;
  if(!isPlanningDate(date,c.planningStart)||closedDate(c.answers,date)||!c.answers.operating_days.includes(day))return [];
  return coverageForDate(c.answers,date).filter(row=>{
    const shift=c.answers.shifts.find(s=>s.id===row.shift_id);
    return Boolean(shift&&isShiftOpenOnDay(c.answers,shift,day));
  });
}

export function buildResultsCoverage(summary:PlanResult,c:PlanningContext,dates:string[],unknownDates:string[]=[],historicalDates:string[]=[]) {
  const validDates=[...new Set(dates)].sort();
  const dateSet=new Set(validDates);
  const unknown=new Set(unknownDates);
  const historical=new Set(historicalDates);
  const coverage=summary.coverage.filter(r=>dateSet.has(r.date)&&!unknown.has(r.date));
  const assignments=summary.assignments.filter(a=>dateSet.has(a.date)&&!unknown.has(a.date));
  const days:CoverageDay[]=validDates.map(date=>{
    const rows=coverage.filter(row=>row.date===date);
    const minimum=rows.reduce((n,r)=>n+r.minimum,0);
    const fulfilled=rows.reduce((n,r)=>n+Math.min(r.minimum,r.actual),0);
    const missing=Math.max(0,minimum-fulfilled);
    const closed=Boolean(closedDate(c.answers,date))||!c.answers.operating_days.includes((parseISO(date).getDay()+6)%7);
    const incomplete=unknown.has(date)||(!historical.has(date)&&expectedCoverageRows(c,date).some(expected=>!rows.some(row=>row.shift_id===expected.shift_id)));
    const state=incomplete?'unknown':missing>0?'gap':minimum>0?'met':closed?'closed':rows.length?'no-minimum':'unknown';
    return {date,minimum,fulfilled,missing,people:new Set(assignments.filter(a=>a.date===date).map(a=>a.employee_id)).size,state};
  });
  const gaps=coverage.filter(r=>r.actual<r.minimum).sort((a,b)=>(b.minimum-b.actual)-(a.minimum-a.actual)||a.date.localeCompare(b.date)||a.shift_id.localeCompare(b.shift_id));
  const missing=gaps.reduce((n,r)=>n+r.minimum-r.actual,0);
  const minimum=coverage.reduce((n,r)=>n+r.minimum,0);
  const incomplete=days.some(d=>d.state==='unknown');
  return {days,gaps,missing,minimum,percent:minimum>0&&!incomplete?minimumCoveragePercent(coverage):null,incomplete,clockMinutes:assignments.reduce((n,a)=>n+Math.max(0,netMinutes(a)),0)};
}
const dayStyle={
  gap:'bg-destructive/10 border-destructive/25 text-destructive hover:border-destructive',
  met:'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300 hover:border-emerald-500',
  closed:'bg-muted/30 border-border text-muted-foreground',
  unknown:'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300',
  'no-minimum':'bg-muted/30 border-border text-muted-foreground',
} as const;
const dayStatus=(d:CoverageDay)=>d.state==='gap'?'Faltam '+d.missing:d.state==='met'?'Atendido':d.state==='closed'?'Fechado':d.state==='unknown'?'Sem dados':'Sem mínimo';
const number=(n:number)=>n.toLocaleString('pt-BR',{maximumFractionDigits:1});
interface Props {
  summary:PlanResult;context:PlanningContext;dates:string[];unknownDates?:string[];historicalDates?:string[];label:string;published:boolean;locked:boolean;
  activeDay:string;teamCount:number;overtimeHours:number;overtime50:number;overtime100:number;reviewRequired:boolean;
  auditOpen:boolean;onToggleAudit:()=>void;onDay:(date:string)=>void;onGaps?:()=>void;onGap:(row:CoverageRow)=>void;exportActions?:ReactNode;
}
export default function ScaleResultsOverview({summary,context:c,dates,unknownDates=[],historicalDates=[],label,published,locked,activeDay,teamCount,overtimeHours,overtime50,overtime100,reviewRequired,auditOpen,onToggleAudit,onDay,onGaps,onGap,exportActions}:Props){
  const data=buildResultsCoverage(summary,c,dates,unknownDates,published?dates:historicalDates);
  const first=data.days[0]?.date,last=data.days[data.days.length-1]?.date;
  const padding=first?(parseISO(first).getDay()+6)%7:0;
  const dayMap=new Map(data.days.map(day=>[day.date,day]));
  const calendarDays:(CoverageDay|null)[]=[];
  if(first&&last) for(let date=first;date<=last;date=format(addDays(parseISO(date),1),'yyyy-MM-dd'))calendarDays.push(dayMap.get(date)??null);
  const missingDays=data.days.filter(d=>d.state==='gap').length;
  const needsReview=reviewRequired||data.missing>0||data.incomplete||data.minimum===0;
  const gapLabel=(r:CoverageRow)=>c.answers.shifts.find(s=>s.id===r.shift_id)?.name??'Turno';
  const gapCard=(r:CoverageRow)=><article key={r.date+'|'+r.shift_id} className="rounded-xl border border-border bg-card p-3 flex flex-col gap-3 min-w-0">
    <div className="flex items-start gap-3">
      <div className="rounded-lg bg-muted/60 px-2.5 py-2 text-center shrink-0">
        <span className="block text-base font-semibold tabular-nums">{format(parseISO(r.date),'dd/MM')}</span>
        <span className="text-sm text-muted-foreground">{['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][parseISO(r.date).getDay()]}</span>
      </div>
      <div className="min-w-0 flex-1"><strong className="text-sm break-words block">{gapLabel(r)}</strong><span className="text-sm text-muted-foreground">{r.actual} de {r.minimum} pessoas</span><p className="text-xs font-semibold text-destructive mt-1">Faltam {r.minimum-r.actual} pessoa(s)</p></div>
    </div>
    <Button size="sm" variant="outline" className="w-full min-h-10 justify-between text-sm mt-auto" onClick={()=>locked||published?onDay(r.date):onGap(r)}>{locked||published?'Ver dia':'Buscar solução'}<ArrowRight className="size-3.5"/></Button>
  </article>;
  return <section className="scale-results-overview space-y-4 no-print" aria-label="Resumo de resultados da escala">
    <header className="flex flex-wrap justify-between items-start gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl sm:text-2xl font-semibold tracking-tight">Resultado da escala</h2><span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium',published?'bg-primary/10 text-primary':'bg-muted text-muted-foreground')}>{published?'Publicada':'Prévia não publicada'}</span></div>
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground mt-1"><CalendarDays className="size-4 shrink-0"/>{label}{first&&last?' · '+format(parseISO(first),'dd/MM/yyyy')+' a '+format(parseISO(last),'dd/MM/yyyy'):''}</p>
      </div>
      {exportActions&&<div className="flex flex-wrap gap-2 w-full">{exportActions}</div>}
    </header>
    <div className="grid grid-cols-2 min-[480px]:grid-cols-3 xl:grid-cols-5 gap-2.5">
      <article className="col-span-2 min-[480px]:col-span-3 xl:col-span-2 rounded-2xl border border-border bg-card p-4 sm:p-5 min-w-0">
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-muted-foreground">Cobertura mínima de postos</span><span className="text-sm text-muted-foreground">Meta 100%</span></div>
        <div className="flex flex-wrap items-baseline gap-2 mt-2"><strong className={cn('text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums',data.percent===100?'text-primary':data.percent===null?'text-muted-foreground':'text-amber-700 dark:text-amber-300')}>{data.percent===null?'—':data.percent+'%'}</strong><span className="text-sm text-muted-foreground">{data.minimum>0?number(data.minimum-data.missing)+' / '+number(data.minimum)+' alocações':'Sem demanda mínima registrada'}</span></div>
        {data.percent!==null&&<div className="h-2 rounded-full bg-muted mt-3 overflow-hidden" role="progressbar" aria-label="Cobertura mínima de postos" aria-valuemin={0} aria-valuemax={100} aria-valuenow={data.percent}><div className={cn('h-full rounded-full',data.percent===100?'bg-primary':'bg-amber-500')} style={{width:data.percent+'%'}}/></div>}
        <p className="text-sm text-muted-foreground mt-2">{data.incomplete?'Há dias sem dados completos de cobertura. Totais parciais.':data.missing?missingDays+' dia(s) com postos descobertos.':'Alocações mínimas do período; consulte as demais regras.'}</p>
      </article>
      <article className="rounded-2xl border border-border bg-card p-3.5 sm:p-4 min-w-0">
        <span className="text-xs font-medium text-muted-foreground">Alocações descobertas</span>
        <strong className={cn('block text-3xl font-semibold tabular-nums mt-2',data.missing?'text-destructive':'text-primary')}>{data.missing}</strong>
        <p className="text-sm text-muted-foreground mt-1">{data.gaps.length} turno(s)/dia</p>
      </article>
      <article className="rounded-2xl border border-border bg-card p-3.5 sm:p-4 min-w-0">
        <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><Clock className="size-3.5 shrink-0"/> Horas previstas</span>
        <strong className="block text-3xl font-semibold tabular-nums mt-2">{number(data.clockMinutes/60)}h</strong>
        <p className="text-sm text-muted-foreground mt-1">Horas de relógio</p>
      </article>
      <article className="col-span-2 min-[480px]:col-span-1 rounded-2xl border border-border bg-card p-3.5 sm:p-4 min-w-0">
        <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><Users className="size-3.5 shrink-0"/> Equipe</span>
        <strong className="block text-3xl font-semibold tabular-nums mt-2">{teamCount}</strong>
        <p className="text-sm text-muted-foreground mt-1">Colaboradores ativos</p>
      </article>
    </div>
    <div className="rounded-xl border border-border bg-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-2 min-w-0 flex-1">
        {needsReview?<AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-300 mt-0.5"/>:<CheckCircle2 className="size-5 shrink-0 text-primary mt-0.5"/>}
        <div><p className="text-sm font-semibold">{needsReview?'Revisão necessária':'Sem alertas detectados'}</p><p className="text-sm text-muted-foreground">Horas extras estimadas: {number(overtimeHours)}h · {number(overtime50)}h (50%) · {number(overtime100)}h (100%). Não certifica conformidade trabalhista.</p></div>
      </div>
      <Button size="sm" variant="outline" aria-expanded={auditOpen} onClick={onToggleAudit}>{auditOpen?'Ocultar auditoria':'Ver auditoria e memória'}</Button>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-3">
      <section className="rounded-2xl border border-border bg-card p-3 sm:p-5 space-y-3 min-w-0" aria-label="Mapa de cobertura diária">
        <div><h3 className="text-base font-semibold">Cobertura por dia</h3><p className="text-sm text-muted-foreground mt-1">Alocações mínimas atendidas. Selecione um dia para analisar os turnos.</p></div>
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(day=><span key={day} className="text-center text-sm text-muted-foreground font-medium">{day}</span>)}
          {Array.from({length:padding},(_,i)=><div key={'empty-'+i} aria-hidden="true"/>)}
          {calendarDays.map((d,index)=>d?<button key={d.date} type="button" aria-label={format(parseISO(d.date),'dd/MM/yyyy')+' · '+dayStatus(d)+' · '+d.fulfilled+' de '+d.minimum+' alocações · '+d.people+' pessoas'} aria-pressed={activeDay===d.date} onClick={()=>onDay(d.date)} className={cn('min-w-0 min-h-12 border rounded-lg text-center py-2 px-0.5 sm:p-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',dayStyle[d.state],activeDay===d.date&&'ring-2 ring-primary ring-offset-1 ring-offset-background')}>
            <span className="block text-sm sm:text-base font-semibold tabular-nums">{format(parseISO(d.date),'dd')}</span>
            <span className="block text-xs sm:text-sm tabular-nums font-medium">{d.state==='unknown'?'?':d.state==='closed'?'—':d.state==='no-minimum'?'0 mín.':d.fulfilled+'/'+d.minimum}</span>
            {d.state==='gap'&&<span className="hidden sm:block text-xs">-{d.missing}</span>}
          </button>:<div key={'blank-'+index} aria-hidden="true"/>)}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><i className="size-2 rounded-full bg-emerald-500"/>Atendido</span><span className="flex items-center gap-1"><i className="size-2 rounded-full bg-destructive"/>Descoberto</span><span className="flex items-center gap-1"><i className="size-2 rounded-full bg-amber-500"/>Sem dados</span><span className="flex items-center gap-1"><i className="size-2 rounded-full bg-muted-foreground/40"/>Fechado / sem mínimo</span>
        </div>
      </section>
      <section className="rounded-2xl border border-border bg-card p-3 sm:p-5 space-y-3 min-w-0" aria-label="Postos prioritários">
        <div className="flex flex-wrap justify-between items-start gap-2"><div><h3 className="text-base font-semibold">Postos prioritários</h3><p className="text-sm text-muted-foreground mt-1">{data.gaps.length?data.gaps.length+' turno(s)/dia com cobertura mínima insuficiente.':'Nenhum posto descoberto nos dados disponíveis.'}</p></div>{data.gaps.length>0&&onGaps&&<Button type="button" variant="outline" size="sm" onClick={onGaps}>Ver todas as faltas <ArrowRight className="size-4"/></Button>}</div>
        {data.gaps.length?<>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">{data.gaps.slice(0,3).map(gapCard)}</div>
          {data.gaps.length>3&&<details><summary className="cursor-pointer text-sm font-medium text-primary py-1">Ver outros {data.gaps.length-3} postos</summary><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1 mt-2">{data.gaps.slice(3).map(gapCard)}</div></details>}
        </>:<p className="text-sm text-muted-foreground rounded-lg bg-muted/40 p-3">Consulte a auditoria e a revisão de publicação para verificar as demais restrições.</p>}
      </section>
    </div>
  </section>;
}

