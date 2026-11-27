import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, Check, FileText, LoaderCircle, Scale, Upload, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  extractCctWithAI,
  saveApprovedCctRules,
  type ExtractedCctDocument,
  type ExtractedCctRule,
} from '@/lib/scale/scale-ai-import.functions';

export function ScaleCctImporter({
  open,
  onOpenChange,
  companyId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
}) {
  const runExtract = useServerFn(extractCctWithAI);
  const saveCctFn = useServerFn(saveApprovedCctRules);
  const [savingApproval, setSavingApproval] = useState(false);
  const [docName, setDocName] = useState('');
  const [rawText, setRawText] = useState('');
  const [pdfPayload, setPdfPayload] = useState<{ base64: string; mimeType: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [extracted, setExtracted] = useState<ExtractedCctDocument | null>(null);
  const [savedNotice, setSavedNotice] = useState('');

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('O arquivo deve ter no máximo 5 MB.');
      return;
    }
    setDocName(file.name);
    setError('');
    setSavedNotice('');
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      setPdfPayload({ base64: btoa(binary), mimeType: 'application/pdf' });
      setRawText('');
      return;
    }
    setPdfPayload(null);
    try {
      const text = await file.text();
      setRawText(text);
    } catch {
      setError('Não foi possível ler o arquivo.');
    }
  }

  async function handleAnalyze() {
    if (!pdfPayload && rawText.trim().length < 30) {
      setError('Envie um PDF ou cole o texto da convenção coletiva (mínimo 30 caracteres).');
      return;
    }
    setLoading(true);
    setError('');
    setSavedNotice('');
    try {
      const res = await runExtract({
        data: {
          documentName: docName || 'Convencao-Coletiva.txt',
          textContent: rawText.trim(),
          ...(pdfPayload ? { fileBase64: pdfPayload.base64, mimeType: pdfPayload.mimeType } : {}),
        },
      });
      setExtracted(res.result);
    } catch {
      setError('Não foi possível analisar o documento agora.');
    } finally {
      setLoading(false);
    }
  }

  function toggleRule(id: string) {
    if (!extracted) return;
    setExtracted({
      ...extracted,
      rules: extracted.rules.map((r) => (r.id === id ? { ...r, approved: !r.approved } : r)),
    });
  }

  async function handleApproveRules() {
    if (!extracted) return;
    const approved: ExtractedCctRule[] = extracted.rules.filter((r) => r.approved);
    if (approved.length === 0) {
      setError('Marque pelo menos uma regra revisada para aprovar.');
      return;
    }
    setSavingApproval(true);
    setError('');
    setSavedNotice('');
    try {
      const key = `atentai:cct:${companyId}`;
      localStorage.setItem(
        key,
        JSON.stringify({
          ...extracted,
          rules: approved,
          approvedAt: new Date().toISOString(),
        }),
      );
      const res = await saveCctFn({
        data: {
          companyId,
          documentName: extracted.documentName,
          unionName: extracted.unionName,
          category: extracted.category,
          territory: extracted.territory,
          validity: extracted.validity,
          salaryFloor: extracted.salaryFloor,
          rules: approved,
        },
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setSavedNotice(res.message);
      }
    } catch {
      setError('Não foi possível salvar as regras aprovadas agora.');
    } finally {
      setSavingApproval(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="h-5 w-5" /> Convenção Coletiva (CCT) — Leitura e Conferência
          </DialogTitle>
          <DialogDescription>
            Envie um arquivo TXT/CSV ou cole o texto da Convenção Coletiva. A IA extrai sindicato, vigência, piso e cláusulas sem inventar exigências legais. Nenhuma regra é aplicada sem sua aprovação.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted">
              <Upload className="h-4 w-4" />
              <span>Selecionar documento (.pdf, .txt, .csv)</span>
              <input
                type="file"
                accept=".pdf,.txt,.csv,.md"
                className="hidden"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </label>
            {docName && <span className="text-xs text-muted-foreground"><FileText className="inline h-3.5 w-3.5 mr-1" />{docName}</span>}
          </div>

          <textarea
            className="w-full rounded-md border border-border bg-background p-3 text-xs text-foreground"
            rows={5}
            placeholder="Cole aqui o texto da Convenção Coletiva (sindicato, vigência, cláusulas de jornada, intervalos, domingos, feriados, adicionais e folgas compensatórias)..."
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />

          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={loading || (!pdfPayload && rawText.trim().length < 30)} onClick={() => void handleAnalyze()}>
              {loading ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Analisando cláusulas…</> : 'Extrair regras com IA'}
            </Button>
          </div>

          {error && <p className="text-xs text-destructive" role="alert">{error}</p>}

          {extracted && (
            <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div><span className="text-muted-foreground">Sindicato:</span> <strong>{extracted.unionName}</strong></div>
                <div><span className="text-muted-foreground">Categoria:</span> <strong>{extracted.category}</strong></div>
                <div><span className="text-muted-foreground">Abrangência:</span> <strong>{extracted.territory}</strong></div>
                <div><span className="text-muted-foreground">Vigência:</span> <strong>{extracted.validity}</strong></div>
                <div className="sm:col-span-2"><span className="text-muted-foreground">Piso / Reajuste:</span> <strong>{extracted.salaryFloor}</strong></div>
              </div>

              <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>{extracted.legalNotice}</span>
              </div>

              <div className="space-y-2">
                <strong className="text-xs">Regras identificadas ({extracted.rules.length}) — marque para aprovar:</strong>
                {extracted.rules.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhuma cláusula específica encontrada no trecho enviado.</p>
                ) : (
                  extracted.rules.map((rule) => (
                    <label key={rule.id} className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background p-3 text-xs">
                      <input type="checkbox" checked={rule.approved} onChange={() => toggleRule(rule.id)} className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong>{rule.title}</strong>
                          <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-medium">{rule.clause}</span>
                        </div>
                        <p className="mt-1 text-muted-foreground">{rule.summary}</p>
                        {rule.needsLegalReview && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-amber-600">
                            <AlertTriangle className="h-3 w-3" /> Recomenda validação jurídica/contábil
                          </span>
                        )}
                      </div>
                    </label>
                  ))
                )}
              </div>

              {savedNotice && <p className="text-xs font-medium text-emerald-600">{savedNotice}</p>}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                  <X className="h-4 w-4" /> Fechar
                </Button>
                <Button type="button" size="sm" disabled={savingApproval} onClick={() => void handleApproveRules()}>
                  <Check className="h-4 w-4" /> {savingApproval ? 'Salvando…' : 'Aprovar regras selecionadas'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
