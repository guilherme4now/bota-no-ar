import { getMonthDays, getMonthMondays } from './scale-monthly';
import { weekDates, type StoredPlan } from './scale-planning';

// The operational view begins at the first effective date of the 5x2 transition.
// This is a display boundary only: never truncate a persisted weekly schedule.
export const SCALE_RESULTS_START = '2026-12-16';
export const SCALE_RESULTS_FIRST_MONTH = SCALE_RESULTS_START.slice(0, 7);

export function savedMonthResults(month: string, plans: StoredPlan[], fromDate?: string) {
  const mondays = getMonthMondays(month);
  const dates = getMonthDays(month).filter(date => !fromDate || date >= fromDate);
  const weeks = mondays.filter(monday => weekDates(monday).some(date => dates.includes(date))).map(monday => {
    const matches = plans.filter(plan => plan.period_start === monday)
      .sort((a, b) => b.version - a.version || b.created_at.localeCompare(a.created_at));
    const plan = matches.find(item => item.status === 'published') ?? matches.find(item => item.status === 'draft') ?? null;
    return { monday, dates: weekDates(monday).filter(date => dates.includes(date)), plan };
  });
  const employees = new Map<string, string>();
  for (const { plan, dates: visibleDates } of weeks) {
    if (!plan) continue;
    const context = plan.summary?.context;
    for (const employee of context?.employees ?? []) {
      if (context?.answers.employee_ids.includes(employee.id) || plan.assignments.some(a => a.employee_id === employee.id && visibleDates.includes(a.date))) employees.set(employee.id, employee.display_name);
    }
    for (const assignment of plan.assignments.filter(a => visibleDates.includes(a.date))) {
      if (!employees.has(assignment.employee_id)) employees.set(assignment.employee_id, `Funcionário ${employees.size + 1}`);
    }
  }
  return { weeks, dates, employees: [...employees.entries()].map(([id, name]) => ({ id, name })),
    published: weeks.filter(w => w.plan?.status === 'published').length,
    drafts: weeks.filter(w => w.plan?.status === 'draft').length,
    missing: weeks.filter(w => !w.plan).length,
  };
}
