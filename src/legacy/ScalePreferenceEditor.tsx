import { useState } from 'react';
import { ArrowUp, Check, HelpCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WEEK_DAYS, preferenceSchema, type SetupAnswers } from '@/lib/scale-setup';

export interface ScalePreferenceEditorProps {
  name: string;
  value: SetupAnswers['preferences'][string] | undefined;
  onSave: (v: SetupAnswers['preferences'][string]) => Promise<void>;
  onClose: () => void;
}

export default function ScalePreferenceEditor({ name, value, onSave, onClose }: ScalePreferenceEditorProps) {
  const [form, setForm] = useState(value || { days: [], mode: 'alternatives' as const, start: null, end: null });
  const [useDateRange, setUseDateRange] = useState(Boolean(value?.start || value?.end));
  const [showHelpMode, setShowHelpMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleDay(dayIdx: number) {
    setError('');
    setForm((prev) => {
      const exists = prev.days.includes(dayIdx);
      const nextDays = exists ? prev.days.filter((d) => d !== dayIdx) : [...prev.days, dayIdx];
      // Se tiver mais de 2 dias, volta automaticamente para 'alternatives' (dupla só aceita 2 dias)
      const nextMode = nextDays.length > 2 ? 'alternatives' : prev.mode;
      return { ...prev, days: nextDays, mode: nextMode };
    });
  }

  function moveUp(index: number) {
    if (index <= 0) return;
    setForm((prev) => {
      const next = [...prev.days];
      const a = next[index - 1];
      const b = next[index];
      if (a === undefined || b === undefined) return prev;
      next[index - 1] = b;
      next[index] = a;
      return { ...prev, days: next };
    });
  }

  async function save(overrideForm?: typeof form) {
    setSaving(true);
    setError('');
    try {
      const target = overrideForm ?? form;
      const clean = {
        ...target,
        start: useDateRange ? target.start || null : null,
        end: useDateRange ? target.end || null : null,
      };
      await onSave(preferenceSchema.parse(clean));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar a preferência.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="auth-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <section
        className="scale-crm-editor scale-crm bg-card text-card-foreground max-w-lg w-full rounded-2xl border border-border p-5 shadow-xl space-y-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preference-title"
      >
        {/* Header always clearly showing WHO this preference is for */}
        <header className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-primary">Preferência opcional</span>
            <h3 id="preference-title" className="text-lg font-bold text-foreground">
              Preferência de folga · {name}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Totalmente opcional. Serve apenas como preferência para a IA tentar encaixar na escala de {name}.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Fechar" disabled={saving} onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </header>

        {/* Step 1: Days */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <strong className="text-sm text-foreground">1. Quais dias {name} prefere folgar?</strong>
            {form.days.length > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
                onClick={() => setForm({ ...form, days: [] })}
              >
                Limpar dias
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {WEEK_DAYS.map((day, i) => {
              const selected = form.days.includes(i);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(i)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                    selected
                      ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                      : 'border-border bg-background text-foreground hover:border-primary/50'
                  }`}
                >
                  {selected && <Check className="h-3.5 w-3.5" />}
                  {day.slice(0, 3)}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setForm({ ...form, days: [] })}
              className={`flex items-center justify-center rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                form.days.length === 0
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Sem preferência
            </button>
          </div>
        </div>

        {/* Step 2: Only shown when 2+ days are selected */}
        {form.days.length >= 2 && (
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs font-semibold text-foreground">
                2. Como a IA deve tratar esses {form.days.length} dias?
              </strong>
              <button
                type="button"
                onClick={() => setShowHelpMode((v) => !v)}
                aria-label="Entender a diferença entre dupla e alternativas"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                <HelpCircle className="h-3.5 w-3.5 text-primary" /> O que é isso?
              </button>
            </div>

            {showHelpMode && (
              <div className="rounded-lg border border-primary/20 bg-card p-2.5 text-xs leading-relaxed text-muted-foreground space-y-1">
                <p>
                  <strong className="text-foreground">Duas folgas desejadas (dupla):</strong> significa que {name} gostaria de folgar <em>nos dois dias juntos</em> na mesma semana (ex.: Sábado e Domingo).
                </p>
                <p>
                  <strong className="text-foreground">Alternativas em ordem:</strong> é uma lista de preferência — a IA tenta primeiro a opção nº 1; se não der, tenta a nº 2. Não adiciona folgas extras.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={form.mode === 'alternatives' ? 'default' : 'outline'}
                className="h-auto py-2 whitespace-normal text-left justify-start"
                onClick={() => setForm({ ...form, mode: 'alternatives' })}
              >
                <div>
                  <strong className="block text-xs">Alternativas em ordem</strong>
                  <small className="block text-[10px] opacity-80 font-normal">1ª opção, depois 2ª opção</small>
                </div>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={form.days.length > 2}
                variant={form.mode === 'pair' ? 'default' : 'outline'}
                className="h-auto py-2 whitespace-normal text-left justify-start"
                onClick={() => setForm({ ...form, mode: 'pair' })}
              >
                <div>
                  <strong className="block text-xs">Duas folgas juntas (dupla)</strong>
                  <small className="block text-[10px] opacity-80 font-normal">
                    {form.days.length > 2 ? 'Selecione só 2 dias para dupla' : 'Tentar dar ambos na semana'}
                  </small>
                </div>
              </Button>
            </div>

            {form.mode === 'alternatives' && (
              <div className="space-y-1 pt-1">
                <span className="text-[11px] text-muted-foreground">Ordem de prioridade:</span>
                {form.days.map((d, i) => (
                  <div key={d} className="flex items-center justify-between rounded-lg bg-card px-3 py-1.5 text-xs border border-border">
                    <span>
                      <strong>{i + 1}º</strong> {WEEK_DAYS[d]}
                    </span>
                    {i > 0 && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => moveUp(i)}>
                        <ArrowUp className="h-3 w-3 mr-1" /> Subir
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Optional date range */}
        <div className="space-y-2 border-t border-border pt-3">
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer text-foreground">
            <input
              type="checkbox"
              checked={useDateRange}
              onChange={(e) => {
                setUseDateRange(e.target.checked);
                if (!e.target.checked) setForm({ ...form, start: null, end: null });
              }}
            />
            Limitar esta preferência a um período específico (se desmarcado, vale toda semana)
          </label>
          {useDateRange && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="text-xs">
                Início
                <input
                  type="date"
                  className="w-full mt-1"
                  value={form.start || ''}
                  onChange={(e) => setForm({ ...form, start: e.target.value || null })}
                />
              </label>
              <label className="text-xs">
                Fim
                <input
                  type="date"
                  className="w-full mt-1"
                  min={form.start || undefined}
                  value={form.end || ''}
                  onChange={(e) => setForm({ ...form, end: e.target.value || null })}
                />
              </label>
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}

        {/* Single-click Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <div className="flex flex-wrap gap-2">
            {form.days.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => void save({ days: [], mode: 'alternatives', start: null, end: null })}
              >
                Deixar sem preferência
              </Button>
            )}
            <Button type="button" disabled={saving} onClick={() => void save()}>
              <Check className="h-4 w-4 mr-1" />
              {saving ? 'Salvando…' : `Salvar folga de ${name}`}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}
