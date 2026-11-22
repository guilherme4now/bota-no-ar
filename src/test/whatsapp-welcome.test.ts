// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminClient, InstanceRow } from '../server/edge/evolution-api/common';
const provider=vi.hoisted(()=>({send:vi.fn()}));
vi.mock('../server/edge/evolution-api/common',()=>({encodeName:encodeURIComponent,getEvolutionConfig:async()=>({url:'https://provider.invalid',apiKey:'test'}),normalizePhone:(input:string)=>{if(!/^\d{12,15}$/.test(input))throw new Error('Invalid phone');return input;},evolutionFetch:provider.send}));
import { connectedIdentity, sendConnectionWelcome } from '../server/edge/evolution-api/welcome';
function database(){
 const state:{status:string|null;messages:Record<string,unknown>[];failWrite:boolean}={status:null,messages:[],failWrite:false};
 const client={from(table:string){let patch:Record<string,unknown>|null=null;let claim=false;
  const chain={update:(value:Record<string,unknown>)=>{patch=value;return chain;},eq:()=>chain,is:()=>{claim=true;return chain;},select:()=>chain,upsert:(value:Record<string,unknown>)=>{state.messages.push(value);return Promise.resolve({error:state.failWrite?new Error('Storage failed'):null});},maybeSingle:async()=>{if(claim){if(state.status)return{data:null,error:null};state.status='sending';return{data:{id:'instance'},error:null};}return{data:{welcome_status:state.status},error:null};},then:(resolve:(value:{error:null})=>unknown)=>{if(table==='whatsapp_instances'&&patch&&typeof patch['welcome_status']==='string')state.status=patch['welcome_status'];return Promise.resolve({error:null}).then(resolve);}};return chain;}};
 return{client:client as unknown as AdminClient,state};
}
const instance:InstanceRow={id:'instance',company_id:'company',module_key:'wallet',instance_name:'isolated',connection_status:'open',phone_number:'5511999990000',profile_name:null};
beforeEach(()=>{provider.send.mockReset();provider.send.mockResolvedValue({key:{id:'provider-message'}});});
describe('Own-number welcome',()=>{
 for(const module of ['wallet','scale'])it(`${module} sends only to the scanned number`,async()=>{const db=database();expect(await sendConnectionWelcome(db.client,{...instance,module_key:module})).toBe('sent');expect(provider.send.mock.calls[0]?.[3]).toMatchObject({number:'5511999990000'});expect(db.state.messages[0]).toMatchObject({remote_phone:'5511999990000',direction:'outbound',message_id:'provider-message'});});
 it('concurrent polling and webhook cannot send twice',async()=>{const db=database();await Promise.all([sendConnectionWelcome(db.client,instance),sendConnectionWelcome(db.client,instance)]);expect(provider.send).toHaveBeenCalledTimes(1);});
 it('cannot send without connected owner identity',async()=>{const db=database();await sendConnectionWelcome(db.client,{...instance,phone_number:null});await sendConnectionWelcome(db.client,{...instance,connection_status:'close'});expect(provider.send).not.toHaveBeenCalled();});
 it('never sends Protege through Evolution',async()=>{const db=database();await sendConnectionWelcome(db.client,{...instance,module_key:'protege'});expect(provider.send).not.toHaveBeenCalled();});
 it('never blindly retries an unknown transport outcome',async()=>{const db=database();provider.send.mockRejectedValue(new Error('Lost response'));expect(await sendConnectionWelcome(db.client,instance)).toBe('failed');await sendConnectionWelcome(db.client,instance);expect(provider.send).toHaveBeenCalledTimes(1);});
 it('storage failure does not claim successful completion or resend',async()=>{const db=database();db.state.failWrite=true;await expect(sendConnectionWelcome(db.client,instance)).rejects.toThrow('Storage failed');expect(db.state.status).toBe('sending');await sendConnectionWelcome(db.client,instance);expect(provider.send).toHaveBeenCalledTimes(1);});
 it('resolves a device-qualified own JID without appending device digits',async()=>{provider.send.mockResolvedValue([{ownerJid:'5511999990000:12@s.whatsapp.net'}]);expect((await connectedIdentity({url:'https://provider.invalid',apiKey:'test'},'isolated')).phone).toBe('5511999990000');});
});