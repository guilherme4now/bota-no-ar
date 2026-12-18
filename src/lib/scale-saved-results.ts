import { getMonthDays, getMonthMondays } from './scale-monthly';
import { weekDates, type StoredPlan } from './scale-planning';

export function savedMonthResults(month: string, plans: StoredPlan[]) {
  const mondays = getMonthMondays(month);
  const dates = getMonthDays(month);
  const weeks = mondays.map(monday => {
    const matches = plans.filter(plan => plan.period_start === monday)
      .sort((a, b) => b.version - a.version || b.created_at.localeCompare(a.created_at));
    const plan = matches.find(item => item.status === 'published') ?? matches.find(item => item.status === 'draft') ?? null;
    return { monday, dates: weekDates(monday).filter(date => dates.includes(date)), plan };
  });
  const employees = new Map<string, string>();
  for (const { plan } of weeks) {
    if (!plan) continue;
    const context = plan.summary?.context;
    for (const employee of context?.employees ?? []) {
      if (context?.answers.employee_ids.includes(employee.id) || plan.assignments.some(a => a.employee_id === employee.id)) employees.set(employee.id, employee.display_name);
    }
    for (const assignment of plan.assignments) {
      if (!employees.has(assignment.employee_id)) employees.set(assignment.employee_id, `Funcionário ${employees.size + 1}`);
    }
  }
  return { weeks, dates, employees: [...employees.entries()].map(([id, name]) => ({ id, name })),
    published: weeks.filter(w => w.plan?.status === 'published').length,
    drafts: weeks.filter(w => w.plan?.status === 'draft').length,
    missing: weeks.filter(w => !w.plan).length,
  };
}
