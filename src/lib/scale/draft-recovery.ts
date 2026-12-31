import { z } from 'zod';
import { assignmentSchema, type PlanAssignment } from '../scale-planning';
import type { MonthlyPlanBaseline } from '../scale-publication';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const draftSchema = z.object({
  schema: z.literal(1),
  mode: z.enum(['week','month']),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  monday: date,
  setupVersion: z.number().int().nonnegative(),
  baseline: z.record(date, z.object({id:z.string(),version:z.number().int().nonnegative()}).nullable()),
  assignments: z.array(assignmentSchema).max(12000),
  savedAt: z.number().finite(),
});
export interface LocalScaleDraft {
  schema: 1;
  mode: 'week'|'month';
  month: string;
  monday: string;
  setupVersion: number;
  baseline: MonthlyPlanBaseline;
  assignments: PlanAssignment[];
  savedAt: number;
}
export function scaleDraftKey(userId: string | undefined, companyId: string, unitId: string) {
  return userId && companyId && unitId ? ['atentai:scale:recover:v1',userId,companyId,unitId].map(encodeURIComponent).join(':') : null;
}
export function readScaleDraft(key: string | null): LocalScaleDraft | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}
export function writeScaleDraft(key: string | null, draft: LocalScaleDraft): boolean {
  if (!key) return false;
  try { localStorage.setItem(key, JSON.stringify(draft)); return true; }
  catch { return false; }
}
export function clearScaleDraft(key: string | null, savedAt?: number) {
  if (!key) return;
  try { if (savedAt === undefined || readScaleDraft(key)?.savedAt === savedAt) localStorage.removeItem(key); }
  catch { /* Never claim a server save failed because browser storage is unavailable. */ }
}
