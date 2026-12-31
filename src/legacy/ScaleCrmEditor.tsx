import { useState } from 'react';
import ScaleJourneySteps from './ScaleJourneySteps';
import { Button } from '@/components/ui/button';
import { getSegmentJobSuggestions, getSegmentSectorSuggestions } from '@/lib/scale-segments';
import { CRM_STAGES, customContractHours, customContractNotes, extractCrmMeta, normalizeEmployeePhone } from './lib/scaleCrm';

export const SCALE_REGIMES = {
  '5x2_8h24': 'Escala 5x2 (8h24/dia · 42h semanais)',
  '5x2_8h': 'Escala 5x2 (8h/dia · 40h semanais)',
  '5x2_8h48': 'Escala 5x2 (8h48/dia · 44h semanais · legado)',
  '5x2_36h': 'Escala 5x2 (7h12/dia · 36h semanais)',
  'scale_6x1': 'Escala 6x1 (histórico / exceção em CCT)',
  'alternating_6x1_4x3': 'Alternada 6x1 / 4x3 (1 semana 6x1, próxima 4x3 · média 5x2)',
  'scale_6h': 'Escala de 6 horas diárias (30h/sem)',
  'part_time_26h': 'Tempo Parcial CLT Art. 58-A (26h/sem)',
  'part_time_30h': 'Tempo Parcial CLT Art. 58-A (30h/sem)',
  'scale_4x3_36h': 'Escala 4x3 (9h/dia · 36h semanais)',
  'scale_12x36': 'Escala 12x36 (12h de trabalho · 36h de folga)',
  'custom': 'Personalizada',
} as const;

export interface CrmContact {
  id: string;
  display_name: string;
  phone: string | null;
  job_title: string;
  active: boolean;
  scale_crm_records: { stage: string; notes: string; follow_up_at: string | null; deleted_at?: string | null }[];
}
export interface ScaleCrmEditorProps {
  contact: CrmContact | null;
  saving: boolean;
  unitSectors?: string[] | undefined;
  defaultRegime?: string | undefined;
  segment?: string | undefined;
  customSegment?: string | undefined;
  configuredSex?: string | undefined;
  configuredSector?: string | undefined;
  configuredContract?: { regime: string; weekly_hours: number; daily_hours: number } | undefined;
  unitJobs?: string[] | undefined;
  onClose: () => void;
  onSave: (data: Record<string, unknown>) => Promise<void>;
}

