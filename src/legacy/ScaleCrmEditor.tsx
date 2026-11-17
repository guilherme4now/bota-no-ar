import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CRM_STAGES, normalizeEmployeePhone } from './lib/scaleCrm';
export interface CrmContact { id: string; display_name: string; phone: string | null; job_title: string; active: boolean; scale_crm_records: { stage: string; notes: string; follow_up_at: string | null }[] }
export interface ScaleCrmEditorProps { contact: CrmContact | null; saving: boolean; onClose: () => void; onSave: (data: Record<string, unknown>) => Promise<void> }
export default function ScaleCrmEditor({ contact, saving, onClose, onSave }: ScaleCrmEditorProps) {
  const record = contact?.scale_crm_records?.[0];
  const [form, setForm] = useState({ display_name: contact?.display_name || '', phone: contact?.phone || '', job_title: contact?.job_title || '', stage: record?.stage || (contact?.active === false ? 'inactive' : 'active'), notes: record?.notes || '', follow_up_at: record?.follow_up_at || '' });
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const update = (field: string, value: string) => { setForm({ ...form, [field]: value }); setConfirming(false); };
  async function submit() {
    setError('');
    try {
      const phone = normalizeEmployeePhone(form.phone);
      if (!form.display_name.trim()) throw new Error('Informe o nome do funcionário.');
      if (!confirming) { setConfirming(true); return; }
      await onSave({ ...form, phone, employee_id: contact?.id, confirmed: true });
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
  }
  return <div className="auth-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="crm-editor-title" className="scale-crm-editor bg-card text-card-foreground border border-border">
    <h3 id="crm-editor-title">{contact ? 'Ficha do funcionário' : 'Novo funcionário'}</h3>
    <form className="auth-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label>Nome<input required maxLength={160} value={form.display_name} onChange={(e) => update('display_name', e.target.value)} /></label>
      <label>WhatsApp<input type="tel" placeholder="55 11 99999-9999" value={form.phone} onChange={(e) => update('phone', e.target.value)} /></label>
      <label>Cargo<input maxLength={160} value={form.job_title} onChange={(e) => update('job_title', e.target.value)} /></label>
      <label>Etapa<select className="admin-select" value={form.stage} onChange={(e) => update('stage', e.target.value)}>{Object.entries(CRM_STAGES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Próximo acompanhamento<input type="date" value={form.follow_up_at} onChange={(e) => update('follow_up_at', e.target.value)} /></label>
      <label>Observações<textarea maxLength={4000} rows={3} value={form.notes} onChange={(e) => update('notes', e.target.value)} /></label>
      {confirming && <div role="status" className="border border-border rounded-md p-3"><strong>Confirmar alteração</strong><p>{form.display_name} · {form.phone || 'Sem WhatsApp'} · {CRM_STAGES[form.stage as keyof typeof CRM_STAGES]}{form.follow_up_at ? ` · Acompanhar em ${form.follow_up_at}` : ''}</p><p>{form.stage === 'inactive' ? 'Este funcionário ficará inativo e não receberá respostas automáticas.' : 'O telefone cadastrado identificará este funcionário no WhatsApp do Escala.'}</p></div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button><Button type="submit" disabled={saving}>{saving ? 'Salvando…' : confirming ? 'Confirmar e salvar' : 'Revisar alterações'}</Button></div>
    </form>
  </section></div>;
}