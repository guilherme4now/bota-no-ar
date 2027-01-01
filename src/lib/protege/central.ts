import { z } from 'zod';
/** Central de proteção: seguros, pagamentos, sinistros e propostas (dados informados pelo usuário). */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.');
const optDate = z.union([date, z.literal('')]).default('');
const amount = z.number().finite().min(0).max(100000000);
const text = (max:number) => z.string().trim().max(max).default('');
export const policyTypes = ['Residencial','Imobiliário','Automotivo','Empresarial','Vida','Saúde','Odontológico','Equipamentos','Eletrônicos','Transporte/Cargas','Rural','Viagem','Responsabilidade civil','Outro'] as const;
export const policySchema = z.object({
  type: z.enum(policyTypes), insurer: z.string().trim().min(2,'Informe a seguradora.').max(100), number: text(60),
  holder: text(100), start: date, end: date, premium: amount, insuredValue: amount, deductible: amount.default(0),
  coverages: text(1500), exclusions: text(1500), beneficiaries: text(500), alertDays: z.number().int().min(1).max(180).default(30),
}).strict().refine(p => p.end >= p.start, {message:'O fim da vigência deve ser depois do início.', path:['end']});
export const paymentSchema = z.object({
  description: z.string().trim().min(2,'Informe a descrição.').max(120), category: z.enum(['Seguro','IPVA','Licenciamento','IPTU','Manutenção','Garantia','Outro']),
  due: date, amount: amount.refine(v => v > 0, 'Informe um valor maior que zero.'), paidAt: optDate, policyId: z.union([z.string().uuid(), z.literal('')]).default(''),
}).strict();
export const claimStatuses = ['Aberto','Em análise','Aguardando documentos','Aprovado','Negado','Pago','Encerrado'] as const;
export const claimSchema = z.object({
  title: z.string().trim().min(2,'Descreva o ocorrido.').max(120), kind: z.enum(['Acidente','Roubo/Furto','Dano','Saúde','Outro']), occurredAt: date,
  status: z.enum(claimStatuses), protocol: text(60), deadline: optDate, contact: text(200), requested: amount.default(0), notes: text(2000),
  policyId: z.union([z.string().uuid(), z.literal('')]).default(''),
}).strict();
export const quoteSchema = z.object({
  insurer: z.string().trim().min(2,'Informe a seguradora.').max(100), type: z.enum(policyTypes), premium: amount, deductible: amount.default(0),
  insuredValue: amount.default(0), coverages: text(1500), exclusions: text(1500), assistances: text(800), validUntil: optDate,
}).strict();
export const recordSchemas = { policy: policySchema, payment: paymentSchema, claim: claimSchema, quote: quoteSchema } as const;
export type RecordKind = keyof typeof recordSchemas;
export type PolicyDetails = z.infer<typeof policySchema>;
export type PaymentDetails = z.infer<typeof paymentSchema>;
export type ClaimDetails = z.infer<typeof claimSchema>;
export type QuoteDetails = z.infer<typeof quoteSchema>;
export type CentralRecord =
  | {id:string; kind:'policy'; assetId:string|null; details:PolicyDetails; updatedAt:string}
  | {id:string; kind:'payment'; assetId:string|null; details:PaymentDetails; updatedAt:string}
  | {id:string; kind:'claim'; assetId:string|null; details:ClaimDetails; updatedAt:string}
  | {id:string; kind:'quote'; assetId:string|null; details:QuoteDetails; updatedAt:string};
export interface CentralEvent {id:string; kind:string; action:'created'|'updated'|'deleted'; created_at:string}
export interface CentralAsset {id:string; name:string; value:number; warrantyEnd?:string|undefined; hasReceipt:boolean}

const DAY = 86_400_000;
export const daysBetween = (from:string, to:string):number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
export const todayISO = (now = new Date()):string => new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,10);

export type AlertLevel = 'alta'|'media'|'baixa';
export interface CentralAlert {id:string; level:AlertLevel; title:string; detail:string; date?:string}
const policies = (r:CentralRecord[]) => r.filter((x):x is Extract<CentralRecord,{kind:'policy'}> => x.kind==='policy');
const payments = (r:CentralRecord[]) => r.filter((x):x is Extract<CentralRecord,{kind:'payment'}> => x.kind==='payment');

