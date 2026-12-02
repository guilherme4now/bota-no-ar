import { describe,it,expect } from 'vitest';
import { completionIssues, preferenceSchema, resolveEmployeeShiftIds, setupAnswersSchema, shiftDurationDetails, shiftMinutes } from '../lib/scale-setup';
describe('Escala configuration rules',()=>{
 it('three alternatives remain alternatives, not three approved days off',()=>{const preference=preferenceSchema.parse({days:[0,1,2],mode:'alternatives'});expect(preference.days).toEqual([0,1,2]);expect(preference.mode).toBe('alternatives');expect('approved' in preference).toBe(false);});
 it('two desired days cannot contain a third day',()=>{expect(preferenceSchema.safeParse({days:[0,1,2],mode:'pair'}).success).toBe(false);});
 it('no preference clears all selected days',()=>{expect(preferenceSchema.parse({days:[]}).days).toEqual([]);});
 it('priority order is retained across saves',()=>{expect(preferenceSchema.parse({days:[2,0,1]}).days).toEqual([2,0,1]);});
 it('dated preference requires a valid ordered period',()=>{expect(preferenceSchema.safeParse({days:[0],start:'2026-11-20',end:'2026-11-19'}).success).toBe(false);});
 it('night shift includes midnight and subtracts the break',()=>{expect(shiftMinutes('22:00','06:00',60)).toBe(420);});
 it('calculates clock duration and CLT Art. 73 §1º reduced night hour for Portaria 22:36–05:00',()=>{
  const noBreak = shiftDurationDetails('22:36','05:00',0);
  expect(noBreak.crossesMidnight).toBe(true);
  expect(noBreak.isNight).toBe(true);
  expect(noBreak.clockMinutes).toBe(384);
  expect(noBreak.rawNightMinutes).toBe(384);
  expect(noBreak.reducedNightMinutes).toBe(439);
  expect(noBreak.cltEquivalentMinutes).toBe(439);

  const withBreak = shiftDurationDetails('22:36','05:00',60);
  expect(withBreak.clockMinutes).toBe(324);
  expect(withBreak.rawNightMinutes).toBe(324);
  expect(withBreak.reducedNightMinutes).toBe(370);
  expect(withBreak.cltEquivalentMinutes).toBe(370);

  const exactSeven = shiftDurationDetails('22:00','05:00',0);
  expect(exactSeven.clockMinutes).toBe(420);
  expect(exactSeven.cltEquivalentMinutes).toBe(480);

  const mixed = shiftDurationDetails('22:00','06:00',60);
  expect(mixed.clockMinutes).toBe(420);
  expect(mixed.rawNightMinutes).toBe(360);
  expect(mixed.reducedNightMinutes).toBe(411);
  expect(mixed.cltEquivalentMinutes).toBe(471);

  const day = shiftDurationDetails('08:00','17:00',60);
  expect(day.isNight).toBe(false);
  expect(day.clockMinutes).toBe(480);
  expect(day.cltEquivalentMinutes).toBe(480);
 });
 it('resolves employee primary and extra shifts cleanly without stale or duplicate IDs',()=>{
  const s1='11111111-1111-4111-8111-111111111111', s2='22222222-2222-4222-8222-222222222222', stale='33333333-3333-4333-8333-333333333333', emp='44444444-4444-4444-8444-444444444444';
  const a=setupAnswersSchema.parse({
   sectors:['Portaria','Recepção'],
   shifts:[
    {id:s1,name:'Manhã',sector:'Recepção',start:'08:00',end:'17:00',pause:60},
    {id:s2,name:'Portaria Noite',sector:'Portaria',start:'22:36',end:'05:00',pause:60},
   ],
   employees_config:{[emp]:{sector:'Portaria',regime:'5x2_8h',daily_hours:8,weekly_hours:40}},
   employee_shifts:{[emp]:[stale]},
  });
  expect(resolveEmployeeShiftIds(a,emp)).toEqual([s2]);
  expect(resolveEmployeeShiftIds({...a,employee_shifts:{[emp]:[s2,s1,s2,stale]}},emp)).toEqual([s2,s1]);
 });
 it('break cannot consume the whole shift',()=>{expect(setupAnswersSchema.safeParse({shifts:[{id:'11111111-1111-4111-8111-111111111111',name:'Manhã',sector:'Operação',start:'08:00',end:'09:00',pause:60}]}).success).toBe(false);});
 it('final setup requires 5x2 confirmation',()=>{expect(completionIssues(setupAnswersSchema.parse({model:'unsure'}))).toContain('Confirme o modelo 5x2 antes de concluir.');});
 it('CRM reuse preserves employee IDs',()=>{expect(setupAnswersSchema.parse({employee_ids:['11111111-1111-4111-8111-111111111111']}).employee_ids).toEqual(['11111111-1111-4111-8111-111111111111']);});
});
