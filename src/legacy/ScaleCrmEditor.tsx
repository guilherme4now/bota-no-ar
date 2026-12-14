import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CRM_STAGES, extractCrmMeta, normalizeEmployeePhone } from './lib/scaleCrm';

export const SCALE_REGIMES = {
  '5x2_8h24': 'Escala 5x2 (8h24/dia · 42h semanais · Regra 16/12/2026)',
  '5x2_8h': 'Escala 5x2 (8h/dia · 40h semanais · Etapa final 2027)',
  '5x2_8h48': 'Escala 5x2 (8h48/dia · 44h semanais · Histórico até 15/12/2026)',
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

export const COMMON_SECTORS = [
  'Cozinha',
  'Balcão / Atendimento',
  'Salão',
  'Caixa',
  'Produção / Pães',
  'Reposição / Estoque',
  'Farmácia / CRF',
  'Limpeza / Apoio',
  'Geral',
] as const;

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
  unitSectors?: string[];
  defaultRegime?: string;
  onClose: () => void;
  onSave: (data: Record<string, unknown>) => Promise<void>;
}

export default function ScaleCrmEditor({ contact, saving, unitSectors, defaultRegime, onClose, onSave }: ScaleCrmEditorProps) {
  const record = contact?.scale_crm_records?.[0];
  const meta = extractCrmMeta(record?.notes || '');
  const initialRegime = meta.regime || defaultRegime || '5x2_8h24';
  const sectorOptions = Array.from(
    new Set([
      ...(unitSectors || []).filter(Boolean),
      ...(meta.sector ? [meta.sector] : []),
      ...COMMON_SECTORS,
    ]),
  );

  // Retira a opção legada 5x2 44h (8h48/dia) de novas seleções, mantendo visível apenas para cadastros antigos que já a utilizam
  const regimeOptions = (Object.entries(SCALE_REGIMES) as [keyof typeof SCALE_REGIMES, string][]).filter(
    ([key]) => key !== '5x2_8h48' || meta.regime === '5x2_8h48',
  );

  const [form, setForm] = useState({
    display_name: contact?.display_name || '',
    phone: contact?.phone || '',
    job_title: contact?.job_title || '',
    stage: record?.stage || (contact?.active === false ? 'inactive' : 'active'),
    sector: meta.sector || unitSectors?.[0] || 'Geral',
    regime: initialRegime,
    sex: meta.sex || '',
    notes: meta.cleanNotes || '',
    follow_up_at: record?.follow_up_at || '',
  });
  const [regimeScope, setRegimeScope] = useState<'new_only' | 'review_unapproved'>('new_only');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const update = (field: string, value: string) => { setForm({ ...form, [field]: value }); setConfirming(false); };
  const regimeChanged = Boolean(contact) && form.regime !== initialRegime;

  async function submit() {
    setError('');
    try {
      const phone = normalizeEmployeePhone(form.phone);
      if (!form.display_name.trim()) throw new Error('Informe o nome do funcionário.');
      if (!confirming) { setConfirming(true); return; }

      // Empacota setor, regime e sexo (para regra de domingos CLT art. 386) nas notas de forma transparente
      const combinedNotes = [
        `[Setor: ${form.sector || 'Geral'}]`,
        `[Escala: ${form.regime || '5x2_8h24'}]`,
        form.sex ? `[Sexo: ${form.sex}]` : '',
        form.notes.trim(),
      ].filter(Boolean).join(' ');

      await onSave({
        ...form,
        phone,
        notes: combinedNotes,
        follow_up_at: form.follow_up_at || null,
        employee_id: contact?.id,
        regime: form.regime,
        sector: form.sector,
        sex: form.sex,
        regime_scope: regimeChanged ? regimeScope : undefined,
        confirmed: true,
      });
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
  }

  return <div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="crm-editor-title" className="scale-crm-editor bg-card text-card-foreground border border-border">
    <h3 id="crm-editor-title">{contact ? 'Ficha do funcionário' : 'Novo funcionário'}</h3>
    <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label>Nome<input required maxLength={160} placeholder="Ex: Aline Silva" value={form.display_name} onChange={(e) => update('display_name', e.target.value)} /></label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            Informe a escala que vai vigorar ao gerar novas escalas (referência vigente: 5x2 de 42h/sem · 8h24/dia).
          </span>
        </label>
      </div>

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

      {form.regime === 'scale_6x1' && (
        <p role="note" className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
          Atenção: pela EC 141/2026, a escala 6x1 geral encerra em 16/12/2026 (transição para 5x2 de 42h/sem). Atualize as jornadas no eSocial até 15/01/2027 e use 6x1 apenas para histórico ou exceção em CCT.
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label>Sexo (regra de domingos · CLT Art. 386)
          <select className="admin-select w-full" value={form.sex} onChange={(e) => update('sex', e.target.value)}>
            <option value="">Não informado</option>
            <option value="F">Feminino · folga domingo 1×1 (a cada 15 dias)</option>
            <option value="M">Masculino</option>
          </select>
        </label>
        <label>Cargo<input maxLength={160} placeholder="Ex: Cozinheira, Padeira, Atendente" value={form.job_title} onChange={(e) => update('job_title', e.target.value)} /></label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label>WhatsApp<input type="tel" placeholder="55 11 99999-9999" value={form.phone} onChange={(e) => update('phone', e.target.value)} /></label>
        <label>Situação
          <select className="admin-select w-full" value={form.stage} onChange={(e) => update('stage', e.target.value)}>
            {Object.entries(CRM_STAGES)
              .filter(([key]) => key !== 'attention' || form.stage === 'attention')
              .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>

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

      <label>Observações do Colaborador<textarea maxLength={4000} rows={3} placeholder="Restrições médicas, preferências acordadas, etc." value={form.notes} onChange={(e) => update('notes', e.target.value)} /></label>

      {confirming && <div role="status" className="border border-border rounded-md p-3">
        <strong>Confirmar cadastro do colaborador</strong>
        <p>{form.display_name} · Setor: <strong>{form.sector}</strong> · {SCALE_REGIMES[form.regime as keyof typeof SCALE_REGIMES]}{form.sex === 'F' ? ' · Domingo 1×1 (CLT Art. 386)' : ''}</p>
        <p>{form.job_title || 'Sem cargo'} · {form.phone || 'Sem WhatsApp'} · {CRM_STAGES[form.stage as keyof typeof CRM_STAGES]}{form.follow_up_at ? ` · Acompanhamento: ${form.follow_up_at}` : ''}</p>
      </div>}

      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2 pt-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : confirming ? 'Confirmar e salvar' : 'Revisar alterações'}</Button>
      </div>
    </form>
  </section></div>;
}