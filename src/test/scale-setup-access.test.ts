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
  const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:++reads===1?{id}:{answers:{preferences:{}}}})};
  const client={rpc:async()=>({data:true}),from:()=>chain} as unknown as SupabaseClient;
  const res=await handleScaleSetup(new Request('https://app.test/scale/setup',{method:'POST',body:JSON.stringify({company_id:id,unit_id:id,step:10,version:1,answers:{preferences:{[id]:{days:[0,1,2]}}}})}),client);
  expect(res.status).toBe(400);expect((await res.json()).error).toBe('Confirme a preferência antes de salvar.');
 });
});
