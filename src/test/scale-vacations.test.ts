import { describe,it,expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { vacationInputSchema,vacationOnDate,vacationOverlaps,vacationWorkdays,type ScaleVacation } from '../lib/scale-vacations';
import { setupAnswersSchema } from '../lib/scale-setup';
import { analyzePlan,weekDates,type PlanningContext } from '../lib/scale-planning';
import { generatePlan } from '../server/edge/shared/scale-generator';
import { handleScaleVacations } from '../server/edge/shared/scale-vacations-api';
const employee='11111111-1111-4111-8111-111111111111',shift='22222222-2222-4222-8222-222222222222';
const leave:ScaleVacation={id:employee,employee_id:employee,start_date:'2027-06-07',end_date:'2027-06-13',note:'',status:'approved',version:1};
function context():PlanningContext{return {answers:setupAnswersSchema.parse({sectors:['Operação'],shifts:[{id:shift,name:'Manhã',sector:'Operação',start:'08:00',end:'17:00',pause:60}],employee_ids:[employee],employee_shifts:{[employee]:[shift]},coverage:[0,1,2,3,4].map(day=>({day,shift_id:shift,minimum:0,ideal:0}))}),employees:[{id:employee,display_name:'Aline',active:true}],existing:[],availability:[],absences:[],vacations:[leave],timezone:'America/Sao_Paulo',setup_version:1,rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'}};}
describe('Approved vacations',()=>{
 it('includes both first and last day',()=>{expect(vacationOnDate([leave],employee,'2027-06-07')).toBe(true);expect(vacationOnDate([leave],employee,'2027-06-13')).toBe(true);expect(vacationOnDate([leave],employee,'2027-06-14')).toBe(false);});
 it('allows work at midnight after the last local day',()=>{expect(vacationOverlaps([leave],employee,'2027-06-14T03:00:00Z','2027-06-14T11:00:00Z','America/Sao_Paulo')).toBe(false);expect(vacationOverlaps([leave],employee,'2027-06-14T02:00:00Z','2027-06-14T04:00:00Z','America/Sao_Paulo')).toBe(true);});
 it('does not block cancelled vacations',()=>{expect(vacationOnDate([{...leave,status:'cancelled'}],employee,'2027-06-07')).toBe(false);});
 it('does not require five shifts during a full vacation week',()=>{const r=generatePlan('2027-06-07',context());expect(r.assignments).toEqual([]);expect(r.issues).toEqual([]);expect(r.preferences[0]?.off).toEqual([]);});
 it('keeps coverage hard when employee is away',()=>{const c=context();c.answers.coverage=c.answers.coverage.map(r=>({...r,minimum:1,ideal:1}));expect(()=>generatePlan('2027-06-07',c)).toThrow('Não há uma solução');});
 it('reduces workdays to remaining operating days for partial vacation',()=>{const c=context();c.vacations=[{...leave,end_date:'2027-06-09'}];const r=generatePlan('2027-06-07',c);expect(r.assignments.map(a=>a.date).sort()).toEqual(['2027-06-10','2027-06-11']);expect(r.total_minutes).toBe(960);});
 it('does not force work beyond five days for seven-day operations',()=>{expect(vacationWorkdays([{...leave,end_date:'2027-06-07'}],employee,weekDates('2027-06-07'),[0,1,2,3,4,5,6])).toBe(5);});
 it('rejects work manually added inside vacation',()=>{const c=context();const other={...c,vacations:[]};const assignments=generatePlan('2027-06-07',other).assignments;expect(analyzePlan(assignments,'2027-06-07',c).issues.some(i=>i.includes('conflito'))).toBe(true);});
 it('rejects reversed or invalid calendar dates',()=>{expect(vacationInputSchema.safeParse({employee_id:employee,start_date:'2027-06-10',end_date:'2027-06-09'}).success).toBe(false);expect(vacationInputSchema.safeParse({employee_id:employee,start_date:'2027-02-30',end_date:'2027-03-01'}).success).toBe(false);});
 it('blocks non-managers',async()=>{const c={rpc:async()=>({data:false})} as unknown as SupabaseClient;const r=await handleScaleVacations(new Request(`https://app.test?company_id=${employee}&unit_id=${shift}`),c);expect(r.status).toBe(403);});
 it('requires explicit confirmation for approval',async()=>{const c={rpc:async()=>({data:true})} as unknown as SupabaseClient;const r=await handleScaleVacations(new Request('https://app.test',{method:'POST',body:JSON.stringify({company_id:employee,unit_id:shift,action:'approve',confirmed:false,vacation:{employee_id:employee,start_date:'2027-06-07',end_date:'2027-06-13'}})}),c);expect(r.status).toBe(400);expect((await r.json()).error).toBe('Confirme a ação antes de alterar férias.');});
});