export default function ScaleCrmEditor({ contact, saving, unitSectors, defaultRegime, segment, customSegment, configuredSex, configuredSector, configuredContract, unitJobs, onClose, onSave }: ScaleCrmEditorProps) {
  const record = contact?.scale_crm_records?.[0];
  const meta = extractCrmMeta(record?.notes || '');
  // The persisted unit configuration is authoritative if it exists; CRM notes
  // are the fallback for contacts created before the first setup is saved.
  const initialRegime = configuredContract?.regime || meta.regime || defaultRegime || '5x2_8h24';
  const initialCustom = initialRegime === 'custom'
    ? (configuredContract ? customContractHours(configuredContract.weekly_hours, configuredContract.daily_hours) : meta.customHours)
    : null;
  const configuredSectors = (unitSectors || []).filter(Boolean);
  const sectorOptions = Array.from(
    new Set([
      ...configuredSectors,
      ...(configuredSector ? [configuredSector] : []),
      ...(meta.sector ? [meta.sector] : []),
      ...(configuredSectors.length ? [] : getSegmentSectorSuggestions(segment, customSegment)),
      'Geral',
    ]),
  );

  // Retira a opção legada 5x2 44h (8h48/dia) de novas seleções, mantendo visível apenas para cadastros antigos que já a utilizam
  const regimeOptions = (Object.entries(SCALE_REGIMES) as [keyof typeof SCALE_REGIMES, string][]).filter(
    ([key]) => key !== '5x2_8h48' || initialRegime === '5x2_8h48',
  );

  const [form, setForm] = useState({
    display_name: contact?.display_name || '',
    phone: contact?.phone || '',
    job_title: contact?.job_title || '',
    stage: record?.stage || (contact?.active === false ? 'inactive' : 'active'),
    sector: configuredSector || meta.sector || configuredSectors[0] || 'Geral',
    regime: initialRegime,
    sex: configuredSex ?? (meta.sexRecorded ? meta.sex : ''),
    notes: meta.cleanNotes || '',
    follow_up_at: record?.follow_up_at?.slice(0, 10) || '',
  });
  const [weeklyHours, setWeeklyHours] = useState(initialCustom ? String(initialCustom.weekly_hours) : '');
  const [dailyHours, setDailyHours] = useState(initialCustom ? String(initialCustom.daily_hours) : '');
  const customHours = customContractHours(Number(weeklyHours), Number(dailyHours));
  const [regimeScope, setRegimeScope] = useState<'new_only' | 'review_unapproved'>('new_only');
  const [step, setStep] = useState(0);
  const confirming = step === 2;
  const [error, setError] = useState('');
  const update = (field: string, value: string) => { setForm(previous => ({ ...previous, [field]: value })); setError(''); };
  const regimeChanged = Boolean(contact) && (form.regime !== initialRegime ||
    (form.regime === 'custom' && (customHours?.weekly_hours !== initialCustom?.weekly_hours || customHours?.daily_hours !== initialCustom?.daily_hours)));

  async function submit() {
    setError('');
    try {
      const phone = normalizeEmployeePhone(form.phone);
      if (!form.display_name.trim()) throw new Error('Informe o nome do funcionário.');
      if (step >= 1 && form.regime === 'custom' && !customHours) {
        throw new Error('Informe a jornada semanal (4 a 60h) e o limite diário (1 a 24h, sem superar a jornada semanal).');
      }
      if (step < 2) { setStep(step + 1); return; }

      // Empacota setor, regime e sexo (para regra de domingos CLT art. 386) nas notas de forma transparente
      const combinedNotes = [
        `[Setor: ${form.sector || 'Geral'}]`,
        `[Escala: ${form.regime || '5x2_8h24'}]`,
        `[Sexo: ${form.sex || 'N'}]`,
        form.regime === 'custom' && customHours ? customContractNotes(customHours) : '',
        form.notes.trim(),
      ].filter(Boolean).join(' ');
      if (combinedNotes.length > 4000) throw new Error('Reduza as observações: o limite da ficha é de 4.000 caracteres, incluindo setor e jornada.');

      await onSave({
        ...form,
        phone,
        notes: combinedNotes,
        follow_up_at: form.follow_up_at || null,
        employee_id: contact?.id,
        regime: form.regime,
        ...(form.regime === 'custom' && customHours ? customHours : {}),
        sector: form.sector,
        sex: form.sex,
        regime_scope: regimeChanged ? regimeScope : undefined,
        confirmed: true,
      });
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
  }

  return <div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="crm-editor-title" className="scale-crm-editor bg-card text-card-foreground border border-border">
    <h3 id="crm-editor-title">{contact ? 'Ficha do funcionário' : 'Novo funcionário'}</h3>
    <ScaleJourneySteps labels={['Dados pessoais', 'Jornada e setor', 'Revisar e salvar']} current={step} />
    <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {step === 0 && <>
      <label>Nome<input required maxLength={160} placeholder="Ex: Aline Silva" value={form.display_name} onChange={(e) => update('display_name', e.target.value)} /></label>


      <label>Cargo<input list="crm-job-options" maxLength={160} placeholder="Selecione ou digite um cargo" value={form.job_title} onChange={e => update('job_title', e.target.value)} /><datalist id="crm-job-options">{getSegmentJobSuggestions(segment, customSegment, unitJobs).map(job => <option key={job} value={job} />)}</datalist></label>
      <label>WhatsApp <span className="text-muted-foreground font-normal">(opcional)</span><input type="tel" placeholder="55 11 99999-9999" value={form.phone} onChange={e => update('phone', e.target.value)} /></label>
      </>}
      {step === 1 && <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
        <label>Setor de Atuação
          <select className="admin-select w-full" value={form.sector} onChange={(e) => update('sector', e.target.value)}>
            {sectorOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Tipo de Escala / Jornada (usada na geração)
          <select className="admin-select w-full" value={form.regime} onChange={(e) => update('regime', e.target.value)}>
            {regimeOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <span className="block text-[11px] text-muted-foreground mt-1">
            Escolha a jornada contratada que será usada nas novas escalas.
          </span>
        </label>
      </div>


      {form.regime === 'custom' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>Jornada semanal (h)
            <input type="number" min={4} max={60} step="any" required value={weeklyHours}
              onChange={e => { setWeeklyHours(e.target.value); setError(''); }} />
          </label>
          <label>Limite diário (h)
            <input type="number" min={1} max={24} step="any" required value={dailyHours}
              onChange={e => { setDailyHours(e.target.value); setError(''); }} />
          </label>
          <p className="sm:col-span-2 text-xs text-muted-foreground">Informe as horas contratadas. Ex.: 24h semanais e 8h diárias. O planejamento continua sujeito às regras de jornada e descanso.</p>
        </div>
      )}

      {regimeChanged && (
        <fieldset className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs space-y-1.5">
          <legend className="font-semibold px-1">Aplicação da nova jornada</legend>
          <p className="text-muted-foreground">
            Escalas já geradas e aprovadas não são alteradas automaticamente. Escolha como aplicar a mudança:
          </p>
          <label className="flex items-center gap-2 font-normal cursor-pointer">
            <input
              type="radio"
              name="regime_scope"
              checked={regimeScope === 'new_only'}
              onChange={() => setRegimeScope('new_only')}
            />
            <span>Valer somente para novas escalas geradas a partir de agora</span>
          </label>
          <label className="flex items-center gap-2 font-normal cursor-pointer">
            <input
              type="radio"
              name="regime_scope"
              checked={regimeScope === 'review_unapproved'}
              onChange={() => setRegimeScope('review_unapproved')}
            />
            <span>Valer para novas escalas e sinalizar revisão de programações futuras ainda não aprovadas</span>
          </label>
        </fieldset>
      )}


      <label>Sexo (regras de descanso aplicáveis)
        <select className="admin-select w-full" value={form.sex} onChange={e => update('sex', e.target.value)}>
          <option value="">Não informado</option><option value="F">Feminino</option><option value="M">Masculino</option>
        </select>
      </label>
      <label>Situação
        <select className="admin-select w-full" value={form.stage} onChange={e => update('stage', e.target.value)}>
          {Object.entries(CRM_STAGES).filter(([key]) => key !== 'attention' || form.stage === 'attention').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <details className="rounded-lg border border-border p-3 space-y-3">
        <summary className="cursor-pointer text-sm font-medium">Acompanhamento e observações (opcional)</summary>
      <label>
        Próximo acompanhamento <span className="text-muted-foreground font-normal">(opcional)</span>
        <input
          type="date"
          value={form.follow_up_at}
          onChange={(e) => update('follow_up_at', e.target.value)}
        />
        <span className="block text-[11px] text-muted-foreground mt-1">
          Campo administrativo para agendar revisão de adaptação, desempenho ou acordos. Pode ficar em branco e não interfere na geração da escala.
        </span>
      </label>

      <label>Observações do Colaborador<textarea maxLength={4000} rows={3} placeholder="Preferências acordadas e observações administrativas." value={form.notes} onChange={(e) => update('notes', e.target.value)} /></label>


      </details>
      </>}
      {confirming && <div role="status" className="border border-border rounded-md p-3">
        <strong>Confirmar cadastro do colaborador</strong>
        <p>{form.display_name} · Setor: <strong>{form.sector}</strong> · {SCALE_REGIMES[form.regime as keyof typeof SCALE_REGIMES]}{form.regime === 'custom' && customHours ? ` · ${customHours.weekly_hours}h/sem · limite ${customHours.daily_hours}h/dia` : ''}{form.sex === 'F' ? ' · Feminino · Domingo 1×1' : form.sex === 'M' ? ' · Masculino' : ' · Sexo não informado'}</p>
        <p>{form.job_title || 'Sem cargo'} · {form.phone || 'Sem WhatsApp'} · {CRM_STAGES[form.stage as keyof typeof CRM_STAGES]}{form.follow_up_at ? ` · Acompanhamento: ${form.follow_up_at}` : ''}</p>
      </div>}

      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-between gap-2 pt-2">
        <Button type="button" variant="outline" disabled={saving} onClick={() => { if (step > 0) { setStep(step - 1); setError(''); } else onClose(); }}>{step > 0 ? 'Voltar' : 'Cancelar'}</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : confirming ? 'Confirmar e salvar' : step === 0 ? 'Continuar para jornada' : 'Revisar alterações'}</Button>
      </div>
    </form>
  </section></div>;
}