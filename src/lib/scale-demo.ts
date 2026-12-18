import { setupAnswersSchema } from './scale-setup';
import type { PlanningContext } from './scale-planning';

export function createScaleDemoContext(): PlanningContext {
  const morning = 'aaaa1111-1111-4111-8111-111111111111';
  const afternoon = 'bbbb2222-2222-4222-8222-222222222222';
  const ana = '11111111-1111-4111-8111-111111111111';
  const bruno = '22222222-2222-4222-8222-222222222222';
  const days = [0, 1, 2, 3, 4];
  return {
    answers: setupAnswersSchema.parse({
      model: '5x2', daily_minutes: 504, weekly_minutes: 2520,
      operating_days: days, sectors: ['Atendimento'],
      shifts: [
        { id: morning, name: 'Manhã', sector: 'Atendimento', start: '08:00', end: '17:24', pause: 60 },
        { id: afternoon, name: 'Tarde', sector: 'Atendimento', start: '12:00', end: '21:24', pause: 60 },
      ],
      employee_ids: [ana, bruno], employee_shifts: { [ana]: [morning], [bruno]: [afternoon] },
      coverage: days.flatMap(day => [morning, afternoon].map(shift_id => ({ day, shift_id, minimum: 1, ideal: 1 }))),
    }),
    employees: [{ id: ana, display_name: 'Ana (exemplo)', active: true }, { id: bruno, display_name: 'Bruno (exemplo)', active: true }],
    existing: [], availability: [], absences: [], vacations: [], timezone: 'America/Sao_Paulo',
    setup_version: 1, rules: { daily: 504, weekly: 2520, rest: 660, pause: 60, weeklyRest: 1440, restDay: 'flexible' },
  };
}
