import type { PlanAssignment } from '@/lib/scale-planning';
import { plannedShiftTimes } from '@/lib/scale/shift-times';

export default function ScaleShiftTimes({ assignment, timezone }: { assignment: PlanAssignment; timezone: string }) {
  const times = plannedShiftTimes(assignment, timezone);
  if (!times) return <span className="text-xs">Horário indisponível</span>;
  return <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 text-[11px] tabular-nums leading-tight" aria-label="Horários planejados">
    <span>Entrada</span><strong>{times.entry}</strong>
    <span>Refeição{times.estimated ? '*' : ''}</span><strong>{times.mealOut}</strong>
    <span>Retorno{times.estimated ? '*' : ''}</span><strong>{times.mealReturn}</strong>
    <span>Saída</span><strong>{times.exit}</strong>
  </div>;
}
