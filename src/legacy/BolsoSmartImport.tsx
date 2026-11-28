import { useState } from 'react';
import { AlertTriangle, Check, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';

type ExistingEntry = {
  id: string;
  description?: string | null;
  amount_cents: number;
  entry_date: string;
  kind: string;
};

type ParsedRow = {
  rowIndex: number;
  selected: boolean;
  entry_date: string;
  description: string;
  amount_cents: number;
  kind: 'income' | 'expense';
  category_name: string;
  isDuplicate: boolean;
  issues: string[];
};

function parseBrazilianAmountCents(raw: string): number {
  const cleaned = raw.replace(/[R$\s]/g, '').trim();
  if (!cleaned) return 0;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const num = Number(normalized);
  return Number.isFinite(num) ? Math.round(Math.abs(num) * 100) : 0;
}

function parseDateIso(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (br?.[1] && br[2] && br[3]) {
    const day = br[1].padStart(2, '0');
    const month = br[2].padStart(2, '0');
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    return `${year}-${month}-${day}`;
  }
  return '';
}

function detectDelimiter(headerLine: string): string {
  const semi = (headerLine.match(/;/g) || []).length;
  const tab = (headerLine.match(/\t/g) || []).length;
  const comma = (headerLine.match(/,/g) || []).length;
  if (tab >= semi && tab >= comma && tab > 0) return '\t';
  return semi >= comma && semi > 0 ? ';' : ',';
}

function inferCategory(description: string): string {
  const d = description.toLowerCase();
  if (/mercado|supermercado|padaria|feira|ifood|restaurante/.test(d)) return 'Alimentação';
  if (/aluguel|energia|luz|agua|água|internet|condominio|condomínio/.test(d)) return 'Moradia';
  if (/uber|combustivel|combustível|gasolina|onibus|ônibus|estacionamento/.test(d)) return 'Transporte';
  if (/salario|salário|pagamento|cliente|pix recebido|venda|receita/.test(d)) return 'Receita';
  if (/farmacia|farmácia|medico|médico|plano de saude|saúde/.test(d)) return 'Saúde';
  return 'Outros';
}

export function exportBolsoCsv(entries: ExistingEntry[]) {
  const header = 'Data;Descricao;Tipo;Valor_BRL';
  const lines = entries.map((e) => {
    const val = (Number(e.amount_cents || 0) / 100).toFixed(2).replace('.', ',');
    const desc = (e.description || '').replace(/;/g, ' ');
    return `${e.entry_date};${desc};${e.kind === 'income' ? 'Receita' : 'Despesa'};${val}`;
  });
  const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `atentai-bolso-relatorio-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function BolsoSmartImport({
  open,
  onOpenChange,
  existingEntries,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingEntries: ExistingEntry[];
  onImported: () => void;
}) {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);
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
    const firstCols = firstLine.toLowerCase();
    const hasHeader = /data|descri|valor|tipo|categ|date|amount/.test(firstCols);
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const parsed: ParsedRow[] = dataLines.map((line, idx) => {
      const cols = line.split(delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
      const dateRaw = cols[0] || '';
      const descRaw = cols[1] || cols[0] || '';
      const third = cols[2] || '';
      const fourth = cols[3] || '';

      let kind: 'income' | 'expense' = 'expense';
      let amountStr = third;
      if (/receita|entrada|income|credito|crédito/i.test(third)) {
        kind = 'income';
        amountStr = fourth || third;
      } else if (/despesa|saida|saída|expense|debito|débito/i.test(third)) {
        kind = 'expense';
        amountStr = fourth || third;
      } else if (third.startsWith('+') || /salario|salário|receb|venda/i.test(descRaw)) {
        kind = 'income';
      }

      const entry_date = parseDateIso(dateRaw) || new Date().toLocaleDateString('en-CA');
      const amount_cents = parseBrazilianAmountCents(amountStr);
      const description = descRaw.slice(0, 120);
      const issues: string[] = [];
      if (!parseDateIso(dateRaw)) issues.push('Data ajustada para hoje');
      if (amount_cents <= 0) issues.push('Valor inválido ou zerado');
      if (!description) issues.push('Descrição vazia');

      const isDuplicate = existingEntries.some(
        (ex) =>
          ex.entry_date === entry_date &&
          Number(ex.amount_cents) === amount_cents &&
          (ex.description || '').trim().toLowerCase() === description.trim().toLowerCase(),
      );

      return {
        rowIndex: idx + 1,
        selected: !isDuplicate && amount_cents > 0 && Boolean(description),
        entry_date,
        description,
        amount_cents,
        kind,
        category_name: inferCategory(description),
        isDuplicate,
        issues,
      };
    });

    setRows(parsed);
  }

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setRawText(text);
    parseText(text);
  }

  async function handleConfirmImport() {
    const selectedRows = rows.filter((r) => r.selected && r.amount_cents > 0 && r.description.trim());
    if (selectedRows.length === 0) {
      setFeedback('Selecione pelo menos um lançamento válido para importar.');
      return;
    }
    setSaving(true);
    setFeedback('');
    let created = 0;
    let failed = 0;
    for (const row of selectedRows) {
      try {
        const res = await apiFetch('/wallet/entries', {
          method: 'POST',
          body: JSON.stringify({
            kind: row.kind,
            amount_cents: row.amount_cents,
            description: row.description.trim(),
            entry_date: row.entry_date,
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
        `${created} lançamento(s) importado(s) sem sobrescrever dados existentes.${failed > 0 ? ` (${failed} falhou)` : ''}`,
      );
      setRows([]);
      setRawText('');
    } else {
      setFeedback('Não foi possível salvar os lançamentos selecionados.');
    }
  }

  const duplicateCount = rows.filter((r) => r.isDuplicate).length;
  const selectedCount = rows.filter((r) => r.selected).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" /> Importação inteligente — Atentai Bolso
          </DialogTitle>
          <DialogDescription>
            Envie um arquivo CSV/TXT ou cole linhas da planilha (Data; Descrição; Tipo; Valor). Nenhum registro existente é sobrescrito sem sua confirmação.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted">
              <Upload className="h-4 w-4" />
              <span>Selecionar CSV / TXT</span>
              <input
                type="file"
                accept=".csv,.txt,.tsv"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => exportBolsoCsv(existingEntries)}
              disabled={existingEntries.length === 0}
            >
              <Download className="h-4 w-4" /> Exportar relatório CSV
            </Button>
          </div>

          <textarea
            className="w-full rounded-md border border-border bg-background p-2.5 text-xs text-foreground"
            rows={4}
            placeholder={'Ou cole linhas aqui, ex.:\n2026-11-26;Supermercado Central;Despesa;245,90\n2026-11-26;Pagamento Cliente A;Receita;1800,00'}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              parseText(e.target.value);
            }}
          />

          {rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {rows.length} linha(s) lida(s) · <strong>{selectedCount}</strong> selecionada(s)
                  {duplicateCount > 0 && ` · ${duplicateCount} duplicidade(s) desmarcada(s)`}
                </span>
              </div>
              <div className="max-h-60 overflow-auto rounded-md border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="p-2">Usar</th>
                      <th className="p-2">Data</th>
                      <th className="p-2">Descrição</th>
                      <th className="p-2">Tipo</th>
                      <th className="p-2">Valor</th>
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
                        <td className="p-2">{r.entry_date}</td>
                        <td className="p-2 font-medium">{r.description || '—'}</td>
                        <td className="p-2">{r.kind === 'income' ? 'Receita' : 'Despesa'}</td>
                        <td className="p-2">
                          {(r.amount_cents / 100).toLocaleString('pt-BR', {
                            style: 'currency',
                            currency: 'BRL',
                          })}
                        </td>
                        <td className="p-2">
                          {r.isDuplicate ? (
                            <span className="inline-flex items-center gap-1 text-amber-600">
                              <AlertTriangle className="h-3 w-3" /> Duplicidade
                            </span>
                          ) : r.issues.length > 0 ? (
                            <span className="text-amber-600">{r.issues.join(', ')}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-600">
                              <Check className="h-3 w-3" /> OK ({r.category_name})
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

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" /> Fechar
            </Button>
            <Button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={() => void handleConfirmImport()}
            >
              <Check className="h-4 w-4" /> {saving ? 'Importando…' : `Confirmar importação (${selectedCount})`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
