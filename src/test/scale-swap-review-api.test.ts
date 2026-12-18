import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { handleReviewPublishedSwap } from '../server/edge/shared/scale-notifications';
const COMPANY='11111111-1111-4111-8111-111111111111', UNIT='22222222-2222-4222-8222-222222222222', REQ='33333333-3333-4333-8333-333333333333';
const url='https://app.test/scale/review-swap?company_id='+COMPANY+'&unit_id='+UNIT+'&request_id='+REQ;
describe('Read-only published swap review',()=>{
  it('denies an unauthorized manager before accessing privileged records', async()=>{
    const client={rpc:vi.fn(async()=>({data:false,error:null}))} as unknown as SupabaseClient;
    const from=vi.fn();
    const admin={from} as unknown as SupabaseClient;
    const res=await handleReviewPublishedSwap(new Request(url),client,admin);
    expect(res.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
  it('does not read or mutate on POST',async()=>{
    const client={rpc:vi.fn()} as unknown as SupabaseClient;
    const res=await handleReviewPublishedSwap(new Request(url,{method:'POST'}),client,client);
    expect(res.status).toBe(405);
  });
  it('requires a linked pending swap and scopes privileged reads',async()=>{
    const rpc=vi.fn(async()=>({data:true,error:null}));
    const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn(async()=>({data:{status:'approved',request_type:'swap'},error:null}))};
    const from=vi.fn(()=>chain);
    const res=await handleReviewPublishedSwap(new Request(url),{rpc} as unknown as SupabaseClient,{from} as unknown as SupabaseClient);
    expect(res.status).toBe(409);
    expect(chain.eq).toHaveBeenCalledWith('company_id',COMPANY);
    expect(chain.eq).toHaveBeenCalledWith('unit_id',UNIT);
    expect(from).toHaveBeenCalledTimes(1);
  });
});