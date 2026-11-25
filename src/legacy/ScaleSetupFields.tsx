import { useState } from 'react';
import { Plus, Trash2, Sparkles, Building2, Clock, Users, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS, shiftMinutes, type SetupAnswers } from '@/lib/scale-setup';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '@/lib/scale-segments';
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
 const minutes=shiftMinutes(draft.start,draft.end,draft.pause);
 const [review,setReview]=useState(false);
 const change=(value:Partial<typeof draft>)=>{setDraft({...draft,...value});setReview(false);};
 return <div className="space-y-4">{answers.shifts.map(s=><div className="flex items-center justify-between gap-2 border-b border-border pb-3" key={s.id}><span>{s.name} · {s.sector}<small className="block text-muted-foreground">{s.start}–{s.end} · {s.pause} min de intervalo</small></span><Button size="icon" variant="ghost" aria-label={`Remover turno ${s.name}`} onClick={()=>onChange({...answers,shifts:answers.shifts.filter(x=>x.id!==s.id)})}><Trash2 /></Button></div>)}
 <label className="block">Nome do turno<input maxLength={80} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
 <label className="block">Setor<select value={draft.sector} onChange={e=>change({sector:e.target.value})}>{answers.sectors.map(s=><option key={s}>{s}</option>)}</select></label>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><label>Entrada<input type="time" value={draft.start} onChange={e=>change({start:e.target.value})}/></label><label>Saída<input type="time" value={draft.end} onChange={e=>change({end:e.target.value})}/></label><label>Intervalo (min)<input type="number" min={0} max={240} value={draft.pause} onChange={e=>change({pause:Number(e.target.value)})}/></label></div>
 <p className="text-sm text-muted-foreground">{minutes>0?`${Math.floor(minutes/60)}h${minutes%60?`${minutes%60}min`:''} de trabalho${draft.end<draft.start?' · saída no dia seguinte':''}`:'Confira os horários e o intervalo.'}</p>
 {review&&<p role="status">Confirma o turno {draft.name}, no setor {draft.sector}, das {draft.start} às {draft.end}, com {draft.pause} minutos de intervalo?</p>}
 <Button variant="outline" disabled={!draft.name.trim()||!draft.sector||minutes<=0} onClick={()=>{if(!review){setReview(true);return;}onChange({...answers,shifts:[...answers.shifts,{...draft,id:crypto.randomUUID()}]});setDraft({...draft,name:''});setReview(false);}}>{review?'Confirmar turno':'Revisar turno'}</Button></div>;
}

