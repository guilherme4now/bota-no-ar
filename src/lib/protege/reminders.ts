import { daysBetween, type CentralAsset, type CentralRecord } from './central';

export type ReminderCounts = { insurance:number; warranty:number; payments:number };
export function brazilDate(now = new Date()):string {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=(type:string)=>parts.find(p=>p.type===type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
function validDate(date:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
}
function atMilestone(today:string,date:string,milestones:number[]):boolean {
  return validDate(date)&&milestones.includes(daysBetween(today,date));
}
/** Only actionable milestones; overdue notices occur once (day after), not every day. */
export function reminderCounts(records:CentralRecord[],assets:CentralAsset[],today:string):ReminderCounts {
  const counts:ReminderCounts={insurance:0,warranty:0,payments:0};
  if(!validDate(today))return counts;
  for(const r of records){
    if(r.kind==='policy'&&validDate(r.details.start)&&r.details.start<=today&&atMilestone(today,r.details.end,[r.details.alertDays,7,1,0,-1].filter(d=>d<=r.details.alertDays)))counts.insurance++;
    if(r.kind==='payment'&&!r.details.paidAt&&atMilestone(today,r.details.due,[7,1,0,-1]))counts.payments++;
  }
  for(const a of assets)if(a.warrantyEnd&&atMilestone(today,a.warrantyEnd,[30,7,1,0,-1]))counts.warranty++;
  return counts;
}
export const hasReminders=(c:ReminderCounts)=>c.insurance+c.warranty+c.payments>0;
// No names, policy numbers, amounts, addresses, GPS or documents in WhatsApp.
export function reminderText():string {
  return 'Atentaí Protege: há um lembrete de vencimento na sua central de proteção. Abra o Atentaí para consultar os detalhes. Você pode desativar os lembretes na aba WhatsApp do Protege.';
}
