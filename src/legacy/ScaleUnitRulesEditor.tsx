import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WEEK_DAYS, type SetupAnswers } from '@/lib/scale-setup';
import { detectUnitRuleConflicts, RULE_SEVERITIES, RULE_SOURCES, type UnitRules } from '@/lib/scale-unit-rules';
import type { SetupEmployee } from './ScaleSetupFields';
import Scale5x2ConfigPanel from './Scale5x2ConfigPanel';

const SEVERITY_LABEL = { block: 'Bloqueio (impede publicar)', legal: 'Alerta legal (contadora valida)', operational: 'Aviso operacional' } as const;
const SOURCE_LABEL = { lei: 'Lei', convencao: 'Convenção coletiva', contrato: 'Contrato/cargo', politica: 'Política interna', preferencia: 'Preferência' } as const;
const field = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

interface Props { answers: SetupAnswers; employees: SetupEmployee[]; onChange: (next: SetupAnswers) => void }

function EmployeePicker({ all, value, onChange, label }: { all: SetupEmployee[]; value: string[]; onChange: (ids: string[]) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {all.map((e) => {
        const on = value.includes(e.id);
        return (
          <button key={e.id} type="button" aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== e.id) : [...value, e.id])}
            className={cn('rounded-md border px-2 py-1 text-xs', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}>
            {e.display_name}
          </button>
        );
      })}
    </div>
  );
}

