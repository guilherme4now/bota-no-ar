import { z } from 'zod';
import { addDays,format,parseISO } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
export const vacationInputSchema=z.object({employee_id:z.string().uuid(),start_date:z.string().date(),end_date:z.string().date(),note:z.string().trim().max(500).default('')}).refine(r=>r.end_date>=r.start_date,'A data final deve ser igual ou posterior à inicial.').refine(r=>(Date.parse(r.end_date)-Date.parse(r.start_date))/86400000<366,'Use um período de até 366 dias.');
export interface ScaleVacation {id:string;employee_id:string;start_date:string;end_date:string;note:string;status:'approved'|'cancelled';version:number}
export function vacationOnDate(vacations:ScaleVacation[],employeeId:string,date:string):boolean {
 return vacations.some(v=>v.status==='approved'&&v.employee_id===employeeId&&v.start_date<=date&&v.end_date>=date);
}
export function vacationOverlaps(vacations:ScaleVacation[],employeeId:string,start:string,end:string,timezone:string):boolean {
 return vacations.some(v=>v.status==='approved'&&v.employee_id===employeeId&&Date.parse(start)<fromZonedTime(`${format(addDays(parseISO(v.end_date),1),'yyyy-MM-dd')}T00:00:00`,timezone).getTime()&&Date.parse(end)>fromZonedTime(`${v.start_date}T00:00:00`,timezone).getTime());
}
// Leave reduces the required workdays only when fewer than five operating days remain.
export function vacationWorkdays(vacations:ScaleVacation[],employeeId:string,dates:string[],operatingDays:number[]):number {
 return Math.min(5,dates.filter((date,day)=>operatingDays.includes(day)&&!vacationOnDate(vacations,employeeId,date)).length);
}