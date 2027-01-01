import { z } from 'zod';

const safeName = z.string().trim().min(2).max(60).regex(/^[\p{L}\p{M}\p{N} .'-]+$/u, 'Use um nome simples.');
export const sosContactSchema = z.object({
  id: z.string().uuid(),
  name: safeName,
  phone: z.string().regex(/^55[1-9]\d{9,10}$/, 'Informe telefone brasileiro com DDD.'),
  authorizedByUser: z.literal(true),
}).strict();
export const sosSettingsSchema = z.object({
  senderName: z.union([safeName, z.literal('')]),
  contacts: z.array(sosContactSchema).max(5),
}).strict().superRefine((value, ctx) => {
  if (value.contacts.length && !value.senderName) ctx.addIssue({ code:'custom', path:['senderName'], message:'Informe seu nome.' });
  if (new Set(value.contacts.map(c=>c.id)).size !== value.contacts.length ||
      new Set(value.contacts.map(c=>c.phone)).size !== value.contacts.length) {
    ctx.addIssue({code:'custom',path:['contacts'],message:'Não cadastre contatos repetidos.'});
  }
});
export type SosSettings = z.infer<typeof sosSettingsSchema>;
export const emptySosSettings: SosSettings = { senderName:'', contacts:[] };

export const sosLocationSchema = z.object({
  latitude:z.number().finite().min(-90).max(90),
  longitude:z.number().finite().min(-180).max(180),
  accuracy:z.number().finite().min(0),
  capturedAt:z.number().int().positive(),
}).strict();
export type SosLocation = z.infer<typeof sosLocationSchema>;
export const SOS_LOCATION_MAX_AGE = 120_000;
export function isFreshLocation(location:SosLocation, now=Date.now()):boolean {
  return location.capturedAt <= now + 5_000 && now - location.capturedAt <= SOS_LOCATION_MAX_AGE;
}
export const sosRequestSchema = z.object({
  requestId:z.string().uuid(),
  contacts:z.array(z.string().uuid()).min(1).max(3).refine(ids=>new Set(ids).size===ids.length),
  confirmed:z.literal(true),
  location:sosLocationSchema.nullable(),
}).strict();
export type SosRequest = z.infer<typeof sosRequestSchema>;
export const sosRecipientSchema = z.object({
  contactId:z.string().uuid(),
  name:safeName,
  maskedPhone:z.string().max(25),
  status:z.enum(['reserved','accepted','rejected','unconfirmed']),
  providerMessageId:z.string().max(200).nullable().default(null),
}).strict();
export const sosHistorySchema = z.object({
  requestId:z.string().uuid(),
  createdAt:z.string(),
  hasLocation:z.boolean(),
  recipients:z.array(sosRecipientSchema).max(3),
}).strict();
export type SosHistory = z.infer<typeof sosHistorySchema>;
export type SosRecipient = z.infer<typeof sosRecipientSchema>;
export type SosStatus = { automaticAvailable:boolean; historyAvailable:boolean; history:SosHistory[] };

export function normalizeSosPhone(raw:string):string {
  const digits=raw.replace(/\D/g,'');
  const phone=digits.length===10||digits.length===11?`55${digits}`:digits;
  if(!/^55[1-9]\d{9,10}$/.test(phone)) throw new Error('Informe um número brasileiro com DDD.');
  return phone;
}
export function selectSosContacts(settings:SosSettings,ids:readonly string[]) {
  if(!settings.senderName || !ids.length || ids.length>3 || new Set(ids).size!==ids.length) throw new Error('Selecione de um a três contatos autorizados.');
  return ids.map(id=>{
    const contact=settings.contacts.find(c=>c.id===id && c.authorizedByUser);
    if(!contact) throw new Error('Contato não cadastrado ou removido. Atualize a lista.');
    return contact;
  });
}
export function sosMessage(sender:string,location:SosLocation|null):string {
  const base=`SOS — Pedido de ajuda de ${sender}. Este alerta foi solicitado no Atentaí Protege. Por favor, tente entrar em contato.`;
  return location ? `${base}\nLocalização pontual (precisão aproximada: ${Math.ceil(location.accuracy)} m): https://www.google.com/maps?q=${location.latitude},${location.longitude}` : base;
}
export function manualSosLink(phone:string,sender:string,location:SosLocation|null):string {
  return `https://wa.me/${normalizeSosPhone(phone)}?text=${encodeURIComponent(sosMessage(sender,location))}`;
}
export const sosRecipientLabel:Record<SosRecipient['status'],string>={
  reserved:'Reservado; envio não confirmado',
  accepted:'Aceito pelo provedor; entrega não confirmada',
  rejected:'Recusado pelo provedor',
  unconfirmed:'Resultado incerto; não reenviar automaticamente',
};
