import { useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { Plus,CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vacationInputSchema,type ScaleVacation } from '@/lib/scale-vacations';
import type { PlanningEmployee } from '@/lib/scale-planning';
import { apiFetch } from './lib/api';
export interface ScaleVacationsTabProps {companyId:string;unitId:string}
export default function ScaleVacationsTab({companyId,unitId}:ScaleVacationsTabProps){
 const qc=useQueryClient();const key=['scale-vacations',companyId,unitId];
 const [form,setForm]=useState(false);const [employee,setEmployee]=useState('');const [start,setStart]=useState('');const [end,setEnd]=useState('');const [note,setNote]=useState('');
 const [confirm,setConfirm]=useState<'approve'|ScaleVacation|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const query=useQuery<{vacations:ScaleVacation[];employees:PlanningEmployee[]}>({queryKey:key,staleTime:10000,queryFn:async()=>{const r=await apiFetch(`/scale/vacations?company_id=${companyId}&unit_id=${unitId}`);const b=await r.json();if(!r.ok)throw new Error(b.error);return b.data;}});
 async function save(){
  if(!confirm)return;setBusy(true);setError('');
  try{
   const payload=confirm==='approve'?{action:'approve',vacation:vacationInputSchema.parse({employee_id:employee,start_date:start,end_date:end,note})}:{action:'cancel',id:confirm.id,version:confirm.version};
   const r=await apiFetch('/scale/vacations',{method:'POST',body:JSON.stringify({...payload,company_id:companyId,unit_id:unitId,confirmed:true})});const b=await r.json();if(!r.ok)throw new Error(b.error);
   await qc.invalidateQueries({queryKey:key});await qc.invalidateQueries({queryKey:['scale-planning',companyId,unitId]});setConfirm(null);setForm(false);setEmployee('');setStart('');setEnd('');setNote('');
  }catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar férias.');}finally{setBusy(false);}
 }
 if(query.isPending)return <p role="status">Consultando férias…</p>;
 if(query.error||!query.data)return <section className="scale-crm text-foreground"><p role="alert">{query.error?.message}</p><Button onClick={()=>void query.refetch()}>Tentar novamente</Button></section>;
 const {vacations,employees}=query.data;
 const display=(date:string)=>date.split('-').reverse().join('/');
 return <section className="scale-crm text-foreground"><header className="flex flex-wrap justify-between gap-3 mb-5"><h3>Férias da equipe</h3><Button disabled={busy} onClick={()=>{setError('');setForm(true);}}><Plus/>Registrar férias</Button></header>
  <div className="scale-crm-table"><table className="w-full text-sm"><thead><tr><th>Colaborador</th><th>Período</th><th>Situação</th><th>Observação</th><th>Ação</th></tr></thead><tbody>{vacations.map(v=><tr key={v.id}><td>{employees.find(e=>e.id===v.employee_id)?.display_name}</td><td>{display(v.start_date)} a {display(v.end_date)}</td><td>{v.status==='approved'?'Aprovadas':'Canceladas'}</td><td>{v.note||'—'}</td><td>{v.status==='approved'&&<Button variant="outline" disabled={busy} onClick={()=>{setError('');setConfirm(v);}}>Cancelar férias</Button>}</td></tr>)}</tbody></table></div>
  {!vacations.length&&<p className="text-muted-foreground py-5">Nenhum período de férias registrado.</p>}
  {form&&<div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="vacation-title" className="scale-crm scale-setup-dialog p-5 text-foreground"><h3 id="vacation-title"><CalendarDays className="inline mr-2"/>Registrar férias</h3>
   <div className="space-y-4 my-5"><label className="block">Colaborador<select aria-label="Colaborador de férias" value={employee} disabled={busy} onChange={e=>{setEmployee(e.target.value);setConfirm(null);}}><option value="">Selecione</option>{employees.filter(e=>e.active).map(e=><option key={e.id} value={e.id}>{e.display_name}</option>)}</select></label><label className="block">Primeiro dia<input aria-label="Primeiro dia de férias" type="date" value={start} disabled={busy} onChange={e=>{setStart(e.target.value);setConfirm(null);}}/></label><label className="block">Último dia<input aria-label="Último dia de férias" type="date" value={end} min={start} disabled={busy} onChange={e=>{setEnd(e.target.value);setConfirm(null);}}/></label><label className="block">Observação<textarea className="w-full min-h-24 border border-border rounded-md bg-background text-foreground p-3" aria-label="Observação das férias" maxLength={500} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setConfirm(null);}}/></label></div>
   {confirm==='approve'?<><p>Confirmar férias de {employees.find(e=>e.id===employee)?.display_name} de {display(start)} a {display(end)}, incluindo o último dia? Nenhum turno será alterado ou enviado.</p><Button disabled={busy} className="mt-4" onClick={()=>void save()}>Confirmar férias</Button></>:<Button disabled={busy} onClick={()=>{if(!vacationInputSchema.safeParse({employee_id:employee,start_date:start,end_date:end,note}).success){setError('Confira colaborador e datas; o último dia não pode vir antes do primeiro.');return;}setError('');setConfirm('approve');}}>Revisar férias</Button>}
   {error&&<p role="alert" className="text-destructive mt-3">{error}</p>}<Button variant="ghost" disabled={busy} className="mt-4" onClick={()=>{setForm(false);setConfirm(null);setError('');}}>Fechar</Button>
  </section></div>}
  {confirm&&confirm!=='approve'&&<div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="cancel-vacation-title" className="scale-crm scale-setup-dialog p-5 text-foreground"><h3 id="cancel-vacation-title">Cancelar férias?</h3><p className="my-4">{employees.find(e=>e.id===confirm.employee_id)?.display_name} · {display(confirm.start_date)} a {display(confirm.end_date)}. O registro permanecerá no histórico e nenhum turno será criado.</p>{error&&<p role="alert" className="text-destructive">{error}</p>}<div className="flex flex-wrap gap-3"><Button disabled={busy} variant="destructive" onClick={()=>void save()}>Confirmar cancelamento</Button><Button disabled={busy} variant="outline" onClick={()=>setConfirm(null)}>Manter férias</Button></div></section></div>}
 </section>;
}