export default function ScaleSetupFields({step,answers:a,employees,onChange,onCrm,onPreference}:ScaleSetupFieldsProps) {
 const [search,setSearch]=useState('');
 const set=<K extends keyof SetupAnswers>(key:K,value:SetupAnswers[K])=>onChange({...a,[key]:value});
 const options=(key:'model'|'rest_mode',values:Record<string,string>)=><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{Object.entries(values).map(([value,label])=><Button key={value} variant={a[key]===value?'default':'outline'} className="h-auto min-h-12 whitespace-normal text-left" onClick={()=>onChange({...a,[key]:value})}>{label}</Button>)}</div>;

 if(step===0) return <SegmentSelector answers={a} onChange={onChange} />;
 if(step===1)return <>{options('model',{'5x2':'Sim, cinco dias de trabalho e duas folgas',other:'Outro modelo',unsure:'Ainda não tenho certeza'})}{a.model!=='5x2'&&<p className="mt-4 text-muted-foreground">No 5x2 são cinco dias de trabalho e dois de descanso. As folgas podem variar. Confirme esse modelo para concluir a configuração.</p>}</>;
 if(step===2)return <div className="space-y-4">
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
     {WEEK_DAYS.map((day,i)=><label key={day} className="flex items-center gap-3 border border-border rounded-md p-3"><input type="checkbox" checked={a.operating_days.includes(i)} onChange={e=>set('operating_days',e.target.checked?[...a.operating_days,i]:a.operating_days.filter(d=>d!==i))}/>{day}</label>)}
     <label className="flex items-center gap-3 border border-border rounded-md p-3"><input type="checkbox" checked={a.holidays} onChange={e=>set('holidays',e.target.checked)}/>Feriados</label>
   </div>
   <div className="border-t border-border pt-4">
     <p className="text-sm text-muted-foreground">Horário geral de funcionamento: <strong>{a.opening_time || '08:00'} às {a.closing_time || '18:00'}</strong> {a.lunch_break_enabled ? `(fecha almoço ${a.lunch_break_start}–${a.lunch_break_end})` : '(direto sem fechar)'}.</p>
     <p className="text-sm text-muted-foreground mt-1">Horário de pico configurado: <strong>{a.peak_hours_start || '11:30'} às {a.peak_hours_end || '14:30'}</strong>.</p>
   </div>
 </div>;
 if(step===3)return options('rest_mode',{fixed:'Duas folgas fixas',variable:'Folgas variáveis',mixed:'Uma fixa e uma variável',suggest:'Sugerir a melhor combinação'});
 if(step===4||step===5)return <label className="block">{step===4?'Horas por dia':'Horas por semana'}<input type="number" min={1} max={step===4?12:60} step={0.5} value={(step===4?a.daily_minutes:a.weekly_minutes)/60} onChange={e=>set(step===4?'daily_minutes':'weekly_minutes',Math.round(Number(e.target.value)*60))}/><small className="text-muted-foreground">Informe a jornada contratual; regras legais e coletivas exigem validação própria.</small></label>;
 if(step===6)return <Names label="Nome do setor (ex: Cozinha, Balcão, Caixa)" values={a.sectors} onChange={v=>set('sectors',v)}/>;
 if(step===7)return <Names label="Nome do cargo" values={a.jobs} onChange={v=>set('jobs',v)}/>;
 if(step===8)return <ShiftInput answers={a} onChange={onChange}/>;
 if(step===9)return <div className="space-y-4">
   <p className="text-muted-foreground">Selecione e configure os colaboradores por setor e tipo de escala (ex: Aline no setor Cozinha com jornada de 6h ou 8h):</p>
   <div className="flex flex-wrap gap-2">
     <Button variant="outline" onClick={()=>set('employee_ids',employees.map(e=>e.id))}>Todos</Button>
     <Button variant="outline" onClick={()=>set('employee_ids',employees.filter(e=>e.active).map(e=>e.id))}>Somente ativos</Button>
     <Button variant="outline" onClick={onCrm}><Plus />Cadastrar no CRM</Button>
   </div>
   <input aria-label="Buscar colaborador na configuração" placeholder="Buscar por nome, setor ou cargo" value={search} onChange={e=>setSearch(e.target.value)}/>
   <div className="max-h-80 overflow-y-auto space-y-2">
     {employees.filter(e=>`${e.display_name} ${e.job_title} ${e.sector||''}`.toLowerCase().includes(search.toLowerCase())).map(e=>{
       const isSelected = a.employee_ids.includes(e.id);
       const empConfig = a.employees_config[e.id] || { sector: a.sectors[0] || 'Geral', regime: '5x2_8h48', daily_hours: 8.8, weekly_hours: 44 };
       return (
         <div key={e.id} className="p-3 border border-border rounded-md bg-card">
           <label className="flex gap-3 items-center cursor-pointer">
             <input type="checkbox" checked={isSelected} onChange={v=>set('employee_ids',v.target.checked?[...a.employee_ids,e.id]:a.employee_ids.filter(id=>id!==e.id))}/>
             <span className="font-medium flex-1">{e.display_name} <small className="text-muted-foreground font-normal">({e.job_title||'Sem cargo'})</small></span>
           </label>
           {isSelected && (
             <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-border/50 pl-6">
               <label className="text-xs">
                 Setor do Colaborador:
                 <select
                   className="admin-select w-full mt-1 text-xs"
                   value={empConfig.sector}
                   onChange={(ev) => {
                     const sector = ev.target.value;
                     set('employees_config', { ...a.employees_config, [e.id]: { ...empConfig, sector } });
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
                     const regime = ev.target.value as any;
                     const daily_hours = regime === 'scale_6h' ? 6 : regime === '5x2_8h' ? 8 : regime === 'scale_12x36' ? 12 : 8.8;
                     const weekly_hours = regime === 'scale_6h' ? 30 : regime === '5x2_8h' ? 40 : 44;
                     set('employees_config', { ...a.employees_config, [e.id]: { ...empConfig, regime, daily_hours, weekly_hours } });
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
 return <div className="space-y-3">{employees.filter(e=>a.employee_ids.includes(e.id)).map(e=><div key={e.id} className="flex items-center justify-between gap-3 border-b border-border py-3"><div>{e.display_name}<small className="block text-muted-foreground">{a.preferences[e.id]?.days.map(d=>WEEK_DAYS[d]).join(' → ')||'Sem preferência informada'}</small></div><Button variant="outline" onClick={()=>onPreference(e.id)}>Preferência</Button></div>)}{!a.employee_ids.length&&<p className={cn('text-muted-foreground')}>Você pode incluir a equipe e configurar as preferências depois.</p>}</div>;
}
