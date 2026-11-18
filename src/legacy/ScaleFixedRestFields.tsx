import { WEEK_DAYS, type SetupAnswers } from '@/lib/scale-setup';
import type { PlanningEmployee } from '@/lib/scale-planning';
import { cn } from '@/lib/utils';
export interface ScaleFixedRestFieldsProps {
 mode:SetupAnswers['rest_mode'];
 days:SetupAnswers['fixed_rest_days'];
 employees:PlanningEmployee[];
 onChange:(value:SetupAnswers['fixed_rest_days'])=>void;
}
export default function ScaleFixedRestFields({mode,days,employees,onChange}:ScaleFixedRestFieldsProps){
 const count=mode==='fixed'?2:mode==='mixed'?1:0;
 if(!count)return null;
 return <fieldset className="my-5 border-t border-border pt-4">
  <legend className="font-semibold">{count===2?'Duas folgas fixas':'Uma folga fixa e uma variável'}</legend>
  {employees.map(e=><div key={e.id} className="py-3 border-b border-border">
   <strong>{e.display_name}</strong>
   <div className="flex flex-wrap gap-3 mt-2">{WEEK_DAYS.map((label,day)=>{
    const selected=days[e.id]||[];
    return <label key={label} className={cn('flex items-center gap-2',selected.includes(day)&&'text-primary')}>
     <input type="checkbox" aria-label={`Folga fixa de ${e.display_name}: ${label}`}
      checked={selected.includes(day)} disabled={!selected.includes(day)&&selected.length>=count}
      onChange={event=>onChange({...days,[e.id]:event.target.checked?[...selected,day]:selected.filter(d=>d!==day)})}/>{label}
    </label>;
   })}</div>
   <span className="text-sm text-muted-foreground">{days[e.id]?.length||0} de {count} dia(s) selecionado(s)</span>
  </div>)}
 </fieldset>;
}