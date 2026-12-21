import { describe, expect, it } from 'vitest';
import { monthlyCommitSteps, publicationCompatibilityIssues } from '../lib/scale-publication';
import { setupAnswersSchema } from '../lib/scale-setup';
import { makeAssignment, type PlanningContext, type StoredPlan } from '../lib/scale-planning';

const employee = '11111111-1111-4111-8111-111111111111';
const template = { id: '22222222-2222-4222-8222-222222222222', name: 'Dia', sector: 'Geral', start: '08:00', end: '17:00', pause: 60 };
const row = makeAssignment(employee, template, '2026-11-23', 'America/Sao_Paulo');
function published(): StoredPlan {
  return { id: 'saved', period_start: '2026-11-23', status: 'published', assignments: [row], version: 2, setup_version: 1, created_at: '', summary: { assignments: [row], issues: [], coverage: [], preferences: [], total_minutes: 480, coverage_percent: 100 } };
}
describe('Unchanged publication contract and monthly recovery', () => {
  it('skips an identical published week while keeping the next week pending', () => {
    const steps = monthlyCommitSteps(['2026-11-23', '2026-11-30'], [row], [published()]);
    expect(steps.map(step => step.skip)).toEqual([true, false]);
    expect(steps[1]?.weekIndex).toBe(1);
  });
  it('refuses a different published week before making any monthly writes', () => {
    expect(() => monthlyCommitSteps(['2026-11-23'], [{ ...row, break_minutes: 30 }], [published()])).toThrow('já está publicada');
  });
  it('reuses draft identity and version instead of creating duplicate proposals', () => {
    const steps = monthlyCommitSteps(['2026-11-23'], [row], [{ ...published(), status: 'draft' }]);
    expect(steps[0]).toMatchObject({ planId: 'saved', version: 2, skip: false });
  });
  it('refuses ambiguous drafts or mixed active published/draft records before any monthly write', () => {
    const draft = { ...published(), status: 'draft' as const };
    expect(() => monthlyCommitSteps(['2026-11-23'], [row], [draft, { ...draft, id: 'other' }])).toThrow('duplicidade');
    expect(() => monthlyCommitSteps(['2026-11-23'], [row], [published(), { ...draft, id: 'other' }])).toThrow('duplicidade');
  });
  it('does not offer a four-day preview as publishable when the current unit contract requires five', () => {
    const context: PlanningContext = { answers: setupAnswersSchema.parse({ employee_ids: [employee] }), employees: [{ id: employee, display_name: 'Teste', active: true }], existing: [], availability: [], absences: [], timezone: 'America/Sao_Paulo', setup_version: 1, rules: { daily: 480, weekly: 2400, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' } };
    expect(publicationCompatibilityIssues([row], '2026-11-23', context)[0]).toContain('aceita 5 dia(s)');
  });
});