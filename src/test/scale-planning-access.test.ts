import {describe,it,expect} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
import {handleScalePlanning} from '../server/edge/shared/scale-planning-api';
const id='11111111-1111-4111-8111-111111111111';
describe('Planning access and explicit consent',()=>{
 it('requires confirmation before changing special dates',async()=>{const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not write');}} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action:'special_dates',confirmed:false,special_dates:[]})}),client,id);expect(r.status).toBe(400);expect((await r.json()).error).toBe('Confirme a ação antes de salvar ou publicar.');});
 it('blocks employees from planning other employees schedules',async()=>{const client={rpc:async()=>({data:false})} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request(`https://app.test/scale/planning?company_id=${id}&unit_id=${id}`),client,id);expect(r.status).toBe(403);});
 it('requires explicit confirmation before publishing',async()=>{const client={rpc:async()=>({data:true}),from:()=>{throw new Error('Must not write');}} as unknown as SupabaseClient;const r=await handleScalePlanning(new Request('https://app.test/scale/planning',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,action:'publish',confirmed:false})}),client,id);expect(r.status).toBe(400);expect((await r.json()).error).toBe('Confirme a ação antes de salvar ou publicar.');});
});
