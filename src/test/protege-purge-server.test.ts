import { beforeEach,describe,expect,it,vi } from 'vitest';
const db=vi.hoisted(()=>({rpc:vi.fn(),eq:vi.fn(),list:vi.fn(),remove:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{
  rpc:db.rpc,from:(table:string)=>{if(table!=='protege_reminder_consents')throw new Error('unexpected table');return {delete:()=>({eq:db.eq})};},
  storage:{from:(bucket:string)=>{if(bucket!=='protege-vault')throw new Error('unexpected bucket');return {list:db.list,remove:db.remove};}},
}}));
import { purgePersonalProtection } from '@/lib/protege/purge.server';
const uid='11111111-1111-4111-8111-111111111111';
beforeEach(()=>{
  db.rpc.mockReset().mockResolvedValue({data:true,error:null});db.eq.mockReset().mockResolvedValue({error:null});
  db.list.mockReset().mockResolvedValue({data:[],error:null});db.remove.mockReset().mockResolvedValue({error:null});
});
describe('purge account scope',()=>{
  it('preflights schema before any destructive action',async()=>{
    db.rpc.mockResolvedValueOnce({data:null,error:'missing'});
    await expect(purgePersonalProtection(uid)).rejects.toThrow('Nenhum dado foi excluído');
    expect(db.eq).not.toHaveBeenCalled();expect(db.list).not.toHaveBeenCalled();
  });
  it('revokes consent then deletes only the authenticated prefix and scoped data',async()=>{
    expect(await purgePersonalProtection(uid)).toEqual({ok:true});
    expect(db.eq).toHaveBeenCalledWith('user_id',uid);
    expect(db.list).toHaveBeenCalledWith(uid,expect.anything());
    expect(db.rpc.mock.calls).toEqual([
      ['purge_protege_personal_data',{p_user_id:uid,p_dry_run:true}],
      ['purge_protege_personal_data',{p_user_id:uid,p_dry_run:false}],
    ]);
  });
  it('never reports success when relational purge fails',async()=>{
    db.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:null,error:'failure'});
    await expect(purgePersonalProtection(uid)).rejects.toThrow('não foi confirmada');
  });
});
