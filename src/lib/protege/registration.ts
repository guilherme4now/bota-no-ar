import { assetSchema, categories, type AssetDetails } from './schema';
import { normalizeSosPhone, sosSettingsSchema, type SosSettings } from './sos';

export type RegistrationDraft = {kind:'asset';payload:AssetDetails}|{kind:'contact';payload:SosSettings};
export type RegistrationCommand = {kind:'menu'|'cancel'}|{kind:'confirm';code:string}|{kind:'asset'|'contact';parts:string[]}|{kind:'invalid'};
export const registrationMenu='Tina Protege — cadastro privado.\nBEM | nome | categoria | valor (ex.: BEM | Notebook | Notebook | 2500,00)\nCONTATO | seu nome | nome do contato | telefone com DDD | AUTORIZADO\nUse AUTORIZADO somente se a pessoa concordou em receber alertas. Envie CONFIRMAR + código após revisar, ou CANCELAR. Não envie CPF, senhas, documentos, fotos ou dados bancários.';

export function parseRegistration(text:string):RegistrationCommand|null {
 const parts=text.trim().split('|').map(p=>p.trim());
 const first=parts[0]?.toUpperCase();
 if(first==='CADASTRAR'||first==='MENU PROTEGE')return parts.length===1?{kind:'menu'}:{kind:'invalid'};
 if(first==='CANCELAR')return parts.length===1?{kind:'cancel'}:{kind:'invalid'};
 if(/^CONFIRMAR(?:\s|$)/i.test(first??'')){
  const match=/^CONFIRMAR\s+(\d{6})$/i.exec(text.trim());
  return match?{kind:'confirm',code:match[1]!}:{kind:'invalid'};
 }
 if(first==='BEM'||first==='CONTATO')return {kind:first==='BEM'?'asset':'contact',parts:parts.slice(1)};
 if(/^CADASTRAR\s+(BEM|CONTATO)$/i.test(first??''))return {kind:'menu'};
 return null;
}
export function buildRegistration(command:RegistrationCommand,current:SosSettings,id:string,ownPhone:string):RegistrationDraft {
 if(command.kind==='asset'){
  const [name,category,amount]=command.parts;
  if(command.parts.length!==3||!name||!category||!amount||!/^\d{1,9}(?:,\d{1,2})?$/.test(amount))throw new Error('Use o formato do menu, com valor sem separador de milhar.');
  const matched=categories.find(c=>c.toLocaleLowerCase('pt-BR')===category.toLocaleLowerCase('pt-BR'));
  if(!matched)throw new Error('Categoria inválida. Opções: '+categories.join(', '));
  return {kind:'asset',payload:assetSchema.parse({name,category:matched,value:Number(amount.replace(',','.'))})};
 }
 if(command.kind==='contact'){
  const [senderName,name,rawPhone,authorization]=command.parts;
  if(command.parts.length!==4||!senderName||!name||!rawPhone||authorization?.toUpperCase()!=='AUTORIZADO'||!/^\+?[\d ()-]+$/.test(rawPhone))throw new Error('Use o formato do menu e confirme a autorização do contato.');
  const phone=normalizeSosPhone(rawPhone);
  if(phone===ownPhone)throw new Error('Informe um contato diferente do seu próprio número.');
  if(current.senderName&&current.senderName!==senderName)throw new Error('Use o seu nome já cadastrado no Protege.');
  return {kind:'contact',payload:sosSettingsSchema.parse({senderName,contacts:[...current.contacts,{id,name,phone,authorizedByUser:true}]})};
 }
 throw new Error('Comando inválido.');
}
export function registrationSummary(draft:RegistrationDraft):string {
 if(draft.kind==='asset')return 'Bem: '+draft.payload.name+' — '+draft.payload.category+' — '+draft.payload.value.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const c=draft.payload.contacts.at(-1)!;
 return 'Contato: '+c.name+' — final '+c.phone.slice(-4)+' (nenhum alerta será enviado agora).';
}
