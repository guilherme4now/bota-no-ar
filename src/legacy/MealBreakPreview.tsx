import { useMemo, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';
import type { PlanResult, PlanningContext } from '@/lib/scale-planning';

export default function MealBreakPreview({summary,context,dates}:{summary:PlanResult;context:PlanningContext;dates:string[]}) {
  const [selected,setSelected]=useState('');
  const date=dates.includes(selected)?selected:dates[0]||'';
  const rows=useMemo(()=>{
    const result:{name:string;shift:string;start:number;end:number;pause:number;meal:number|null}[]=[];
    const coverage=summary.coverage.filter(r=>r.date===date);
    for(const rule of coverage){
      const shift=context.answers.shifts.find(s=>s.id===rule.shift_id);
      const assignments=summary.assignments.filter(a=>a.date===date&&a.shift_id===rule.shift_id);
      const group=assignments.map(a=>({name:context.employees.find(e=>e.id===a.employee_id)?.display_name||'Colaborador',shift:shift?.name||'Turno',start:Date.parse(a.starts_at),end:Date.parse(a.ends_at),pause:a.break_minutes,meal:null as number|null}));
      for(const row of group){
        if(!row.pause)continue;
        const duration=row.pause*60000;
        // Illustrative middle-of-shift window; not a legal or contractual validation.
        const first=row.start+Math.max(15*60000,Math.floor((row.end-row.start-duration)/3/900000)*900000);
        const last=row.end-duration-15*60000;
        for(let t=first;t<=last;t+=900000){
          const boundaries=new Set([t,t+duration]);
          for(const other of group){boundaries.add(other.start);boundaries.add(other.end);if(other.meal!==null){boundaries.add(other.meal);boundaries.add(other.meal+other.pause*60000);}}
          const feasible=[...boundaries].filter(x=>x>=t&&x<t+duration).every(x=>group.filter(other=>other!==row&&other.start<=x&&x<other.end&&(other.meal===null||x<other.meal||x>=other.meal+other.pause*60000)).length>=rule.minimum);
          if(feasible){row.meal=t;break;}
        }
      }
      result.push(...group);
    }
    return result;
  },[summary,context,date]);
  const time=(n:number)=>formatInTimeZone(n,context.timezone,'dd/MM HH:mm');
  return <details className="rounded-xl border border-border bg-card p-4 space-y-3">
    <summary className="cursor-pointer font-semibold">Horários de refeição · Simulação da Tina</summary>
    <p className="text-sm text-muted-foreground">Prévia não salva. Sugere intervalos alternados por turno, sem alterar a escala. Não valida convenções coletivas, cobertura entre turnos ou publicação.</p>
    <label className="block text-sm">Dia<select className="admin-select block w-full sm:w-auto" value={date} onChange={e=>setSelected(e.target.value)}>{dates.map(d=><option key={d} value={d}>{d}</option>)}</select></label>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r,i)=><article key={i} className="rounded-lg border p-3 space-y-1">
        <strong className="block">{r.name}</strong><p className="text-xs text-muted-foreground">{r.shift}</p>
        <p className="text-sm">Trabalho: {time(r.start)} – {time(r.end)}</p>
        <p className="text-sm">Intervalo: {r.pause===0?'Não configurado':r.meal===null?'Sem horário viável nesta simulação':time(r.meal)+' – '+time(r.meal+r.pause*60000)}</p>
        {r.pause>0&&r.meal===null&&<p className="text-xs text-destructive">Revisar cobertura ou janela de refeição.</p>}
      </article>)}
    </div>
    {!rows.length&&<p className="text-sm text-muted-foreground">Nenhum turno com cobertura configurada neste dia.</p>}
  </details>;
}
