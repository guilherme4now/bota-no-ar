import { useState, type FormEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { claimStatuses, policyTypes, recordSchemas, type CentralRecord, type RecordKind } from '@/lib/protege/central';
import { saveCentralRecord } from '@/lib/protege/central.functions';

type Field = {key:string; label:string; type:'text'|'number'|'date'|'textarea'|'select'|'policy'; options?:readonly string[]; required?:boolean};
export const recordFields:Record<RecordKind,Field[]> = {
  policy:[{key:'type',label:'Tipo de seguro',type:'select',options:policyTypes},{key:'insurer',label:'Seguradora',type:'text',required:true},{key:'number',label:'Número da apólice',type:'text'},{key:'holder',label:'Titular',type:'text'},{key:'start',label:'Início da vigência',type:'date',required:true},{key:'end',label:'Fim da vigência',type:'date',required:true},{key:'premium',label:'Prêmio anual (R$)',type:'number'},{key:'insuredValue',label:'Valor segurado (R$)',type:'number'},{key:'deductible',label:'Franquia (R$)',type:'number'},{key:'alertDays',label:'Avisar com quantos dias de antecedência',type:'number'},{key:'coverages',label:'Coberturas (copie da apólice)',type:'textarea'},{key:'exclusions',label:'Exclusões',type:'textarea'},{key:'beneficiaries',label:'Beneficiários',type:'textarea'}],
  payment:[{key:'description',label:'Descrição',type:'text',required:true},{key:'category',label:'Categoria',type:'select',options:['Seguro','IPVA','Licenciamento','IPTU','Manutenção','Garantia','Outro']},{key:'due',label:'Vencimento',type:'date',required:true},{key:'amount',label:'Valor (R$)',type:'number',required:true},{key:'paidAt',label:'Pago em (deixe vazio se pendente)',type:'date'},{key:'policyId',label:'Apólice relacionada',type:'policy'}],
  claim:[{key:'title',label:'O que aconteceu',type:'text',required:true},{key:'kind',label:'Tipo',type:'select',options:['Acidente','Roubo/Furto','Dano','Saúde','Outro']},{key:'occurredAt',label:'Data do ocorrido',type:'date',required:true},{key:'status',label:'Situação',type:'select',options:claimStatuses},{key:'protocol',label:'Protocolo',type:'text'},{key:'deadline',label:'Próximo prazo',type:'date'},{key:'contact',label:'Contato na seguradora',type:'text'},{key:'requested',label:'Valor solicitado (R$)',type:'number'},{key:'policyId',label:'Apólice relacionada',type:'policy'},{key:'notes',label:'Histórico e observações',type:'textarea'}],
  quote:[{key:'insurer',label:'Seguradora',type:'text',required:true},{key:'type',label:'Tipo de seguro',type:'select',options:policyTypes},{key:'premium',label:'Preço anual (R$)',type:'number'},{key:'deductible',label:'Franquia (R$)',type:'number'},{key:'insuredValue',label:'Valor segurado (R$)',type:'number'},{key:'validUntil',label:'Proposta válida até',type:'date'},{key:'coverages',label:'Coberturas',type:'textarea'},{key:'exclusions',label:'Exclusões',type:'textarea'},{key:'assistances',label:'Assistências',type:'textarea'}],
};
const defaults:Record<RecordKind,Record<string,unknown>> = {
  policy:{type:'Residencial',insurer:'',start:'',end:'',premium:0,insuredValue:0,deductible:0,alertDays:30},
  payment:{description:'',category:'Seguro',due:'',amount:0,paidAt:'',policyId:''},
  claim:{title:'',kind:'Dano',occurredAt:'',status:'Aberto',deadline:'',requested:0,policyId:''},
  quote:{insurer:'',type:'Residencial',premium:0,deductible:0,insuredValue:0,validUntil:''},
};
export const kindTitles:Record<RecordKind,string> = {policy:'seguro',payment:'pagamento',claim:'sinistro',quote:'proposta'};

export interface RecordEditorProps {kind:RecordKind; record:CentralRecord|null; assets:{id:string;name:string}[]; policies:CentralRecord[]; onClose:()=>void; onSaved:()=>Promise<void>}
export function RecordEditor({kind,record,assets,policies,onClose,onSaved}:RecordEditorProps){
  const save=useServerFn(saveCentralRecord);
  const [form,setForm]=useState<Record<string,unknown>>(()=>({...defaults[kind],...(record?.details??{})}));
  const [assetId,setAssetId]=useState<string>(record?.assetId??'');
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  async function submit(e:FormEvent){
    e.preventDefault();setError('');
    const parsed=recordSchemas[kind].safeParse(form);
    if(!parsed.success){setError(parsed.error.issues[0]?.message??'Revise os campos.');return;}
    setBusy(true);
    try{await save({data:{...(record?{id:record.id}:{}),kind,assetId:assetId||null,details:parsed.data}});await onSaved();onClose();}
    catch(err){setError(err instanceof Error?err.message:'Não foi possível salvar.');}
    finally{setBusy(false);}
  }
  const set=(k:string,v:unknown)=>setForm(f=>({...f,[k]:v}));
  return <Dialog open onOpenChange={o=>{if(!o&&!busy)onClose();}}><DialogContent className="protege max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{record?'Editar':'Adicionar'} {kindTitles[kind]}</DialogTitle></DialogHeader>
    <form className="protection-form" onSubmit={submit} noValidate>
      {recordFields[kind].map(f=><label key={f.key}>{f.label}{f.required&&' *'}
        {f.type==='textarea'?<textarea maxLength={2000} value={String(form[f.key]??'')} onChange={e=>set(f.key,e.target.value)}/>
        :f.type==='select'?<select value={String(form[f.key]??'')} onChange={e=>set(f.key,e.target.value)}>{f.options?.map(o=><option key={o}>{o}</option>)}</select>
        :f.type==='policy'?<select value={String(form[f.key]??'')} onChange={e=>set(f.key,e.target.value)}><option value="">Nenhuma</option>{policies.map(p=>p.kind==='policy'&&<option key={p.id} value={p.id}>{p.details.type} · {p.details.insurer}</option>)}</select>
        :<input type={f.type} min={f.type==='number'?0:undefined} step={f.type==='number'?'0.01':undefined} value={f.type==='number'?Number(form[f.key]??0):String(form[f.key]??'')} onChange={e=>set(f.key,f.type==='number'?(Number.isFinite(e.target.valueAsNumber)?e.target.valueAsNumber:0):e.target.value)}/>}
      </label>)}
      {kind!=='quote'&&<label>Bem vinculado<select value={assetId} onChange={e=>setAssetId(e.target.value)}><option value="">Nenhum</option>{assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      <p className="text-muted-foreground">Registre apenas o que consta nos seus documentos. O Atentai não contrata, cancela nem confirma coberturas.</p>
      {error&&<p role="alert" className="text-destructive">{error}</p>}
      <Button disabled={busy} type="submit">{busy?'Salvando…':'Salvar'}</Button>
    </form></DialogContent></Dialog>;
}