function Meta({ g, set }: { g: { severity: string; source: string; valid_from?: string | undefined; valid_until?: string | undefined }; set: (patch: Record<string, unknown>) => void }) {
  return (
    <div className="flex flex-wrap gap-2 mt-2 text-sm">
      <select aria-label="Gravidade" className={field} value={g.severity} onChange={(e) => set({ severity: e.target.value })}>
        {RULE_SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
      </select>
      <select aria-label="Origem da regra" className={field} value={g.source} onChange={(e) => set({ source: e.target.value })}>
        {RULE_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
      </select>
      <label>Vale de <input type="date" aria-label="Início da vigência" className={field} value={g.valid_from || ''} onChange={(e) => set({ valid_from: e.target.value || undefined })} /></label>
      <label>até <input type="date" aria-label="Fim da vigência" className={field} value={g.valid_until || ''} onChange={(e) => set({ valid_until: e.target.value || undefined })} /></label>
    </div>
  );
}

export default function ScaleUnitRulesEditor({ answers: a, employees, onChange }: Props) {
  const rules = a.unit_rules;
  const team = employees.filter((e) => a.employee_ids.includes(e.id));
  const names = new Map(team.map((e) => [e.id, e.display_name]));
  const save = (patch: Partial<UnitRules>) => onChange({ ...a, unit_rules: { ...rules, ...patch } });
  const update = <K extends 'never_off_together' | 'min_present' | 'cover_for'>(key: K, i: number, patch: Record<string, unknown>) =>
    save({ [key]: rules[key].map((g, idx) => (idx === i ? { ...g, ...patch } : g)) } as Partial<UnitRules>);
  const remove = (key: 'never_off_together' | 'min_present' | 'cover_for' | 'work_periods', i: number) =>
    save({ [key]: (rules[key] as unknown[]).filter((_, idx) => idx !== i) } as Partial<UnitRules>);
  const setMinRest = (hours: number | undefined) => {
    const { min_interjourney_hours: _omit, ...rest } = rules;
    void _omit;
    onChange({ ...a, unit_rules: hours ? { ...rest, min_interjourney_hours: hours } : rest });
  };
  const conflicts = detectUnitRuleConflicts(rules, a.shifts, a.employee_shifts, names);
  const first = team[0]?.id;
  const second = team[1]?.id ?? first;

  return (
    <details className="my-5 rounded-md border border-border p-4">
      <summary className="cursor-pointer font-semibold">Regras da unidade (folgas, cobertura, domingos, vigência)</summary>
      <p className="mt-2 text-sm text-muted-foreground">
        Cada regra vale para esta unidade e tem gravidade, origem e vigência. Bloqueios impedem publicar; alertas legais pedem validação da contadora; avisos operacionais são só preferências.
      </p>
      {conflicts.length > 0 && (
        <ul role="alert" className="mt-3 list-disc pl-5 text-sm text-destructive">{conflicts.map((c) => <li key={c}>{c}</li>)}</ul>
      )}

      <Scale5x2ConfigPanel
        value={rules.scale_5x2}
        weeklyMinutes={a.weekly_minutes}
        dailyMinutes={a.daily_minutes}
        minRestHours={rules.min_interjourney_hours ?? a.union_cct.min_interjourney_hours}
        onChange={(next5x2) => save({ scale_5x2: next5x2 })}
      />

      <fieldset className="mt-4">
        <legend className="font-semibold">Descanso mínimo entre jornadas</legend>
        <label className="text-sm">Horas (a CLT exige 11; deixe vazio para usar o padrão){' '}
          <input type="number" min={11} max={24} className={cn(field, 'w-20')} value={rules.min_interjourney_hours ?? ''}
            onChange={(e) => setMinRest(e.target.value ? Number(e.target.value) : undefined)} />
        </label>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Ninguém folga junto (ex.: manutenção da piscina)</legend>
        {rules.never_off_together.map((g, i) => (
          <div key={i} className="py-2 border-b border-border">
            <div className="flex gap-2 items-center">
              <input aria-label="Nome da regra" placeholder="Nome (ex.: Piscina)" className={field} value={g.name} onChange={(e) => update('never_off_together', i, { name: e.target.value })} />
              <Button type="button" variant="ghost" size="sm" aria-label="Remover regra" onClick={() => remove('never_off_together', i)}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <EmployeePicker all={team} value={g.employee_ids} label="Colaboradores do grupo" onChange={(ids) => update('never_off_together', i, { employee_ids: ids })} />
            <Meta g={g} set={(p) => update('never_off_together', i, p)} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={team.length < 2}
          onClick={() => first && second && save({ never_off_together: [...rules.never_off_together, { name: '', employee_ids: [first, second], severity: 'block', source: 'politica' }] })}><Plus className="h-4 w-4" /> Adicionar grupo</Button>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Mínimo de presentes por dia (ex.: limpeza)</legend>
        {rules.min_present.map((g, i) => (
          <div key={i} className="py-2 border-b border-border">
            <div className="flex gap-2 items-center">
              <input aria-label="Nome da regra" placeholder="Nome (ex.: Limpeza)" className={field} value={g.name} onChange={(e) => update('min_present', i, { name: e.target.value })} />
              <label className="text-sm">mínimo <input type="number" min={1} aria-label="Mínimo de presentes" className={cn(field, 'w-16')} value={g.minimum} onChange={(e) => update('min_present', i, { minimum: Math.max(1, Number(e.target.value) || 1) })} /></label>
              <Button type="button" variant="ghost" size="sm" aria-label="Remover regra" onClick={() => remove('min_present', i)}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <EmployeePicker all={team} value={g.employee_ids} label="Colaboradores do grupo" onChange={(ids) => update('min_present', i, { employee_ids: ids })} />
            <Meta g={g} set={(p) => update('min_present', i, p)} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={!first}
          onClick={() => first && save({ min_present: [...rules.min_present, { name: '', employee_ids: [first], minimum: 1, severity: 'block', source: 'politica' }] })}><Plus className="h-4 w-4" /> Adicionar grupo</Button>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Dupla que se cobre (ex.: portaria noturna)</legend>
        {rules.cover_for.map((g, i) => (
          <div key={i} className="py-2 border-b border-border">
            <div className="flex flex-wrap gap-2 items-center text-sm">
              <input aria-label="Nome da regra" placeholder="Nome (ex.: Portaria)" className={field} value={g.name} onChange={(e) => update('cover_for', i, { name: e.target.value })} />
              {[0, 1].map((slot) => (
                <select key={slot} aria-label={`Colaborador ${slot + 1} da dupla`} className={field} value={g.employee_ids[slot]}
                  onChange={(e) => update('cover_for', i, { employee_ids: slot === 0 ? [e.target.value, g.employee_ids[1]] : [g.employee_ids[0], e.target.value] })}>
                  {team.map((e) => <option key={e.id} value={e.id}>{e.display_name}</option>)}
                </select>
              ))}
              <label>cobre das <input type="time" aria-label="Início da cobertura" className={field} value={g.cover_start} onChange={(e) => update('cover_for', i, { cover_start: e.target.value })} /></label>
              <label>às <input type="time" aria-label="Fim da cobertura" className={field} value={g.cover_end} onChange={(e) => update('cover_for', i, { cover_end: e.target.value })} /></label>
              <Button type="button" variant="ghost" size="sm" aria-label="Remover regra" onClick={() => remove('cover_for', i)}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <Meta g={g} set={(p) => update('cover_for', i, p)} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="mt-2" disabled={team.length < 2}
          onClick={() => first && second && save({ cover_for: [...rules.cover_for, { name: '', employee_ids: [first, second], cover_start: '18:00', cover_end: '05:00', severity: 'block', source: 'politica' }] })}><Plus className="h-4 w-4" /> Adicionar dupla</Button>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Folgas preferenciais e sexo (para regra de domingos)</legend>
        {team.map((e) => (
          <div key={e.id} className="py-2 border-b border-border">
            <div className="flex flex-wrap gap-3 items-center">
              <strong className="text-sm">{e.display_name}</strong>
              <select aria-label={`Sexo de ${e.display_name}`} className={field} value={rules.sex[e.id] || ''}
                onChange={(ev) => {
                  const nextSex = ev.target.value as '' | 'M' | 'F';
                  const { [e.id]: _omit, ...rest } = rules.sex; void _omit;
                  const existingCfg = a.employees_config?.[e.id];
                  const nextEmployeesConfig = existingCfg
                    ? { ...a.employees_config, [e.id]: { ...existingCfg, sunday_rotation_1x1: nextSex === 'F' } }
                    : a.employees_config;
                  onChange({
                    ...a,
                    employees_config: nextEmployeesConfig,
                    unit_rules: { ...rules, sex: nextSex ? { ...rest, [e.id]: nextSex } : rest },
                  });
                }}>
                <option value="">Sexo: não informado</option><option value="F">Feminino</option><option value="M">Masculino</option>
              </select>
              {WEEK_DAYS.map((label, d) => {
                const cur = rules.preferred_off_days[e.id] || [];
                const on = cur.includes(d);
                return (
                  <button key={label} type="button" aria-pressed={on} aria-label={`Folga preferencial de ${e.display_name}: ${label}`}
                    className={cn('rounded-md border px-2 py-1 text-xs', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}
                    onClick={() => save({ preferred_off_days: { ...rules.preferred_off_days, [e.id]: on ? cur.filter((x) => x !== d) : [...cur, d] } })}>{label.slice(0, 3)}</button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-4 mt-3 text-sm">
          <label>Mulheres: folga de domingo a cada <input type="number" min={7} max={30} aria-label="Dias entre domingos de folga das mulheres" className={cn(field, 'w-16')} value={rules.sunday_off.women_every_days} onChange={(e) => save({ sunday_off: { ...rules.sunday_off, women_every_days: Number(e.target.value) || 15 } })} /> dias</label>
          <label>Homens: domingos de folga por mês <input type="number" min={0} max={5} aria-label="Domingos de folga por mês dos homens" className={cn(field, 'w-16')} value={rules.sunday_off.men_per_month} onChange={(e) => save({ sunday_off: { ...rules.sunday_off, men_per_month: Number(e.target.value) } })} /></label>
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Hora extra, feriado e adicional noturno</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label>Hora extra{' '}
            <select aria-label="Política de hora extra" className={field} value={rules.overtime.policy} onChange={(e) => save({ overtime: { ...rules.overtime, policy: e.target.value as UnitRules['overtime']['policy'] } })}>
              <option value="banco_de_horas">Banco de horas</option><option value="pagamento">Pagamento</option><option value="proibido">Proibida</option>
            </select>
          </label>
          <label>Limite diário (min){' '}
            <input type="number" min={0} max={240} aria-label="Limite diário de hora extra em minutos" className={cn(field, 'w-20')} value={rules.overtime.max_daily_extra_minutes} onChange={(e) => save({ overtime: { ...rules.overtime, max_daily_extra_minutes: Math.max(0, Number(e.target.value) || 0) } })} />
          </label>
          <label>Trabalho em feriado{' '}
            <select aria-label="Política de feriado" className={field} value={rules.holiday_policy} onChange={(e) => save({ holiday_policy: e.target.value as UnitRules['holiday_policy'] })}>
              <option value="folga_compensatoria">Folga compensatória</option><option value="pagamento_dobro">Pagamento em dobro</option><option value="proibido">Proibido</option>
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" aria-label="Avisar adicional noturno" checked={rules.night_notice} onChange={(e) => save({ night_notice: e.target.checked })} /> Avisar adicional noturno (22h–05h)</label>
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="font-semibold">Jornada por vigência (ex.: 8h48 até 15/12/2026, 8h24 depois)</legend>
        {rules.work_periods.map((p, i) => (
          <div key={i} className="flex flex-wrap gap-2 items-center py-2 border-b border-border text-sm">
            <label>de <input type="date" aria-label="Início da jornada" className={field} value={p.valid_from} onChange={(e) => save({ work_periods: rules.work_periods.map((x, k) => (k === i ? { ...x, valid_from: e.target.value } : x)) })} /></label>
            <label>até <input type="date" aria-label="Fim da jornada" className={field} value={p.valid_until || ''} onChange={(e) => save({ work_periods: rules.work_periods.map((x, k) => (k === i ? { ...x, valid_until: e.target.value || undefined } : x)) })} /></label>
            <label>diária (min) <input type="number" min={60} max={720} aria-label="Jornada diária em minutos" className={cn(field, 'w-20')} value={p.daily_minutes} onChange={(e) => save({ work_periods: rules.work_periods.map((x, k) => (k === i ? { ...x, daily_minutes: Number(e.target.value) || p.daily_minutes } : x)) })} /></label>
            <label>semanal (min) <input type="number" min={60} max={3600} aria-label="Jornada semanal em minutos" className={cn(field, 'w-20')} value={p.weekly_minutes} onChange={(e) => save({ work_periods: rules.work_periods.map((x, k) => (k === i ? { ...x, weekly_minutes: Number(e.target.value) || p.weekly_minutes } : x)) })} /></label>
            <Button type="button" variant="ghost" size="sm" aria-label="Remover período" onClick={() => remove('work_periods', i)}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="mt-2"
          onClick={() => save({ work_periods: [...rules.work_periods, { valid_from: new Date().toISOString().slice(0, 10), daily_minutes: 504, weekly_minutes: 2520, source: 'lei' }] })}><Plus className="h-4 w-4" /> Adicionar período</Button>
      </fieldset>
    </details>
  );
}

