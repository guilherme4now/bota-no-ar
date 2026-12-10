import { useEffect, useState } from 'react';
import {
  FileText,
  ShieldCheck,
  Settings,
  Download,
  XCircle,
  CheckCircle2,
  AlertTriangle,
  Upload,
  MessageCircle,
  Send,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { nfseApiFetch } from './lib/api';

export interface NfseModuleProps {
  companyId: string;
  companyName: string;
  initialSection?: string | undefined;
}

type NfseTab = 'issue' | 'invoices' | 'config' | 'simulation';

interface NfseConfigRow {
  company_id: string;
  environment: 'restricted' | 'production';
  cnpj: string;
  city_code: string;
  municipal_subscription: string | null;
  simples_option: '2' | '3';
  simples_apuration: '1' | '2' | '3';
  simples_total_tax_percent: string;
  dps_series: string;
  default_service_code: string | null;
  default_nbs_code: string | null;
  has_certificate: boolean;
  cert_subject: string | null;
  cert_cnpj: string | null;
  cert_valid_until: string | null;
}

interface NfseInvoiceRow {
  id: string;
  environment: 'restricted' | 'production';
  dps_series: string;
  dps_number: number;
  access_key: string | null;
  nfse_number: string | null;
  status: 'pending' | 'authorized' | 'rejected' | 'cancelled' | 'pending_reconciliation';
  competence: string;
  service_code: string;
  description: string;
  value_cents: number;
  taker_tax_id: string | null;
  taker_name: string | null;
  error_message: string | null;
  issued_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function resolveTab(section?: string): NfseTab {
  if (section === 'invoices' || section === 'config' || section === 'simulation' || section === 'issue') return section;
  return 'issue';
}

export default function NfseModule({ companyId, companyName, initialSection }: NfseModuleProps) {
  const [tab, setTab] = useState<NfseTab>(() => resolveTab(initialSection));
  const [config, setConfig] = useState<NfseConfigRow | null>(null);
  const [invoices, setInvoices] = useState<NfseInvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendReady, setBackendReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // WhatsApp simulation state (non-mutating preview)
  const [simInput, setSimInput] = useState('Emitir NF de R$ 450,00 para Clínica Central (CNPJ 12.345.678/0001-90) por manutenção preventiva');
  const [simMessages, setSimMessages] = useState<Array<{ id: number; sender: 'user' | 'agent'; text: string }>>([
    {
      id: 1,
      sender: 'agent',
      text: 'Olá! Aqui você testa como será emitir NFS-e Nacional direto pelo WhatsApp. Envie um pedido abaixo (ex.: valor, cliente e serviço). Nenhuma nota real é emitida na simulação.',
    },
  ]);
  const [simInvoices, setSimInvoices] = useState<NfseInvoiceRow[]>([]);

  // Fiscal config form state
  const [cfgForm, setCfgForm] = useState({
    environment: 'restricted' as 'restricted' | 'production',
    cnpj: '',
    city_code: '',
    municipal_subscription: '',
    simples_option: '3' as '2' | '3',
    simples_apuration: '1' as '1' | '2' | '3',
    simples_total_tax_percent: '6.00',
    dps_series: '1',
    default_service_code: '',
    default_nbs_code: '',
  });

  // Certificate A1 upload form state
  const [pfxFile, setPfxFile] = useState<File | null>(null);
  const [pfxPassword, setPfxPassword] = useState('');

  // Issue invoice form state
  const [issueForm, setIssueForm] = useState({
    service_code: '',
    nbs_code: '',
    description: '',
    value_brl: '',
    taker_tax_id: '',
    taker_name: '',
    taker_email: '',
    competence: new Date().toISOString().slice(0, 10),
  });

  async function loadAll() {
    if (!companyId) {
      setBackendReady(false);
      setLoading(false);
      if (!initialSection) setTab('simulation');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [cfgRes, invRes] = await Promise.all([
        nfseApiFetch(`/config?company_id=${companyId}`),
        nfseApiFetch(`/invoices?company_id=${companyId}`),
      ]);
      const cfgBody = await cfgRes.json().catch(() => ({}));
      const invBody = await invRes.json().catch(() => ({}));
      if (!cfgRes.ok || !invRes.ok) {
        // Tables/secrets not yet provisioned in Lovable Cloud — keep module usable in preview mode
        setBackendReady(false);
        if (!initialSection) setTab('simulation');
        return;
      }

      setBackendReady(true);
      const c = (cfgBody.data ?? null) as NfseConfigRow | null;
      setConfig(c);
      setInvoices((invBody.data ?? []) as NfseInvoiceRow[]);
      if (c) {
        setCfgForm({
          environment: c.environment,
          cnpj: c.cnpj,
          city_code: c.city_code,
          municipal_subscription: c.municipal_subscription || '',
          simples_option: c.simples_option,
          simples_apuration: c.simples_apuration,
          simples_total_tax_percent: c.simples_total_tax_percent,
          dps_series: c.dps_series,
          default_service_code: c.default_service_code || '',
          default_nbs_code: c.default_nbs_code || '',
        });
        if (c.default_service_code) {
          setIssueForm((prev) => ({
            ...prev,
            service_code: prev.service_code || c.default_service_code || '',
            nbs_code: prev.nbs_code || c.default_nbs_code || '',
          }));
        }
      } else if (!initialSection) {
        setTab('config');
      }
    } catch {
      setBackendReady(false);
      if (!initialSection) setTab('simulation');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [companyId]);

  function runWhatsappSimulation(e: React.FormEvent) {
    e.preventDefault();
    const text = simInput.trim();
    if (!text) return;

    const valMatch = text.match(/R\$\s*([\d.,]+)/i) || text.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
    const parsedVal = valMatch?.[1] ? Number(valMatch[1].replace(/\./g, '').replace(',', '.')) : 450;
    const valueCents = Number.isFinite(parsedVal) && parsedVal > 0 ? Math.round(parsedVal * 100) : 45000;
    const cnpjMatch = text.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/);
    const num = 202600042 + simInvoices.length;
    const fakeKey = `3550308221234567800019000001${String(num).padStart(22, '0')}`;

    const created: NfseInvoiceRow = {
      id: `sim-${Date.now()}`,
      environment: 'restricted',
      dps_series: '1',
      dps_number: num,
      access_key: fakeKey,
      nfse_number: String(num),
      status: 'authorized',
      competence: new Date().toISOString().slice(0, 10),
      service_code: '010701',
      description: text,
      value_cents: valueCents,
      taker_tax_id: cnpjMatch ? cnpjMatch[0].replace(/\D/g, '') : '12345678000190',
      taker_name: 'Cliente da Simulação',
      error_message: null,
      issued_at: new Date().toISOString(),
      cancelled_at: null,
      created_at: new Date().toISOString(),
    };

    setSimInvoices((prev) => [created, ...prev]);
    setSimMessages((prev) => [
      ...prev,
      { id: prev.length + 1, sender: 'user', text },
      {
        id: prev.length + 2,
        sender: 'agent',
        text: `[SIMULAÇÃO] NFS-e #${num} autorizada no valor de ${formatBRL(valueCents)} (código 010701). Chave simulada: ${fakeKey.slice(0, 16)}… — PDF DANFSe pronto para envio ao cliente.`,
      },
    ]);
    setSimInput('');
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await nfseApiFetch('/config', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...cfgForm }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Erro ao salvar configuração fiscal.');
      setConfig(body.data);
      setBackendReady(true);
      setNotice('Configuração fiscal salva com sucesso.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar configuração.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadCertificate(e: React.FormEvent) {
    e.preventDefault();
    if (!pfxFile || !pfxPassword) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const buf = await pfxFile.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      const pfx_b64 = btoa(bin);

      const res = await nfseApiFetch('/certificate', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, pfx_b64, passphrase: pfxPassword }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível validar o certificado A1.');
      setConfig(body.data);
      setPfxFile(null);
      setPfxPassword('');
      setNotice('Certificado A1 validado e armazenado com criptografia.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar certificado.');
    } finally {
      setBusy(false);
    }
  }

  async function issueInvoice(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const parsedValue = Number(issueForm.value_brl.replace(/\./g, '').replace(',', '.'));
      const value_cents = Math.round(parsedValue * 100);
      if (!Number.isFinite(value_cents) || value_cents <= 0) {
        throw new Error('Informe um valor válido em reais.');
      }

      const res = await nfseApiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          idempotency_key: crypto.randomUUID(),
          competence: issueForm.competence,
          service_code: issueForm.service_code,
          nbs_code: issueForm.nbs_code || undefined,
          description: issueForm.description,
          value_cents,
          taker: issueForm.taker_tax_id
            ? {
                tax_id: issueForm.taker_tax_id,
                name: issueForm.taker_name,
                email: issueForm.taker_email || '',
              }
            : undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.data?.error_message || body.error || 'Nota recusada pelo Sistema Nacional NFS-e.');
      setNotice(`NFS-e autorizada! Chave: ${body.data?.access_key || '—'}`);
      setIssueForm((prev) => ({ ...prev, description: '', value_brl: '' }));
      await loadAll();
      setTab('invoices');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao emitir NFS-e.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelInvoice(invoice: NfseInvoiceRow) {
    const reason = window.prompt('Motivo do cancelamento (mínimo 15 caracteres):', 'Erro no preenchimento da nota fiscal');
    if (!reason || reason.trim().length < 15) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await nfseApiFetch('/invoices/cancel', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          invoice_id: invoice.id,
          reason_code: '1',
          reason: reason.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Não foi possível cancelar a nota.');
      setNotice('Nota cancelada no Sistema Nacional NFS-e.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadDanfse(invoice: NfseInvoiceRow) {
    setBusy(true);
    setError('');
    try {
      const res = await nfseApiFetch(`/invoices/danfse?company_id=${companyId}&invoice_id=${invoice.id}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'DANFSe indisponível.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao baixar DANFSe.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p role="status" className="p-6 text-sm text-muted-foreground">Carregando módulo NFS-e Nacional…</p>;
  }

  const readyToIssue = backendReady && Boolean(config?.has_certificate);

  return (
    <section className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs uppercase tracking-wide text-muted-foreground">{companyName}</span>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            NFS-e Nacional
            <span className="rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-xs font-medium">
              Em breve via WhatsApp
            </span>
          </h2>
        </div>
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          <Button type="button" size="sm" variant={tab === 'simulation' ? 'default' : 'ghost'} onClick={() => setTab('simulation')}>
            <MessageCircle className="h-4 w-4 mr-1" /> Simulação WhatsApp
          </Button>
          <Button type="button" size="sm" variant={tab === 'issue' ? 'default' : 'ghost'} onClick={() => setTab('issue')}>
            <FileText className="h-4 w-4 mr-1" /> Emitir
          </Button>
          <Button type="button" size="sm" variant={tab === 'invoices' ? 'default' : 'ghost'} onClick={() => setTab('invoices')}>
            <CheckCircle2 className="h-4 w-4 mr-1" /> Notas ({invoices.length})
          </Button>
          <Button type="button" size="sm" variant={tab === 'config' ? 'default' : 'ghost'} onClick={() => setTab('config')}>
            <Settings className="h-4 w-4 mr-1" /> Fiscal &amp; A1
          </Button>
        </div>
      </header>

      {!backendReady && (
        <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Modo demonstração ativo (Em breve na sua conta):</strong> você já pode testar a <strong>Simulação WhatsApp</strong> abaixo. Para emitir notas reais no Sistema Nacional NFS-e, conclua a criação das tabelas fiscais e dos 3 Secrets (`NFSE_SIGNER_URL`, `NFSE_SIGNER_TOKEN`, `NFSE_CERT_ENCRYPTION_KEY`) no Lovable Cloud.
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'simulation' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-4">
          <div className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
              <strong className="text-sm flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-primary" /> Simulador: Emita NF através do WhatsApp
              </strong>
              <span className="text-[11px] text-muted-foreground">Simulação · sem valor fiscal</span>
            </div>
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1" role="log" aria-live="polite">
              {simMessages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.sender === 'user'
                      ? 'ml-auto max-w-[85%] rounded-xl bg-primary text-primary-foreground px-3 py-2 text-xs'
                      : 'mr-auto max-w-[90%] rounded-xl bg-muted text-foreground px-3 py-2 text-xs'
                  }
                >
                  {m.text}
                </div>
              ))}
            </div>
            <form onSubmit={runWhatsappSimulation} className="flex gap-2 pt-2 border-t border-border">
              <input
                className="flex-1 min-w-0 text-xs"
                aria-label="Mensagem de simulação de NFS-e"
                placeholder="Ex.: Emitir NF de R$ 320,00 para João Silva por consultoria"
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
              />
              <Button type="submit" size="sm">
                <Send className="h-3.5 w-3.5 mr-1" /> Simular
              </Button>
            </form>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <strong className="text-sm block">Notas geradas na simulação ({simInvoices.length})</strong>
            {simInvoices.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Envie uma mensagem ao lado para ver a prévia da NFS-e Nacional sendo gerada instantaneamente.
              </p>
            ) : (
              <div className="space-y-2">
                {simInvoices.map((inv) => (
                  <div key={inv.id} className="rounded-lg border border-border bg-muted/20 p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong>NFS-e #{inv.nfse_number}</strong>
                      <span className="rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-medium">
                        Simulada
                      </span>
                    </div>
                    <p className="text-muted-foreground">{formatBRL(inv.value_cents)} · {inv.competence}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{inv.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'issue' && (
        <form onSubmit={(e) => void issueInvoice(e)} className="rounded-xl border border-border bg-card p-5 space-y-4">
          {!readyToIssue && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              Complete os dados fiscais e envie o certificado digital A1 na aba <strong>Fiscal &amp; A1</strong> antes de emitir notas reais.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium">
              Valor (R$)
              <input
                required
                placeholder="150,00"
                className="w-full mt-1"
                value={issueForm.value_brl}
                onChange={(e) => setIssueForm({ ...issueForm, value_brl: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium">
              Código Tributação Nacional (6 dígitos)
              <input
                required
                maxLength={6}
                placeholder="010701"
                className="w-full mt-1"
                value={issueForm.service_code}
                onChange={(e) => setIssueForm({ ...issueForm, service_code: e.target.value.replace(/\D/g, '') })}
              />
            </label>
            <label className="text-xs font-medium">
              Competência
              <input
                type="date"
                required
                className="w-full mt-1"
                value={issueForm.competence}
                onChange={(e) => setIssueForm({ ...issueForm, competence: e.target.value })}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium">
              CPF ou CNPJ do Tomador (opcional)
              <input
                className="w-full mt-1"
                placeholder="Somente números"
                value={issueForm.taker_tax_id}
                onChange={(e) => setIssueForm({ ...issueForm, taker_tax_id: e.target.value.replace(/\D/g, '') })}
              />
            </label>
            <label className="text-xs font-medium">
              Nome / Razão Social do Tomador
              <input
                className="w-full mt-1"
                required={Boolean(issueForm.taker_tax_id)}
                value={issueForm.taker_name}
                onChange={(e) => setIssueForm({ ...issueForm, taker_name: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium">
              E-mail do Tomador (opcional)
              <input
                type="email"
                className="w-full mt-1"
                value={issueForm.taker_email}
                onChange={(e) => setIssueForm({ ...issueForm, taker_email: e.target.value })}
              />
            </label>
          </div>
          <label className="block text-xs font-medium">
            Descrição do Serviço
            <textarea
              required
              rows={3}
              maxLength={2000}
              className="w-full mt-1 rounded-md border border-border bg-background p-2 text-sm"
              placeholder="Descreva o serviço prestado…"
              value={issueForm.description}
              onChange={(e) => setIssueForm({ ...issueForm, description: e.target.value })}
            />
          </label>
          <Button type="submit" disabled={busy || !readyToIssue}>
            {busy ? 'Emitindo no Sistema Nacional…' : `Emitir NFS-e (${config?.environment === 'production' ? 'Produção' : 'Homologação'})`}
          </Button>
        </form>
      )}

      {tab === 'invoices' && (
        <div className="rounded-xl border border-border bg-card divide-y divide-border">
          {invoices.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">Nenhuma nota fiscal real emitida ainda.</p>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{inv.nfse_number ? `NFS-e #${inv.nfse_number}` : `DPS #${inv.dps_number}`}</strong>
                    <span className="text-xs rounded px-2 py-0.5 bg-muted">{inv.status}</span>
                    <span className="text-xs text-muted-foreground">{inv.environment === 'production' ? 'Produção' : 'Homologação'}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {formatBRL(inv.value_cents)} · {inv.taker_name || 'Sem tomador'} · {inv.competence}
                  </p>
                  {inv.error_message && <p className="text-xs text-destructive mt-1">{inv.error_message}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {inv.status === 'authorized' && inv.access_key && (
                    <>
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void downloadDanfse(inv)}>
                        <Download className="h-3.5 w-3.5 mr-1" /> DANFSe PDF
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void cancelInvoice(inv)}>
                        <XCircle className="h-3.5 w-3.5 mr-1 text-destructive" /> Cancelar
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'config' && (
        <div className="space-y-5">
          <form onSubmit={(e) => void saveConfig(e)} className="rounded-xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-semibold">1. Dados Fiscais da Empresa</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-medium">
                Ambiente
                <select
                  className="admin-select w-full mt-1"
                  value={cfgForm.environment}
                  onChange={(e) => setCfgForm({ ...cfgForm, environment: e.target.value as 'restricted' | 'production' })}
                >
                  <option value="restricted">Produção Restrita (Testes)</option>
                  <option value="production">Produção (Validade Jurídica)</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                CNPJ (14 dígitos)
                <input
                  required
                  className="w-full mt-1"
                  value={cfgForm.cnpj}
                  onChange={(e) => setCfgForm({ ...cfgForm, cnpj: e.target.value.replace(/\D/g, '') })}
                />
              </label>
              <label className="text-xs font-medium">
                Código IBGE Município (7 dígitos)
                <input
                  required
                  className="w-full mt-1"
                  value={cfgForm.city_code}
                  onChange={(e) => setCfgForm({ ...cfgForm, city_code: e.target.value.replace(/\D/g, '') })}
                />
              </label>
              <label className="text-xs font-medium">
                Regime Simples Nacional
                <select
                  className="admin-select w-full mt-1"
                  value={cfgForm.simples_option}
                  onChange={(e) => setCfgForm({ ...cfgForm, simples_option: e.target.value as '2' | '3' })}
                >
                  <option value="3">ME / EPP (Simples Nacional)</option>
                  <option value="2">MEI</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                Alíquota Simples (%)
                <input
                  required
                  className="w-full mt-1"
                  placeholder="6.00"
                  value={cfgForm.simples_total_tax_percent}
                  onChange={(e) => setCfgForm({ ...cfgForm, simples_total_tax_percent: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Série DPS (1–49999)
                <input
                  required
                  className="w-full mt-1"
                  value={cfgForm.dps_series}
                  onChange={(e) => setCfgForm({ ...cfgForm, dps_series: e.target.value.replace(/\D/g, '') })}
                />
              </label>
            </div>
            <Button type="submit" disabled={busy || !companyId}>
              Salvar dados fiscais
            </Button>
          </form>

          <form onSubmit={(e) => void uploadCertificate(e)} className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" /> 2. Certificado Digital e-CNPJ A1 (.pfx)
              </h3>
              {config?.has_certificate && (
                <span className="text-xs rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5">
                  Ativo · válido até {config.cert_valid_until ? new Date(config.cert_valid_until).toLocaleDateString('pt-BR') : '—'}
                </span>
              )}
            </div>
            {config?.cert_subject && (
              <p className="text-xs text-muted-foreground">Titular: {config.cert_subject}</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-medium">
                Arquivo .pfx / .p12
                <input
                  type="file"
                  accept=".pfx,.p12"
                  className="w-full mt-1"
                  onChange={(e) => setPfxFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="text-xs font-medium">
                Senha do certificado
                <input
                  type="password"
                  autoComplete="new-password"
                  className="w-full mt-1"
                  value={pfxPassword}
                  onChange={(e) => setPfxPassword(e.target.value)}
                />
              </label>
            </div>
            <Button type="submit" variant="outline" disabled={busy || !pfxFile || !pfxPassword || !config}>
              <Upload className="h-4 w-4 mr-1" /> Validar e salvar certificado A1
            </Button>
          </form>
        </div>
      )}
    </section>
  );
}
