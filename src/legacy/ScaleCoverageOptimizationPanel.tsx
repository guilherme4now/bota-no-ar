import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Sparkles, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { optimizeCoverageInWorker } from '@/lib/scale-monthly-client';
import { fingerprint } from '@/lib/scale-publication';
import { formatMinutesHM } from '@/lib/scale-5x2-rules';
import type { PlanAssignment, PlanningContext } from '@/lib/scale-planning';
import type { CoverageOptimization } from '@/lib/scale-coverage-optimize';

interface Props {
  rows:PlanAssignment[]; dates:string[]; context:PlanningContext; disabled:boolean; missing:number;
  onApply:(rows:PlanAssignment[])=>void;
}
export default function ScaleCoverageOptimizationPanel({rows,dates,context,disabled,missing,onApply}:Props) {
  const [open,setOpen]=useState(false), [running,setRunning]=useState(false);
  const [progress,setProgress]=useState({done:0,total:0});
  const [result,setResult]=useState<CoverageOptimization|null>(null), [error,setError]=useState('');
  const controller=useRef<AbortController|null>(null);
  const source=JSON.stringify([context, dates, fingerprint(rows)]);
  const current=useRef({source,disabled});
  current.current={source,disabled};
  const resultSource=useRef('');
  useEffect(()=>{controller.current?.abort();controller.current=null;setRunning(false);setOpen(false);setResult(null);setError('');return()=>controller.current?.abort();},[source,disabled]);
  function close(){controller.current?.abort();controller.current=null;setRunning(false);setOpen(false);setResult(null);}
  async function run(){
    if(disabled||controller.current)return;
    const abort=new AbortController();
    controller.current=abort;setOpen(true);setRunning(true);setResult(null);setError('');setProgress({done:0,total:0});
    try{
      const result=await optimizeCoverageInWorker(rows,dates,context,abort.signal,(done,total)=>setProgress({done,total}));
      if(abort.signal.aborted||current.current.source!==source||current.current.disabled)return;
      resultSource.current=source;setResult(result);
    }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Não foi possível otimizar.');}
    finally{if(controller.current===abort){controller.current=null;setRunning(false);}}
  }
  const shiftName=(id:string)=>context.answers.shifts.find(s=>s.id===id)?.name??'Turno';
  const description=(a:PlanAssignment|null)=>a?shiftName(a.shift_id):'Sem turno';
  return <>
    {missing>0&&<section className="rounded-xl border border-primary/25 bg-card p-4 flex flex-wrap items-center justify-between gap-3 no-print" aria-label="Otimização de cobertura">
      <div className="min-w-0 space-y-1"><h3 className="font-semibold flex items-center gap-2"><Sparkles className="size-4 text-primary"/> Otimização de cobertura · Tina</h3>
        <p className="text-sm text-muted-foreground">{missing} alocação(ões) mínima(s) em aberto. Busque melhorias em todos os postos do período, sem alterar a configuração.</p>
        {disabled&&<p className="text-xs text-muted-foreground">Disponível em proposta editável, com todas as semanas calculadas e sem publicação.</p>}
      </div>
      <Button type="button" disabled={disabled||running} onClick={()=>void run()}><Sparkles className="size-4"/> Otimizar todas as faltas</Button>
    </section>}
    <Dialog open={open} onOpenChange={v=>{if(!v)close();}}>
      <DialogContent className="max-w-2xl max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Tina · Otimização do período</DialogTitle><DialogDescription>Compara a proposta atual com uma nova distribuição. Nada será publicado automaticamente.</DialogDescription></DialogHeader>
        {running&&<div role="status" className="space-y-3"><p>Verificando jornadas e cobertura{progress.total>0?` · ${progress.done}/${progress.total} semanas`: '…'}</p><progress className="w-full" max={progress.total||1} value={progress.done}/><Button variant="outline" onClick={close}>Cancelar busca</Button></div>}
        {error&&<div role="alert" className="space-y-2"><p>{error}</p><Button onClick={()=>void run()}>Tentar novamente</Button></div>}
        {result&&<div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" aria-label="Comparação antes e depois">
            <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Alocações em aberto</p><div className="flex gap-2 items-center text-xl font-semibold tabular-nums">{result.missingBefore}<ArrowRight className="size-4"/>{result.missingAfter}</div></div>
            <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Faltas resolvidas</p><p className="text-xl font-semibold text-primary">{result.missingBefore-result.missingAfter}</p></div>
            <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Horas de cobertura recuperadas</p><p className="text-xl font-semibold text-primary">{formatMinutesHM(result.coverageMinutesRecovered)}</p></div>
          </div>
          <p className="text-sm text-muted-foreground">Horas totais escaladas: {formatMinutesHM(result.scheduledMinutesBefore)} → {formatMinutesHM(result.scheduledMinutesAfter)}. A cobertura recuperada soma horas líquidas por vaga preenchida; não significa horas extras ou horas novas contratadas.</p>
          {result.changes.length>0?<div className="rounded-xl border divide-y" aria-label="Mudanças propostas">{result.changes.map(ch=><div className="p-3 text-sm" key={ch.employeeId+ch.date}><strong>{context.employees.find(e=>e.id===ch.employeeId)?.display_name??'Colaborador'} · {ch.date.split('-').reverse().join('/')}</strong><p className="text-muted-foreground">{description(ch.before)} → <span className="text-foreground font-medium">{description(ch.after)}</span></p></div>)}</div>:<p className="rounded-lg border p-3 text-sm">Nenhuma melhoria segura encontrada na busca. Sua escala original foi preservada.</p>}
          {result.unresolved.length>0?<details className="rounded-xl border border-amber-500/40 p-3"><summary className="cursor-pointer text-sm font-medium"><AlertTriangle className="inline size-4 mr-1"/> Pendências restantes ({result.missingAfter})</summary><ul className="mt-2 space-y-1 text-sm">{result.unresolved.map(r=><li key={r.date+r.shiftId}>{r.date.split('-').reverse().join('/')} · {shiftName(r.shiftId)} · faltam {r.missing}</li>)}</ul><p className="text-xs mt-2 text-muted-foreground">Revise vínculos, horários, disponibilidade e tamanho da equipe. A busca tem limite de tempo e não prova impossibilidade matemática.</p></details>:<p className="text-sm text-primary"><CheckCircle2 className="inline size-4 mr-1"/> Todos os mínimos por turno do período foram atendidos. Confira as demais pendências antes de publicar.</p>}
          {result.skippedWeeks.length>0&&<p className="text-xs text-muted-foreground">Semanas sem alternativa validada: {result.skippedWeeks.map(w=>w.split('-').reverse().join('/')).join(', ')}.</p>}
          {result.payrollNotices.length>0&&<details className="rounded-xl border p-3"><summary className="text-sm font-medium cursor-pointer">Conferir avisos de adicional noturno</summary>{result.payrollNotices.map(n=><p key={n} className="text-xs mt-1">{n}</p>)}</details>}
          <div className="flex flex-wrap gap-2"><Button disabled={disabled||resultSource.current!==source||result.missingAfter>=result.missingBefore} onClick={()=>{if(current.current.source===resultSource.current&&!current.current.disabled){onApply(result.rows);close();}}}>Aplicar melhorias ao rascunho</Button><Button variant="outline" onClick={close}>Manter escala atual</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
