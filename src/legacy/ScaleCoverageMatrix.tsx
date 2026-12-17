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
        return { minimum: cur.minimum, ideal: Math.max(cur.minimum, safeIdeal) };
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Mínimo / Ideal por dia</span>
        <div className="flex flex-wrap items-center gap-1.5">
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
      </div>

      <div className="space-y-2.5">
        {shifts.map((s) => (
          <div key={s.id} className="rounded-xl border border-border bg-card p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <strong className="block text-sm font-semibold text-foreground truncate">{s.name}</strong>
                <span className="block text-[11px] text-muted-foreground">
                  {s.sector} · {s.start}–{s.end}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                title={`Igualar todos os dias de ${s.name} pelo primeiro dia`}
                onClick={() => equalizeRow(s.id)}
              >
                Igualar dias
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {days.map((day) => {
                const cell = getCell(s.id, day);
                const isSunday = day === 6;
                const isSaturday = day === 5;
                return (
                  <div
                    key={day}
                    className={cn(
                      'rounded-lg border p-2 space-y-1.5',
                      isSunday
                        ? 'border-red-500/25 bg-red-500/5'
                        : isSaturday
                        ? 'border-amber-500/25 bg-amber-500/5'
                        : 'border-border/70 bg-muted/20',
                    )}
                  >
                    <span
                      className={cn(
                        'block text-center text-[11px] font-semibold uppercase tracking-wide',
                        isSunday
                          ? 'text-red-700 dark:text-red-400'
                          : isSaturday
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-muted-foreground',
                      )}
                    >
                      {WEEK_DAYS[day]?.slice(0, 3)}
                    </span>
                    <div className="flex items-center justify-center gap-1">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Mínimo ${s.name} ${WEEK_DAYS[day]}`}
                        title={`Mínimo · ${s.name} (${WEEK_DAYS[day]})`}
                        className="!w-10 !min-h-8 !px-1 !py-0.5 text-center text-xs tabular-nums"
                        value={cell.minimum === 0 ? '' : String(cell.minimum)}
                        placeholder="0"
                        onChange={(e) => updateCell(s.id, day, 'minimum', e.target.value)}
                      />
                      <span className="text-[11px] text-muted-foreground">/</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Ideal ${s.name} ${WEEK_DAYS[day]}`}
                        title={`Ideal · ${s.name} (${WEEK_DAYS[day]})`}
                        className="!w-10 !min-h-8 !px-1 !py-0.5 text-center text-xs tabular-nums"
                        value={cell.ideal === 0 ? '' : String(cell.ideal)}
                        placeholder="0"
                        onChange={(e) => updateCell(s.id, day, 'ideal', e.target.value)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
