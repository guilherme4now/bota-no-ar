import type { SetupAnswers } from './scale-setup';

// Approved recurring rest is deliberately independent from soft preferences.
export function fixedRestDays(a:SetupAnswers,employeeId:string):number[] {
 return a.rest_mode==='fixed'||a.rest_mode==='mixed'?a.fixed_rest_days[employeeId]||[]:[];
}
export function restConfigurationIssues(
 a:SetupAnswers,
 employeeIds:string[],
 employeeNames?: Map<string, string> | Record<string, string>,
):string[] {
 const required=a.rest_mode==='fixed'?2:a.rest_mode==='mixed'?1:0;
 if(!required)return [];
 const labelFor=(id:string)=>employeeNames instanceof Map ? (employeeNames.get(id)||id) : (employeeNames?.[id]||id);
 return employeeIds.filter(id=>fixedRestDays(a,id).length!==required)
  .map(id=>`${labelFor(id)}: confirme ${required} dia(s) de folga fixa por colaborador.`);
}