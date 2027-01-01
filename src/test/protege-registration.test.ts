import { describe,it,expect } from 'vitest';
import { parseRegistration,buildRegistration,registrationSummary } from '@/lib/protege/registration';
const empty={senderName:'',contacts:[]};
const id='f7e7d111-1c22-4f22-9abc-9af222222222',own='5511999999999';
describe('guided registration',()=>{
 it('requires explicit commands and supports Brazilian prices',()=>{
  expect(parseRegistration('Recebi uma oferta de notebook')).toBeNull();
  const draft=buildRegistration(parseRegistration('BEM | Meu notebook | Notebook | 2500,50')!,empty,id,own);
  expect(draft).toMatchObject({kind:'asset',payload:{value:2500.5,files:[]}});
 });
 it('rejects invalid price and category',()=>{
  for(const amount of ['-1','1.000','NaN','1e5'])expect(()=>buildRegistration(parseRegistration('BEM | Meu notebook | Notebook | '+amount)!,empty,id,own)).toThrow();
 });
 it('requires contact authorization and prevents self/duplicate numbers',()=>{
  expect(()=>buildRegistration(parseRegistration('CONTATO | João | Ana | 11999999999 | AUTORIZADO')!,empty,id,own)).toThrow();
  expect(()=>buildRegistration(parseRegistration('CONTATO | João | Ana | 11988888888 | NÃO')!,empty,id,own)).toThrow();
  const d=buildRegistration(parseRegistration('CONTATO | João | Ana | 11988888888 | AUTORIZADO')!,empty,id,own);
  expect(d.kind).toBe('contact');expect(registrationSummary(d)).not.toContain('5511988888888');
  if(d.kind==='contact')expect(()=>buildRegistration(parseRegistration('CONTATO | João | Ana | 11988888888 | AUTORIZADO')!,d.payload,id,own)).toThrow();
 });
 it('only accepts exact confirmation code and cancellation',()=>{
  expect(parseRegistration('CONFIRMAR 123456')).toEqual({kind:'confirm',code:'123456'});
  expect(parseRegistration('CONFIRMAR 123456 agora')).toEqual({kind:'invalid'});
  expect(parseRegistration('CANCELAR')).toEqual({kind:'cancel'});
 });
});
