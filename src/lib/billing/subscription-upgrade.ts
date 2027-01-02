import { z } from 'zod';
import { intervalSchema } from './commercial-catalog';

const businessModule = z.enum(['scale', 'facil']);
const cents = z.number().int().min(100).max(100_000_000);

export const upgradeSelectionSchema = z.object({
  companyId: z.string().uuid(),
  planId: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  interval: intervalSchema,
  revision: z.number().int().positive(),
  expectedCents: cents,
}).strict();
export type UpgradeSelection = z.infer<typeof upgradeSelectionSchema>;

// No legacy subscription price, browser-provided date or checkout createdAt
// may serve as an entitlement. The service-only RPC must verify the paid order
// and a single unreversed, active enterprise entitlement under a consistent read.
export const upgradeBasisSchema = z.object({
  version: z.literal(1),
  state: z.literal('paid_active_unreversed'),
  orderId: z.string().uuid(),
  companyId: z.string().uuid(),
  purchaserId: z.string().uuid(),
  interval: intervalSchema,
  modules: z.array(businessModule).min(1).max(2),
  paidCents: cents,
  periodStart: z.string().datetime({offset:true}),
  periodEnd: z.string().datetime({offset:true}),
}).strict().refine(b=>new Set(b.modules).size===b.modules.length,'Módulos duplicados.');
export type UpgradeBasis = z.infer<typeof upgradeBasisSchema>;
type Target = { modules: readonly string[]; interval: 'month'|'year'; priceCents: number };

export function isBusinessUpgrade(current: readonly string[], target: readonly string[]) {
  const business = ['scale', 'facil'];
  return current.length > 0 && new Set(current).size === current.length
    && target.length > current.length && new Set(target).size === target.length
    && current.every(m=>business.includes(m) && target.includes(m))
    && target.every(m=>business.includes(m));
}

// Estimate the positive price difference for the exact remaining part of the
// existing period, rounded to the nearest cent (half-up). No refund, credit,
// entitlement mutation, renewal extension or checkout is performed here.
export function calculateUpgradePreview(basis: UpgradeBasis, target: Target, now: number) {
  if (!isBusinessUpgrade(basis.modules,target.modules)) throw new Error('O combo precisa adicionar um módulo empresarial sem remover os atuais.');
  if (basis.interval !== target.interval) throw new Error('A simulação exige o mesmo período da contratação atual.');
  if (!cents.safeParse(target.priceCents).success || !cents.safeParse(basis.paidCents).success) throw new Error('Valor inválido para simulação.');
  const begin = Date.parse(basis.periodStart), end = Date.parse(basis.periodEnd);
  const duration = end - begin;
  const day = 86_400_000;
  const validLength = basis.interval === 'month' ? duration >= 27*day && duration <= 32*day : duration >= 364*day && duration <= 367*day;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || !validLength || now < begin || now >= end) throw new Error('Vigência atual não confirmada.');
  const remaining = end - now;
  const fullDifference = Math.max(0,target.priceCents - basis.paidCents);
  const numerator = BigInt(fullDifference) * BigInt(remaining);
  const denominator = BigInt(duration);
  const estimatedCents = Number((numerator * 2n + denominator) / (denominator * 2n));
  return {
    currentPaidCents: basis.paidCents, targetPeriodCents: target.priceCents, estimatedCents,
    periodEnd: basis.periodEnd, remainingPercent: Math.round(1000*remaining/duration)/10,
    quotedAt: new Date(now).toISOString(), chargeable: false as const,
  };
}
export type UpgradePreview = ReturnType<typeof calculateUpgradePreview>;
export type UpgradeResponse = {ok:true;preview:UpgradePreview} | {ok:false;message:string};
