import type { SupabaseClient } from '@supabase/supabase-js';

type Scope={companyId:string;unitId:string;employeeId:string;userId:string};

/** Validate references together; separate foreign keys do not prove a common unit. */
export async function canActForScaleEmployee(client:SupabaseClient,scope:Scope):Promise<boolean>{
 const employee=await client.from('scale_employees').select('id,user_id').eq('id',scope.employeeId).eq('company_id',scope.companyId).eq('unit_id',scope.unitId).eq('active',true).maybeSingle();
 if(employee.error||!employee.data)return false;
 const unit=await client.from('company_units').select('id').eq('id',scope.unitId).eq('company_id',scope.companyId).maybeSingle();
 if(unit.error||!unit.data)return false;
 if(employee.data.user_id===scope.userId)return true;
 const access=await client.rpc('has_company_access',{p_company_id:scope.companyId,p_unit_id:scope.unitId,p_manager_only:true});
 return !access.error&&access.data===true;
}

export async function isScopedPublishedShift(client:SupabaseClient,scope:Scope,shiftId:string):Promise<boolean>{
 const shift=await client.from('scale_shifts').select('id').eq('id',shiftId).eq('company_id',scope.companyId).eq('unit_id',scope.unitId).eq('employee_id',scope.employeeId).eq('status','published').maybeSingle();
 return !shift.error&&Boolean(shift.data);
}
