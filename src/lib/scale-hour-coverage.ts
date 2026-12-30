import { addDays, format, parseISO } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import { buildPeriodDemandSlicesForDay, formatTimeMinutes, isShiftOpenOnDay } from './scale-operating-engine';
import { makeAssignment, type PlanAssignment, type PlanningContext } from './scale-planning';
import { closedDate, coverageForDate } from './scale-special-dates';
import { isPlanningDate } from './scale-planning-period';

type Span={start:number;end:number};
type Presence=Span&{employee:string;sector:string;key:string};
type Target=Span&{sector:string;minimum:number;kind:'shift'|'period'};
type Slice=Span&{sector:string;minimum:number;present:Presence[]};
export type HourChange={old:PlanAssignment;next:PlanAssignment};
export type HourCoverageScore={gain:number;loss:number};
const sectorKey=(s:string)=>s.trim().toLocaleLowerCase('pt-BR');
const rowKey=(r:PlanAssignment)=>JSON.stringify([r.employee_id,r.date,r.shift_id,r.starts_at,r.ends_at,r.break_minutes]);
const span=(r:{starts_at:string;ends_at:string}):Span=>({start:Date.parse(r.starts_at)/60000,end:Date.parse(r.ends_at)/60000});
const overlaps=(a:Span,b:Span)=>a.start<b.end&&b.start<a.end;
const contains=(a:Span,b:Span)=>a.start<=b.start&&a.end>=b.end;

/**
 * Compare estimated on-site presence against the ORIGINAL demand windows.
 * A larger shift does not expand the demand it is being compared against.
 * Break placement is unknown; gross presence is only an operational estimate,
 * never a certified staffed interval or replacement for per-shift publication checks.
 */
export function createHourCoverageModel(c:PlanningContext,assignments:PlanAssignment[],dates:string[]){
  const targets:Target[]=[];
  const shifts=new Map(c.answers.shifts.map(s=>[s.id,s]));
  const active=new Set(c.employees.filter(e=>e.active&&c.answers.employee_ids.includes(e.id)).map(e=>e.id));
  const dateSet=new Set(dates.filter(d=>isPlanningDate(d,c.planningStart)));
  const at=(date:string,minute:number)=>+fromZonedTime(
    (minute===1440?format(addDays(parseISO(date),1),'yyyy-MM-dd'):date)+'T'+formatTimeMinutes(minute%1440)+':00',c.timezone)/60000;
  for(const date of dateSet){
    const day=(parseISO(date).getDay()+6)%7;
    if(closedDate(c.answers,date)||!c.answers.operating_days.includes(day))continue;
    for(const r of coverageForDate(c.answers,date)){
      const sh=shifts.get(r.shift_id);
      if(!sh||r.minimum<=0||!isShiftOpenOnDay(c.answers,sh,day))continue;
      targets.push({...span(makeAssignment('',sh,date,c.timezone)),sector:sectorKey(sh.sector),minimum:r.minimum,kind:'shift'});
    }
    for(const r of buildPeriodDemandSlicesForDay(c.answers,day)){
      if(r.minimum<=0)continue;
      targets.push({start:at(date,r.startMin),end:at(date,r.endMin),sector:sectorKey(r.sector??''),minimum:r.minimum,kind:'period'});
    }
  }
  const presence:Presence[]=[
    ...assignments.filter(a=>active.has(a.employee_id)).map(a=>({...span(a),employee:a.employee_id,sector:sectorKey(shifts.get(a.shift_id)?.sector??''),key:rowKey(a)})),
    ...c.existing.filter(a=>a.status!=='cancelled'&&active.has(a.employee_id)).map((a,i)=>({...span(a),employee:a.employee_id,sector:sectorKey(a.sector_name??''),key:'history:'+i})),
  ];
  const slices:Slice[]=[];
  for(const sector of new Set(targets.map(t=>t.sector))){
    const required=targets.filter(t=>t.sector===sector);
    const available=presence.filter(p=>(!sector||p.sector===sector)&&required.some(t=>overlaps(t,p)));
    const bounds=[...new Set([...required,...available].flatMap(r=>[r.start,r.end]))].sort((a,b)=>a-b);
    for(let i=1;i<bounds.length;i++){
      const part={start:bounds[i-1]!,end:bounds[i]!};
      const applicable=required.filter(t=>contains(t,part));
      if(!applicable.length)continue;
      const minimum=Math.max(applicable.filter(t=>t.kind==='shift').reduce((n,t)=>n+t.minimum,0),...applicable.filter(t=>t.kind==='period').map(t=>t.minimum));
      if(minimum>0)slices.push({...part,sector,minimum,present:available.filter(p=>contains(p,part))});
    }
  }
  return {
    score(changes:HourChange[]):HourCoverageScore{
      const changed=changes.map(x=>({old:span(x.old),next:span(x.next),employee:x.old.employee_id,key:rowKey(x.old),sector:sectorKey(shifts.get(x.old.shift_id)?.sector??'')}));
      let gain=0,loss=0;
      for(const slice of slices){
        const relevant=changed.filter(x=>(!slice.sector||slice.sector===x.sector)&&(overlaps(slice,x.old)||overlaps(slice,x.next)));
        if(!relevant.length)continue;
        const keys=new Set(relevant.map(x=>x.key));
        const basePresent=new Set(slice.present.map(x=>x.employee));
        const oldDeficit=Math.max(0,slice.minimum-basePresent.size);
        const unchanged=slice.present.filter(x=>!keys.has(x.key));
        const bounds=[...new Set([slice.start,slice.end,...relevant.flatMap(x=>[x.old.start,x.old.end,x.next.start,x.next.end]).filter(n=>slice.start<n&&n<slice.end)])].sort((a,b)=>a-b);
        for(let i=1;i<bounds.length;i++){
          const part={start:bounds[i-1]!,end:bounds[i]!};
          const now=new Set(unchanged.map(x=>x.employee));
          relevant.filter(x=>contains(x.next,part)).forEach(x=>now.add(x.employee));
          const diff=oldDeficit-Math.max(0,slice.minimum-now.size);
          if(diff>0)gain+=diff*(part.end-part.start);
          if(diff<0)loss-=diff*(part.end-part.start);
        }
      }
      return {gain:Math.round(gain),loss:Math.round(loss)};
    }
  };
}
