import { describe,it,expect,vi } from 'vitest';
import { brazilDate,reminderCounts,reminderText } from '@/lib/protege/reminders';
import { pilotPhones,sendReminder } from '@/lib/protege/reminders.server';
import { type CentralRecord } from '@/lib/protege/central';
const today='2027-01-01';
const payment=(due:string,paidAt=''):CentralRecord=>({id:'p',kind:'payment',assetId:null,updatedAt:'',details:{description:'Segredo',category:'Seguro',amount:20,due,paidAt,policyId:''}});
const policy=(end:string,start='2026-01-01',alertDays=30):CentralRecord=>({id:'s',kind:'policy',assetId:null,updatedAt:'',details:{type:'Automotivo',insurer:'Segredo',number:'',holder:'',start,end,premium:0,insuredValue:0,deductible:0,coverages:'',exclusions:'',beneficiaries:'',alertDays}});
const asset=(warrantyEnd:string)=>({id:'a',name:'Segredo',value:100,hasReceipt:true,warrantyEnd});
describe('Protege reminders',()=>{
  it('uses the business timezone not UTC at midnight',()=>expect(brazilDate(new Date('2027-01-02T02:59:00Z'))).toBe(today));
  it('collects insurance, guarantee and outstanding payment milestones only',()=>expect(reminderCounts([policy('2027-01-31'),payment('2027-01-08'),payment(today,today),payment('2027-01-04')],[asset('2027-01-02')],today)).toEqual({insurance:1,warranty:1,payments:1}));
  it('skips future policies, invalid dates, and past milestones',()=>expect(reminderCounts([policy('2027-01-08','2027-01-02'),payment('2026-12-29'),payment('2026-12-32')],[asset('2027-02-30')],today)).toEqual({insurance:0,warranty:0,payments:0}));
  it('respects custom policy notice and one day overdue',()=>expect(reminderCounts([policy('2027-01-08','2026-01-01',3),policy('2027-01-04','2026-01-01',3),payment('2026-12-31')],[asset(today)],today)).toEqual({insurance:1,warranty:1,payments:1}));
  it('does not disclose records or identify specific property in the message',()=>expect(reminderText()).not.toContain('Segredo'));
  it('rejects bad or duplicate administrator phone mappings',()=>{
    const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
    expect(pilotPhones(a+'=5511999999999').get(a)).toBe('5511999999999');
    expect(pilotPhones(a+'=5511999999999,'+b+'=5511999999999').size).toBe(0);
    expect(pilotPhones(a+'=broken').size).toBe(0);
  });
  it('sends a generic single message and requires an actual provider id',async()=>{
    const fake=vi.fn().mockResolvedValue(new Response(JSON.stringify({key:{id:'ok'}})));
    const cfg={url:'https://example.invalid',key:'fake',instance:'protege-reminders-test'};
    expect(await sendReminder(cfg,'5511999999999',fake)).toEqual({status:'accepted',providerMessageId:'ok'});
    expect(fake).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fake.mock.calls[0]![1].body)).toEqual({number:'5511999999999',text:reminderText()});
    fake.mockResolvedValueOnce(new Response('{}'));
    expect((await sendReminder(cfg,'5511999999999',fake)).status).toBe('unconfirmed');
    fake.mockRejectedValueOnce(new Error('timeout'));
    expect((await sendReminder(cfg,'5511999999999',fake)).status).toBe('unconfirmed');
    expect(fake).toHaveBeenCalledTimes(3);
  });
});
