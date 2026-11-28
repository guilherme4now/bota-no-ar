import { useState } from 'react';
import { Copy, Moon, Plus, Trash2, Sparkles, Building2, Clock, Users, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS, shiftMinutes, type SetupAnswers } from '@/lib/scale-setup';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '@/lib/scale-segments';
import { getAvailableMonthOptions } from '@/lib/scale-monthly';
import { DEFAULT_REGIMES } from '@/lib/scale-union-compliance';
import { SCALE_REGIMES } from './ScaleCrmEditor';

export interface SetupEmployee { id:string; display_name:string; job_title:string; active:boolean; phone:string|null; sector?: string; regime?: string }
export interface ScaleSetupFieldsProps { step:number; answers:SetupAnswers; employees:SetupEmployee[]; onChange:(a:SetupAnswers)=>void; onCrm:()=>void; onPreference:(id:string)=>void }

function SegmentSelector({ answers: a, onChange }: { answers: SetupAnswers; onChange: (a: SetupAnswers) => void }) {
  const hasConfiguredSegment = a.sectors.length > 0 || a.shifts.length > 0;
  const currentSegment = hasConfiguredSegment ? (a.segment || 'geral') : '';

  function applySegment(segmentId: string) {
    const preset = getSegmentPreset(segmentId);
    
    // Gera turnos sugeridos com IDs únicos
    const generatedShifts = preset.suggestedShifts.map((s) => ({
      id: crypto.randomUUID(),
      name: s.name,
      sector: s.sector,
      start: s.start,
      end: s.end,
      pause: s.pause,
    }));

    const defaultCoverage = generatedShifts.flatMap((s) =>
      preset.defaultOperatingDays.map((day) => ({
        day,
        shift_id: s.id,
        minimum: 1,
        ideal: 1,
      }))
    );

    onChange({
      ...a,
      segment: segmentId,
      opening_time: preset.defaultOpening,
      closing_time: preset.defaultClosing,
      operating_days: preset.defaultOperatingDays,
      holidays: preset.defaultHolidays,
      lunch_break_enabled: preset.closesForLunch,
      lunch_break_start: preset.defaultLunchStart || '12:00',
      lunch_break_end: preset.defaultLunchEnd || '13:00',
      peak_hours_start: preset.peakHours.start,
      peak_hours_end: preset.peakHours.end,
      sectors: preset.sectors,
      jobs: preset.jobs,
      shifts: generatedShifts,
      coverage: defaultCoverage,
      daily_minutes: Math.round(preset.cctGuidelines.dailyHours * 60),
      weekly_minutes: Math.round(preset.cctGuidelines.weeklyHours * 60),
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h4 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-2">1. Qual é o segmento da sua empresa?</h4>
        <p className="text-sm text-muted-foreground mb-4">A inteligência artificial analisa o segmento e sugere horários de pico, turnos e convenções coletivas típicas.</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.values(BUSINESS_SEGMENTS).map((seg) => {
            const isSelected = currentSegment === seg.id;
            return (
              <Button
                key={seg.id}
                type="button"
                variant={isSelected ? 'default' : 'outline'}
                className={cn('h-auto p-4 flex flex-col items-start text-left whitespace-normal', isSelected && 'ring-2 ring-primary')}
                onClick={() => applySegment(seg.id)}
              >
                <span className="text-2xl mb-1">{seg.icon}</span>
                <strong className="text-sm">{seg.name}</strong>
                <small className={cn('text-xs line-clamp-2 mt-1', isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{seg.description}</small>
              </Button>
            );
          })}
        </div>
      </div>

      <div className="border border-border rounded-lg p-4 bg-muted/30 space-y-4">
        <div className="flex items-center gap-2 text-primary font-medium">
          <Clock className="size-4" />
          <span>2. Perguntas-Chave de Operação & Horário de Maior Fluxo</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-sm">
            Horário de Abertura
            <input
              type="time"
              className="w-full mt-1"
              value={a.opening_time || '08:00'}
              onChange={(e) => onChange({ ...a, opening_time: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Horário de Fechamento
            <input
              type="time"
              className="w-full mt-1"
              value={a.closing_time || '18:00'}
              onChange={(e) => onChange({ ...a, closing_time: e.target.value })}
            />
          </label>
        </div>

        <div className="space-y-2 pt-2 border-t border-border">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={a.lunch_break_enabled}
              onChange={(e) => onChange({ ...a, lunch_break_enabled: e.target.checked })}
            />
            <span className="font-medium">A empresa fecha no horário de almoço?</span>
          </label>
          {a.lunch_break_enabled && (
            <div className="grid grid-cols-2 gap-3 pl-6 pt-1">
              <label className="text-xs">
                Início do Almoço
                <input
                  type="time"
                  className="w-full mt-1"
                  value={a.lunch_break_start || '12:00'}
                  onChange={(e) => onChange({ ...a, lunch_break_start: e.target.value })}
                />
              </label>
              <label className="text-xs">
                Fim do Almoço
                <input
                  type="time"
                  className="w-full mt-1"
                  value={a.lunch_break_end || '13:30'}
                  onChange={(e) => onChange({ ...a, lunch_break_end: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-border">
          <label className="block text-sm font-medium">
            🔥 Horário de Maior Fluxo / Pico da Empresa
            <small className="block text-muted-foreground font-normal">A escala 5x2 priorizará reforço de equipe nesses horários de maior movimento.</small>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs">
              Início do Pico
              <input
                type="time"
                className="w-full mt-1"
                value={a.peak_hours_start || '11:30'}
                onChange={(e) => onChange({ ...a, peak_hours_start: e.target.value })}
              />
            </label>
            <label className="text-xs">
              Fim do Pico
              <input
                type="time"
                className="w-full mt-1"
                value={a.peak_hours_end || '14:30'}
                onChange={(e) => onChange({ ...a, peak_hours_end: e.target.value })}
              />
            </label>
            <label className="text-xs">
              Reforço no Pico (Pessoas)
              <input
                type="number"
                min={0}
                max={20}
                className="w-full mt-1"
                value={a.peak_extra_staff ?? 2}
                onChange={(e) => onChange({ ...a, peak_extra_staff: Number(e.target.value) })}
              />
            </label>
          </div>
        </div>

        {a.segment && (
          <div className="pt-2">
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={() => applySegment(a.segment)}
            >
              <Sparkles className="size-4 mr-2" />
              Sincronizar Sugestões de {getSegmentPreset(a.segment).name} com IA
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Names({label,values,onChange}:{label:string;values:string[];onChange:(v:string[])=>void}) {
 const [name,setName]=useState('');
 return <div className="space-y-4"><div className="flex flex-wrap gap-2">{values.map(v=><Button variant="outline" key={v} onClick={()=>onChange(values.filter(x=>x!==v))} title={`Remover ${v}`}>{v}<Trash2 /></Button>)}</div><form className="flex gap-2" onSubmit={e=>{e.preventDefault();const value=name.trim();if(value&&!values.some(v=>v.toLocaleLowerCase()===value.toLocaleLowerCase())) {onChange([...values,value]);setName('');}}}><input aria-label={label} maxLength={80} value={name} onChange={e=>setName(e.target.value)} className="min-w-0 flex-1" placeholder={label}/><Button type="submit" size="icon" aria-label={`Adicionar ${label}`}><Plus /></Button></form></div>;
}
function ShiftInput({answers,onChange}:{answers:SetupAnswers;onChange:(a:SetupAnswers)=>void}) {
 const [draft,setDraft]=useState({name:'',sector:answers.sectors[0]||'',start:'08:00',end:'17:00',pause:60});
 const effectiveSector=answers.sectors.includes(draft.sector)?draft.sector:(answers.sectors[0]||'');
 const minutes=shiftMinutes(draft.start,draft.end,draft.pause);
 const [review,setReview]=useState(false);
 const change=(value:Partial<typeof draft>)=>{setDraft({...draft,...value});setReview(false);};
 return <div className="space-y-4">{answers.shifts.map(s=>{const isNight=s.end<s.start||s.start>='22:00'||s.end<='05:00';return <div className="flex items-center justify-between gap-2 border-b border-border pb-3" key={s.id}><span>{s.name} · {s.sector}{isNight&&<span className="ml-2 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium"><Moon className="h-3 w-3"/>Noturno{s.end<s.start?' · Meia-noite':''}</span>}<small className="block text-muted-foreground">{s.start}–{s.end} · {s.pause} min de intervalo</small></span><div className="flex items-center gap-1"><Button type="button" size="icon" variant="ghost" title={`Duplicar turno ${s.name}`} aria-label={`Duplicar turno ${s.name}`} onClick={()=>{const copyId=crypto.randomUUID();const copyCov=answers.operating_days.map(day=>({day,shift_id:copyId,minimum:1,ideal:1}));onChange({...answers,shifts:[...answers.shifts,{...s,id:copyId,name:`${s.name} (cópia)`.slice(0,80)}],coverage:[...answers.coverage,...copyCov]});}}><Copy /></Button><Button type="button" size="icon" variant="ghost" aria-label={`Remover turno ${s.name}`} onClick={()=>onChange({...answers,shifts:answers.shifts.filter(x=>x.id!==s.id),coverage:answers.coverage.filter(c=>c.shift_id!==s.id)})}><Trash2 /></Button></div></div>;})}
 <label className="block">Nome do turno<input maxLength={80} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
 <label className="block">Setor<select value={effectiveSector} onChange={e=>change({sector:e.target.value})}>{answers.sectors.map(s=><option key={s}>{s}</option>)}</select></label>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><label>Entrada<input type="time" value={draft.start} onChange={e=>change({start:e.target.value})}/></label><label>Saída<input type="time" value={draft.end} onChange={e=>change({end:e.target.value})}/></label><label>Intervalo (min)<input type="number" min={0} max={240} value={draft.pause} onChange={e=>change({pause:Math.max(0,Math.min(240,Number(e.target.value)||0))})}/></label></div>
 <p className="text-sm text-muted-foreground">{minutes>0?`${Math.floor(minutes/60)}h${minutes%60?`${minutes%60}min`:''} de trabalho${draft.end<draft.start?' · saída no dia seguinte':''}`:'Confira os horários e o intervalo.'}</p>
 {review&&<p role="status">Confirma o turno {draft.name}, no setor {effectiveSector}, das {draft.start} às {draft.end}, com {draft.pause} minutos de intervalo?</p>}
 <Button type="button" variant="outline" disabled={!draft.name.trim()||!effectiveSector||minutes<=0} onClick={()=>{if(!review){setReview(true);return;}const newId=crypto.randomUUID();const newCov=answers.operating_days.map(day=>({day,shift_id:newId,minimum:1,ideal:1}));onChange({...answers,shifts:[...answers.shifts,{...draft,sector:effectiveSector,id:newId}],coverage:[...answers.coverage,...newCov]});setDraft({...draft,sector:effectiveSector,name:''});setReview(false);}}>{review?'Confirmar turno':'Revisar turno'}</Button></div>;
}

export default function ScaleSetupFields({step,answers:a,employees,onChange,onCrm,onPreference}:ScaleSetupFieldsProps) {
 const [search,setSearch]=useState('');
 const set=<K extends keyof SetupAnswers>(key:K,value:SetupAnswers[K])=>onChange({...a,[key]:value});
 const options=(key:'model'|'rest_mode',values:Record<string,string>)=><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{Object.entries(values).map(([value,label])=><Button key={value} type="button" variant={a[key]===value?'default':'outline'} className="h-auto min-h-12 whitespace-normal text-left" onClick={()=>onChange({...a,[key]:value})}>{label}</Button>)}</div>;
 const monthOptions = getAvailableMonthOptions(6);

 if(step===0) return <SegmentSelector answers={a} onChange={onChange} />;

 if(step===1) return (
  <div className="space-y-6">
    <div className="border border-border rounded-lg p-4 bg-muted/20 space-y-3">
      <h4 className="text-sm font-semibold">1. Qual período você quer planejar primeiro?</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Button type="button" variant={a.planning_mode==='month'?'default':'outline'} className="h-auto py-3 text-left justify-start" onClick={()=>onChange({...a,planning_mode:'month',planning_month:a.planning_month||monthOptions[0]?.value||''})}>
          <div><strong className="block">Mês inteiro (Recomendado)</strong><small className="opacity-80 font-normal">Gera todas as semanas do mês encadeadas</small></div>
        </Button>
        <Button type="button" variant={a.planning_mode==='week'?'default':'outline'} className="h-auto py-3 text-left justify-start" onClick={()=>set('planning_mode','week')}>
          <div><strong className="block">Semana específica</strong><small className="opacity-80 font-normal">Planejamento pontual de 7 dias</small></div>
        </Button>
      </div>
      {a.planning_mode==='month' ? (
        <label className="block text-sm pt-1">
          Mês inicial
          <select className="admin-select w-full mt-1" value={a.planning_month||monthOptions[0]?.value||''} onChange={e=>set('planning_month',e.target.value)}>
            {monthOptions.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
      ) : (
        <label className="block text-sm pt-1">
          Segunda-feira da semana
          <input type="date" className="w-full mt-1" value={a.planning_week||''} onChange={e=>set('planning_week',e.target.value)} />
        </label>
      )}
    </div>

    <div className="space-y-2">
      <h4 className="text-sm font-semibold">2. Dias de funcionamento</h4>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {WEEK_DAYS.map((day,i)=><label key={day} className="flex items-center gap-2 border border-border rounded-md p-2.5 text-sm"><input type="checkbox" checked={a.operating_days.includes(i)} onChange={e=>set('operating_days',e.target.checked?[...a.operating_days,i]:a.operating_days.filter(d=>d!==i))}/>{day.slice(0,3)}</label>)}
        <label className="flex items-center gap-2 border border-border rounded-md p-2.5 text-sm"><input type="checkbox" checked={a.holidays} onChange={e=>set('holidays',e.target.checked)}/>Feriados</label>
      </div>
    </div>

    <div className="space-y-3">
      <h4 className="text-sm font-semibold">3. Modelo 5x2 e Folgas</h4>
      {options('rest_mode',{fixed:'Duas folgas fixas',variable:'Folgas variáveis',mixed:'Uma fixa e uma variável',suggest:'Sugerir a melhor combinação'})}
      <div className="flex flex-wrap gap-1.5 pt-2">
        {[
          { label: '44h/sem · 8h48/dia (CLT)', weekly: 2640, daily: 528 },
          { label: '42h/sem · 8h24/dia (Transição)', weekly: 2520, daily: 504 },
          { label: '40h/sem · 8h/dia (5x2 padrão)', weekly: 2400, daily: 480 },
        ].map((preset) => (
          <Button
            key={preset.weekly}
            type="button"
            size="sm"
            variant={a.weekly_minutes === preset.weekly ? 'default' : 'outline'}
            onClick={() => onChange({ ...a, weekly_minutes: preset.weekly, daily_minutes: preset.daily })}
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
        <label className="block text-sm">Horas por dia<input type="number" min={1} max={12} step={0.1} className="w-full mt-1" value={Number((a.daily_minutes/60).toFixed(2))} onChange={e=>{const v=Number(e.target.value);if(Number.isFinite(v)&&v>=1&&v<=12)set('daily_minutes',Math.round(v*60));}}/></label>
        <label className="block text-sm">Horas por semana<input type="number" min={1} max={60} step={0.5} className="w-full mt-1" value={Number((a.weekly_minutes/60).toFixed(1))} onChange={e=>{const v=Number(e.target.value);if(Number.isFinite(v)&&v>=1&&v<=60)set('weekly_minutes',Math.round(v*60));}}/></label>
      </div>
    </div>
  </div>
 );

 if(step===2) {
  const fillDefaultCoverage = () => {
    const nextCoverage = a.shifts.flatMap((s) =>
      a.operating_days.map((day) => {
        const existing = a.coverage.find((c) => c.day === day && c.shift_id === s.id);
        return existing || { day, shift_id: s.id, minimum: 1, ideal: 1 };
      })
    );
    set('coverage', nextCoverage);
  };

  return (
   <div className="space-y-6">
     <div>
       <h4 className="text-sm font-semibold mb-2">1. Setores participantes</h4>
       <Names label="Nome do setor (ex: Cozinha, Balcão, Caixa)" values={a.sectors} onChange={v=>set('sectors',v)}/>
     </div>
     <div className="border-t border-border pt-4">
       <h4 className="text-sm font-semibold mb-2">2. Cargos da equipe</h4>
       <Names label="Nome do cargo" values={a.jobs} onChange={v=>set('jobs',v)}/>
     </div>
     <div className="border-t border-border pt-4">
       <h4 className="text-sm font-semibold mb-2">3. Turnos da operação</h4>
       <ShiftInput answers={a} onChange={onChange}/>
     </div>
     {a.shifts.length > 0 && a.operating_days.length > 0 && (
       <div className="border-t border-border pt-4 space-y-3">
         <div className="flex flex-wrap items-center justify-between gap-2">
           <div>
             <h4 className="text-sm font-semibold">4. Quantas pessoas por turno (Cobertura mínima)</h4>
             <p className="text-xs text-muted-foreground">Defina quantas pessoas precisam estar em cada turno nos dias de funcionamento.</p>
           </div>
           <Button type="button" variant="outline" size="sm" onClick={fillDefaultCoverage}>
             Preencher padrão (1 por turno)
           </Button>
         </div>
         <div className="space-y-2">
           {a.shifts.map((s) => {
             const firstRow = a.coverage.find((c) => c.shift_id === s.id);
             const minVal = firstRow?.minimum ?? 1;
             const idealVal = firstRow?.ideal ?? 1;
             const updateShiftCov = (min: number, ideal: number) => {
               const others = a.coverage.filter((c) => c.shift_id !== s.id);
               const rows = a.operating_days.map((day) => ({ day, shift_id: s.id, minimum: min, ideal: Math.max(min, ideal) }));
               set('coverage', [...others, ...rows]);
             };
             return (
               <div key={s.id} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center border border-border rounded-md p-2.5 text-sm">
                 <div><strong>{s.name}</strong><small className="block text-muted-foreground">{s.sector} · {s.start}–{s.end}</small></div>
                 <label className="text-xs">Mínimo/dia<input type="number" min={0} max={50} className="w-full mt-1" value={minVal} onChange={(e)=>updateShiftCov(Number(e.target.value), idealVal)}/></label>
                 <label className="text-xs">Ideal/dia<input type="number" min={0} max={50} className="w-full mt-1" value={idealVal} onChange={(e)=>updateShiftCov(minVal, Number(e.target.value))}/></label>
               </div>
             );
           })}
         </div>
       </div>
     )}
   </div>
  );
 }

 if(step===3) {
   const linkShiftsFor = (ids: string[], configs = a.employees_config) => {
     const nextShifts = { ...a.employee_shifts };
     for (const id of ids) {
       if (nextShifts[id] && nextShifts[id].length > 0) continue;
       const firstShift = a.shifts[0];
       if (!firstShift) continue;
       const sector = configs[id]?.sector || a.sectors[0] || 'Geral';
       const sectorMatches = a.shifts.filter((s) => s.sector === sector).map((s) => s.id);
       nextShifts[id] = sectorMatches.length > 0 ? sectorMatches : [firstShift.id];
     }
     return nextShifts;
   };

   return <div className="space-y-4">
   <p className="text-muted-foreground">Selecione os colaboradores, defina setor, regime e clique em "Preferência" se alguém tiver folga preferida:</p>
   <div className="flex flex-wrap gap-2">
     <Button type="button" variant="outline" onClick={()=>{const ids=employees.map(e=>e.id);onChange({...a,employee_ids:ids,employee_shifts:linkShiftsFor(ids)});}}>Todos</Button>
     <Button type="button" variant="outline" onClick={()=>{const ids=employees.filter(e=>e.active).map(e=>e.id);onChange({...a,employee_ids:ids,employee_shifts:linkShiftsFor(ids)});}}>Somente ativos</Button>
     <Button type="button" variant="outline" onClick={onCrm}><Plus />Cadastrar no CRM</Button>
   </div>
   <input aria-label="Buscar colaborador na configuração" placeholder="Buscar por nome, setor ou cargo" value={search} onChange={e=>setSearch(e.target.value)}/>
   <div className="max-h-80 overflow-y-auto space-y-2">
     {employees.filter(e=>`${e.display_name} ${e.job_title} ${e.sector||''}`.toLowerCase().includes(search.toLowerCase())).map(e=>{
       const isSelected = a.employee_ids.includes(e.id);
       const empConfig = a.employees_config[e.id] || { sector: a.sectors[0] || 'Geral', regime: '5x2_8h48', daily_hours: 8.8, weekly_hours: 44 };
       return (
         <div key={e.id} className="p-3 border border-border rounded-md bg-card">
           <div className="flex flex-wrap items-center justify-between gap-2">
             <label className="flex gap-3 items-center cursor-pointer flex-1">
               <input type="checkbox" checked={isSelected} onChange={v=>{
                 const checked = v.target.checked;
                 const nextIds = checked ? [...a.employee_ids, e.id] : a.employee_ids.filter(id => id !== e.id);
                 const nextShifts = checked ? linkShiftsFor([e.id]) : a.employee_shifts;
                 onChange({ ...a, employee_ids: nextIds, employee_shifts: nextShifts });
               }}/>
               <span className="font-medium">{e.display_name} <small className="text-muted-foreground font-normal">({e.job_title||'Sem cargo'})</small></span>
             </label>
             {isSelected && <Button type="button" variant="outline" size="sm" onClick={()=>onPreference(e.id)}>Preferência de folga</Button>}
           </div>
           {isSelected && (
             <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-border/50 sm:pl-6">
               <label className="text-xs">
                 Setor do Colaborador:
                 <select
                   className="admin-select w-full mt-1 text-xs"
                   value={empConfig.sector}
                   onChange={(ev) => {
                     const sector = ev.target.value;
                     const nextConfigs = { ...a.employees_config, [e.id]: { ...empConfig, sector } };
                     const sectorMatches = a.shifts.filter((s) => s.sector === sector).map((s) => s.id);
                     const nextShifts = sectorMatches.length > 0 ? { ...a.employee_shifts, [e.id]: sectorMatches } : a.employee_shifts;
                     onChange({ ...a, employees_config: nextConfigs, employee_shifts: nextShifts });
                   }}
                 >
                   {a.sectors.map((s) => <option key={s} value={s}>{s}</option>)}
                   {!a.sectors.length && <option value="Geral">Geral</option>}
                 </select>
               </label>
               <label className="text-xs">
                 Regime de Escala:
                 <select
                   className="admin-select w-full mt-1 text-xs"
                   value={empConfig.regime}
                   onChange={(ev) => {
                     const regime = ev.target.value as SetupAnswers['employees_config'][string]['regime'];
                     const preset = DEFAULT_REGIMES[regime] ?? DEFAULT_REGIMES['5x2_8h48']!;
                     set('employees_config', {
                       ...a.employees_config,
                       [e.id]: {
                         ...empConfig,
                         regime,
                         daily_hours: preset.dailyHours,
                         weekly_hours: preset.weeklyHours,
                       },
                     });
                   }}
                 >
                   {Object.entries(SCALE_REGIMES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                 </select>
               </label>
             </div>
           )}
         </div>
       );
     })}
   </div>
   {!employees.length&&<p className="text-muted-foreground">Você pode cadastrar colaboradores no CRM antes ou durante o uso.</p>}
 </div>;
 }
 return null;
}
