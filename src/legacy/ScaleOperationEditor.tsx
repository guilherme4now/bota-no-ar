import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Clock, Plus, Save, Trash2, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { completionIssues, setupAnswersSchema, shiftDurationDetails, type SetupAnswers, type SetupConfig } from '@/lib/scale-setup';
import { BUSINESS_SEGMENTS } from '@/lib/scale-segments';
import { resolveOperatingSchedule, resolveSectorOperatingSchedule } from '@/lib/scale-operating-engine';
import { cn } from '@/lib/utils';
import { apiFetch } from './lib/api';
import { OperatingScheduleEditor, SectorSchedulesPanel, syncCoverageWithDays } from './ScaleSetupFields';
import ScaleCoverageMatrix from './ScaleCoverageMatrix';
import type { HourSuggestion } from '@/lib/scale-hour-suggestions';
import { formatMinutesHM } from '@/lib/scale-5x2-rules';

interface Props {
  companyId: string;
  unitId: string;
  suggestion?: HourSuggestion | null;
  initialPage?: 'shifts' | 'hours' | 'coverage';
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

export default function ScaleOperationEditor(props: Props) {
  const query = useQuery<SetupConfig>({
    queryKey: ['scale-operation-editor', props.companyId, props.unitId],
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await apiFetch(`/scale/setup?company_id=${props.companyId}&unit_id=${props.unitId}`, { signal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.data?.status !== 'completed') throw new Error(body.error || 'Conclua a configuração da unidade antes de editar os turnos.');
      return { ...body.data, answers: setupAnswersSchema.parse(body.data.answers) };
    },
  });
  return query.isPending || query.isFetching || query.error || !query.data
    ? <Dialog open onOpenChange={open=>{if(!open)props.onClose();}}><DialogContent className="scale-crm max-w-md">
        <DialogTitle>Horários e setores</DialogTitle>
        <DialogDescription>{query.error ? query.error.message : 'Carregando a configuração atual da unidade…'}</DialogDescription>
        {query.error && <Button onClick={()=>void query.refetch()}>Tentar novamente</Button>}
        <Button variant="outline" onClick={props.onClose}>Voltar ao planejamento</Button>
      </DialogContent></Dialog>
    : <OperationSession {...props} initial={query.data}/>;
}

function OperationSession({ initial, companyId, unitId, suggestion, initialPage, onClose, onSaved }: Props & {initial: SetupConfig}) {
  const validSuggestion=Boolean(suggestion&&suggestion.setupVersion===initial.version&&initial.answers.shifts.some(s=>s.id===suggestion.original.id&&s.start===suggestion.original.start&&s.end===suggestion.original.end&&s.pause===suggestion.original.pause&&s.sector===suggestion.original.sector));
  const [answers, setAnswers] = useState(()=>validSuggestion&&suggestion?{...initial.answers,shifts:initial.answers.shifts.map(s=>s.id===suggestion.original.id?{...s,start:suggestion.proposed.start,end:suggestion.proposed.end,pause:suggestion.proposed.pause}:s)}:initial.answers);
  const [page,setPage] = useState<'shifts'|'hours'|'coverage'>(initialPage ?? 'shifts');
  const [sector,setSector] = useState('');
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [askDiscard,setAskDiscard] = useState(false);
  const inFlight = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const dirty=JSON.stringify(answers)!==JSON.stringify(initial.answers);
  const unsaved=dirty||Boolean(sector.trim());
  const parsed=setupAnswersSchema.safeParse(answers);
  const issues=parsed.success?completionIssues(parsed.data):[parsed.error.issues[0]?.message||'Confira os campos obrigatórios.'];
  const update = (next:SetupAnswers)=>{setAnswers(next);setError('');setAskDiscard(false);};
  // The unit can close on a day when an independent sector still operates.
  // Preserve that sector's coverage instead of treating the unit's days as the whole operation.
  const updateHours=(next:SetupAnswers)=>{
    const unitSchedule=resolveOperatingSchedule(next);
    const days=[...new Set([...unitSchedule,...Object.values(next.sector_schedules).flat()].filter(d=>d.enabled).map(d=>d.day))].sort((a,b)=>a-b);
    const candidate={...next,operating_days:days,coverage:answers.coverage};
    update({...candidate,coverage:syncCoverageWithDays(candidate,days,unitSchedule)});
  };
  const changePage=(next:typeof page)=>{setPage(next);if(body.current)body.current.scrollTop=0;};
  const close=()=>{if(inFlight.current)return;if(unsaved)setAskDiscard(true);else onClose();};
  const changeShift=(id:string,patch:Partial<SetupAnswers['shifts'][number]>)=>{
    update({...answers,shifts:answers.shifts.map(s=>s.id===id?{...s,...patch}:s)});
  };
  function addSector(){
    const value=sector.trim();
    if(!value||answers.sectors.length>=50)return;
    if(answers.sectors.some(s=>s.toLocaleLowerCase('pt-BR')===value.toLocaleLowerCase('pt-BR'))){setError('Este setor já existe.');return;}
    update({...answers,sectors:[...answers.sectors,value]});
    setSector('');
  }
  const sectorIsUsed=(name:string)=>answers.shifts.some(s=>s.sector===name)||Object.values(answers.employees_config).some(e=>e.sector===name)||answers.period_demands.some(d=>d.sector===name);
  function removeSector(name:string){
    if(sectorIsUsed(name))return;
    const sector_schedules={...answers.sector_schedules};delete sector_schedules[name];
    update({...answers,sectors:answers.sectors.filter(s=>s!==name),sector_schedules});
  }
  function addShift(){
    const name=answers.sectors[0];
    if(!name||answers.shifts.length>=100)return;
    const id=crypto.randomUUID();
    const schedule=resolveSectorOperatingSchedule(answers,name).schedule;
    const start=schedule.find(d=>d.enabled)?.intervals[0]?.start||'08:00';
    const end=String((Number(start.slice(0,2))+8)%24).padStart(2,'0')+start.slice(2);
    update({...answers,shifts:[...answers.shifts,{id,name:'Novo turno',sector:name,start,end,pause:60}],coverage:[...answers.coverage,...answers.operating_days.map(day=>({day,shift_id:id,minimum:0,ideal:0}))]});
  }
  const linked=(id:string)=>Object.values(answers.employee_shifts).filter(ids=>ids.includes(id)).length;
  function removeShift(id:string){
    if(linked(id))return;
    update({...answers,shifts:answers.shifts.filter(s=>s.id!==id),coverage:answers.coverage.filter(r=>r.shift_id!==id)});
  }
  async function save(){
    if(inFlight.current||!dirty||sector.trim()||!parsed.success||issues.length)return;
    inFlight.current=true;setSaving(true);setError('');
    try {
      const res=await apiFetch('/scale/setup',{method:'POST',body:JSON.stringify({
        company_id:companyId,unit_id:unitId,answers:parsed.data,step:initial.step,version:initial.version,confirmed:true,
      })});
      const response=await res.json().catch(()=>({}));
      if(!res.ok||response.data?.status!=='completed')throw new Error(response.error||'Não foi possível salvar a configuração.');
    } catch(e){
      setError(e instanceof Error?e.message:'Não foi possível salvar.');inFlight.current=false;setSaving(false);return;
    }
    // The write succeeded. Refresh the planning view before permitting another calculation.
    await onSaved();
  }
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className="scale-crm flex flex-col gap-0 p-0 w-[calc(100%_-_1.5rem)] sm:max-w-4xl max-h-[calc(100dvh-1.5rem)] overflow-hidden rounded-2xl" onPointerDownOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{e.preventDefault();close();}}>
      <header className="shrink-0 border-b px-4 sm:px-6 pt-5 pb-3 pr-12">
        <DialogTitle className="text-xl">Horários e setores</DialogTitle>
        <DialogDescription className="mt-1">Edite a operação sem sair do planejamento. Sugestões não substituem seus horários.</DialogDescription>
        <div className="grid grid-cols-3 gap-1 p-1 bg-muted rounded-lg mt-4" aria-label="Configurações da operação">
          {([{id:'shifts',label:'Setores e turnos',Icon:CalendarClock},{id:'hours',label:'Funcionamento',Icon:Clock},{id:'coverage',label:'Cobertura',Icon:Building2}] as const).map(({id,label,Icon})=>
            <button key={id} type="button" disabled={saving} aria-pressed={page===id} onClick={()=>changePage(id)} className={cn('min-w-0 rounded-md px-2 py-2.5 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-center gap-1.5',page===id?'bg-card shadow-sm text-primary':'text-muted-foreground')}><Icon className="size-4 shrink-0"/>{label}</button>)}
        </div>
      </header>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 space-y-4" aria-label="Editor da operação" inert={saving}>
        {suggestion&&<p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">{validSuggestion?'Sugestão carregada para revisão. Só será gravada se você confirmar o salvamento.':'A configuração mudou desde a sugestão. Revise os horários atuais e recalcule antes de aplicar.'}</p>}
        {page==='hours' && <>
          {answers.model==='5x2'&&<section className="rounded-xl border bg-card p-3 space-y-2" aria-label="Jornada de referência da unidade">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm">Jornada de referência da unidade</strong><p className="text-lg font-semibold">{formatMinutesHM(answers.weekly_minutes)}/sem · {formatMinutesHM(answers.daily_minutes)}/dia</p></div>
              <div className="flex flex-wrap gap-2"><Button type="button" aria-pressed={answers.weekly_minutes===2520&&answers.daily_minutes===504} variant={answers.weekly_minutes===2520?'default':'outline'} size="sm" onClick={()=>update({...answers,weekly_minutes:2520,daily_minutes:504})}>Usar 42h como referência</Button><Button type="button" aria-pressed={answers.weekly_minutes===2400&&answers.daily_minutes===480} variant={answers.weekly_minutes===2400?'default':'outline'} size="sm" onClick={()=>update({...answers,weekly_minutes:2400,daily_minutes:480})}>Optar por 40h</Button></div>
            </div>
            <p className="text-xs text-muted-foreground">42h é a referência da transição atual. 40h é uma opção explícita da empresa. A mudança não modifica contratos individuais existentes nem horários dos turnos. Regras vigentes mais restritas continuam válidas; revise a jornada efetiva após salvar e recalcular.</p>
          </section>}
          <label className="block text-sm font-medium">Segmento da empresa
            <select aria-label="Segmento da empresa" value={answers.segment} onChange={e=>update({...answers,segment:e.target.value,segment_custom:e.target.value==='geral'?answers.segment_custom:''})}>
              {!Object.values(BUSINESS_SEGMENTS).some(s=>s.id===answers.segment)&&<option value={answers.segment}>{answers.segment}</option>}
              {Object.values(BUSINESS_SEGMENTS).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {answers.segment==='geral'&&<label className="block text-sm">Segmento personalizado<input maxLength={120} value={answers.segment_custom} onChange={e=>update({...answers,segment_custom:e.target.value})}/></label>}
          <p className="text-xs text-muted-foreground">Mudar o segmento não altera jornada, turnos, vínculos ou cobertura.</p>
          <OperatingScheduleEditor answers={answers} onChange={updateHours}/>
          <SectorSchedulesPanel answers={answers} onChange={updateHours} allowGenerate={false}/>
        </>}
        {page==='shifts'&&<>
          <section className="space-y-2">
            <h3 className="font-semibold text-sm">Setores da operação</h3>
            <div className="flex flex-wrap gap-1.5">{answers.sectors.map(name=><span key={name} className="inline-flex items-center gap-1 border rounded-lg bg-muted/30 px-2 py-1 text-sm">{name}{!sectorIsUsed(name)&&<button type="button" aria-label={'Remover setor '+name} onClick={()=>removeSector(name)} className="p-1 text-muted-foreground"><Trash2 className="size-3.5"/></button>}</span>)}</div>
            <div className="flex gap-2 items-end"><label className="min-w-0 flex-1 text-xs font-medium">Novo setor<input maxLength={80} value={sector} onChange={e=>setSector(e.target.value)} placeholder="Ex.: Balcão" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addSector();}}}/></label><Button type="button" variant="outline" disabled={!sector.trim()||answers.sectors.length>=50} onClick={addSector}><Plus className="size-4"/> Adicionar</Button></div>
          </section>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Turnos de trabalho</h3><p className="text-xs text-muted-foreground">Edite diretamente os horários de cada turno.</p></div><Button variant="outline" size="sm" type="button" disabled={!answers.sectors.length||answers.shifts.length>=100} onClick={addShift}><Plus className="size-4"/> Novo turno</Button></div>
            {answers.shifts.map((s,i)=>{
              const duration=shiftDurationDetails(s.start,s.end,s.pause);
              return <fieldset key={s.id} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4 space-y-3">
                <legend className="sr-only">Turno {i+1}: {s.name}</legend>
                <div className="flex flex-wrap justify-between items-center gap-2"><span className="text-xs font-medium text-muted-foreground">{linked(s.id)} colaborador(es) vinculado(s)</span><span className="text-xs font-medium text-primary">{Math.floor(duration.clockMinutes/60)}h {duration.clockMinutes%60}min líquidas {duration.crossesMidnight?'· vira o dia':''}</span></div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="text-xs font-medium">Nome do turno<input aria-label={`Nome do turno ${i+1}`} maxLength={80} value={s.name} onChange={e=>changeShift(s.id,{name:e.target.value})}/></label>
                  <label className="text-xs font-medium">Setor<select aria-label={`Setor do turno ${i+1}`} value={s.sector} onChange={e=>changeShift(s.id,{sector:e.target.value})}>{answers.sectors.map(name=><option key={name}>{name}</option>)}</select></label>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <label className="text-xs font-medium">Entrada<input aria-label={`Entrada do turno ${i+1}`} type="time" value={s.start} onChange={e=>changeShift(s.id,{start:e.target.value})}/></label>
                  <label className="text-xs font-medium">Saída<input aria-label={`Saída do turno ${i+1}`} type="time" value={s.end} onChange={e=>changeShift(s.id,{end:e.target.value})}/></label>
                  <label className="text-xs font-medium">Intervalo (min)<input aria-label={`Intervalo do turno ${i+1}`} type="number" min={0} max={240} value={s.pause} onChange={e=>changeShift(s.id,{pause:Number(e.target.value)})}/></label>
                  {!linked(s.id)&&<Button type="button" size="sm" variant="ghost" className="text-destructive self-end justify-self-end" aria-label={`Remover turno ${i+1}`} onClick={()=>removeShift(s.id)}><Trash2 className="size-4"/> Remover</Button>}
                </div>
              </fieldset>;
            })}
          </section>
        </>}
        {page==='coverage'&&<>
          <h3 className="text-sm font-semibold">Pessoas necessárias por turno e dia</h3>
          <p className="text-xs text-muted-foreground">Novos turnos começam com cobertura zero. Defina o mínimo e o ideal e revise os vínculos em “Cobertura e equipe”.</p>
          <ScaleCoverageMatrix shifts={answers.shifts} operatingDays={answers.operating_days} coverage={answers.coverage} onChange={coverage=>update({...answers,coverage})}/>
        </>}
      </div>
      <footer className="shrink-0 border-t bg-background px-4 py-3 sm:px-6 space-y-2">
        {error&&<p role="alert" className="text-destructive text-sm break-words">{error}</p>}
        {askDiscard?<div className="flex flex-wrap gap-2 items-center" role="alert"><p className="text-sm flex-1">Descartar as alterações não salvas?</p><Button variant="outline" onClick={()=>setAskDiscard(false)}>Continuar editando</Button><Button variant="destructive" onClick={onClose}>Descartar</Button></div>:<>
          {sector.trim()&&<p role="status" className="text-xs text-amber-700">Adicione o setor digitado ou limpe o campo antes de salvar.</p>}
          {dirty&&issues.length>0&&<p role="status" className="text-xs text-destructive">{issues[0]}</p>}
          <p className="text-xs text-muted-foreground">{dirty?'Ao salvar, a proposta atual deverá ser recalculada. Escalas publicadas não serão alteradas.':'Nenhuma alteração pendente.'}</p>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={saving} onClick={close}>Voltar ao planejamento</Button><Button disabled={saving||!dirty||Boolean(sector.trim())||issues.length>0} onClick={()=>void save()}><Save className="size-4"/>{saving?'Salvando…':'Salvar horários e setores'}</Button></div>
        </>}
      </footer>
    </DialogContent>
  </Dialog>;
}

