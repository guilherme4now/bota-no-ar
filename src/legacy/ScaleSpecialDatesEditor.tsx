import { useState } from 'react';
import { CalendarDays, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { specialDatesSchema, type SetupAnswers } from '@/lib/scale-setup';
import { specialDateIssues } from '@/lib/scale-special-dates';
import { getNationalHolidaysBR } from '@/lib/scale-holidays';
export interface ScaleSpecialDatesEditorProps {answers:SetupAnswers;saving:boolean;onSave:(dates:SetupAnswers['special_dates'])=>Promise<void>;onClose:()=>void}
export default function ScaleSpecialDatesEditor({answers,saving,onSave,onClose}:ScaleSpecialDatesEditorProps){
 const [rows,setRows]=useState(()=>answers.special_dates.map(r=>({...r,editorId:crypto.randomUUID()})));const [error,setError]=useState('');
 function update(index:number,patch:Partial<SetupAnswers['special_dates'][number]>){setRows(rows.map((r,i)=>i===index?{...r,...patch}:r));}
 async function save(){
  const parsed=specialDatesSchema.safeParse(rows);
  if(!parsed.success){setError('Confira datas, nomes e quantidades. Não repita datas e mantenha o ideal maior ou igual ao mínimo.');return;}
  const issues=specialDateIssues({...answers,special_dates:parsed.data});
  if(issues.length){setError(issues.join(' '));return;}
  try{await onSave(parsed.data);}catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');}
 }
 return <div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="special-dates-title" className="scale-crm scale-setup-dialog p-5 text-foreground">
  <h3 id="special-dates-title">Feriados e datas especiais</h3>
  <div className="space-y-5 my-5">{rows.map((r,index)=><fieldset key={r.editorId} className="border-b border-border pb-5 space-y-3">
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label>Data<input aria-label={`Data especial ${index+1}`} type="date" value={r.date} onChange={e=>update(index,{date:e.target.value})}/></label><label>Nome<input aria-label={`Nome da data ${index+1}`} maxLength={80} value={r.name} onChange={e=>update(index,{name:e.target.value})}/></label></div>
   <div className="flex items-center justify-between gap-3"><label className="flex gap-2 items-center"><input aria-label={`Fechado na data ${index+1}`} type="checkbox" checked={r.closed} onChange={e=>update(index,{closed:e.target.checked})}/>Unidade fechada</label><Button variant="ghost" size="icon" aria-label={`Remover data ${index+1}`} title="Remover data" onClick={()=>setRows(rows.filter((_,i)=>i!==index))}><Trash2/></Button></div>
   {!r.closed&&r.coverage.map((c,i)=><div key={c.shift_id} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"><strong>{answers.shifts.find(s=>s.id===c.shift_id)?.name}</strong><label>Mínimo<input aria-label={`Mínimo ${index+1} ${i+1}`} type="number" min={0} max={100} value={c.minimum} onChange={e=>update(index,{coverage:r.coverage.map((s,j)=>j===i?{...s,minimum:Number(e.target.value)}:s)})}/></label><label>Ideal<input aria-label={`Ideal ${index+1} ${i+1}`} type="number" min={0} max={100} value={c.ideal} onChange={e=>update(index,{coverage:r.coverage.map((s,j)=>j===i?{...s,ideal:Number(e.target.value)}:s)})}/></label></div>)}
  </fieldset>)}</div>
  <div className="flex flex-wrap gap-2">
    <Button variant="outline" disabled={saving||rows.length>=100} onClick={()=>setRows([...rows,{editorId:crypto.randomUUID(),date:'',name:'',closed:false,coverage:answers.shifts.map(s=>({shift_id:s.id,minimum:0,ideal:0}))}])}><Plus/>Adicionar data</Button>
    <Button variant="outline" disabled={saving||rows.length>=100} onClick={()=>{const year=new Date().getFullYear();const existing=new Set(rows.map(r=>r.date));const additions=getNationalHolidaysBR(year).filter(h=>!existing.has(h.date)).map(h=>({editorId:crypto.randomUUID(),date:h.date,name:`${h.name} (Nacional)`.slice(0,80),closed:false,coverage:answers.shifts.map(s=>({shift_id:s.id,minimum:1,ideal:1}))}));if(additions.length)setRows([...rows,...additions].slice(0,100));}}><CalendarDays/>Carregar feriados nacionais ({new Date().getFullYear()})</Button>
  </div>
  {error&&<p role="alert" className="text-destructive mt-4">{error}</p>}
  <div className="border-t border-border pt-4 mt-5"><p className="text-sm mb-3">Confirmar estas datas e suas necessidades de equipe? Nenhuma escala será publicada.</p><div className="flex flex-wrap gap-3"><Button disabled={saving} onClick={()=>void save()}>{saving?'Salvando…':'Confirmar datas'}</Button><Button disabled={saving} variant="outline" onClick={onClose}>Cancelar</Button></div></div>
 </section></div>;
}