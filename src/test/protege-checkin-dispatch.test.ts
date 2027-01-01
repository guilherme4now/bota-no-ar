import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
import { createHash } from 'node:crypto';
const id='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',contact='33333333-3333-4333-8333-333333333333';
const phone='5511999999999';
const state=vi.hoisted(()=>({status:'waiting',phone:'5511999999999',changed:false,heartbeat:0}));
vi.mock('@/lib/protege/sos.server',()=>({dedicatedConfig:async()=>({url:'https://example.invalid',key:'test',instance:'protege-sos-test'})}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from(table:string){
 let update:string|undefined;
 const query={
  select:()=>query,eq:()=>query,lte:()=>query,order:()=>query,
  lt:async()=>({error:null}),
  limit:async()=>({error:null,data:[{id,user_id:user,contact_id:contact,phone_hash:createHash('sha256').update('protege-checkin:'+phone).digest('hex')}]}),
  update:(value:{status:string})=>{update=value.status;return query;},
  upsert:async()=>{state.heartbeat++;return {error:null};},
  maybeSingle:async()=>{
   if(table==='protege_profiles')return {data:{state:{sos:{senderName:'Ana',contacts:[{id:contact,name:'Bia',phone:state.phone,authorizedByUser:true}]}}},error:null};
   if(update==='reserved'){if(state.status!=='waiting')return {data:null,error:null};state.status='reserved';return {data:{id},error:null};}
   if(update&&state.status==='reserved'){state.status=update;return {data:{id},error:null};}
   return {data:null,error:null};
  },
 };return query;
}}}));
import { runCheckins } from '@/lib/protege/checkin.server';
let send:ReturnType<typeof vi.fn>;
beforeEach(()=>{state.status='waiting';state.phone=phone;state.heartbeat=0;vi.stubEnv('PROTEGE_CHECKIN_ENABLED','true');send=vi.fn(async()=>new Response(JSON.stringify({key:{id:'accepted'}})));vi.stubGlobal('fetch',send);});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('check-in claims',()=>{
 it('reserves once even with two concurrent runs',async()=>{
  await Promise.all([runCheckins(),runCheckins()]);expect(send).toHaveBeenCalledTimes(1);expect(state.status).toBe('accepted');
 });
 it('does not send after cancellation or phone change',async()=>{
  state.status='cancelled';await runCheckins();expect(send).not.toHaveBeenCalled();
  state.status='waiting';state.phone='5511888888888';await runCheckins();expect(send).not.toHaveBeenCalled();expect(state.status).toBe('rejected');
 });
 it('never retries a reserved uncertain attempt',async()=>{
  send.mockRejectedValueOnce(new Error('timeout'));await runCheckins();expect(state.status).toBe('unconfirmed');await runCheckins();expect(send).toHaveBeenCalledTimes(1);
 });
});
