import { z } from 'zod';
export const checkinMinutes=[15,30,60,120,240,480] as const;
export const startCheckinSchema=z.object({contactId:z.string().uuid(),minutes:z.number().int().refine(n=>(checkinMinutes as readonly number[]).includes(n)),confirmed:z.literal(true)}).strict();
export type StartCheckin=z.infer<typeof startCheckinSchema>;
export const checkinStatusSchema=z.enum(['waiting','arrived','cancelled','reserved','accepted','rejected','unconfirmed','expired']);
export type CheckinStatus=z.infer<typeof checkinStatusSchema>;
export interface Checkin{ id:string; contact_id:string; due_at:string; status:CheckinStatus; }
export const checkinLabels:Record<CheckinStatus,string>={waiting:'Aguardando confirmação',arrived:'Chegada confirmada',cancelled:'Cancelado',reserved:'Aviso reservado; resultado não confirmado',accepted:'Aviso aceito pelo provedor — entrega não confirmada',rejected:'Aviso rejeitado',unconfirmed:'Resultado incerto',expired:'Prazo de envio expirado sem confirmação'};
export function checkinNotice(sender:string):string{return `Atentaí Protege — ${sender} não confirmou a chegada no horário combinado. Isso não comprova uma emergência. Tente entrar em contato diretamente.`;}
export function arrivedLink(phone:string,sender:string):string{return `https://wa.me/${phone}?text=${encodeURIComponent('Atentaí Protege — '+sender+' confirmou que chegou bem.')}`;}
