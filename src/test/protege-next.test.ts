import { describe,it,expect,vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { analyzeSuspiciousText,scamReply } from '@/lib/protege/antiscam';
import { validScamSignature,parseScamInbound } from '@/lib/protege/antiscam-whatsapp.server';
import { queryBreach } from '@/lib/protege/breach.server';
import { checkinNotice,startCheckinSchema,arrivedLink } from '@/lib/protege/checkin';
import { patrimonyOpportunities } from '@/lib/protege/patrimony';
const now=Date.parse('2027-01-01T12:00:00Z');
const instance='protege-antiscam-pilot';
function event(){return {instance,event:'messages.upsert',data:{key:{id:'message-1',remoteJid:'5511999999999@s.whatsapp.net',fromMe:false},messageTimestamp:now/1000,message:{conversation:'PIX urgente, envie o token'}}};}
describe('Tina Antigolpe',()=>{
 it('detects multiple patterns without ever asserting safety',()=>{
  expect(analyzeSuspiciousText('PIX urgente, envie o token').level).toBe('alto');
  expect(analyzeSuspiciousText('Olá').headline).toContain('não confirma segurança');
  expect(scamReply('PIX urgente secreto123')).not.toContain('secreto123');
  expect(analyzeSuspiciousText('instale AnyDesk').level).toBe('medio');
 });
 it('requires valid HMAC and rejects tampered bytes',()=>{
  const raw=JSON.stringify(event()),secret='a'.repeat(32),sig='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
  expect(validScamSignature(raw,sig,secret)).toBe(true);
  expect(validScamSignature(raw+' ',sig,secret)).toBe(false);
  expect(validScamSignature(raw,null,secret)).toBe(false);
 });
 it('accepts only recent private inbound messages of the dedicated instance',()=>{
  expect(parseScamInbound(event(),instance,now)?.phone).toBe('5511999999999');
  expect(parseScamInbound(event(),'company',now)).toBeNull();
  expect(parseScamInbound(event(),instance,now+301000)).toBeNull();
  const out=event();out.data.key.fromMe=true;expect(parseScamInbound(out,instance,now)).toBeNull();
  const group=event();group.data.key.remoteJid='123@g.us';expect(parseScamInbound(group,instance,now)).toBeNull();
 });
});
describe('Cheguei bem',()=>{
 it('limits scheduling to supported duration with explicit consent',()=>{
  const contactId='11111111-1111-4111-8111-111111111111';
  expect(startCheckinSchema.safeParse({contactId,minutes:30,confirmed:true}).success).toBe(true);
  expect(startCheckinSchema.safeParse({contactId,minutes:999,confirmed:true}).success).toBe(false);
  expect(startCheckinSchema.safeParse({contactId,minutes:30,confirmed:false}).success).toBe(false);
 });
 it('does not claim a missed check-in is a confirmed emergency',()=>{
  expect(checkinNotice('Ana')).toContain('não comprova uma emergência');
  expect(arrivedLink('5511999999999','Ana')).toContain('https://wa.me/5511999999999');
 });
});
describe('exposure lookup',()=>{
 it('distinguishes no disclosed match from service failure',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(new Response(null,{status:429}));
  expect((await queryBreach('test@example.invalid','fake',fetcher)).status).toBe('not_found');
  await expect(queryBreach('test@example.invalid','fake',fetcher)).rejects.toThrow();
 });
 it('uses a fixed host, encoded email and only breach names',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify([{Name:'Example',Other:'secret'}])));
  expect(await queryBreach('test+1@example.invalid','fake',fetcher)).toEqual({status:'found',names:['Example']});
  expect(fetcher.mock.calls[0]?.[0]).toContain('https://haveibeenpwned.com/api/v3/breachedaccount/test%2B1%40example.invalid');
 });
});
describe('patrimony',()=>{
 it('marks expired warranty and missing coverage, without asserting that a guarantee is lost',()=>{
  const result=patrimonyOpportunities([],[{id:'asset',name:'Bicicleta',value:100,hasReceipt:true,warrantyEnd:'2026-12-31'}],'2027-01-01');
  expect(result.some(x=>x.id==='warranty-expired-asset')).toBe(true);
  expect(result.some(x=>x.kind==='coverage')).toBe(true);
 });
});