/** Alertas preventivos com prioridade. Só usa dados cadastrados; nunca presume cobertura. */
export function computeAlerts(records:CentralRecord[], assets:CentralAsset[], today:string):CentralAlert[] {
  const out:CentralAlert[] = [];
  for (const p of policies(records)) {
    const left = daysBetween(today, p.details.end);
    if (left < 0) out.push({id:`exp-${p.id}`, level:'alta', title:`Seguro vencido: ${p.details.type} · ${p.details.insurer}`, detail:`Venceu há ${-left} dia(s). Confirme a renovação com a seguradora.`, date:p.details.end});
    else if (p.details.start <= today && left <= p.details.alertDays) out.push({id:`soon-${p.id}`, level:left<=7?'alta':'media', title:`Renovação próxima: ${p.details.type} · ${p.details.insurer}`, detail:`Vence em ${left} dia(s).`, date:p.details.end});
  }
  for (const pay of payments(records)) {
    if (pay.details.paidAt) continue;
    const left = daysBetween(today, pay.details.due);
    if (left < 0) out.push({id:`late-${pay.id}`, level:'alta', title:`Pagamento atrasado: ${pay.details.description}`, detail:`Venceu há ${-left} dia(s).`, date:pay.details.due});
    else if (left <= 7) out.push({id:`due-${pay.id}`, level:'media', title:`Pagamento próximo: ${pay.details.description}`, detail:`Vence em ${left} dia(s).`, date:pay.details.due});
  }
  const active = policies(records).filter(p => p.details.start <= today && daysBetween(today, p.details.end) >= 0);
  for (const a of assets) {
    if (!active.some(p => p.assetId === a.id)) out.push({id:`nocover-${a.id}`, level:a.value>=10000?'media':'baixa', title:`Bem sem seguro cadastrado: ${a.name}`, detail:'Nenhuma apólice vigente vinculada. Avalie se faz sentido proteger.'});
    if (!a.hasReceipt) out.push({id:`nodoc-${a.id}`, level:'baixa', title:`Documento ausente: ${a.name}`, detail:'Guarde a nota fiscal no cofre.'});
    if (a.warrantyEnd) { const left = daysBetween(today, a.warrantyEnd); if (left >= 0 && left <= 30) out.push({id:`warr-${a.id}`, level:'media', title:`Garantia terminando: ${a.name}`, detail:`Termina em ${left} dia(s).`, date:a.warrantyEnd}); }
  }
  // Possível duplicidade: duas apólices vigentes do mesmo tipo no mesmo bem com vigências sobrepostas.
  for (let i=0;i<active.length;i++) for (let j=i+1;j<active.length;j++) {
    const a=active[i]!, b=active[j]!;
    if (a.assetId && a.assetId===b.assetId && a.details.type===b.details.type && a.details.start<=b.details.end && b.details.start<=a.details.end)
      out.push({id:`dup-${a.id}-${b.id}`, level:'media', title:`Possível cobertura duplicada: ${a.details.type}`, detail:`${a.details.insurer} e ${b.details.insurer} cobrem o mesmo bem no mesmo período. Revise as apólices.`});
  }
  const rank = {alta:0, media:1, baixa:2};
  return out.sort((x,y) => rank[x.level]-rank[y.level] || (x.date??'9').localeCompare(y.date??'9'));
}

export interface CentralSummary {activePolicies:number; expiring:number; expired:number; insuredTotal:number; upcomingPayments:number; overduePayments:number; monthSpend:number; yearSpend:number; openClaims:number}
export function summarize(records:CentralRecord[], today:string):CentralSummary {
  const ps = policies(records), pays = payments(records);
  const active = ps.filter(p => daysBetween(today,p.details.end) >= 0 && p.details.start <= today);
  const month = today.slice(0,7), year = today.slice(0,4);
  const spent = (prefix:string) => pays.filter(p => p.details.paidAt.startsWith(prefix)).reduce((n,p) => n+p.details.amount, 0);
  return {
    activePolicies: active.length,
    expiring: ps.filter(p => { const d=daysBetween(today,p.details.end); return p.details.start <= today && d>=0 && d<=p.details.alertDays; }).length,
    expired: ps.filter(p => daysBetween(today,p.details.end) < 0).length,
    insuredTotal: active.reduce((n,p) => n+p.details.insuredValue, 0),
    upcomingPayments: pays.filter(p => !p.details.paidAt && daysBetween(today,p.details.due) >= 0 && daysBetween(today,p.details.due) <= 30).length,
    overduePayments: pays.filter(p => !p.details.paidAt && daysBetween(today,p.details.due) < 0).length,
    monthSpend: spent(month), yearSpend: spent(year),
    openClaims: records.filter(r => r.kind==='claim' && !['Pago','Encerrado','Negado'].includes(r.details.status)).length,
  };
}

export interface CalendarItem {date:string; label:string; kind:'Vigência'|'Pagamento'|'Garantia'|'Sinistro'|'Proposta'}
export function calendarItems(records:CentralRecord[], assets:CentralAsset[]):CalendarItem[] {
  const items:CalendarItem[] = [];
  for (const r of records) {
    if (r.kind==='policy') items.push({date:r.details.end, label:`Fim da vigência · ${r.details.type} (${r.details.insurer})`, kind:'Vigência'});
    if (r.kind==='payment' && !r.details.paidAt) items.push({date:r.details.due, label:`${r.details.description}`, kind:'Pagamento'});
    if (r.kind==='claim' && r.details.deadline) items.push({date:r.details.deadline, label:`Prazo do sinistro · ${r.details.title}`, kind:'Sinistro'});
    if (r.kind==='quote' && r.details.validUntil) items.push({date:r.details.validUntil, label:`Validade da proposta · ${r.details.insurer}`, kind:'Proposta'});
  }
  for (const a of assets) if (a.warrantyEnd) items.push({date:a.warrantyEnd, label:`Fim da garantia · ${a.name}`, kind:'Garantia'});
  return items.sort((a,b) => a.date.localeCompare(b.date));
}

const csvCell = (v:unknown):string => { const s = String(v ?? ''); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return `"${safe.replace(/"/g,'""')}"`; };
/** CSV com separador ";" (abre direto no Excel em português) e proteção contra fórmulas. */
export function toCSV(rows:Record<string,unknown>[]):string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]!);
  return '\uFEFF' + [headers.map(csvCell).join(';'), ...rows.map(r => headers.map(h => csvCell(r[h])).join(';'))].join('\r\n');
}
