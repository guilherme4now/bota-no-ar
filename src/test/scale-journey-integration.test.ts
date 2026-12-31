// Application-level integration: the real request handler, solver and review run;
// Supabase is a test double. This does not certify the database transaction.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setupAnswersSchema } from '../lib/scale-setup';
import { handleScalePlanning } from '../server/edge/shared/scale-planning-api';
import type { PlanAssignment } from '../lib/scale-planning';

const adminRpc = vi.hoisted(() => vi.fn());

const COMPANY='11111111-1111-4111-8111-111111111111', UNIT='22222222-2222-4222-8222-222222222222', EMP='33333333-3333-4333-8333-333333333333', OTHER='44444444-4444-4444-8444-444444444444', SHIFT='55555555-5555-4555-8555-555555555555', PLAN='66666666-6666-4666-8666-666666666666';
const monday='2026-12-21';
const answers=setupAnswersSchema.parse({
 model:'5x2', sectors:['Operação'], operating_days:[0,1,2,3,4],
 daily_minutes:480,weekly_minutes:2400,rest_mode:'fixed', fixed_rest_days:{[EMP]:[5,6],[OTHER]:[5,6]},
 shifts:[{id:SHIFT,name:'Dia',sector:'Operação',start:'08:00',end:'17:00',pause:60}],
 employee_ids:[EMP,OTHER],employee_shifts:{[EMP]:[SHIFT],[OTHER]:[SHIFT]},
 coverage:[0,1,2,3,4].map(day=>({day,shift_id:SHIFT,minimum:1,ideal:2})),
});
function fixture(){
 const state:Record<string,unknown> = {
  scale_setup_configs:{status:'completed',answers,version:3},
  company_units:{timezone:'America/Sao_Paulo'},
  scale_employees:[{id:EMP,display_name:'Ana',active:true},{id:OTHER,display_name:'Bruno',active:true}],
  scale_employee_availability:[], scale_shift_requests:[],scale_rules:null,scale_shifts:[],scale_vacations:[],scale_weekly_plans:[],
 };
 const client={
  rpc:vi.fn(async()=>({data:true,error:null})),
  from:(table:string)=>{
   let range:[number,number]|null=null;
   const result=()=>({data:range&&Array.isArray(state[table])?(state[table] as unknown[]).slice(range[0],range[1]+1):state[table],error:null,count:Array.isArray(state[table])?(state[table] as unknown[]).length:null});
   const chain={select:()=>chain,eq:()=>chain,neq:()=>chain,in:()=>chain,gte:()=>chain,lte:()=>chain,is:()=>chain,order:()=>chain,range:(from:number,to:number)=>{range=[from,to];return chain;},limit:()=>chain,maybeSingle:async()=>table==='scale_weekly_plans'?{data:(state[table] as unknown[])[0]??null,error:null}:result(),single:async()=>result(),then:(resolve:(value:ReturnType<typeof result>)=>void)=>Promise.resolve(result()).then(resolve)};
   return chain;
  },
 } as unknown as SupabaseClient;
 const request=(action:string,extra:Record<string,unknown>={},actor=EMP)=>handleScalePlanning(new Request('https://test.invalid/scale/planning',{method:'POST',body:JSON.stringify({company_id:COMPANY,unit_id:UNIT,period_start:monday,action,confirmed:true,...extra})}),client,actor,{rpc:adminRpc} as unknown as Pick<SupabaseClient,'rpc'>);
 return {state,request,client};
}

