/** Browser-only onboarding hints, never an entitlement or authorization source. */
export const ONBOARDING_PLANS = ['wallet', 'scale', 'protege', 'combo', 'combo_total'] as const;
export type OnboardingPlan = typeof ONBOARDING_PLANS[number];
export type OnboardingDraft = { plan: OnboardingPlan | null; displayName: string; companyName: string; unitName: string };

export function validOnboardingPlan(value: unknown): OnboardingPlan | null {
  return ONBOARDING_PLANS.includes(value as OnboardingPlan) ? value as OnboardingPlan : null;
}
const draftKey = (userId: string) => `atentai:onboarding:${userId}`;
const viewKey = (userId: string) => `atentai:post-onboarding:${userId}`;

export function readOnboardingDraft(storage: Storage, userId: string, hint: unknown): OnboardingDraft {
  const empty = { plan: validOnboardingPlan(hint), displayName: '', companyName: '', unitName: '' };
  try {
    const raw = storage.getItem(draftKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;
    return { plan: validOnboardingPlan(parsed.plan), displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '', companyName: typeof parsed.companyName === 'string' ? parsed.companyName : '', unitName: typeof parsed.unitName === 'string' ? parsed.unitName : '' };
  } catch { return empty; }
}
export function writeOnboardingDraft(storage: Storage, userId: string, draft: OnboardingDraft) {
  try { storage.setItem(draftKey(userId), JSON.stringify(draft)); } catch { /* storage is optional */ }
}
export function clearOnboardingDraft(storage: Storage, userId: string) {
  try { storage.removeItem(draftKey(userId)); } catch { /* storage is optional */ }
}
export function rememberOnboardingView(storage: Storage, userId: string, view: string) {
  try { if (['scale', 'bolso', 'home'].includes(view)) storage.setItem(viewKey(userId), view); } catch { /* storage is optional */ }
}
export function takeOnboardingView(storage: Storage, userId: string): string | null {
  try {
    const view = storage.getItem(viewKey(userId));
    storage.removeItem(viewKey(userId));
    return view && ['scale', 'bolso', 'home'].includes(view) ? view : null;
  } catch { return null; }
}
