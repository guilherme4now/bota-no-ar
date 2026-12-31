import { format, parseISO, startOfWeek } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { approvedFullDayOff, type PlanResult, type PlanningContext } from '@/lib/scale-planning';
import { vacationOnDate } from '@/lib/scale-vacations';
import { closedDate } from '@/lib/scale-special-dates';
import { buildResultsCoverage } from './ScaleResultsOverview';
import { plannedShiftTimes } from '@/lib/scale/shift-times';

interface Props {
  summary: PlanResult;
  context: PlanningContext;
  dates: string[];
  title: string;
  published: boolean;
  unknownDates?: string[];
  historicalDates?: string[];
}

/** Print the complete displayed period, without interactive filters or horizontal scrolling. */
export default function ScalePrintReport({summary,context:c,dates,title,published,unknownDates=[],historicalDates=[]}:Props) {
  const weeks = new Map<string,string[]>();
  for(const date of [...new Set(dates)].sort()) {
    const monday = format(startOfWeek(parseISO(date),{weekStartsOn:1}),'yyyy-MM-dd');
    const week = weeks.get(monday) || [];
    week.push(date);
    weeks.set(monday,week);
  }
  const employees = c.employees.filter(e => e.active && c.answers.employee_ids.includes(e.id));
  const shifts = new Map(c.answers.shifts.map(s=>[s.id,s]));
  const assignments = new Map(summary.assignments.map(a=>[a.employee_id+'|'+a.date,a]));
  const result = buildResultsCoverage(summary,c,dates,unknownDates,published?dates:historicalDates);
  const status = published?'ESCALA PUBLICADA':'PRÉVIA NÃO PUBLICADA';
  const dayLabel = (date:string)=>date.slice(8)+'/'+date.slice(5,7)+'/'+date.slice(0,4);
  return <div className="scale-print-report" data-testid="scale-print-report">
    {[...weeks.entries()].map(([monday,week],index)=><section className="scale-print-week" key={monday}>
      <header>
        <h2>{title}</h2>
        <p>{status} · {employees.length} colaboradores · Cobertura mínima: {result.incomplete ? 'Dados incompletos' : result.percent===null ? 'Sem mínimo' : result.percent+'%'} · {Math.round(result.clockMinutes/6)/10}h previstas{result.incomplete?' (parcial)':''}</p>
        <p>* Refeição e retorno estimados no centro do turno; não são batidas de ponto.</p>
        <h3>{dayLabel(week[0]!)} a {dayLabel(week[week.length-1]!)} · Semana {index+1}/{weeks.size}</h3>
      </header>
      <table>
        <colgroup><col style={{width:'19%'}}/>{week.map(date=><col key={date} style={{width:(81/week.length)+'%'}}/>)}</colgroup>
        <thead><tr><th scope="col">Colaborador</th>{week.map(date=><th key={date} scope="col" data-print-date={date}>{dayLabel(date)}</th>)}</tr></thead>
        <tbody>
          {employees.map(e=><tr key={e.id}><th scope="row">{e.display_name}</th>{week.map(date=>{
            const a=assignments.get(e.id+'|'+date);
            const vacation=vacationOnDate(c.vacations||[],e.id,date);
            const absence=approvedFullDayOff(c,e.id,date);
            return <td key={date}>{unknownDates.includes(date)?'Sem cálculo':a?<><strong>{formatInTimeZone(a.starts_at,c.timezone,'HH:mm')}–{formatInTimeZone(a.ends_at,c.timezone,'HH:mm')}</strong><span>{shifts.get(a.shift_id)?.name||'Turno não cadastrado'}</span><span>Intervalo: {a.break_minutes} min</span>{(()=>{ const t=plannedShiftTimes(a,c.timezone); return t?.estimated ? <span>Refeição*: {t.mealOut}–{t.mealReturn}</span> : null; })()}{(vacation||absence)&&<span>Conflito com férias/ausência</span>}</>:vacation?'Férias':absence?'Ausência aprovada':closedDate(c.answers,date)?'Fechado':'Folga'}</td>;
          })}</tr>)}
        </tbody>
        <tfoot><tr><th scope="row">Cobertura real / mínima</th>{week.map(date=><td key={date}>{unknownDates.includes(date)?'Sem cálculo':summary.coverage.filter(r=>r.date===date).map(r=><span key={r.shift_id}>{shifts.get(r.shift_id)?.name||'Turno'}: {r.actual}/{r.minimum}{r.actual<r.minimum?' · falta '+(r.minimum-r.actual):''}</span>)}</td>)}</tr></tfoot>
      </table>
    </section>)}
  </div>;
}