describe('Jornada 5x2: API real com persistência simulada',()=>{
 beforeEach(()=>adminRpc.mockReset());
 it('consulta todo o histórico paginado do mês planejado, sem gravar dados',async()=>{
  const {state,client}=fixture();
  state['scale_shifts']=Array.from({length:1201},(_,i)=>({employee_id:EMP,starts_at:new Date(Date.UTC(2026,11,1,0,i)).toISOString(),ends_at:new Date(Date.UTC(2026,11,1,1,i)).toISOString(),break_minutes:0,status:'published'}));
  const response=await handleScalePlanning(new Request(`https://test.invalid/scale/planning?company_id=${COMPANY}&unit_id=${UNIT}&planning_month=2027-01`),client,EMP);
  expect(response.status).toBe(200);
  expect((await response.json()).data.context.existing).toHaveLength(1201);
  expect(adminRpc).not.toHaveBeenCalled();
 });
 it('gera, salva, impede adulteração e publicação obsoleta, publica e rejeita retry já publicado',async()=>{
  const {request,state}=fixture();
  const generation=await request('generate');
  expect(generation.status).toBe(200);
  const {data}=await generation.json();
  const rows:PlanAssignment[]=data.summary.assignments;
  expect(rows).toHaveLength(10);
  expect(data.summary.issues).toEqual([]);
  expect(data.summary.total_minutes).toBe(4800);
  expect(data.summary.coverage_percent).toBe(100);
  adminRpc.mockResolvedValueOnce({data:PLAN,error:null});
  const saved=await request('save',{setup_version:3,assignments:rows});
  expect(saved.status).toBe(200);
  expect((await saved.json()).data.id).toBe(PLAN);
  expect(adminRpc).toHaveBeenLastCalledWith('commit_scale_week',expect.objectContaining({p_publish:false,p_setup_version:3,p_actor:EMP}));
  state['scale_weekly_plans']=[{id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null}];
  const publishPayload={setup_version:3,assignments:rows,plan_id:PLAN,version:1};
  expect((await request('publish',{...publishPayload,setup_version:2})).status).toBe(400);
  expect((await request('publish',{...publishPayload,confirmed:false})).status).toBe(400);
  expect((await request('publish',{...publishPayload,assignments:rows.map((r,i)=>i===0?{...r,break_minutes:0}:r)})).status).toBe(400);
  expect(adminRpc).toHaveBeenCalledTimes(1);
  state['scale_weekly_plans']=[{id:PLAN,period_start:'2026-12-28',status:'draft',version:1,deleted_at:null}];
  expect((await request('publish',publishPayload)).status).toBe(400);
  expect((await request('save',publishPayload)).status).toBe(400);
  expect(adminRpc).toHaveBeenCalledTimes(1);
  state['scale_weekly_plans']=[{id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null}];
  adminRpc.mockResolvedValueOnce({data:PLAN,error:null});
  expect((await request('publish',publishPayload)).status).toBe(200);
  expect(adminRpc).toHaveBeenLastCalledWith('commit_scale_week',expect.objectContaining({p_publish:true,p_plan:PLAN,p_version:1,p_assignments:rows}));
  // Simulate the published rows now returned by the DB: duplicate publish cannot reach RPC.
  state['scale_shifts']=rows.map(row=>({...row,status:'published'}));
  expect((await request('publish',publishPayload)).status).toBe(400);
  expect(adminRpc).toHaveBeenCalledTimes(2);
 });
 it('generates and saves an understaffed weekly draft but refuses publication',async()=>{
  const {request,state}=fixture();
  state['scale_setup_configs']={status:'completed',version:3,answers:{...answers,coverage:answers.coverage.map(r=>({...r,minimum:3,ideal:3}))}};
  const generated=await request('generate');
  expect(generated.status).toBe(200);
  const {data}=await generated.json();
  const rows:PlanAssignment[]=data.summary.assignments;
  expect(rows).toHaveLength(10);
  expect(data.summary.coverage_percent).toBe(67);
  expect(data.summary.issues).toHaveLength(5);
  expect(data.summary.issues).toEqual(data.summary.coverage_issues);
  expect(adminRpc).not.toHaveBeenCalled();
  const payload={setup_version:3,assignments:rows};
  adminRpc.mockResolvedValueOnce({data:PLAN,error:null});
  expect((await request('save',payload)).status).toBe(200);
  expect(adminRpc).toHaveBeenLastCalledWith('commit_scale_week',expect.objectContaining({p_publish:false}));
  state['scale_weekly_plans']=[{id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null}];
  const res=await request('publish',{...payload,plan_id:PLAN,version:1});
  expect(res.status).toBe(400);
  expect((await res.json()).error).toContain('Resolva os conflitos');
  expect(adminRpc).toHaveBeenCalledTimes(1);
 });
 it('handles two managers saving concurrently: one succeeds and the losing request never reports success',async()=>{
  const {request,state}=fixture();
  const generated=await request('generate');
  const {data}=await generated.json();
  const payload={setup_version:3,assignments:data.summary.assignments};
  // Test double for the atomic DB lock; both requests have already passed preflight.
  // It deliberately rejects the second writer. Real PostgreSQL locking is not tested here.
  let arrived=0;let release!:()=>void;
  const bothArrived=new Promise<void>(resolve=>{release=resolve;});
  adminRpc.mockImplementation(async (_name,args)=>{
   const ticket=++arrived;
   if(arrived===2)release();
   await bothArrived;
   if(ticket!==1)return {data:null,error:{message:'draft already exists'}};
   state['scale_weekly_plans']=[{id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null,summary:args.p_summary,assignments:args.p_assignments}];
   return {data:PLAN,error:null};
  });
  const results=await Promise.all([request('save',payload,EMP),request('save',payload,OTHER)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,400]);
  expect(adminRpc).toHaveBeenCalledTimes(2);
  expect(adminRpc.mock.calls.map(([,args])=>args.p_actor).sort()).toEqual([EMP,OTHER].sort());
  expect(state['scale_weekly_plans']).toHaveLength(1);
  const success=results.find(r=>r.status===200)!;
  expect((await success.json()).data.id).toBe(PLAN);
  const failed=results.find(r=>r.status===400)!;
  expect((await failed.json()).error).toContain('Não foi possível confirmar a proposta');
  expect((await request('save',payload,OTHER)).status).toBe(400);
  expect(adminRpc).toHaveBeenCalledTimes(2);
 });
 it('blocks new drafts and publication without the identity of an existing proposal, and refuses duplicates',async()=>{
  const {request,state}=fixture();
  const generated=await request('generate');
  const {data}=await generated.json();
  const payload={setup_version:3,assignments:data.summary.assignments};
  const draft={id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null};
  state['scale_weekly_plans']=[draft];
  for(const action of ['save','publish']){
   const res=await request(action,payload);
   expect(res.status).toBe(400);
   expect((await res.json()).error).toContain('Já existe uma proposta');
  }
  expect(adminRpc).not.toHaveBeenCalled();
  state['scale_weekly_plans']=[draft,{...draft,id:OTHER}];
  const duplicate=await request('save',{...payload,plan_id:PLAN,version:1});
  expect(duplicate.status).toBe(400);
  expect((await duplicate.json()).error).toContain('duplicidade');
  expect(adminRpc).not.toHaveBeenCalled();
  state['scale_weekly_plans']=[{...draft,status:'published'}];
  expect((await request('save',payload)).status).toBe(400);
  expect(adminRpc).not.toHaveBeenCalled();
 });
 it('regera com ausência aprovada, mantém cobertura, permite rascunho e bloqueia contrato incompatível',async()=>{
  const {request,state}=fixture();
  state['scale_shift_requests']=[{requester_employee_id:EMP,request_type:'time_off',requested_starts_at:'2026-12-21T03:00:00Z',requested_ends_at:'2026-12-22T03:00:00Z'}];
  const generated=await request('generate');
  expect(generated.status).toBe(200);
  const {data}=await generated.json();
  const rows:PlanAssignment[]=data.summary.assignments;
  expect(rows.filter(row=>row.employee_id===EMP)).toHaveLength(4);
  expect(rows.some(row=>row.employee_id===EMP&&row.date===monday)).toBe(false);
  expect(data.summary.coverage_percent).toBe(100);
  adminRpc.mockResolvedValueOnce({data:PLAN,error:null});
  expect((await request('save',{assignments:rows,setup_version:3})).status).toBe(200);
  state['scale_weekly_plans']=[{id:PLAN,period_start:monday,status:'draft',version:1,deleted_at:null}];
  const publication=await request('publish',{assignments:rows,setup_version:3,plan_id:PLAN,version:1});
  expect(publication.status).toBe(400);
  expect((await publication.json()).error).toContain('proteções atuais');
  expect(adminRpc).toHaveBeenCalledTimes(1);
 });
});


