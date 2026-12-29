import { useState } from 'react';
import { Clock, Sparkles, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { suggestShiftHourExtensions, type HourSuggestion } from '@/lib/scale-hour-suggestions';
import type { PlanAssignment, PlanningContext } from '@/lib/scale-planning';
import { formatMinutesHM } from '@/lib/scale-5x2-rules';

export default function ScaleHourSuggestions({context,assignments,dates,onReview}:{context:PlanningContext;assignments:PlanAssignment[];dates:string[];onReview:(s:HourSuggestion)=>void}){
  const [suggestions,setSuggestions]=useState<HourSuggestion[]|null>(null);
  return <section className="rounded-xl border border-border bg-card p-4 space-y-3 no-print" aria-label="Sugestões de aproveitamento das horas">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0">
      <h3 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary"/> Aproveitar horas disponíveis</h3>
      <p className="text-xs text-muted-foreground mt-1">Simule ampliar os horários dos turnos de 42h, sem mexer em contratos de 40h nem acrescentar dias de trabalho.</p>
    </div><Button size="sm" variant="outline" onClick={()=>setSuggestions(suggestShiftHourExtensions(context,assignments,dates))}><Clock className="size-4"/> Buscar sugestões de horários</Button></div>
    {suggestions?.length===0&&<p role="status" className="text-sm text-muted-foreground">Nenhuma ampliação foi validada nas semanas calculáveis. Confira jornada individual, funcionamento dos setores, vínculos e descanso. Nem toda falta de cobertura é resolvida com mais horas.</p>}
    {suggestions&&suggestions.length>0&&<div className="grid gap-2 sm:grid-cols-2">
      {suggestions.map(s=><article key={s.original.id} className="rounded-lg border bg-background p-3 space-y-2">
        <div className="flex flex-wrap justify-between gap-1"><strong className="text-sm">{s.original.sector} · {s.original.name}</strong><span className="text-sm text-primary font-semibold">+{formatMinutesHM(s.addedMinutesPerDay)}/dia</span></div>
        <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground">{s.original.start}–{s.original.end}</span><ArrowRight className="size-4"/><strong>{s.proposed.start}–{s.proposed.end}</strong><span className="text-xs text-muted-foreground">Intervalo {s.proposed.pause} min</span></div>
        {s.people.slice(0,4).map((p,i)=><p key={p.name+p.week+i} className="text-xs">{p.name} · semana {p.week.split('-').reverse().join('/')}<br className="hidden sm:block"/><span className="text-muted-foreground"> {formatMinutesHM(p.currentMinutes)} → {formatMinutesHM(p.recommendedMinutes)} de {formatMinutesHM(p.limitMinutes)}</span></p>)}
        {s.people.length>4&&<details className="text-xs"><summary>Ver outras semanas e pessoas</summary>{s.people.slice(4).map((p,i)=><p key={p.name+p.week+i}>{p.name} · {p.week.split('-').reverse().join('/')} · {formatMinutesHM(p.currentMinutes)} → {formatMinutesHM(p.recommendedMinutes)}</p>)}</details>}
        <Button size="sm" variant="outline" onClick={()=>onReview(s)}>Revisar sugestão</Button>
      </article>)}
    </div>}
    {Boolean(suggestions?.length)&&<p className="text-xs text-muted-foreground">Simulação de horas de relógio. Revise eventuais efeitos noturnos e a cobertura; não é garantia de preencher postos descobertos. Ao confirmar, recalcule a escala inteira.</p>}
  </section>;
}
