import { useState } from 'react';
import { Clock, Sparkles, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { suggestShiftHourExtensions, simulateCollectiveCompensation, type HourSuggestion, type CollectiveSimulation, type CollectiveSimulationInput } from '@/lib/scale-hour-suggestions';
import type { PlanAssignment, PlanningContext } from '@/lib/scale-planning';
import { formatMinutesHM } from '@/lib/scale-5x2-rules';

export default function ScaleHourSuggestions({context,assignments,dates,onReview}:{context:PlanningContext;assignments:PlanAssignment[];dates:string[];onReview:(s:HourSuggestion)=>void}){
  const [sector,setSector]=useState('');
  const [suggestions,setSuggestions]=useState<HourSuggestion[]|null>(null);
  const [showCollective,setShowCollective]=useState(false);
  const [agreement,setAgreement]=useState<CollectiveSimulationInput>({employeeId:'',instrument:'',validFrom:'',validUntil:'',dailyMaxMinutes:600,confirmed:false});
  const [simulation,setSimulation]=useState<CollectiveSimulation[]|null>(null);
  const updateAgreement=(change:Partial<CollectiveSimulationInput>)=>{setAgreement(a=>({...a,...change}));setSimulation(null);};
  const methods={later:'Saída mais tarde',earlier:'Entrada antecipada',break:'Intervalo reduzido',combined:'Ajuste combinado'};
  const eligible=context.employees.filter(e=>{
    const cfg=context.answers.employees_config[e.id];
    return e.active&&context.answers.employee_ids.includes(e.id)&&(!cfg||(cfg.regime==='5x2_8h24'&&Math.round(cfg.weekly_hours*60)===2520&&Math.round(cfg.daily_hours*60)===504));
  });
  return <section className="scale-hour-suggestions rounded-xl border border-border bg-card p-4 space-y-4 no-print" aria-label="Sugestões de aproveitamento das horas">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1">
      <h3 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary"/> Aproveitar horas disponíveis</h3>
      <p className="text-sm text-muted-foreground mt-1">Compare entradas, saídas e intervalos para chegar a 42h computadas em cinco dias, considerando a hora noturna reduzida. Contratos de 40h não são alterados. Semanas de transição calculadas também participam da revisão.</p>
    </div><div className="scale-suggestions-controls"><label className="grid gap-1 text-sm font-medium">Setor<select className="rounded-md border bg-background px-2 py-1.5 text-sm" value={sector} onChange={e=>{setSector(e.target.value);setSuggestions(null);}}><option value="">Todos</option>{[...new Set(context.answers.shifts.map(s=>s.sector).filter(Boolean))].map(s=><option key={s} value={s}>{s}</option>)}</select></label><Button variant="outline" onClick={()=>setSuggestions(suggestShiftHourExtensions(context,assignments,dates,sector))}><Clock className="size-4"/> Buscar sugestões de horários</Button></div></div>
    {suggestions?.length===0&&<p role="status" className="text-sm text-muted-foreground">Nenhuma ampliação foi validada nas semanas calculáveis. Confira jornada individual, funcionamento dos setores, vínculos e descanso. Nem toda falta de cobertura é resolvida com mais horas.</p>}
    {suggestions&&suggestions.length>0&&<div className="grid gap-3 xl:grid-cols-2">
      {suggestions.map(s=><article key={s.original.id+'-'+s.method} className="rounded-xl border bg-background p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap justify-between gap-1"><strong className="text-sm">{s.original.sector} · {s.original.name}</strong><span className="text-sm text-primary font-semibold">+{formatMinutesHM(s.addedMinutesPerDay)} de relógio/dia</span></div>
        <p className="text-sm font-medium text-primary">{methods[s.method]}</p>
        <p className="text-sm text-muted-foreground">{s.estimatedCoverageGain>0?formatMinutesHM(s.estimatedCoverageGain)+' de déficit de presença reduzido (estimativa)':'Aumenta a jornada, sem redução estimada de déficit de presença.'}</p>
        {s.nightReview&&<p className="text-xs text-amber-700 dark:text-amber-400">Turno noturno: a ampliação respeita o limite de horas computadas pela auditoria (pausa centralizada). Confira adicionais, feriados e CCT com RH.</p>}
        <div className="scale-suggestion-compare"><div className="rounded-lg border border-border bg-muted/30 p-2.5"><span className="block text-xs font-medium text-muted-foreground">Horário atual</span><strong className="block text-base tabular-nums">{s.original.start}–{s.original.end}</strong><span className="block text-xs text-muted-foreground">Intervalo {s.original.pause} min</span></div><ArrowRight aria-hidden="true" className="size-4 text-muted-foreground"/><div className="rounded-lg border border-primary/25 bg-primary/5 p-2.5"><span className="block text-xs font-medium text-primary">Horário sugerido</span><strong className="block text-base tabular-nums">{s.proposed.start}–{s.proposed.end}</strong><span className="block text-xs text-muted-foreground">Intervalo {s.proposed.pause} min</span></div></div>
        {s.people.slice(0,4).map((p,i)=><p key={p.name+p.week+i} className="text-sm border-t border-border pt-2"><strong className="font-medium">{p.name}</strong> · semana {p.week.split('-').reverse().join('/')}<span className="block text-muted-foreground tabular-nums"> Relógio: {formatMinutesHM(p.currentMinutes)} → {formatMinutesHM(p.recommendedMinutes)}</span><span className="block font-medium tabular-nums">Computadas: {formatMinutesHM(p.currentEquivalentMinutes)} → {formatMinutesHM(p.recommendedEquivalentMinutes)} de {formatMinutesHM(p.limitMinutes)}</span><span className="block text-muted-foreground text-xs">Saldo computado: {formatMinutesHM(p.limitMinutes-p.recommendedEquivalentMinutes)}</span></p>)}
        {s.people.length>4&&<details className="text-xs"><summary>Ver outras semanas e pessoas</summary>{s.people.slice(4).map((p,i)=><p key={p.name+p.week+i}>{p.name} · {p.week.split('-').reverse().join('/')} · Relógio: {formatMinutesHM(p.currentMinutes)} → {formatMinutesHM(p.recommendedMinutes)} · Computadas: {formatMinutesHM(p.currentEquivalentMinutes)} → {formatMinutesHM(p.recommendedEquivalentMinutes)}</p>)}</details>}
        <Button className="w-full min-h-11" onClick={()=>onReview(s)}>Revisar sugestão <ArrowRight className="size-4"/></Button>
      </article>)}
    </div>}
    {Boolean(suggestions?.length)&&<p className="text-xs text-muted-foreground">Estimativa por horários reais de presença bruta; a posição do intervalo é desconhecida. A cobertura mínima por posto e as regras de publicação continuam exigidas. Ao confirmar, recalcule a escala inteira.</p>}
    <div className="border-t pt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h4 className="text-sm font-semibold">Compensação em dias de maior necessidade</h4><p className="text-sm text-muted-foreground">Cenário de até 10h por dia com ACT/CCT aplicável. Somente simulação, sem alterar a escala.</p></div>
        <Button size="sm" variant="outline" aria-expanded={showCollective} onClick={()=>setShowCollective(v=>!v)}>{showCollective?'Fechar simulação':'Simular compensação com ACT/CCT'}</Button>
      </div>
      {showCollective&&<div className="rounded-lg border bg-background p-3 space-y-3">
        <p className="text-sm">Informe a autorização coletiva aplicável ao colaborador e ao período. O Atentaí não valida o documento nem libera publicação de jornadas acima do limite atual.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium">Colaborador (42h)<select className="rounded-md border bg-background px-2 py-2 text-sm" value={agreement.employeeId} onChange={e=>updateAgreement({employeeId:e.target.value,confirmed:false})}><option value="">Selecione</option>{eligible.map(e=><option key={e.id} value={e.id}>{e.display_name}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-medium">Referência do ACT/CCT<input className="rounded-md border bg-background px-2 py-2 text-sm" placeholder="Número ou identificação" value={agreement.instrument} onChange={e=>updateAgreement({instrument:e.target.value,confirmed:false})}/></label>
          <label className="grid gap-1 text-xs font-medium">Vigência inicial<input type="date" className="rounded-md border bg-background px-2 py-2 text-sm" value={agreement.validFrom} onChange={e=>updateAgreement({validFrom:e.target.value,confirmed:false})}/></label>
          <label className="grid gap-1 text-xs font-medium">Vigência final<input type="date" className="rounded-md border bg-background px-2 py-2 text-sm" value={agreement.validUntil} onChange={e=>updateAgreement({validUntil:e.target.value,confirmed:false})}/></label>
          <label className="grid gap-1 text-xs font-medium">Limite diário autorizado (minutos, até 600)<input type="number" min={505} max={600} step={1} className="rounded-md border bg-background px-2 py-2 text-sm" value={agreement.dailyMaxMinutes||''} onChange={e=>updateAgreement({dailyMaxMinutes:Number(e.target.value),confirmed:false})}/><span className="text-muted-foreground">{formatMinutesHM(agreement.dailyMaxMinutes||0)}</span></label>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agreement.confirmed} onChange={e=>updateAgreement({confirmed:e.target.checked})}/> Declaro ter conferido a vigência, o limite e a abrangência do instrumento para este colaborador. Entendo que esta é apenas uma simulação.</label>
        <Button size="sm" disabled={!agreement.confirmed||!agreement.employeeId||!agreement.instrument.trim()||!agreement.validFrom||!agreement.validUntil||agreement.validFrom>agreement.validUntil||!Number.isInteger(agreement.dailyMaxMinutes)||agreement.dailyMaxMinutes<=504||agreement.dailyMaxMinutes>600} onClick={()=>setSimulation(simulateCollectiveCompensation(context,assignments,dates,agreement))}>Calcular cenário semanal</Button>
        {simulation?.length===0&&<p role="status" className="text-sm text-muted-foreground">Nenhum cenário acima de 8h24 reduziu uma falta de presença sem criar outra nas semanas amparadas pela vigência. Confira horários de demanda, disponibilidade e folgas.</p>}
        {simulation?.map(s=><article key={s.week} className="rounded-lg border p-3 space-y-2">
          <div className="flex flex-wrap justify-between gap-1"><strong className="text-sm">{s.employee} · semana {s.week.split('-').reverse().join('/')}</strong><span className="text-sm font-semibold text-primary">Computadas: {formatMinutesHM(s.currentEquivalentMinutes)} → {formatMinutesHM(s.proposedEquivalentMinutes)} / 42h</span></div>
          <p className="text-xs text-muted-foreground">Relógio: {formatMinutesHM(s.currentMinutes)} → {formatMinutesHM(s.proposedMinutes)}</p><div className="grid gap-2">{s.days.map(d=><div key={d.date} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs"><div><strong>{d.date.split('-').reverse().join('/')} · {d.original.name}</strong>{d.shortage&&<span className="block text-muted-foreground">Ampliação para cobrir janela descoberta</span>}</div><div>{d.original.start}–{d.original.end} → <strong>{d.proposed.start}–{d.proposed.end}</strong><span className="block text-muted-foreground">Intervalo {d.proposed.pause} min · {formatMinutesHM(d.minutes)} de relógio · {formatMinutesHM(d.equivalentMinutes)} computadas</span></div></div>)}</div>
          <p className="text-xs font-medium text-primary">{formatMinutesHM(s.estimatedCoverageGain)} de déficit de presença reduzido (estimativa).</p>
          {s.nightReview&&<p className="text-xs text-amber-700 dark:text-amber-400">Horas noturnas incluídas no total computado semanal estimado (pausa centralizada). Validar equivalência e adicionais com RH antes de qualquer aplicação.</p>}
          <p className="text-xs text-muted-foreground">Saldo computado restante: {formatMinutesHM(2520-s.proposedEquivalentMinutes)}. As duas folgas permanecem. Estimativa de presença bruta, sem localização da pausa. A cobertura por posto e a hora noturna ainda exigem validação. Não aplicável automaticamente à proposta.</p>
        </article>)}
      </div>}
    </div>
  </section>;
}


