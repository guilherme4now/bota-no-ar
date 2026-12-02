import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS, type SetupAnswers } from '@/lib/scale-setup';
import type { CoverageRow } from '@/lib/scale-planning';

export interface ScaleCoverageMatrixProps {
  shifts: SetupAnswers['shifts'];
  operatingDays: number[];
  coverage: CoverageRow[];
  onChange: (next: CoverageRow[]) => void;
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export default function ScaleCoverageMatrix({
  shifts,
  operatingDays,
  coverage,
  onChange,
}: ScaleCoverageMatrixProps) {
  const days = [...operatingDays].sort((a, b) => a - b);

  function getCell(shiftId: string, day: number): CoverageRow {
    return (
      coverage.find((r) => r.shift_id === shiftId && r.day === day) || {
        day,
        shift_id: shiftId,
        minimum: 1,
        ideal: 1,
      }
    );
  }

  function buildFullGrid(
    transform: (shiftId: string, day: number, current: CoverageRow) => { minimum: number; ideal: number },
  ): CoverageRow[] {
    return shifts.flatMap((s) =>
      days.map((day) => {
        const cur = getCell(s.id, day);
        const next = transform(s.id, day, cur);
        const safeMin = clamp(next.minimum, 0, 100);
        const safeIdeal = clamp(Math.max(safeMin, next.ideal), 0, 100);
        return { day, shift_id: s.id, minimum: safeMin, ideal: safeIdeal };
      }),
    );
  }

  function updateCell(shiftId: string, day: number, field: 'minimum' | 'ideal', rawValue: string) {
    const digits = rawValue.replace(/\D/g, '');
    const num = digits ? parseInt(digits, 10) : 0;
    onChange(
      buildFullGrid((sId, d, cur) => {
        if (sId !== shiftId || d !== day) return cur;
        if (field === 'minimum') {
          const safeMin = clamp(num, 0, 100);
          return { minimum: safeMin, ideal: Math.max(safeMin, cur.ideal) };
        }
        const safeIdeal = clamp(num, 0, 100);
        return { minimum: Math.min(cur.minimum, safeIdeal), ideal: safeIdeal };
      }),
    );
  }

  function copyMondayToWeekdays() {
    const sourceDay = days.find((d) => d <= 4);
    if (sourceDay === undefined) return;
    onChange(
      buildFullGrid((sId, d, cur) => {
        if (d > 4) return cur;
        const src = getCell(sId, sourceDay);
        return { minimum: src.minimum, ideal: src.ideal };
      }),
    );
  }

  function boostWeekend() {
    onChange(
      buildFullGrid((_sId, d, cur) => {
        if (d !== 5 && d !== 6) return cur;
        return { minimum: cur.minimum + 1, ideal: cur.ideal + 1 };
      }),
    );
  }

  function equalizeRow(shiftId: string) {
    const firstDay = days[0];
    if (firstDay === undefined) return;
    const sample = getCell(shiftId, firstDay);
    onChange(
      buildFullGrid((sId, _d, cur) =>
        sId === shiftId ? { minimum: sample.minimum, ideal: sample.ideal } : cur,
      ),
    );
  }

  const hasWeekdays = days.filter((d) => d <= 4).length >= 2;
  const hasWeekend = days.includes(5) || days.includes(6);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {hasWeekdays && (
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={copyMondayToWeekdays}>
            Copiar Seg→Sex
          </Button>
        )}
        {hasWeekend && (
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={boostWeekend}>
            Reforçar Fim de Semana (+1)
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              <th className="sticky left-0 z-10 bg-muted/95 px-2.5 py-2 text-left font-semibold min-w-36">
                Turno
              </th>
              {days.map((day) => {
                const isSunday = day === 6;
                const isSaturday = day === 5;
                return (
                  <th
                    key={day}
                    className={cn(
                      'px-2 py-2 text-center font-semibold min-w-20',
                      isSunday && 'bg-red-500/10 text-red-700 dark:text-red-400',
                      isSaturday && 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
                    )}
                  >
                    {WEEK_DAYS[day]?.slice(0, 3)}
                    <span className="block text-[10px] font-normal text-muted-foreground">Mín / Ideal</span>
                  </th>
                );
              })}
              <th className="px-2 py-2 text-center font-semibold min-w-20">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shifts.map((s) => (
              <tr key={s.id} className="hover:bg-muted/15">
                <td className="sticky left-0 z-10 bg-card px-2.5 py-2 align-middle">
                  <strong className="block text-xs font-semibold">{s.name}</strong>
                  <span className="text-[10px] text-muted-foreground">
                    {s.sector} · {s.start}–{s.end}
                  </span>
                </td>
                {days.map((day) => {
                  const cell = getCell(s.id, day);
                  return (
                    <td key={day} className="px-1.5 py-1.5 text-center align-middle">
                      <div className="flex items-center justify-center gap-1">
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`Mínimo ${s.name} ${WEEK_DAYS[day]}`}
                          title={`Mínimo · ${s.name} (${WEEK_DAYS[day]})`}
                          className="!w-10 !min-h-7 !px-1 !py-0.5 text-center text-xs"
                          value={cell.minimum === 0 ? '' : String(cell.minimum)}
                          placeholder="0"
                          onChange={(e) => updateCell(s.id, day, 'minimum', e.target.value)}
                        />
                        <span className="text-muted-foreground">/</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`Ideal ${s.name} ${WEEK_DAYS[day]}`}
                          title={`Ideal · ${s.name} (${WEEK_DAYS[day]})`}
                          className="!w-10 !min-h-7 !px-1 !py-0.5 text-center text-xs"
                          value={cell.ideal === 0 ? '' : String(cell.ideal)}
                          placeholder="0"
                          onChange={(e) => updateCell(s.id, day, 'ideal', e.target.value)}
                        />
                      </div>
                    </td>
                  );
                })}
                <td className="px-2 py-1.5 text-center align-middle">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    title={`Igualar todos os dias de ${s.name} pelo primeiro dia`}
                    onClick={() => equalizeRow(s.id)}
                  >
                    Igualar
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
