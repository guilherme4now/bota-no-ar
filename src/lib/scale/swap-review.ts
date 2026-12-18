type ReviewRequest = { target_shift_id?: string | null; requester_employee_id?: string | null };
type ReviewEmployee = { id: string; display_name: string; active: boolean };
type ReviewShift = { id: string; employee_id?: string | null; status: string; starts_at: string; ends_at: string };

export type SwapReview = { target: ReviewShift | null; candidates: ReviewEmployee[]; overlapping: ReviewEmployee[]; message: string };
function empty(message: string): SwapReview { return {target:null,candidates:[],overlapping:[],message}; }
function interval(s: ReviewShift) {
  const start = Date.parse(s.starts_at), end = Date.parse(s.ends_at);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start ? {start,end} : null;
}
/** Read-only first pass, never legal/operational eligibility or permission to change shifts. */
export function reviewSwapCandidates(request: ReviewRequest, employees: ReviewEmployee[], shifts: ReviewShift[]): SwapReview {
  if(employees.length>=1000 || shifts.length>=1000) return empty('Os registros podem estar incompletos. Revise a escala antes de sugerir nomes.');
  const target=shifts.find(s=>s.id===request.target_shift_id);
  if(!target||target.status!=='published'||!target.employee_id||target.employee_id!==request.requester_employee_id) return empty('O pedido não está vinculado a um turno publicado deste funcionário. Confira a agenda antes de escolher um substituto.');
  const window=interval(target);
  if(!window || shifts.some(s=>s.status!=='cancelled'&&!interval(s))) return empty('Há horários inválidos. Corrija os registros antes de avaliar substitutos.');
  const candidates: ReviewEmployee[]=[], overlapping: ReviewEmployee[]=[];
  for(const employee of employees.filter(e=>e.active && e.id!==target.employee_id)) {
    const conflict=shifts.some(s=>{
      if(s.status==='cancelled'||s.employee_id!==employee.id) return false;
      const other=interval(s);
      return other && other.start<window.end && other.end>window.start;
    });
    (conflict?overlapping:candidates).push(employee);
  }
  return {target,candidates,overlapping,message:candidates.length?'Confira as pessoas abaixo e valide as demais regras antes de decidir.':'Nenhuma pessoa ativa sem sobreposição foi encontrada nos turnos consultados.'};
}
