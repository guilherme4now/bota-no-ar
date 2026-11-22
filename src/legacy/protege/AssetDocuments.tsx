import { useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Download, FilePlus2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { saveProtectionAsset } from '@/lib/protege/protege.functions';
import type { ProtectionAsset, AssetDetails } from '@/lib/protege/schema';
import { useProtection } from './ProtectionContext';
export interface AssetDocumentsProps {asset:ProtectionAsset}
export function AssetDocuments({asset}:AssetDocumentsProps){
 const {data,refresh,notify}=useProtection();const save=useServerFn(saveProtectionAsset);const input=useRef<HTMLInputElement>(null);const [busy,setBusy]=useState(false);const [kind,setKind]=useState<AssetDetails['files'][number]['kind']>('photo');
 async function upload(file:File){
  setBusy(true);let uploadedPath:string|null=null;let committed=false;
  try{
   if(asset.details.files.length>=12)throw new Error('Limite de 12 arquivos por bem.');
   if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))throw new Error('Use JPG, PNG, WebP ou PDF de até 5 MB.');
   if(kind==='photo'&&!file.type.startsWith('image/'))throw new Error('Para foto, escolha uma imagem.');
   const path=`${data.userId}/${asset.id}/${crypto.randomUUID()}`;
   const uploaded=await supabase.storage.from('protege-vault').upload(path,file,{contentType:file.type});if(uploaded.error)throw new Error('Não foi possível guardar o documento.');uploadedPath=path;
   await save({data:{id:asset.id,details:{...asset.details,files:[...asset.details.files,{path,name:file.name.slice(0,150),kind}]}}});committed=true;
   await refresh();notify('Arquivo guardado no cofre privado.');
  }catch(e){if(uploadedPath&&!committed)await supabase.storage.from('protege-vault').remove([uploadedPath]);notify(e instanceof Error?e.message:'Não foi possível salvar o arquivo.');}finally{setBusy(false);if(input.current)input.current.value='';}
 }
 async function download(path:string,name:string){setBusy(true);try{const result=await supabase.storage.from('protege-vault').download(path);if(result.error)throw new Error('Não foi possível abrir o documento.');const url=URL.createObjectURL(result.data);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}catch(e){notify(e instanceof Error?e.message:'Erro ao abrir documento.');}finally{setBusy(false);}}
 return <div className="protection-documents"><div className="protection-actions"><select aria-label={`Tipo de arquivo de ${asset.details.name}`} value={kind} onChange={e=>{const value=e.target.value;if(value==='photo'||value==='receipt'||value==='warranty')setKind(value);}}><option value="photo">Foto</option><option value="receipt">Nota fiscal</option><option value="warranty">Garantia</option></select><Button variant="outline" size="sm" disabled={busy} onClick={()=>input.current?.click()}><FilePlus2/>{busy?'Aguarde…':'Adicionar arquivo'}</Button><input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file);}}/></div>{asset.details.files.map(f=><Button key={f.path} variant="ghost" className="protection-file" disabled={busy} onClick={()=>download(f.path,f.name)}><Download/><span>{f.kind==='photo'?'Foto':f.kind==='receipt'?'Nota fiscal':'Garantia'} · {f.name}</span></Button>)}</div>;
}
