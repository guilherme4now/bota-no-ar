import { isFreshLocation, selectSosContacts, sosMessage, type SosHistory, type SosLocation, type SosRequest, type SosSettings } from './sos';

export interface SosLedger {
  find(userId:string,requestId:string):Promise<SosHistory|null>;
  claim(userId:string,entry:SosHistory):Promise<{claimed:boolean;entry:SosHistory}>;
  update(userId:string,entry:SosHistory):Promise<void>;
}
export type ProviderResult = {status:'accepted'|'rejected'|'unconfirmed';providerMessageId:string|null};
export type SosProvider = (phone:string,sender:string,location:SosLocation|null)=>Promise<ProviderResult>;

/** Never retry an ambiguous network send. A durable claim precedes all outbound calls. */
export async function dispatchSos(userId:string,settings:SosSettings,request:SosRequest,ledger:SosLedger,provider:SosProvider,now=Date.now()):Promise<SosHistory> {
  const existing=await ledger.find(userId,request.requestId);
  if(existing) return existing;
  if(request.location && !isFreshLocation(request.location,now)) throw new Error('Localização antiga. Obtenha uma nova posição antes de enviar.');
  const contacts=selectSosContacts(settings,request.contacts);
  let entry:SosHistory={
    requestId:request.requestId,createdAt:new Date(now).toISOString(),hasLocation:request.location!==null,
    recipients:contacts.map(c=>({contactId:c.id,name:c.name,maskedPhone:`+55 •••• ${c.phone.slice(-4)}`,status:'reserved',providerMessageId:null})),
  };
  const claim=await ledger.claim(userId,entry);
  if(!claim.claimed) return claim.entry;
  entry=claim.entry;
  for(const contact of contacts){
    let outcome:ProviderResult={status:'unconfirmed',providerMessageId:null};
    try { outcome=await provider(contact.phone,settings.senderName,request.location); } catch { /* uncertain: never replay */ }
    entry={...entry,recipients:entry.recipients.map(r=>r.contactId===contact.id?{...r,...outcome}:r)};
    // If the ledger cannot record a result, stop; all remaining recipients remain reserved.
    await ledger.update(userId,entry);
  }
  return entry;
}

export interface DedicatedEvolutionConfig {url:string;key:string;instance:string}
/** One provider request per recipient. Native position pins require no separate text send. */
export async function sendViaDedicatedEvolution(config:DedicatedEvolutionConfig,phone:string,sender:string,location:SosLocation|null,fetcher:typeof fetch=fetch):Promise<ProviderResult> {
  const method=location?'sendLocation':'sendText';
  const payload=location?{
    number:phone,latitude:location.latitude,longitude:location.longitude,
    name:`SOS solicitado por ${sender}`,address:`Localização pontual (precisão aprox. ${Math.ceil(location.accuracy)} m). Tente entrar em contato.`,
  }:{number:phone,text:sosMessage(sender,null)};
  try{
    const response=await fetcher(`${config.url}/message/${method}/${encodeURIComponent(config.instance)}`,{
      method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify(payload),
      signal:AbortSignal.timeout(8000),redirect:'error',
    });
    if(!response.ok) return {status:[400,401,403,404,422].includes(response.status)?'rejected':'unconfirmed',providerMessageId:null};
    const data:unknown=await response.json();
    if(data && typeof data==='object' && 'key' in data && data.key && typeof data.key==='object' && 'id' in data.key && typeof data.key.id==='string' && data.key.id.length>0 && data.key.id.length<=200) {
      return {status:'accepted',providerMessageId:data.key.id};
    }
    return {status:'unconfirmed',providerMessageId:null};
  }catch{return {status:'unconfirmed',providerMessageId:null};}
}
