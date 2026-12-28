import { useEffect, useRef, useState } from 'react';
import ScaleJourneySteps from './ScaleJourneySteps';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { WEEK_DAYS, type SetupAnswers } from '@/lib/scale-setup';
import type { CoverageRow, PlanningContext } from '@/lib/scale-planning';
import ScaleFixedRestFields from './ScaleFixedRestFields';
import ScaleCoverageMatrix from './ScaleCoverageMatrix';
import { restConfigurationIssues } from '@/lib/scale-rest';

export interface ScaleCoverageEditorProps {
  context: PlanningContext;
  saving: boolean;
  onSave: (coverage: CoverageRow[], employee_shifts: SetupAnswers['employee_shifts'], rest_mode: SetupAnswers['rest_mode'], fixed_rest_days: SetupAnswers['fixed_rest_days']) => Promise<void>;
  onClose: () => void;
}

export default function ScaleCoverageEditor({context:c,saving,onSave,onClose}:ScaleCoverageEditorProps) {
  const slots = c.answers.shifts.flatMap(s => c.answers.operating_days.map(day => ({day,shift_id:s.id,minimum:0,ideal:0})));
  const [coverage,setCoverage] = useState<CoverageRow[]>(() => slots.map(r => c.answers.coverage.find(x => x.day === r.day && x.shift_id === r.shift_id) || r));
  const [links,setLinks] = useState(c.answers.employee_shifts);
  const [stage,setStage] = useState<'team'|'coverage'|'review'>('team');
  const [error,setError] = useState('');
  const [mode,setMode] = useState(c.answers.rest_mode);
  const [fixed,setFixed] = useState(c.answers.fixed_rest_days);
  const body = useRef<HTMLDivElement>(null);
  const employees = c.employees.filter(e => e.active && c.answers.employee_ids.includes(e.id));
  const regimeLabel = (id:string) => {
    const regime=c.answers.employees_config?.[id]?.regime;
    if(!regime) return 'Modelo da unidade: '+(mode==='alternating_6x1_4x3'?'6x1 / 4x3 alternado':c.answers.model==='flexible'?'flexível':c.answers.model)+' (sem regime individual)';
    const names:Record<string,string>={'5x2_8h48':'5x2 · 8h48/dia','5x2_8h24':'5x2 · 8h24/dia','5x2_8h':'5x2 · 8h/dia','5x2_36h':'5x2 · 36h/sem','scale_6x1':'6x1','alternating_6x1_4x3':'6x1 / 4x3 alternado','scale_12x36':'12x36','scale_4x3_36h':'4x3 · 36h/sem','scale_6h':'6h/dia','part_time_26h':'Parcial · 26h/sem','part_time_30h':'Parcial · 30h/sem','custom':'Personalizado'};
    return 'Regime individual: '+(names[regime]??regime);
  };
  const missingLinks = employees.filter(e => !links[e.id]?.length);
  const restIssues = restConfigurationIssues({...c.answers,rest_mode:mode,fixed_rest_days:fixed}, employees.map(e=>e.id), new Map(employees.map(e=>[e.id,e.display_name])));
  const invalidCoverage = coverage.some(r => r.minimum < 0 || r.ideal < r.minimum);
  const invalidTeam = !employees.length || missingLinks.length > 0 || restIssues.length > 0;
  useEffect(() => { if(body.current) body.current.scrollTop = 0; setError(''); }, [stage]);

  return <Dialog open onOpenChange={open => { if(!open && !saving) onClose(); }}>
    <DialogContent className="scale-crm scale-coverage-dialog flex flex-col gap-0 p-0 sm:max-w-4xl w-[calc(100%_-_1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-hidden rounded-xl" onPointerDownOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{if(saving)e.preventDefault();}}>
      <header className="shrink-0 border-b border-border px-4 pt-5 pb-4 sm:px-6 pr-12">
        <DialogTitle className="text-xl">Turnos e folgas</DialogTitle>
        <DialogDescription className="mt-1 mb-4">Configure os vínculos, o descanso e a cobertura mínima da equipe.</DialogDescription>
        <ScaleJourneySteps labels={['Vínculos e folgas','Cobertura','Confirmar']} current={stage==='team'?0:stage==='coverage'?1:2}/>
      </header>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 space-y-4" aria-label="Conteúdo da etapa">
        {stage==='team' && <>
          <p className="text-sm font-medium">Em quais setores e turnos cada colaborador pode trabalhar?</p>
          <div className="divide-y divide-border rounded-xl border border-border">
            {employees.map(e => <fieldset key={e.id} className="min-w-0 px-3 py-3">
              <legend className="sr-only">Turnos de {e.display_name}</legend>
              <strong className="block text-sm">{e.display_name}</strong>
              <p className="text-xs text-muted-foreground mb-2">{regimeLabel(e.id)}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                {c.answers.shifts.map(s => <label key={s.id} className="flex items-start gap-2 text-sm min-w-0">
                  <input type="checkbox" checked={links[e.id]?.includes(s.id)||false} onChange={v=>setLinks({...links,[e.id]:v.target.checked?[...(links[e.id]||[]),s.id]:(links[e.id]||[]).filter(x=>x!==s.id)})}/>
                  <span className="min-w-0 break-words">{s.sector} · {s.name}</span>
                </label>)}
              </div>
            </fieldset>)}
          </div>
          <label className="block text-sm font-medium">Modelo de folgas<select aria-label="Modelo de folgas" value={mode} onChange={e=>{const value=e.target.value;if(value==='fixed'||value==='mixed'||value==='variable'||value==='suggest'||value==='alternating_6x1_4x3')setMode(value);}}>
            <option value="fixed">Duas fixas</option><option value="mixed">Uma fixa e uma variável</option><option value="variable">Variáveis</option><option value="alternating_6x1_4x3">Alternado 6x1 / 4x3</option><option value="suggest">Sugerir combinação</option>
          </select></label>
          <ScaleFixedRestFields mode={mode} days={fixed} employees={employees} onChange={setFixed}/>
        </>}
        {stage==='coverage' && <>
          <p className="text-sm text-muted-foreground">Ajuste o mínimo e o ideal por turno e dia da semana.</p>
          <ScaleCoverageMatrix shifts={c.answers.shifts} operatingDays={c.answers.operating_days} coverage={coverage} onChange={setCoverage}/>
        </>}
        {stage==='review' && <>
          <p className="text-sm">Confirme a necessidade por turno e as folgas aprovadas.</p>
          {(mode==='fixed'||mode==='mixed') && <div className="rounded-lg border border-border p-3 space-y-1">{employees.map(e=><p key={e.id} className="text-sm">{e.display_name} · folga fixa: {fixed[e.id]?.map(d=>WEEK_DAYS[d]).join(', ')||'Não definida'}</p>)}</div>}
          <div className="scale-crm-table rounded-lg border border-border"><table className="w-full text-sm"><thead><tr><th>Dia</th><th>Turno</th><th>Mínimo</th><th>Ideal</th></tr></thead><tbody>{coverage.map(r=><tr key={r.day+'-'+r.shift_id}><td>{WEEK_DAYS[r.day]}</td><td>{c.answers.shifts.find(s=>s.id===r.shift_id)?.name}</td><td>{r.minimum}</td><td>{r.ideal}</td></tr>)}</tbody></table></div>
        </>}
      </div>
      <footer className="shrink-0 border-t border-border bg-background px-4 py-3 sm:px-6 space-y-2">
        {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
        {stage==='team' && invalidTeam && <p role="status" className="text-xs text-muted-foreground">{!employees.length?'Selecione colaboradores ativos.':missingLinks.length?'Vincule ao menos um turno para '+missingLinks.length+' colaborador(es).':restIssues[0]}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {stage!=='team' && <Button disabled={saving} variant="ghost" onClick={()=>setStage(stage==='review'?'coverage':'team')}>Voltar</Button>}
            <Button disabled={saving} variant="outline" onClick={onClose}>Cancelar</Button>
          </div>
          {stage==='team' && <Button disabled={saving||invalidTeam} onClick={()=>setStage('coverage')}>Continuar para cobertura</Button>}
          {stage==='coverage' && <Button disabled={saving||invalidCoverage} onClick={()=>setStage('review')}>Continuar para revisão</Button>}
          {stage==='review' && <Button disabled={saving||invalidCoverage||invalidTeam} onClick={async()=>{try{await onSave(coverage,links,mode,fixed);}catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');}}}>{saving?'Salvando…':'Confirmar e salvar cobertura'}</Button>}
        </div>
      </footer>
    </DialogContent>
  </Dialog>;
}
