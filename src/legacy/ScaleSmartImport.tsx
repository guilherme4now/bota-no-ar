import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, Check, FileSpreadsheet, LoaderCircle, Upload, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import type { CrmContact } from './ScaleCrmEditor';
import { extractEmployeesFromPdfWithAI } from '@/lib/scale/scale-ai-import.functions';

type ParsedEmployee = {
  rowIndex: number;
  selected: boolean;
  display_name: string;
  job_title: string;
  sector: string;
  shift: string;
  phone: string;
  isDuplicate: boolean;
  issues: string[];
};

function detectDelimiter(line: string): string {
  const semi = (line.match(/;/g) || []).length;
  const tab = (line.match(/\t/g) || []).length;
  const comma = (line.match(/,/g) || []).length;
  if (tab >= semi && tab >= comma && tab > 0) return '\t';
  return semi >= comma && semi > 0 ? ';' : ',';
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function ScaleSmartImport({
  open,
  onOpenChange,
  companyId,
  unitId,
  existingContacts,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  unitId: string;
  existingContacts: CrmContact[];
  onImported: () => void;
}) {
  const extractPdf = useServerFn(extractEmployeesFromPdfWithAI);
  const [rows, setRows] = useState<ParsedEmployee[]>([]);
  const [rawText, setRawText] = useState('');
  const [readingPdf, setReadingPdf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [includeInScale, setIncludeInScale] = useState(true);
  const [feedback, setFeedback] = useState('');

  function parseText(content: string) {
    setFeedback('');
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = lines[0];
    if (!firstLine) {
      setRows([]);
      return;
    }

    const delimiter = detectDelimiter(firstLine);
    const hasHeader = /nome|cargo|setor|departamento|turno|jornada|telefone|whatsapp/i.test(firstLine);
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const parsed: ParsedEmployee[] = dataLines.map((line, idx) => {
      const cols = line.split(delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
      const display_name = (cols[0] || '').slice(0, 120);
      const job_title = (cols[1] || 'Colaborador').slice(0, 80);
      const sector = (cols[2] || 'Geral').slice(0, 60);
      const shift = (cols[3] || '5x2_8h24').slice(0, 60);
      const phone = normalizePhone(cols[4] || '');

      const issues: string[] = [];
      if (display_name.length < 2) issues.push('Nome inválido');
      if (cols[4] && phone.length < 12) issues.push('Telefone incompleto');

      const isDuplicate = existingContacts.some(
        (c) =>
          c.display_name.trim().toLowerCase() === display_name.trim().toLowerCase() ||
          (phone && c.phone && c.phone.replace(/\D/g, '') === phone),
      );

      return {
        rowIndex: idx + 1,
        selected: !isDuplicate && display_name.length >= 2,
        display_name,
        job_title,
        sector,
        shift,
        phone,
        isDuplicate,
        issues,
      };
    });

    setRows(parsed);
  }

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setFeedback('');
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      if (file.size > 5 * 1024 * 1024) {
        setFeedback('O PDF deve ter no máximo 5 MB.');
        return;
      }
      setReadingPdf(true);
      try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        const res = await extractPdf({
          data: { documentName: file.name, fileBase64: btoa(binary), mimeType: 'application/pdf' },
        });
        if (!res.ok) {
          setFeedback(res.message);
          return;
        }
        const mapped: ParsedEmployee[] = res.employees.map((e, idx) => {
          const phone = normalizePhone(e.phone || '');
          const isDuplicate = existingContacts.some(
            (c) =>
              c.display_name.trim().toLowerCase() === (e.display_name || '').trim().toLowerCase() ||
              (phone && c.phone && c.phone.replace(/\D/g, '') === phone),
          );
          return {
            rowIndex: idx + 1,
            selected: !isDuplicate && (e.display_name || '').trim().length >= 2,
            display_name: (e.display_name || '').slice(0, 120),
            job_title: (e.job_title || 'Colaborador').slice(0, 80),
            sector: (e.sector || 'Geral').slice(0, 60),
            shift: (e.shift || '5x2_8h24').slice(0, 60),
            phone,
            isDuplicate,
            issues: (e.display_name || '').trim().length < 2 ? ['Nome inválido'] : [],
          };
        });
        setRows(mapped);
        if (mapped.length === 0) setFeedback('Nenhum colaborador identificado no PDF.');
      } catch {
        setFeedback('Não foi possível interpretar o PDF.');
      } finally {
        setReadingPdf(false);
      }
      return;
    }
    const text = await file.text();
    setRawText(text);
    parseText(text);
  }

  async function handleConfirmImport() {
    const selected = rows.filter((r) => r.selected && r.display_name.length >= 2);
    if (selected.length === 0) {
      setFeedback('Selecione pelo menos um colaborador válido para cadastrar.');
      return;
    }
    setSaving(true);
    setFeedback('');
    let created = 0;
    let failed = 0;

    for (const emp of selected) {
      try {
        const res = await apiFetch('/scale/crm', {
          method: 'POST',
          body: JSON.stringify({
            company_id: companyId,
            unit_id: unitId,
            display_name: emp.display_name,
            job_title: emp.job_title,
            phone: emp.phone || null,
            active: true,
            stage: 'active',
            sector: emp.sector,
            regime: emp.shift,
            include_in_scale: includeInScale,
            confirmed: true,
            notes: `[Setor: ${emp.sector}] [Escala: ${emp.shift}]`,
          }),
        });
        if (res.ok) created += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    setSaving(false);
    if (created > 0) {
      onImported();
      setFeedback(
        `${created} colaborador(es) cadastrado(s)${includeInScale ? ' e incluído(s) automaticamente na Escala 5x2 da unidade' : ''}.${failed > 0 ? ` (${failed} falhou)` : ''}`,
      );
      setRows([]);
      setRawText('');
    } else {
      setFeedback('Não foi possível importar os colaboradores selecionados.');
    }
  }

  const duplicateCount = rows.filter((r) => r.isDuplicate).length;
  const selectedCount = rows.filter((r) => r.selected).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" /> Importação inteligente — Escala 5x2
          </DialogTitle>
          <DialogDescription>
            Importe listas de funcionários, escalas antigas ou CSV (Nome; Cargo; Setor; Turno/Jornada; WhatsApp). Confira duplicidades e inconsistências antes de confirmar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted">
            {readingPdf ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span>{readingPdf ? 'Lendo PDF com IA…' : 'Selecionar PDF / CSV / TXT'}</span>
            <input
              type="file"
              accept=".pdf,.csv,.txt,.tsv"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
          </label>

          <textarea
            className="w-full rounded-md border border-border bg-background p-2.5 text-xs text-foreground"
            rows={4}
            placeholder={'Ou cole os dados aqui, ex.:\nAna Paula;Atendente;Atendimento;5x2_8h24;11999998888\nCarlos Lima;Operador;Caixa;5x2_8h;11988887777'}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              parseText(e.target.value);
            }}
          />

          {rows.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs text-muted-foreground">
                {rows.length} registro(s) lido(s) · <strong>{selectedCount}</strong> selecionado(s)
                {duplicateCount > 0 && ` · ${duplicateCount} duplicidade(s) desmarcada(s)`}
              </div>
              <div className="max-h-60 overflow-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="p-2">Usar</th>
                      <th className="p-2">Nome</th>
                      <th className="p-2">Cargo</th>
                      <th className="p-2">Setor</th>
                      <th className="p-2">Jornada</th>
                      <th className="p-2">Conferência</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.rowIndex} className="border-t border-border">
                        <td className="p-2">
                          <input
                            type="checkbox"
                            checked={r.selected}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item, idx) =>
                                  idx === i ? { ...item, selected: e.target.checked } : item,
                                ),
                              )
                            }
                          />
                        </td>
                        <td className="p-2 font-medium">{r.display_name || '—'}</td>
                        <td className="p-2">{r.job_title}</td>
                        <td className="p-2">{r.sector}</td>
                        <td className="p-2">{r.shift}</td>
                        <td className="p-2">
                          {r.isDuplicate ? (
                            <span className="inline-flex items-center gap-1 text-amber-600">
                              <AlertTriangle className="h-3 w-3" /> Duplicidade
                            </span>
                          ) : r.issues.length > 0 ? (
                            <span className="text-amber-600">{r.issues.join(', ')}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-600">
                              <Check className="h-3 w-3" /> Pronto
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {feedback && (
            <div className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
              {feedback}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeInScale}
              onChange={(e) => setIncludeInScale(e.target.checked)}
            />
            <span>Incluir automaticamente na Escala 5x2 da unidade (vincula aos turnos do setor)</span>
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" /> Fechar
            </Button>
            <Button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={() => void handleConfirmImport()}
            >
              <Check className="h-4 w-4" /> {saving ? 'Importando…' : `Confirmar cadastro (${selectedCount})`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
