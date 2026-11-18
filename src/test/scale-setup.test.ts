import { describe,it,expect } from 'vitest';
import { completionIssues, preferenceSchema, setupAnswersSchema, shiftMinutes } from '../lib/scale-setup';
describe('Escala configuration rules',()=>{
 it('three alternatives remain alternatives, not three approved days off',()=>{const preference=preferenceSchema.parse({days:[0,1,2],mode:'alternatives'});expect(preference.days).toEqual([0,1,2]);expect(preference.mode).toBe('alternatives');expect('approved' in preference).toBe(false);});
 it('two desired days cannot contain a third day',()=>{expect(preferenceSchema.safeParse({days:[0,1,2],mode:'pair'}).success).toBe(false);});
 it('no preference clears all selected days',()=>{expect(preferenceSchema.parse({days:[]}).days).toEqual([]);});
 it('priority order is retained across saves',()=>{expect(preferenceSchema.parse({days:[2,0,1]}).days).toEqual([2,0,1]);});
 it('dated preference requires a valid ordered period',()=>{expect(preferenceSchema.safeParse({days:[0],start:'2026-11-20',end:'2026-11-19'}).success).toBe(false);});
 it('night shift includes midnight and subtracts the break',()=>{expect(shiftMinutes('22:00','06:00',60)).toBe(420);});
 it('break cannot consume the whole shift',()=>{expect(setupAnswersSchema.safeParse({shifts:[{id:'11111111-1111-4111-8111-111111111111',name:'Manhã',sector:'Operação',start:'08:00',end:'09:00',pause:60}]}).success).toBe(false);});
 it('final setup requires 5x2 confirmation',()=>{expect(completionIssues(setupAnswersSchema.parse({model:'unsure'}))).toContain('Confirme o modelo 5x2 antes de concluir.');});
 it('CRM reuse preserves employee IDs',()=>{expect(setupAnswersSchema.parse({employee_ids:['11111111-1111-4111-8111-111111111111']}).employee_ids).toEqual(['11111111-1111-4111-8111-111111111111']);});
});
