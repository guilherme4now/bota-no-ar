import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { createHash } from 'node:crypto';
const mock=vi.hoisted(()=>({
  consent:null as string|null, claimed:false, claimCalls:0, saves:0, dbError:false, registry:false, revoked:false,
}));
const user='11111111-1111-4111-8111-111111111111';
const phone='5511999999999';
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{
  from(table:string){
    const read={
      select:()=>read,eq:()=>read,limit:()=>table==='whatsapp_instances'?Promise.resolve({data:mock.registry?[{id:'company'}]:[],error:null}):read,
      range:async()=>table==='protege_records'?{data:[{id:'record',kind:'payment',asset_id:null,updated_at:'',details:{description:'IPVA',category:'IPVA',due:'2027-01-01',amount:100,paidAt:'',policyId:''}}],count:1,error:null}:{data:[],count:0,error:null},
      maybeSingle:async()=>table==='protege_reminder_consents'?{data:mock.consent?{phone_fingerprint:mock.consent}:null,error:mock.dbError?'db unavailable':null}:{data:{day:'2027-01-01'},error:null},
      update:()=>{mock.saves++;return read;},
    };return read;
  },
  async rpc(name:string){
    if(name!=='claim_protege_reminder')throw new Error('unexpected rpc');
    mock.claimCalls++;
    if(mock.claimed)return {data:false,error:null};
    mock.claimed=true;if(mock.revoked)mock.consent=null;
    return {data:true,error:null};
  },
}}));
import { runReminders } from '@/lib/protege/reminders.server';
const now=new Date('2027-01-01T12:00:00Z');
let fetcher:ReturnType<typeof vi.fn>;
beforeEach(()=>{
  Object.assign(mock,{consent:createHash('sha256').update('protege-reminders:'+phone).digest('hex'),claimed:false,claimCalls:0,saves:0,dbError:false,registry:false,revoked:false});
  vi.stubEnv('PROTEGE_REMINDERS_ENABLED','true');
  vi.stubEnv('PROTEGE_REMINDERS_EVOLUTION_URL','https://evolution.invalid');
  vi.stubEnv('PROTEGE_REMINDERS_EVOLUTION_API_KEY','fake');
  vi.stubEnv('PROTEGE_REMINDERS_EVOLUTION_INSTANCE','protege-reminders-pilot');
  vi.stubEnv('PROTEGE_REMINDERS_VERIFIED_PHONES',user+'='+phone);
  fetcher=vi.fn(async()=>new Response(JSON.stringify({key:{id:'accepted'}})));
  vi.stubGlobal('fetch',fetcher);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('daily dispatch pilot',()=>{
  it('claims once across concurrent scheduler calls',async()=>{
    await Promise.all([runReminders(now),runReminders(now)]);
    expect(mock.claimCalls).toBe(2);expect(fetcher).toHaveBeenCalledTimes(1);expect(mock.saves).toBe(1);
  });
  it('does not send without consent, when phone changed, or after consent revoked during claim',async()=>{
    mock.consent='wrong';await runReminders(now);expect(mock.claimCalls).toBe(0);
    mock.consent=createHash('sha256').update('protege-reminders:'+phone).digest('hex');mock.revoked=true;
    await runReminders(now);expect(mock.claimCalls).toBe(1);expect(fetcher).not.toHaveBeenCalled();
  });
  it('fails closed on registered company instance and DB outage',async()=>{
    mock.registry=true;expect((await runReminders(now)).available).toBe(false);
    mock.registry=false;mock.dbError=true;expect((await runReminders(now)).errors).toBe(1);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('does not retry ambiguous network outcome',async()=>{
    fetcher.mockRejectedValueOnce(new Error('network uncertainty'));
    expect((await runReminders(now)).unconfirmed).toBe(1);
    await runReminders(now);expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
