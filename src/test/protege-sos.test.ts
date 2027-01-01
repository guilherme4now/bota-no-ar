import { describe, expect, it, vi } from 'vitest';
import { emptyState, stateSchema } from '@/lib/protege/schema';
import { isFreshLocation, manualSosLink, normalizeSosPhone, selectSosContacts, sosRequestSchema, sosSettingsSchema, type SosHistory, type SosSettings } from '@/lib/protege/sos';
import { dispatchSos, sendViaDedicatedEvolution, type SosLedger } from '@/lib/protege/sos-dispatch';
const user='11111111-1111-4111-8111-111111111111';
const first='22222222-2222-4222-8222-222222222222', second='33333333-3333-4333-8333-333333333333';
const requestId='44444444-4444-4444-8444-444444444444';
const settings:SosSettings={senderName:'Maria Teste',contacts:[
  {id:first,name:'Contato Um',phone:'5511999991001',authorizedByUser:true},
  {id:second,name:'Contato Dois',phone:'5511999991002',authorizedByUser:true},
]};
const now=Date.now(), location={latitude:-23.5,longitude:-46.6,accuracy:10,capturedAt:now};
const request={requestId,contacts:[first,second],confirmed:true as const,location};
function memoryLedger():SosLedger{
  const records=new Map<string,SosHistory>();
  return {
    async find(u,id){return records.get(u+id)??null;},
    async claim(u,entry){const key=u+entry.requestId;const existing=records.get(key);if(existing)return {claimed:false,entry:existing};records.set(key,entry);return {claimed:true,entry};},
    async update(u,entry){records.set(u+entry.requestId,entry);},
  };
}
describe('Protege SOS validation and privacy',()=>{
  it('keeps existing profiles compatible and validates previously authorized contacts',()=>{
    expect(stateSchema.parse({}).sos).toEqual({senderName:'',contacts:[]});
    expect(emptyState().sos.contacts).toEqual([]);
    expect(sosSettingsSchema.safeParse({...settings,contacts:[settings.contacts[0],settings.contacts[0]]}).success).toBe(false);
    expect(sosSettingsSchema.safeParse({...settings,contacts:[{...settings.contacts[0],authorizedByUser:false}]}).success).toBe(false);
    expect(normalizeSosPhone('(11) 99999-1001')).toBe('5511999991001');
    expect(()=>normalizeSosPhone('190')).toThrow();
  });
  it('rejects unconfirmed, oversized or unauthorized recipients and invalid coordinates',()=>{
    expect(sosRequestSchema.safeParse({...request,confirmed:false}).success).toBe(false);
    expect(sosRequestSchema.safeParse({...request,contacts:[first,first]}).success).toBe(false);
    expect(sosRequestSchema.safeParse({...request,location:{...location,latitude:91}}).success).toBe(false);
    expect(()=>selectSosContacts(settings,['ffffffff-ffff-4fff-8fff-ffffffffffff'])).toThrow();
    expect(isFreshLocation({...location,capturedAt:now-121000},now)).toBe(false);
  });
  it('creates an explicit manual WhatsApp link, without GPS if declined',()=>{
    const url=new URL(manualSosLink(settings.contacts[0]!.phone,settings.senderName,location));
    expect(url.hostname).toBe('wa.me');
    expect(url.searchParams.get('text')).toContain('https://www.google.com/maps?q=-23.5,-46.6');
    expect(manualSosLink(settings.contacts[0]!.phone,settings.senderName,null)).not.toContain('maps');
  });
});
describe('Durable SOS dispatch',()=>{
  it('does not dispatch a duplicate or retry an ambiguous provider result',async()=>{
    const ledger=memoryLedger();
    const provider=vi.fn().mockResolvedValueOnce({status:'accepted',providerMessageId:'provider-1'}).mockRejectedValueOnce(new Error('timeout'));
    const firstResult=await dispatchSos(user,settings,request,ledger,provider,now);
    expect(firstResult.recipients.map(r=>r.status)).toEqual(['accepted','unconfirmed']);
    expect(firstResult.recipients[0]?.providerMessageId).toBe('provider-1');
    expect(await dispatchSos(user,settings,request,ledger,provider,now)).toEqual(firstResult);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(firstResult)).not.toContain('latitude');
    expect(JSON.stringify(firstResult)).not.toContain('5511999991001');
  });
  it('handles simultaneous duplicate requests with only one provider call per recipient',async()=>{
    const ledger=memoryLedger();
    const provider=vi.fn().mockResolvedValue({status:'accepted',providerMessageId:'ok'});
    await Promise.all([dispatchSos(user,settings,request,ledger,provider,now),dispatchSos(user,settings,request,ledger,provider,now)]);
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it('fails before any provider call if claim cannot be saved, GPS is stale, or contact is unauthorized',async()=>{
    const provider=vi.fn();
    const ledger=memoryLedger();
    vi.spyOn(ledger,'claim').mockRejectedValue(new Error('database failure'));
    await expect(dispatchSos(user,settings,request,ledger,provider,now)).rejects.toThrow('database failure');
    await expect(dispatchSos(user,settings,{...request,location:{...location,capturedAt:now-121000}},ledger,provider,now)).rejects.toThrow('Localização antiga');
    await expect(dispatchSos(user,settings,{...request,contacts:['ffffffff-ffff-4fff-8fff-ffffffffffff']},ledger,provider,now)).rejects.toThrow('Contato');
    expect(provider).not.toHaveBeenCalled();
  });
  it('stops further dispatch when saving a provider outcome fails',async()=>{
    const ledger=memoryLedger();
    const provider=vi.fn().mockResolvedValue({status:'accepted',providerMessageId:'ok'});
    vi.spyOn(ledger,'update').mockRejectedValue(new Error('database failure'));
    await expect(dispatchSos(user,settings,request,ledger,provider,now)).rejects.toThrow();
    expect(provider).toHaveBeenCalledTimes(1);
    expect((await ledger.find(user,requestId))?.recipients[1]?.status).toBe('reserved');
    await dispatchSos(user,settings,request,ledger,provider,now);
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it('never returns someone else’s history for a reused request ID',async()=>{
    const ledger=memoryLedger();
    const provider=vi.fn().mockResolvedValue({status:'accepted',providerMessageId:'ok'});
    await dispatchSos(user,settings,request,ledger,provider,now);
    const other='55555555-5555-4555-8555-555555555555';
    expect(await ledger.find(other,requestId)).toBeNull();
  });
});
describe('Evolution transport',()=>{
  const config={url:'https://evolution.invalid',key:'test-only',instance:'protege-test'};
  it('uses one native location request when user shared a point',async()=>{
    const mock=vi.fn().mockResolvedValue(new Response(JSON.stringify({key:{id:'accepted'}}),{status:200}));
    expect(await sendViaDedicatedEvolution(config,'5511999991001','Maria Teste',location,mock)).toEqual({status:'accepted',providerMessageId:'accepted'});
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]?.[0]).toBe('https://evolution.invalid/message/sendLocation/protege-test');
    expect(JSON.parse(mock.mock.calls[0]?.[1].body)).toMatchObject({number:'5511999991001',latitude:-23.5,longitude:-46.6});
  });
  it('uses one text request without GPS and never treats an ambiguous response as delivered',async()=>{
    const mock=vi.fn().mockResolvedValue(new Response(JSON.stringify({}),{status:200}));
    expect(await sendViaDedicatedEvolution(config,'5511999991001','Maria Teste',null,mock)).toEqual({status:'unconfirmed',providerMessageId:null});
    expect(mock.mock.calls[0]?.[0]).toBe('https://evolution.invalid/message/sendText/protege-test');
    expect(JSON.parse(mock.mock.calls[0]?.[1].body)).not.toHaveProperty('latitude');
    expect(mock).toHaveBeenCalledTimes(1);
    for(const code of [400,503]){
      const fn=vi.fn().mockResolvedValue(new Response('',{status:code}));
      expect((await sendViaDedicatedEvolution(config,'5511999991001','Maria Teste',null,fn)).status).toBe(code===400?'rejected':'unconfirmed');
    }
  });
});