it('rejeita referências de outra unidade inclusive ao salvar rascunho',async()=>{
 adminRpc.mockReset();
 const {request,state}=fixture();
 const foreign='77777777-7777-4777-8777-777777777777';
 const generated=await request('generate');
 const {data}=await generated.json();
 const rows=data.summary.assignments as PlanAssignment[];
 const payload={setup_version:3,assignments:[{...rows[0]!,employee_id:foreign},...rows.slice(1)]};
 expect((await request('save',payload)).status).toBe(400);
 expect((await request('publish',payload)).status).toBe(400);
 expect(adminRpc).not.toHaveBeenCalled();
 state['scale_setup_configs']={status:'completed',version:3,answers:{...answers,unit_rules:{sex:{[foreign]:'F'}}}};
 const res=await request('generate');
 expect(res.status).toBe(400);
 expect((await res.json()).error).toContain('não pertencem à unidade');
});

it('Janeiro de 2027: sugestões noturnas, cinco semanas salvas/publicadas e saldo equivalente de 42h',async()=>{
 const {request,state,client}=fixture();
 adminRpc.mockReset();
 const {generateMonthlyPlan}=await import('../lib/scale-monthly');
 const {suggestShiftHourExtensions}=await import('../lib/scale-hour-suggestions');
 const {effectiveCltMinutes}=await import('../lib/scale-union-compliance');
 const {weekDates,netMinutes}=await import('../lib/scale-planning');
 const shift2='88888888-8888-4888-8888-888888888888';
 const cfg=setupAnswersSchema.parse({...answers,sectors:['Portaria'],daily_minutes:504,weekly_minutes:2520,
  shifts:[{id:SHIFT,name:'Portaria 1',sector:'Portaria',start:'17:00',end:'00:00',pause:60},{id:shift2,name:'Portaria 2',sector:'Portaria',start:'00:00',end:'06:00',pause:60}],
  employee_shifts:{[EMP]:[SHIFT],[OTHER]:[shift2]},
  operating_schedule:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,intervals:[{start:'00:00',end:'24:00'}]})),
  coverage:[0,1,2,3,4].flatMap(day=>[SHIFT,shift2].map(shift_id=>({day,shift_id,minimum:1,ideal:1}))),
 });
 state['scale_setup_configs']={status:'completed',version:3,answers:cfg};
 state['scale_employees']=[{id:EMP,display_name:'Douglas (teste)',active:true},{id:OTHER,display_name:'Thiago (teste)',active:true}];
 const context=async()=>{
  const r=await handleScalePlanning(new Request('https://test.invalid/scale/planning?company_id='+COMPANY+'&unit_id='+UNIT+'&planning_month=2027-01'),client,EMP);
  expect(r.status).toBe(200);return (await r.json()).data.context;
 };
 const initial=await context();
 const original=generateMonthlyPlan('2027-01',initial);
 const week='2027-01-04';
 const suggestions=suggestShiftHourExtensions(initial,original.weeklySummaries[week]!.assignments,weekDates(week),'Portaria');
 const shifts=cfg.shifts.map(sh=>{
  const suggestion=suggestions.find(s=>s.original.id===sh.id&&s.people.every(p=>p.recommendedEquivalentMinutes===2520));
  expect(suggestion).toBeDefined();return suggestion!.proposed;
 });
 state['scale_setup_configs']={status:'completed',version:4,answers:{...cfg,shifts}};
 const c=await context(),month=generateMonthlyPlan('2027-01',c);
 expect(month.dates).toHaveLength(31);
 expect(month.mondays).toHaveLength(5);
 expect(month.overallCoveragePercent).toBe(100);
 expect(month.issues).toEqual([]);
 for(const [i,monday] of month.mondays.entries()){
  const rows=month.weeklySummaries[monday]!.assignments;
  for(const employee of [EMP,OTHER]){
   const work=rows.filter(a=>a.employee_id===employee);
   expect(work).toHaveLength(5);
   expect(work.reduce((n,a)=>n+effectiveCltMinutes(a,c.timezone),0)).toBe(2520);
   expect(work.reduce((n,a)=>n+netMinutes(a),0)).toBeLessThan(2520);
  }
  const id='66666666-6666-4666-8666-66666666666'+i;
  const payload={period_start:monday,setup_version:4,assignments:rows,week_index:i};
  state['scale_weekly_plans']=[];
  adminRpc.mockResolvedValueOnce({data:id,error:null});
  expect((await request('save',payload)).status).toBe(200);
  state['scale_weekly_plans']=[{id,period_start:monday,status:'draft',version:1,deleted_at:null}];
  adminRpc.mockResolvedValueOnce({data:id,error:null});
  expect((await request('publish',{...payload,plan_id:id,version:1})).status).toBe(200);
  state['scale_shifts']=[...(state['scale_shifts'] as unknown[]),...rows.map(row=>({...row,status:'published'}))];
  state['scale_weekly_plans']=[{id,period_start:monday,status:'published',version:2,deleted_at:null}];
  expect((await request('publish',{...payload,plan_id:id,version:1})).status).toBe(400);
 }
 expect(adminRpc).toHaveBeenCalledTimes(10);
},20000);
