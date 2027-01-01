import { describe,it,expect,vi } from 'vitest';
const admin=vi.hoisted(()=>({operations:vi.fn(async()=>({counts:{},enabled:{}}))}));
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>({middleware:()=>({handler:(fn:unknown)=>fn})})}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/protege/admin.server',()=>({getProtegeOperations:admin.operations}));
import { loadProtegeOperations } from '@/lib/protege/admin.functions';
const endpoint=loadProtegeOperations as unknown as (arg:{context:{supabase:{rpc:(name:string)=>Promise<{data:boolean;error:unknown}>}}})=>Promise<unknown>;
describe('platform administrator authorization',()=>{
 it('denies organization users and DB errors before reading any aggregate',async()=>{
  for(const response of [{data:false,error:null},{data:true,error:'down'}]){
   await expect(endpoint({context:{supabase:{rpc:async()=>response}}})).rejects.toThrow('Acesso restrito');
  }
  expect(admin.operations).not.toHaveBeenCalled();
 });
 it('allows only a verified platform admin',async()=>{
  const rpc=vi.fn(async()=>({data:true,error:null}));
  await endpoint({context:{supabase:{rpc}}});
  expect(rpc).toHaveBeenCalledWith('is_platform_admin');expect(admin.operations).toHaveBeenCalledTimes(1);
 });
});
