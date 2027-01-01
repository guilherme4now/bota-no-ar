import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin, Phone, Send, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadSos, saveSos, sendSos } from '@/lib/protege/sos.functions';
import { emptySosSettings, isFreshLocation, manualSosLink, normalizeSosPhone, sosLocationSchema, sosSettingsSchema, sosRecipientLabel, type SosHistory, type SosLocation, type SosSettings, type SosStatus } from '@/lib/protege/sos';

type Loaded = SosStatus & { settings:SosSettings; version:number };

export default function SosPanel({userId}:{userId:string}) {
  const load=useServerFn(loadSos), persist=useServerFn(saveSos), dispatch=useServerFn(sendSos);
  const qc=useQueryClient();
  const [loaded,setLoaded]=useState<Loaded|null>(null), [draft,setDraft]=useState<SosSettings>(emptySosSettings);
  const [loading,setLoading]=useState(true), [saving,setSaving]=useState(false), [sending,setSending]=useState(false);
  const [editing,setEditing]=useState(false), [contactName,setContactName]=useState(''), [phone,setPhone]=useState(''), [authorized,setAuthorized]=useState(false);
  const [selected,setSelected]=useState<string[]>([]), [confirmed,setConfirmed]=useState(false);
  const [location,setLocation]=useState<SosLocation|null>(null), [locating,setLocating]=useState(false);
  const [notice,setNotice]=useState(''), [result,setResult]=useState<SosHistory|null>(null), [attempted,setAttempted]=useState(false);
  const [manual,setManual]=useState(false), [manualOpened,setManualOpened]=useState<string[]>([]);
  const busy=useRef(false), mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    let active=true;
    void load().then(value=>{if(!active)return;setLoaded(value);setDraft(value.settings);setEditing(!value.settings.contacts.length);})
      .catch(()=>{if(active)setNotice('Não foi possível carregar seus contatos. Use os telefones de emergência ou seu WhatsApp diretamente.');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[load]);

  const contacts=loaded?.settings.contacts??[];
  const chosen=contacts.filter(c=>selected.includes(c.id));
  const fresh=location!==null&&isFreshLocation(location);
  const dirty=!!loaded&&JSON.stringify(draft)!==JSON.stringify(loaded.settings);
  const manualMode=manual||manualOpened.length>0||!loaded?.automaticAvailable;
  const canSend=!!loaded&&!editing&&!dirty&&!saving&&!sending&&!locating&&confirmed&&chosen.length>0&&(!location||fresh)&&!attempted;

  function addContact(event:React.FormEvent){
    event.preventDefault();
    try{
      if(!authorized)throw new Error('Confirme que a pessoa autorizou receber alertas.');
      const next=sosSettingsSchema.parse({ ...draft,contacts:[...draft.contacts,{id:crypto.randomUUID(),name:contactName.trim(),phone:normalizeSosPhone(phone),authorizedByUser:true}] });
      setDraft(next);setContactName('');setPhone('');setAuthorized(false);setNotice('');
    }catch(e){setNotice(e instanceof Error?e.message:'Confira os dados do contato.');}
  }
  async function saveContacts(){
    if(!loaded||busy.current)return;
    busy.current=true;setSaving(true);setNotice('');
    try{
      const settings=sosSettingsSchema.parse(draft);
      const saved=await persist({data:{settings,version:loaded.version}});
      setLoaded({...loaded,settings,version:saved.version});setDraft(settings);setEditing(false);setSelected([]);setConfirmed(false);
      await qc.invalidateQueries({queryKey:['protege',userId]});
      setNotice('Contatos salvos na sua conta. Nenhuma mensagem foi enviada.');
    }catch(e){setNotice(e instanceof Error?e.message:'Não foi possível salvar os contatos.');}
    finally{busy.current=false;setSaving(false);}
  }
  function getPosition(){
    setConfirmed(false);setLocation(null);setNotice('');
    if(!navigator.geolocation){setNotice('Localização indisponível neste dispositivo. Você pode avisar os contatos sem GPS.');return;}
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position=>{
      if(!mounted.current)return;
      setLocating(false);
      const value=sosLocationSchema.safeParse({latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy,capturedAt:Math.round(position.timestamp)});
      if(!value.success||!isFreshLocation(value.data)){setNotice('A posição não pôde ser confirmada. Tente novamente ou envie sem localização.');return;}
      setLocation(value.data);setNotice('Posição capturada. Ela só será compartilhada se você confirmar um envio.');
    },()=>{
      if(!mounted.current)return;
      setLocating(false);setNotice('Não foi possível obter sua posição. Confira a permissão de localização ou envie sem GPS.');
    },{enableHighAccuracy:true,maximumAge:0,timeout:12000});
  }
  function toggleContact(id:string){
    setConfirmed(false);
    setSelected(previous=>previous.includes(id)?previous.filter(v=>v!==id):previous.length<3?[...previous,id]:previous);
  }
  async function refreshHistory(){
    try{
      const value=await load();
      if(!mounted.current)return;
      setLoaded(previous=>previous?{...previous,history:value.history,historyAvailable:value.historyAvailable,automaticAvailable:value.automaticAvailable}:value);
    }catch{setNotice('Histórico indisponível. Não repita automaticamente um alerta cujo resultado é incerto.');}
  }
  async function send(){
    if(!canSend||manualMode||!loaded?.automaticAvailable||busy.current)return;
    busy.current=true;setSending(true);setAttempted(true);setNotice('');
    try{
      const requestId=crypto.randomUUID();
      const response=await dispatch({data:{requestId,contacts:selected,confirmed:true,location}});
      if(!mounted.current)return;
      setResult(response);
      setLoaded(previous=>previous?{...previous,history:[response,...previous.history.filter(h=>h.requestId!==response.requestId)].slice(0,30)}:previous);
      setNotice('Tentativa registrada. Confira o resultado de cada contato; aceite não confirma entrega.');
    }catch{
      if(mounted.current){
        setNotice('Não foi possível confirmar o resultado do alerta. Consulte o histórico e não reenvie automaticamente. Se precisar, telefone para seus contatos.');
        await refreshHistory();
      }
    }finally{
      busy.current=false;if(mounted.current){setSending(false);setConfirmed(false);setLocation(null);}
    }
  }
  if(loading)return <p role="status" className="text-sm text-muted-foreground">Carregando contatos de confiança…</p>;
  if(!loaded)return <p role="alert" className="text-sm text-muted-foreground">{notice}</p>;
  return <section aria-label="SOS e contatos de confiança" className="space-y-3 rounded-lg border border-border bg-card p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Users size={17}/> Contatos de confiança</h3>
      {!sending&&<Button variant="outline" size="sm" disabled={saving} onClick={()=>{setEditing(!editing);setConfirmed(false);setDraft(loaded.settings);setNotice('');}}>{editing?'Voltar':'Gerenciar'}</Button>}
    </div>
    {sending&&<p role="status" className="text-sm font-medium">Tentativa em andamento. Não feche ou repita o envio para tentar acelerar.</p>}
    {notice&&<p role="status" className="rounded-md bg-muted p-2 text-sm">{notice}</p>}
    {editing?<div className="space-y-3">
      <label className="block text-sm font-medium">Seu nome para o alerta
        <input className="mt-1 w-full rounded-md border border-border p-2" value={draft.senderName} maxLength={60} onChange={e=>setDraft({...draft,senderName:e.target.value})}/>
      </label>
      {draft.contacts.map(c=><div key={c.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm"><span>{c.name}<br/><small>+{c.phone}</small></span><Button type="button" size="icon" variant="ghost" disabled={saving} aria-label={`Remover ${c.name}`} onClick={()=>setDraft({...draft,contacts:draft.contacts.filter(item=>item.id!==c.id)})}><Trash2 size={16}/></Button></div>)}
      {draft.contacts.length<5&&<form className="space-y-2" onSubmit={addContact}>
        <label className="block text-sm">Nome do contato<input required maxLength={60} className="mt-1 w-full rounded-md border border-border p-2" value={contactName} onChange={e=>setContactName(e.target.value)}/></label>
        <label className="block text-sm">WhatsApp com DDD<input required type="tel" autoComplete="tel" className="mt-1 w-full rounded-md border border-border p-2" value={phone} onChange={e=>setPhone(e.target.value)}/></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)}/> A pessoa autorizou receber meus alertas. Eu conferi o número.</label>
        <Button type="submit" variant="outline" disabled={!authorized||saving}>Adicionar contato</Button>
      </form>}
      <Button disabled={saving||!dirty} onClick={()=>void saveContacts()}>{saving?'Salvando…':'Salvar contatos'}</Button>
      <p className="text-xs text-muted-foreground">Até cinco contatos; a autorização é informada por você, não verificada pelo WhatsApp.</p>
    </div>:<>
      {!contacts.length?<p className="text-sm text-muted-foreground">Cadastre primeiro as pessoas que podem receber seus alertas.</p>:<fieldset className="space-y-2">
        <legend className="text-sm font-medium">Avise até três contatos</legend>
        {contacts.map(c=><label key={c.id} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={selected.includes(c.id)} disabled={sending||attempted||(!selected.includes(c.id)&&selected.length>=3)} onChange={()=>toggleContact(c.id)}/><span>{c.name} · final {c.phone.slice(-4)}</span><a className="ml-auto inline-flex min-h-10 items-center gap-1 text-xs underline" href={`tel:+${c.phone}`} aria-label={`Ligar para ${c.name}`}><Phone size={15}/> Ligar</a></label>)}
      </fieldset>}
      {contacts.length>0&&!attempted&&<>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={locating||sending} onClick={getPosition}><MapPin size={16}/>{locating?'Obtendo localização…':location?'Atualizar localização':'Compartilhar minha localização'}</Button>
          {location&&<Button variant="ghost" onClick={()=>{setLocation(null);setConfirmed(false);}}>Descartar localização</Button>}
        </div>
        {location&&<p className="text-xs text-muted-foreground">Posição pontual · precisão aproximada de {Math.ceil(location.accuracy)} m. {fresh?'Válida por até dois minutos.':'Expirada; atualize ou descarte.'}</p>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={!chosen.length||locating} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo o alerta para {chosen.length?chosen.map(c=>c.name).join(', '):'os contatos selecionados'}{location?' com minha posição atual':' sem localização'}.</label>
        {loaded.automaticAvailable&&!manualOpened.length&&<Button variant="ghost" onClick={()=>{setManual(!manualMode);setConfirmed(false);}}>{manualMode?'Usar envio automático':'Usar WhatsApp manualmente'}</Button>}
        {!manualMode?
          <Button variant="destructive" disabled={!canSend} onClick={()=>void send()}><Send size={16}/>{sending?'Enviando…':'Enviar alerta SOS'}</Button>:
          <p className="text-xs text-muted-foreground">{loaded.automaticAvailable?'Modo manual selecionado.':'Envio automático ainda não habilitado para esta conta.'} Envie pelo WhatsApp manualmente abaixo.</p>}
        {canSend&&manualMode&&<div className="grid gap-2">
          {chosen.map(c=>manualOpened.includes(c.id)?<p key={c.id} className="text-sm">{c.name}: WhatsApp aberto; envio não confirmado.</p>:<a key={c.id} className="rounded-md border border-border p-2 text-center text-sm font-medium underline" href={manualSosLink(c.phone,loaded.settings.senderName,location)} target="_blank" rel="noopener noreferrer" onClick={e=>{if(location&&!isFreshLocation(location)){e.preventDefault();setConfirmed(false);setNotice('A posição expirou. Atualize antes de enviar.');return;}setManualOpened(previous=>[...previous,c.id]);}}>Abrir WhatsApp de {c.name} · envio manual</a>)}
          <p className="text-xs text-muted-foreground">No envio manual, você precisa pressionar Enviar no WhatsApp. Não há confirmação de entrega pelo Atentaí.</p>
        </div>}
      </>}
      {(attempted||manualOpened.length>0)&&!sending&&<Button variant="outline" onClick={()=>{setAttempted(false);setSelected([]);setLocation(null);setConfirmed(false);setResult(null);setManualOpened([]);}}>Preparar outro alerta</Button>}
    </>}
    {result&&<div role="status" className="space-y-1 text-sm">{result.recipients.map(r=><p key={r.contactId}><strong>{r.name}:</strong> {sosRecipientLabel[r.status]}</p>)}</div>}
    <div className="border-t border-border pt-2">
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Histórico de alertas automáticos</h3><Button size="sm" variant="ghost" disabled={sending} onClick={()=>void refreshHistory()}>Atualizar</Button></div>
      {!loaded.historyAvailable?<p className="text-xs text-muted-foreground">Histórico do provedor ainda não configurado.</p>:!loaded.history.length?<p className="text-xs text-muted-foreground">Nenhum alerta automático registrado.</p>:<div className="max-h-48 overflow-auto space-y-2">{loaded.history.map(h=><article key={h.requestId} className="rounded-md border p-2 text-xs"><strong>{new Date(h.createdAt).toLocaleString('pt-BR')} · {h.hasLocation?'com localização':'sem localização'}</strong>{h.recipients.map(r=><p key={r.contactId}>{r.name} ({r.maskedPhone}): {sosRecipientLabel[r.status]}</p>)}</article>)}</div>}
    </div>
  </section>;
}
