import { describe,it,expect,vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canActForScaleEmployee,isScopedPublishedShift } from '../server/edge/shared/scale-unit-access';
const scope={companyId:'company-a',unitId:'unit-a',employeeId:'emp-a',userId:'user-a'};
function mock(tables:Record<string,Record<string,unknown>[]>,manager=false){
 const rpc=vi.fn(async()=>({data:manager,error:null}));
 const client={rpc,from(table:string){
  let rows=tables[table]??[];
  const chain={select:()=>chain,eq:(key:string,value:unknown)=>{rows=rows.filter(r=>r[key]===value);return chain;},maybeSingle:async()=>({data:rows[0]??null,error:null})};
  return chain;
 }} as unknown as SupabaseClient;
 return {client,rpc};
}
const employees=[{id:scope.employeeId,company_id:scope.companyId,unit_id:scope.unitId,user_id:scope.userId,active:true}];
const units=[{id:scope.unitId,company_id:scope.companyId}];
describe('isolamento de solicitações e confirmações',()=>{
 it('aceita o próprio colaborador mesmo sem cargo de gestor',async()=>{
  const {client,rpc}=mock({scale_employees:employees,company_units:units});
  expect(await canActForScaleEmployee(client,scope)).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
 });
 it('rejeita unidade ou empresa divergente antes de consultar a permissão de gestor',async()=>{
  const {client,rpc}=mock({scale_employees:employees,company_units:units},true);
  expect(await canActForScaleEmployee(client,{...scope,unitId:'unit-b'})).toBe(false);
  expect(await canActForScaleEmployee(client,{...scope,companyId:'company-b'})).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
 });
 it('não permite confirmação de turno de outra unidade, outra pessoa ou rascunho',async()=>{
  const shift={id:'shift-a',employee_id:scope.employeeId,company_id:scope.companyId,unit_id:scope.unitId,status:'published'};
  for(const patch of [{unit_id:'unit-b'},{company_id:'company-b'},{employee_id:'emp-b'},{status:'draft'}]){
   const {client}=mock({scale_shifts:[{...shift,...patch}]});
   expect(await isScopedPublishedShift(client,scope,shift.id)).toBe(false);
  }
  expect(await isScopedPublishedShift(mock({scale_shifts:[shift]}).client,scope,shift.id)).toBe(true);
 });
});
