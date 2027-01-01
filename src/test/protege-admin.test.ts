import { describe,it,expect,vi } from 'vitest';
const mock=vi.hoisted(()=>({select:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:()=>({select:mock.select})}}));
import { getProtegeOperations } from '@/lib/protege/admin.server';
describe('Protege admin privacy',()=>{
 it('only requests counts and does not return personal rows or data from a missing table',async()=>{
  mock.select.mockResolvedValue({count:4,error:null,data:[{phone:'secret',location:'secret'}]}).mockResolvedValueOnce({count:null,error:'missing'});
  const result=await getProtegeOperations();
  expect(result.counts.profiles).toBeNull();
  expect(result.counts.assets).toBe(4);
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(mock.select).toHaveBeenCalledWith('*',{count:'exact',head:true});
  expect(mock.select).toHaveBeenCalledTimes(9);
 });
});
