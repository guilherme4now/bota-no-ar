import type { BillingInterval, PublicCommercialPlan } from './commercial-catalog';

export type CommercialFocus = 'scale' | 'facil';
type ModuleKey = PublicCommercialPlan['modules'][number];

export function commercialFocus(section: unknown): CommercialFocus | null {
  return section === 'scale' || section === 'facil' ? section : null;
}

export function hasModuleAccess(enabled: readonly string[], module: CommercialFocus) {
  return enabled.includes(module) || (module === 'facil' && enabled.includes('nfse'));
}

function overlaps(plan: PublicCommercialPlan, enabled: readonly string[]) {
  return plan.modules.some(module => enabled.includes(module) || (module === 'facil' && enabled.includes('nfse')));
}

// Only use the server-published catalog. Never invent a bundle, price, promotion,
// proration or value for existing entitlements.
export function contextualPlans(plans: readonly PublicCommercialPlan[], target: CommercialFocus, enabled: readonly string[]) {
  if (hasModuleAccess(enabled, target)) return [];
  const candidates = plans.filter(plan => plan.modules.includes(target));
  return candidates.filter(plan => plan.monthly !== null || plan.annual !== null);
}

export function rankContextualPlans(plans: readonly PublicCommercialPlan[], target: CommercialFocus, enabled: readonly string[], interval: BillingInterval) {
  const companion: CommercialFocus = target === 'scale' ? 'facil' : 'scale';
  const existingBusiness = (['scale', 'facil'] as const).filter(module => hasModuleAccess(enabled, module));
  const compatible = (modules: readonly ModuleKey[]) => existingBusiness.every(module => modules.includes(module));
  const rank = (plan: PublicCommercialPlan) => {
    if (plan.modules.length === 1) return 0; // add only the requested module
    if (plan.modules.includes(companion) && compatible(plan.modules)) return 1; // business combination
    return 2;
  };
  const price = (plan: PublicCommercialPlan) => (interval === 'month' ? plan.monthly : plan.annual)?.priceCents ?? Infinity;
  return contextualPlans(plans, target, enabled)
    .filter(plan => Number.isFinite(price(plan)))
    .sort((a,b) => rank(a)-rank(b) || a.modules.length-b.modules.length || price(a)-price(b) || a.key.localeCompare(b.key));
}

// A full-period checkout is not a prorated upgrade. Do not offer a new
// contextual purchase for a package containing access a client already has.
export function contextualCheckoutAllowed(plan: PublicCommercialPlan, target: CommercialFocus, enabled: readonly string[], canManage: boolean) {
  return canManage && plan.modules.includes(target) && !hasModuleAccess(enabled, target) && !overlaps(plan, enabled);
}

export function contextualPlanKind(plan: PublicCommercialPlan, enabled: readonly string[]) {
  if (overlaps(plan, enabled)) return 'comparison' as const;
  return plan.modules.length === 1 ? 'addition' as const : 'bundle' as const;
}

// Compare actual published prices for the same period, including current automatic
// campaigns. Not a discount against the customer's existing contract.
export function publishedBundleSavings(plan: PublicCommercialPlan, plans: readonly PublicCommercialPlan[], interval: BillingInterval) {
  const offer = (p: PublicCommercialPlan) => interval === 'month' ? p.monthly : p.annual;
  const packagePrice = offer(plan)?.priceCents;
  if (plan.modules.length < 2 || packagePrice == null) return null;
  let separatePrice = 0;
  for (const module of plan.modules) {
    const prices = plans.filter(p => p.modules.length === 1 && p.modules[0] === module).map(p => offer(p)?.priceCents).filter((n): n is number => n != null);
    if (!prices.length) return null;
    separatePrice += Math.min(...prices);
  }
  return separatePrice > packagePrice ? separatePrice - packagePrice : null;
}
