import { useState } from 'react';
import { CalendarDays, Plus, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { specialDatesSchema, type SetupAnswers } from '@/lib/scale-setup';
import { specialDateIssues } from '@/lib/scale-special-dates';
import { getNationalHolidaysBR } from '@/lib/scale-holidays';

type SimpleEmployee = { id: string; display_name: string; active?: boolean };

export interface ScaleSpecialDatesEditorProps {
  answers: SetupAnswers;
  employees?: SimpleEmployee[];
  saving: boolean;
  onSave: (dates: SetupAnswers['special_dates']) => Promise<void>;
  onClose: () => void;
}

export default function ScaleSpecialDatesEditor({
  answers,
  employees = [],
  saving,
  onSave,
  onClose,
}: ScaleSpecialDatesEditorProps) {
  const [rows, setRows] = useState(() =>
    answers.special_dates.map((r) => ({ ...r, editorId: crypto.randomUUID() })),
  );
  const [expandedEmpIndex, setExpandedEmpIndex] = useState<number | null>(null);
  const [error, setError] = useState('');

  const activeEmployees = employees.filter((e) => e.active !== false);

  function update(index: number, patch: Partial<SetupAnswers['special_dates'][number]>) {
    setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function updateEmployeeOverride(
    dateIndex: number,
    employeeId: string,
    patch: Partial<{ mode: 'default' | 'work' | 'off'; start: string | undefined; end: string | undefined; pause: number | undefined; compensatory_off: boolean }>,
  ) {
    const row = rows[dateIndex];
    if (!row) return;
    const current = row.employee_overrides ?? [];
    const existing = current.find((o) => o.employee_id === employeeId);
    const nextOverride = {
      employee_id: employeeId,
      mode: existing?.mode ?? 'default',
      start: existing?.start,
      end: existing?.end,
      pause: existing?.pause,
      compensatory_off: existing?.compensatory_off ?? false,
      ...patch,
    };
    const nextList = existing
      ? current.map((o) => (o.employee_id === employeeId ? nextOverride : o))
      : [...current, nextOverride];
    update(dateIndex, { employee_overrides: nextList });
  }

  async function save() {
    const parsed = specialDatesSchema.safeParse(rows);
    if (!parsed.success) {
      setError('Confira datas, nomes e quantidades. Não repita datas e mantenha o ideal maior ou igual ao mínimo.');
      return;
    }
    const issues = specialDateIssues({ ...answers, special_dates: parsed.data });
    if (issues.length) {
      setError(issues.join(' '));
      return;
    }
    try {
      await onSave(parsed.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
    }
  }

  return (
    <div className="auth-backdrop">
      <section role="dialog" aria-modal="true" aria-labelledby="special-dates-title" className="scale-crm scale-setup-dialog p-5 text-foreground">
        <h3 id="special-dates-title">Feriados, domingos e datas especiais</h3>
        <div className="space-y-5 my-5">
          {rows.map((r, index) => (
            <fieldset key={r.editorId} className="border-b border-border pb-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label>
                  Data
                  <input aria-label={`Data especial ${index + 1}`} type="date" value={r.date} onChange={(e) => update(index, { date: e.target.value })} />
                </label>
                <label>
                  Nome
                  <input aria-label={`Nome da data ${index + 1}`} maxLength={80} value={r.name} onChange={(e) => update(index, { name: e.target.value })} />
                </label>
                <label>
                  Tipo
                  <select
                    aria-label={`Tipo da data ${index + 1}`}
                    value={r.scope || 'empresa'}
                    onChange={(e) => update(index, { scope: e.target.value as NonNullable<SetupAnswers['special_dates'][number]['scope']> })}
                  >
                    <option value="nacional">Feriado nacional</option>
                    <option value="estadual">Feriado estadual</option>
                    <option value="municipal">Feriado municipal</option>
                    <option value="comemorativa">Data comemorativa</option>
                    <option value="empresa">Data especial da empresa</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex gap-2 items-center">
                  <input aria-label={`Fechado na data ${index + 1}`} type="checkbox" checked={r.closed} onChange={(e) => update(index, { closed: e.target.checked })} />
                  Unidade fechada
                </label>
                <div className="flex items-center gap-2">
                  {!r.closed && activeEmployees.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setExpandedEmpIndex(expandedEmpIndex === index ? null : index)}
                    >
                      <Users className="h-3.5 w-3.5" /> Regras por funcionário ({(r.employee_overrides || []).filter((o) => o.mode !== 'default').length})
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" aria-label={`Remover data ${index + 1}`} title="Remover data" onClick={() => setRows(rows.filter((_, i) => i !== index))}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {!r.closed &&
                r.coverage.map((c, i) => (
                  <div key={c.shift_id} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <strong>{answers.shifts.find((s) => s.id === c.shift_id)?.name}</strong>
                    <label>
                      Mínimo
                      <input
                        aria-label={`Mínimo ${index + 1} ${i + 1}`}
                        type="number"
                        min={0}
                        max={100}
                        value={c.minimum}
                        onChange={(e) =>
                          update(index, {
                            coverage: r.coverage.map((s, j) => (j === i ? { ...s, minimum: Number(e.target.value) } : s)),
                          })
                        }
                      />
                    </label>
                    <label>
                      Ideal
                      <input
                        aria-label={`Ideal ${index + 1} ${i + 1}`}
                        type="number"
                        min={0}
                        max={100}
                        value={c.ideal}
                        onChange={(e) =>
                          update(index, {
                            coverage: r.coverage.map((s, j) => (j === i ? { ...s, ideal: Number(e.target.value) } : s)),
                          })
                        }
                      />
                    </label>
                  </div>
                ))}

              {!r.closed && expandedEmpIndex === index && activeEmployees.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                  <strong className="block text-xs">Configuração individual por funcionário nesta data</strong>
                  {activeEmployees.map((emp) => {
                    const ov = (r.employee_overrides || []).find((o) => o.employee_id === emp.id);
                    const mode = ov?.mode ?? 'default';
                    return (
                      <div key={emp.id} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-center border-t border-border/60 pt-2 text-xs">
                        <span className="font-medium truncate">{emp.display_name}</span>
                        <select
                          value={mode}
                          onChange={(e) => updateEmployeeOverride(index, emp.id, { mode: e.target.value as 'default' | 'work' | 'off' })}
                        >
                          <option value="default">Regra padrão</option>
                          <option value="work">Trabalha (turno cadastrado)</option>
                          <option value="off">Folga garantida</option>
                        </select>
                        {mode === 'work' ? (
                          <>
                            <select className="sm:col-span-2" aria-label={`Turno de ${emp.display_name} nesta data`}
                              value={answers.shifts.find(s=>answers.employee_shifts[emp.id]?.includes(s.id)&&s.start===ov?.start&&s.end===ov?.end&&s.pause===ov?.pause)?.id??''}
                              onChange={e=>{
                                const shift=answers.shifts.find(s=>s.id===e.target.value);
                                updateEmployeeOverride(index,emp.id,{start:shift?.start,end:shift?.end,pause:shift?.pause});
                              }}>
                              <option value="">Qualquer turno vinculado</option>
                              {answers.shifts.filter(s=>answers.employee_shifts[emp.id]?.includes(s.id)).map(s=><option key={s.id} value={s.id}>{s.name} · {s.start}–{s.end} · {s.pause} min</option>)}
                            </select>
                            <label className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={Boolean(ov?.compensatory_off)}
                                onChange={(e) => updateEmployeeOverride(index, emp.id, { compensatory_off: e.target.checked })}
                              />
                              Folga comp.
                            </label>
                          </>
                        ) : (
                          <span className="sm:col-span-3 text-muted-foreground">
                            {mode === 'off' ? 'Não será escalado nesta data.' : 'Segue cobertura e turnos da unidade.'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </fieldset>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={saving || rows.length >= 100}
            onClick={() =>
              setRows([
                ...rows,
                {
                  editorId: crypto.randomUUID(),
                  date: '',
                  name: '',
                  scope: 'empresa',
                  closed: false,
                  coverage: answers.shifts.map((s) => ({ shift_id: s.id, minimum: 0, ideal: 0 })),
                },
              ])
            }
          >
            <Plus /> Adicionar data
          </Button>
          <Button
            variant="outline"
            disabled={saving || rows.length >= 100}
            onClick={() => {
              const year = new Date().getFullYear();
              const existing = new Set(rows.map((r) => r.date));
              const additions = getNationalHolidaysBR(year)
                .filter((h) => !existing.has(h.date))
                .map((h) => ({
                  editorId: crypto.randomUUID(),
                  date: h.date,
                  name: h.name.slice(0, 80),
                  scope: 'nacional' as const,
                  closed: false,
                  coverage: answers.shifts.map((s) => ({ shift_id: s.id, minimum: 1, ideal: 1 })),
                }));
              if (additions.length) setRows([...rows, ...additions].slice(0, 100));
            }}
          >
            <CalendarDays /> Carregar feriados nacionais ({new Date().getFullYear()})
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-destructive mt-4">
            {error}
          </p>
        )}
        <div className="border-t border-border pt-4 mt-5">
          <p className="text-sm mb-3">Confirmar estas datas e suas necessidades de equipe? Nenhuma escala será publicada.</p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={saving} onClick={() => void save()}>
              {saving ? 'Salvando…' : 'Confirmar datas'}
            </Button>
            <Button disabled={saving} variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

