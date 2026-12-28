import {describe,it,expect} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
import {handleScalePlanning,scaleCommitFailure} from '../server/edge/shared/scale-planning-api';
const id='11111111-1111-4111-8111-111111111111';
describe('Planning access and explicit consent',()=>{
 it('requires confirmation before changing special dates',async()=>{const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not write');}} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action:'special_dates',confirmed:false,special_dates:[]})}),client,id);expect(r.status).toBe(400);expect((await r.json()).error).toBe('Confirme a ação antes de salvar ou publicar.');});
 it('blocks employees from planning other employees schedules',async()=>{const client={rpc:async()=>({data:false})} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request(`https://app.test/scale/planning?company_id=${id}&unit_id=${id}`),client,id);expect(r.status).toBe(403);});
 it('requires explicit confirmation before publishing',async()=>{const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not write');}} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action:'publish',confirmed:false})}),client,id);expect(r.status).toBe(400);expect((await r.json()).error).toBe('Confirme a ação antes de salvar ou publicar.');});
 it('refuses generation, draft saves and publication before the operational cutoff',async()=>{
  const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not access database');}} as unknown as SupabaseClient;
  for(const action of ['generate','save','publish']){
   const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action,confirmed:true,period_start:'2026-12-07'})}),client,id);
   expect(r.status).toBe(400);expect((await r.json()).error).toContain('16/12/2026');
  }
 });
 it('rejects tampered assignments dated before launch within the partial week',async()=>{
  const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not access database');}} as unknown as SupabaseClient;
  for(const action of ['save','publish']){
   const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action,confirmed:true,period_start:'2026-12-14',assignments:[{employee_id:id,shift_id:id,date:'2026-12-15',starts_at:'2026-12-15T11:00:00.000Z',ends_at:'2026-12-15T20:24:00.000Z',break_minutes:60}]})}),client,id);
   expect(r.status).toBe(400);expect((await r.json()).error).toContain('16/12/2026');
  }
 });
});

 it('explica a falha de salvamento parcial sem expor mensagens internas',()=>{
  expect(scaleCommitFailure({code:'PGRST202',message:'private details'},false,'2026-12-14')).toContain('atualização do Supabase');
  const partial=scaleCommitFailure({code:'P0001',message:'private details'},false,'2026-12-14');
  expect(partial).toContain('16 a 20/12/2026');
  expect(partial).not.toContain('private details');
 });
