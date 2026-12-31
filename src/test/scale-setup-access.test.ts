import { describe,it,expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handleScaleSetup } from '../server/edge/shared/scale-setup';
const id='11111111-1111-4111-8111-111111111111';
describe('Setup authorization and confirmation',()=>{
 it('rejects a caller without manager access to the unit',async()=>{
  const client={rpc:async()=>({data:false})} as unknown as SupabaseClient;
  const res=await handleScaleSetup(new Request(`https://app.test/scale/setup?company_id=${id}&unit_id=${id}`),client);
  expect(res.status).toBe(403);
 });
 it('requires explicit confirmation for a changed rest preference',async()=>{
  let reads=0;
  const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:++reads===1?{id}:{answers:{preferences:{}}}})};
  const client={rpc:async()=>({data:true}),from:()=>chain} as unknown as SupabaseClient;
  const res=await handleScaleSetup(new Request('https://app.test/scale/setup',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,step:10,version:1,answers:{preferences:{[id]:{days:[0,1,2]}}}})}),client);
  expect(res.status).toBe(400);expect((await res.json()).error).toBe('Confirme a preferência antes de salvar.');
 });
 it('allows saving non-preference edits when existing preferences have Postgres jsonb key ordering',async()=>{
  const empA='11111111-1111-4111-8111-111111111111';
  const empB='22222222-2222-4222-8222-222222222222';
  // Simulate Postgres jsonb key ordering (length then ASCII: end, days, mode, start) and reversed employee keys.
  const storedFromJsonb={
   [empB]:{end:null,days:[0],mode:'alternatives',start:null},
   [empA]:{end:null,days:[5,6],mode:'pair',start:null},
  };
  let calls=0;
  const savedRecord={id,version:2};
  const chain={
   select:()=>chain,
   update:()=>chain,
   insert:()=>chain,
   eq:()=>chain,
   is:()=>chain,
   in:async()=>({data:[{id:empA},{id:empB}],error:null}),
   maybeSingle:async()=>{
    calls++;
    if(calls===1) return {data:{id},error:null}; // company_units lookup
    if(calls===2) return {data:{answers:{preferences:storedFromJsonb}},error:null}; // previous setup
    return {data:savedRecord,error:null}; // update result
   },
  };
  const client={rpc:async()=>({data:true,error:null}),from:()=>chain} as unknown as SupabaseClient;
  const res=await handleScaleSetup(new Request('https://app.test/scale/setup',{
   method:'POST',
   body:JSON.stringify({
    company_id:id,
    unit_id:id,
    step:4,
    version:1,
    preference_confirmed:false,
    answers:{
     employee_ids:[empA,empB],
     employees_config:{[empA]:{sector:'Serviços Gerais',regime:'5x2_8h',daily_hours:8,weekly_hours:40}},
     preferences:{
      [empA]:{days:[5,6],mode:'pair',start:null,end:null},
      [empB]:{days:[0],mode:'alternatives',start:null,end:null},
     },
    },
   }),
  }),client);
  expect(res.status).toBe(200);
  expect((await res.json()).data).toEqual(savedRecord);
 });
});


it('valida também regras auxiliares, folgas, contratos e datas especiais contra a unidade',async()=>{
 const foreign='22222222-2222-4222-8222-222222222222';
 const cases=[
  {employee_shifts:{[foreign]:[]}}, {employees_config:{[foreign]:{}}}, {fixed_rest_days:{[foreign]:[0]}},
  {unit_rules:{sex:{[foreign]:'F'}}}, {unit_rules:{min_present:[{employee_ids:[foreign],minimum:1}]}},
  {special_dates:[{date:'2027-01-01',name:'Evento',closed:true,coverage:[],employee_overrides:[{employee_id:foreign,mode:'off'}]}]},
 ];
 for(const answers of cases){
  let reads=0;
  const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:++reads===1?{id}:{answers:{preferences:{}}},error:null}),in:async()=>({data:[],error:null})};
  const client={rpc:async()=>({data:true}),from:()=>chain} as unknown as SupabaseClient;
  const r=await handleScaleSetup(new Request('https://app.test/scale/setup',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,step:0,version:1,answers})}),client);
  expect(r.status).toBe(400);
  expect((await r.json()).error).toContain('pertencer a esta unidade');
 }
});

it('rejects an outdated version from another manager without overwriting the first save', async () => {
 let version = 1;
 let stored: unknown;
 const client = {
  rpc: async () => ({ data: true, error: null }),
  from: (table: string) => {
   let payload: unknown;
   let expectedVersion: unknown;
   const chain = {
    select: () => chain, is: () => chain,
    eq: (key: string, val: unknown) => { if (key === 'version') expectedVersion = val; return chain; },
    update: (val: unknown) => { payload = val; return chain; },
    maybeSingle: async () => {
     if (table === 'company_units') return { data: { id }, error: null };
     if (!payload) return { data: { answers: {} }, error: null };
     if (expectedVersion !== version) return { data: null, error: null };
     stored = payload;
     return { data: { id, version: ++version }, error: null };
    },
   };
   return chain;
  },
 } as unknown as SupabaseClient;
 const save = (weekly_minutes: number) => handleScaleSetup(new Request('https://app.test/scale/setup', {
  method: 'POST', body: JSON.stringify({ company_id: id, unit_id: id, step: 1, version: 1, answers: { weekly_minutes } }),
 }), client);
 const first = await save(2520);
 const second = await save(2400);
 expect(first.status).toBe(200);
 expect(second.status).toBe(409);
 expect(stored).toMatchObject({ answers: { weekly_minutes: 2520 } });
});
