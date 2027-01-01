import { z } from 'zod';
import { commercialSelectionSchema, moduleKeys } from './commercial-catalog';

export const mpModeSchema = z.enum(['test','live']);
export type MpMode = z.infer<typeof mpModeSchema>;
export const tokenPacks = {
  starter: { name: 'Pacote Inicial · 50.000 tokens IA', tokens: 50_000, priceCents: 1900 },
  pro: { name: 'Pacote Profissional · 500.000 tokens IA', tokens: 500_000, priceCents: 8900 },
  business: { name: 'Pacote Empresarial · 5.000.000 tokens IA', tokens: 5_000_000, priceCents: 44900 },
  enterprise: { name: 'Pacote Corporativo · 50.000.000 tokens IA', tokens: 50_000_000, priceCents: 349900 },
} as const;
const uuid=z.string().uuid();
const cents=z.number().int().min(100).max(100_000_000);
const subscriptionSelection=commercialSelectionSchema.extend({kind:z.literal('subscription'),requestId:uuid,companyId:uuid.optional()});
const tokenSelection=z.object({kind:z.literal('token_pack'),requestId:uuid,packId:z.enum(['starter','pro','business','enterprise']),expectedCents:cents,couponCode:z.string().trim().min(1).max(40).optional()}).strict();
export const mpSelectionSchema=z.discriminatedUnion('kind',[subscriptionSelection,tokenSelection]);
export type MpSelection=z.infer<typeof mpSelectionSchema>;
const providerId=z.string().regex(/^ORD[A-Z0-9]{10,61}$/);
export const mpOrderIdSchema=providerId;
const statuses=['reserved','pending','paid','failed','canceled','expired','refunded','review','test_paid'] as const;
export const orderStatusSchema=z.enum(statuses);
export const mpSnapshotSchema=z.object({
  kind:z.enum(['subscription','token_pack']), itemId:z.string().min(1).max(40),
  title:z.string().min(1).max(180), amountCents:cents, currency:z.literal('BRL'),
  interval:z.enum(['month','year']).nullable(), tokens:z.number().int().nonnegative(),
  modules:z.array(z.enum(moduleKeys)), companyId:uuid.nullable(), revision:z.number().int().positive().nullable(),
  campaignId:uuid.nullable(), maxUses:z.number().int().positive().nullable(), couponCode:z.string().max(40).nullable(),
  tokenCouponId:uuid.nullable(),
}).strict();
export type MpSnapshot=z.infer<typeof mpSnapshotSchema>;
export const storedMpOrderSchema=z.object({
  id:uuid,userId:uuid,mode:mpModeSchema,snapshot:mpSnapshotSchema,
  payerEmail:z.string().email(),sellerId:z.string().regex(/^\d+$/),
  status:orderStatusSchema,providerId:providerId.nullable(),checkoutUrl:z.string().nullable(),
  createdAt:z.string().datetime({offset:true}),
});
export type StoredMpOrder=z.infer<typeof storedMpOrderSchema>;
export type MpCheckoutStatus=z.infer<typeof orderStatusSchema>;
export const publicOrderSchema=z.object({
  id:uuid, kind:z.enum(['subscription','token_pack']), title:z.string(),
  amountCents:cents, mode:mpModeSchema, status:orderStatusSchema,
  createdAt:z.string().datetime({offset:true}), canVerify:z.boolean(),
  interval:z.enum(['month','year']).nullable(), companyId:uuid.nullable(),
});
export type PublicMpOrder=z.infer<typeof publicOrderSchema>;

export function brlDecimal(value:number):string {
  if(!Number.isSafeInteger(value)||value<0||value>100_000_000)throw new Error('Valor inválido.');
  return `${Math.floor(value/100)}.${String(value%100).padStart(2,'0')}`;
}
export function parseBrlDecimal(value:unknown):number|null {
  // Orders API uses decimal strings; reject coercion, rounding, scientific notation and excess precision.
  if(typeof value!=='string'||!/^\d{1,9}(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,fraction='']=value.split('.');
  const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(amount)&&amount<=100_000_000?amount:null;
}
export function validCheckoutUrl(value:unknown,id:string):value is string {
  if(typeof value!=='string'||!providerId.safeParse(id).success)return false;
  try{
    const u=new URL(value);
    return u.protocol==='https:'&&u.hostname==='www.mercadopago.com.br'&&u.port===''&&!u.username&&!u.password
      &&u.pathname==='/checkout/v1/redirect'&&u.searchParams.getAll('order_id').length===1&&u.searchParams.get('order_id')===id;
  }catch{return false;}
}
export function tokenDiscountCents(base:number,discount:number) {
  if(!Number.isFinite(discount)||discount<=0||discount>90)throw new Error('Cupom inválido.');
  return Math.max(100,Math.round(base*(100-discount)/100));
}
export function checkoutPublicRow(row:StoredMpOrder):PublicMpOrder {
  return {id:row.id,kind:row.snapshot.kind,title:row.snapshot.title,amountCents:row.snapshot.amountCents,mode:row.mode,status:row.status,createdAt:row.createdAt,
    interval:row.snapshot.interval,companyId:row.snapshot.companyId,canVerify:row.providerId!==null};
}
