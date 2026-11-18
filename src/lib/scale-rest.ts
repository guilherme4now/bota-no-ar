import type { SetupAnswers } from './scale-setup';

// Approved recurring rest is deliberately independent from soft preferences.
export function fixedRestDays(a:SetupAnswers,employeeId:string):number[] {
 return a.rest_mode==='fixed'||a.rest_mode==='mixed'?a.fixed_rest_days[employeeId]||[]:[];
}
export function restConfigurationIssues(a:SetupAnswers,employeeIds:string[]):string[] {
 const required=a.rest_mode==='fixed'?2:a.rest_mode==='mixed'?1:0;
 if(!required)return [];
 return employeeIds.filter(id=>fixedRestDays(a,id).length!==required)
  .map(id=>`${id}: confirme ${required} dia(s) de folga fixa por colaborador.`);
}