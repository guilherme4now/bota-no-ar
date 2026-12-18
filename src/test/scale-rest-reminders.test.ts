import {describe,expect,it,vi} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
import {restConsentCommand,validRestPermit,runRestReminderBatch,updateRestConsent} from '../server/edge/shared/scale-rest-reminders';
const id='11111111-1111-4111-8111-111111111111';
const token='22222222-2222-4222-8222-222222222222';
const now=()=>new Date('2026-12-18T12:00:00Z');
const permit={status:'authorized',employee_id:id,company_id:id,unit_id:id,instance_id:id,instance_name:'scale-matriz',phone:'5511999999999',local_date:'2026-12-18',timezone:'America/Sao_Paulo'};
const valid={id,claim_token:token};
function fake(config:{claims?:unknown[],permit?:unknown,finishError?:boolean}={}){
 const rpc=vi.fn(async(name:string)=>{
  if(name==='claim_scale_rest_reminders')return {data:config.claims??[valid],error:null};
  if(name==='authorize_scale_rest_reminder')return {data:config.permit??permit,error:null};
  if(name==='finish_scale_rest_reminder')return {data:!config.finishError,error:config.finishError?{}:null};
  return {data:false,error:{}};
 });
 return {client:{rpc} as unknown as SupabaseClient,rpc};
}
describe('durable proactive scale reminder worker',()=>{
 it('requires explicit consent and recognizes pause without confusing normal questions',()=>{
  expect(restConsentCommand('ATIVAR AVISOS DE FOLGA')).toBe('enable');
  expect(restConsentCommand('PARAR')).toBe('pause');
  expect(restConsentCommand('Quero saber minha folga')).toBeNull();
 });
 it('does not accept wrong day, outside window, malformed identity or phone',()=>{
  expect(validRestPermit(permit,now())).toBe(true);
  for(const value of [{...permit,local_date:'2026-12-17'},{...permit,phone:'123'},{...permit,employee_id:'bad'},{...permit,instance_name:'other/url'}]) expect(validRestPermit(value,now())).toBe(false);
  expect(validRestPermit(permit,new Date('2026-12-18T20:00:00Z'))).toBe(false);
 });
 it('sends one message for a duplicate claim and persists provider acknowledgement',async()=>{
  const {client,rpc}=fake({claims:[valid,valid]});
  const send=vi.fn(async()=>({key:{id:'provider1'}}));
  const r=await runRestReminderBatch(client,send,now);
  expect(send).toHaveBeenCalledTimes(1);
  expect(r.accepted).toBe(1);
  expect(r.errors).toBe(1);
  expect(rpc).toHaveBeenCalledWith('finish_scale_rest_reminder',{p_id:id,p_claim_token:token,p_status:'accepted',p_provider_message_id:'provider1'});
 });
 it('never sends when authorization or local window is missing',async()=>{
  const send=vi.fn();
  const {client}=fake({permit:{status:'skipped'}});
  expect((await runRestReminderBatch(client,send,now)).skipped).toBe(1);
  expect(send).not.toHaveBeenCalled();
 });
 it('records timeouts and absent provider IDs as ambiguous, without replay',async()=>{
  for(const send of [vi.fn(async()=>{throw Error('timeout');}),vi.fn(async()=>({}))]){
    const {client,rpc}=fake();
    expect((await runRestReminderBatch(client,send,now)).ambiguous).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('finish_scale_rest_reminder',{p_id:id,p_claim_token:token,p_status:'ambiguous',p_provider_message_id:null});
  }
 });
 it('does not claim success when durable consent cannot be saved',async()=>{
  const {client}=fake();
  expect(await updateRestConsent(client,id,id,id,'5511999999999','pause')).toContain('Não consegui salvar');
 });
});
