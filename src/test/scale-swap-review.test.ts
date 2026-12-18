import { describe, expect, it } from 'vitest';
import { reviewSwapCandidates } from '@/lib/scale/swap-review';
const target={id:'a',employee_id:'1',status:'published',starts_at:'2026-12-18T22:00:00Z',ends_at:'2026-12-19T05:00:00Z'};
const employees=[{id:'1',display_name:'João',active:true},{id:'2',display_name:'Maria',active:true},{id:'3',display_name:'Ana',active:true},{id:'4',display_name:'Paulo',active:false}];
const request={target_shift_id:'a',requester_employee_id:'1'};
describe('Triagem de substitutos, não autorização',()=>{
  it('excludes the requester, inactive employees and overlapping overnight shifts',()=>{
    const result=reviewSwapCandidates(request,employees,[target,{id:'b',employee_id:'2',status:'draft',starts_at:'2026-12-19T03:00:00Z',ends_at:'2026-12-19T08:00:00Z'}]);
    expect(result.candidates.map(e=>e.id)).toEqual(['3']);
    expect(result.overlapping.map(e=>e.id)).toEqual(['2']);
  });
  it('never suggests replacements for unrelated or non-published shifts',()=>{
    expect(reviewSwapCandidates({...request,requester_employee_id:'2'},employees,[target]).candidates).toEqual([]);
    expect(reviewSwapCandidates(request,employees,[{...target,status:'draft'}]).candidates).toEqual([]);
  });
  it('fails closed for invalid or apparently truncated schedules',()=>{
    expect(reviewSwapCandidates(request,employees,[target,{...target,id:'bad',starts_at:'bad'}]).candidates).toEqual([]);
    expect(reviewSwapCandidates(request,employees,Array(1000).fill(target)).candidates).toEqual([]);
  });
  it('ignores cancelled shifts and allows touching intervals in the initial overlap check',()=>{
    const result=reviewSwapCandidates(request,employees,[target,{...target,id:'b',employee_id:'2',status:'cancelled'},{id:'c',employee_id:'3',status:'published',starts_at:target.ends_at,ends_at:'2026-12-19T08:00:00Z'}]);
    expect(result.candidates.map(e=>e.id)).toEqual(['2','3']);
  });
});