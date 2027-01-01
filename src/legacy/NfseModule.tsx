import { useEffect, useMemo, useRef, useState } from 'react';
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
  Copy,
  Check,
  Search,
  Share2,
  BookmarkPlus,
  Repeat,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  COMMON_NFSE_SERVICES,
  buildClientWhatsappShareUrl,
  formatCentsBRL,
  formatCpfCnpj,
  onlyDigits,
  parseNfseWhatsappMessage,
  suggestServiceFromDescription,
  validateCpfOrCnpj,
  type ParsedNfseMessage,
} from '@/lib/nfse-whatsapp-parser';
import { runFiscalAudit } from '@/lib/nfse-fiscal-audit';
import { brasiliaDate } from '@/lib/nfse-dps';
import { certificateMatches, fiscalLayoutBlocked, validCompetence } from '@/lib/nfse-safety';
import { NATIONAL_NFSE_PORTAL_URL } from '@/lib/nfse-identity';
import { nfseApiFetch } from './lib/api';

export interface NfseModuleProps {
  companyId: string;
  companyName: string;
  initialSection?: string | undefined;
}

import { ModuleNavigation } from './ModuleNavigation';
import { NfseEasyStart } from './NfseEasyStart';

type NfseTab = 'start' | 'issue' | 'invoices' | 'config' | 'simulation';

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

interface SavedTaker {
  tax_id: string;
  name: string;
  email: string;
  phone?: string;
}

function resolveTab(section?: string): NfseTab {
  if (section === 'start' || section === 'invoices' || section === 'config' || section === 'simulation' || section === 'issue') return section;
  return 'start';
}

function readSavedTakers(companyId: string): SavedTaker[] {
  try {
    const raw = localStorage.getItem(`atentai:nfse:takers:${companyId || 'local'}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function writeSavedTakers(companyId: string, list: SavedTaker[]) {
  try {
    localStorage.setItem(`atentai:nfse:takers:${companyId || 'local'}`, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore storage errors
  }
}

export default function NfseModule({ companyId, companyName, initialSection }: NfseModuleProps) {
  const [tab, setTab] = useState<NfseTab>(() => resolveTab(initialSection));
  const [config, setConfig] = useState<NfseConfigRow | null>(null);
  const [invoices, setInvoices] = useState<NfseInvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendReady, setBackendReady] = useState(true);
  const [signerReady, setSignerReady] = useState(false);
  const [pilotCompany, setPilotCompany] = useState<string | null>(null);
  const [signerStatus, setSignerStatus] = useState('unknown');
  const [signerScope, setSignerScope] = useState<'restricted' | 'mixed' | null>(null);
  const [busy, setBusy] = useState(false);
  const issueLock = useRef(false);
  const operationKeys = useRef(new Map<string, string>());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [invoiceSearch, setInvoiceSearch] = useState('');

  // Saved recurring clients (local per company)
  const [savedTakers, setSavedTakers] = useState<SavedTaker[]>(() => readSavedTakers(companyId));

  // WhatsApp simulation state (uses the real natural-language parser — no need to speak CNPJ)
  const [simInput, setSimInput] = useState(
    'Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
  );
  const [simPending, setSimPending] = useState<ParsedNfseMessage | null>(null);
  const [simMessages, setSimMessages] = useState<Array<{ id: number; sender: 'user' | 'agent'; text: string }>>([
    {
      id: 1,
      sender: 'agent',
      text: 'Olá! Mande uma mensagem natural como no WhatsApp — não precisa falar o CNPJ do cliente. Só informe o nome, valor e serviço que eu busco no cadastro automaticamente e peço sua confirmação.',
    },
  ]);
  const [simInvoices, setSimInvoices] = useState<Array<Pick<NfseInvoiceRow, 'id' | 'nfse_number' | 'dps_number' | 'value_cents' | 'taker_name' | 'service_code' | 'description'>>>([]);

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
    default_service_code: '010701',
    default_nbs_code: '',
  });

  // Certificate A1 upload form state
  const [pfxFile, setPfxFile] = useState<File | null>(null);
  const [pfxPassword, setPfxPassword] = useState('');

  // Issue invoice form state
  const [serviceCodeManual, setServiceCodeManual] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewTax, setPreviewTax] = useState({ ind_final: '', ind_op: '', cst: '', class_trib: '' });
  const [issueForm, setIssueForm] = useState({
    service_code: '',
    nbs_code: '',
    description: '',
    value_brl: '',
    taker_tax_id: '',
    taker_name: '',
    taker_email: '',
    competence: brasiliaDate(new Date()),
  });

  useEffect(() => {
    setSavedTakers(readSavedTakers(companyId));
  }, [companyId]);

  async function loadAll() {
    if (!companyId) {
      setBackendReady(false);
      setLoading(false);
      return;
    }
    setPilotCompany(null);
    setLoading(true);
    setSignerReady(false);
    setSignerStatus('unknown');
    setSignerScope(null);
    setError('');
    try {
      const [cfgRes, invRes] = await Promise.all([
        nfseApiFetch(`/config?company_id=${companyId}`),
        nfseApiFetch(`/invoices?company_id=${companyId}`),
      ]);
      const cfgBody = await cfgRes.json().catch(() => ({}));
      const invBody = await invRes.json().catch(() => ({}));
      if (!cfgRes.ok || !invRes.ok) {
        setBackendReady(false);
        return;
      }

      setBackendReady(true);
      setSignerReady(cfgBody.signer_ready === true);
      setPilotCompany(cfgBody.restricted_issue_102 === true ? companyId : null);
      setSignerStatus(typeof cfgBody.signer_status === 'string' ? cfgBody.signer_status : 'unknown');
      setSignerScope(cfgBody.signer_scope === 'restricted' || cfgBody.signer_scope === 'mixed' ? cfgBody.signer_scope : null);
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
          default_service_code: c.default_service_code || '010701',
          default_nbs_code: c.default_nbs_code || '',
        });
        if (c.default_service_code) {
          setIssueForm((prev) => ({
            ...prev,
            nbs_code: prev.nbs_code || c.default_nbs_code || '',
          }));
        }
      }
    } catch {
      setBackendReady(false);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [companyId]);

  // Derived states
  const takerCheck = issueForm.taker_tax_id ? validateCpfOrCnpj(issueForm.taker_tax_id) : null;
  const cfgCnpjCheck = cfgForm.cnpj ? validateCpfOrCnpj(cfgForm.cnpj) : null;

  const certDaysLeft = useMemo(() => {
    if (!config?.cert_valid_until) return null;
    const ms = Date.parse(config.cert_valid_until) - Date.now();
    if (!Number.isFinite(ms)) return null;
    return Math.ceil(ms / 86_400_000);
  }, [config?.cert_valid_until]);

  const invoiceStats = useMemo(() => {
    const authorized = invoices.filter((i) => i.status === 'authorized' && i.environment === 'production');
    const cancelled = invoices.filter((i) => i.status === 'cancelled' && i.environment === 'production');
    const totalAuthorizedCents = authorized.reduce((acc, i) => acc + i.value_cents, 0);
    return {
      authorizedCount: authorized.length,
      testCount: invoices.filter(i => i.status === 'authorized' && i.environment === 'restricted').length,
      cancelledCount: cancelled.length,
      totalAuthorizedCents,
    };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((i) =>
      `${i.nfse_number || ''} ${i.dps_number} ${i.taker_name || ''} ${i.taker_tax_id || ''} ${i.description}`
        .toLowerCase()
        .includes(q),
    );
  }, [invoices, invoiceSearch]);

  function copyKey(id: string, key: string) {
    void navigator.clipboard?.writeText(key);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
  }

  function saveCurrentTaker() {
    if (!issueForm.taker_tax_id || !issueForm.taker_name.trim() || !takerCheck?.valid) return;
    const next: SavedTaker[] = [
      {
        tax_id: takerCheck.digits,
        name: issueForm.taker_name.trim(),
        email: issueForm.taker_email.trim(),
      },
      ...savedTakers.filter((t) => t.tax_id !== takerCheck.digits),
    ];
    setSavedTakers(next);
    writeSavedTakers(companyId, next);
    setNotice(`Cliente "${issueForm.taker_name.trim()}" salvo nos favoritos.`);
  }

  function applyTaker(t: SavedTaker) {
    setIssueForm((prev) => ({
      ...prev,
      taker_tax_id: t.tax_id,
      taker_name: t.name,
      taker_email: t.email,
    }));
  }

  function duplicateIntoForm(inv: NfseInvoiceRow) {
    setServiceCodeManual(true);
    setIssueForm({
      service_code: inv.service_code,
      nbs_code: config?.default_nbs_code || '',
      description: inv.description,
      value_brl: (inv.value_cents / 100).toFixed(2).replace('.', ','),
      taker_tax_id: inv.taker_tax_id || '',
      taker_name: inv.taker_name || '',
      taker_email: '',
      competence: brasiliaDate(new Date()),
    });
    setTab('issue');
    setNotice('Dados da nota copiados para o formulário. Revise e clique em Emitir.');
  }

  function handleSimSubmit(rawText?: string) {
    const text = (rawText ?? simInput).trim();
    if (!text) return;
    const directory = savedTakers.map((t) => ({ name: t.name, taxId: t.tax_id, email: t.email, phone: t.phone }));
    const parsed = parseNfseWhatsappMessage(text, config?.default_service_code || cfgForm.default_service_code, directory);

    if (!parsed.readyToConfirm) {
      setSimPending(null);
      setSimMessages((prev) => [
        ...prev,
        { id: prev.length + 1, sender: 'user', text },
        {
          id: prev.length + 2,
          sender: 'agent',
          text: `Quase lá! Só faltou informar: ${parsed.missingFields.join('; ')}.`,
        },
      ]);
    } else {
      setSimPending(parsed);
      const clientNote = parsed.matchedFromDirectory
        ? `${parsed.takerName} (encontrado no seu cadastro)`
        : parsed.takerName || 'Sem identificação';
      setSimMessages((prev) => [
        ...prev,
        { id: prev.length + 1, sender: 'user', text },
        {
          id: prev.length + 2,
          sender: 'agent',
          text: `Entendi! Conferir NFS-e: ${formatCentsBRL(parsed.valueCents!)} · Cliente: ${clientNote} · Serviço ${parsed.suggestedService.code} (${parsed.suggestedService.label}) · "${parsed.description}". Clique em Confirmar para emitir na simulação.`,
        },
      ]);
    }
    if (rawText === undefined) setSimInput('');
  }

  function confirmSimIssue() {
    if (!simPending?.readyToConfirm || !simPending.valueCents) return;
    const num = 202600042 + simInvoices.length;
    const created = {
      id: `sim-${Date.now()}`,
      dps_number: num,
      nfse_number: String(num),
      service_code: simPending.suggestedService.code,
      description: simPending.description || 'Serviço prestado',
      value_cents: simPending.valueCents,
      taker_name: simPending.takerName || 'Cliente da Simulação',
    };
    setSimInvoices((prev) => [created, ...prev]);
    setSimMessages((prev) => [
      ...prev,
      { id: prev.length + 1, sender: 'user', text: 'Confirmar e emitir' },
      {
        id: prev.length + 2,
        sender: 'agent',
        text: `[SIMULAÇÃO — SEM VALOR FISCAL] Prévia #${num} concluída, valor ${formatCentsBRL(created.value_cents)}. Nenhuma nota fiscal foi emitida. Você pode compartilhar apenas esta prévia de teste.`,
      },
    ]);
    setSimPending(null);
  }

  function transferSimToRealForm(parsed: ParsedNfseMessage) {
    setServiceCodeManual(false);
    setIssueForm((prev) => ({
      ...prev,
      service_code: parsed.suggestedService.code,
      description: parsed.description || '',
      value_brl: parsed.valueCents ? (parsed.valueCents / 100).toFixed(2).replace('.', ',') : '',
      taker_tax_id: '',
      taker_name: '',
      taker_email: '',
    }));
    setTab('issue');
    setNotice('Prévia copiada. Preencha os dados reais do cliente antes de emitir.');
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!cfgCnpjCheck?.valid || cfgCnpjCheck.type !== 'cnpj') {
      setError('Informe um CNPJ numérico válido. Para CNPJ alfanumérico ou técnico, consulte a área Começar.');
      return;
    }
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
      await loadAll();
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
      setNotice('Certificado A1 validado e armazenado com criptografia AES-256-GCM.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar certificado.');
    } finally {
      setBusy(false);
    }
  }

  async function checkSavedCertificate() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await nfseApiFetch('/certificate/check', {
        method: 'POST', body: JSON.stringify({ company_id: companyId }),
      });
      const body = await res.json();
      if (!res.ok || body.verified !== true) throw new Error(body.error || 'Não foi possível verificar o certificado armazenado.');
      setNotice('Certificado armazenado conferido com sucesso. Nenhuma nota fiscal foi enviada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conferir certificado.');
    } finally {
      setBusy(false);
    }
  }

  async function preview102(sendTest = false) {
    if (previewBusy || busy || config?.environment !== 'restricted') return;
    if (sendTest && (pilotCompany !== companyId || issueLock.current ||
      !window.confirm('Enviar uma única DPS 1.02 ao ambiente oficial de TESTE, sem valor fiscal? Confirme que o responsável fiscal revisou todos os códigos e que os dados são autorizados para homologação.'))) return;
    if (sendTest) issueLock.current = true;
    setPreviewBusy(true); setError(''); setNotice('');
    try {
      const value_cents = Math.round(Number(issueForm.value_brl.replace(/\./g, '').replace(',', '.')) * 100);
      const res = await nfseApiFetch(sendTest ? '/invoices/test-102' : '/preview-102', { method: 'POST', body: JSON.stringify({
        company_id: companyId, competence: issueForm.competence, service_code: issueForm.service_code,
        nbs_code: issueForm.nbs_code || undefined, description: issueForm.description, value_cents,
        taker: { tax_id: onlyDigits(issueForm.taker_tax_id), name: issueForm.taker_name, email: issueForm.taker_email || '' },
        ibs_cbs: previewTax, ...(sendTest ? { confirm_test: true } : {}),
      }) });
      const result = await res.json();
      if (sendTest) {
        if (result.data) {
          await loadAll(); setTab('invoices');
          if (res.ok && result.data.status === 'authorized' && result.data.environment === 'restricted') {
            setNotice(result.idempotent ? 'Piloto já realizado. Confira a nota de teste no histórico; nenhuma nova nota foi enviada.' : 'NFS-e de teste autorizada pela SEFIN, sem valor fiscal. Ainda não libera emissão em produção.');
          } else {
            setError(result.error || result.data.error_message || 'Piloto já reservado ou aguardando confirmação. Consulte o histórico; não reenvie.');
          }
          return;
        }
        throw new Error(result.error || 'Teste não confirmado. Consulte o histórico antes de repetir.');
      }
      if (!res.ok || result.xsd_valid !== true || result.signed !== true || result.fiscal_submission !== false) {
        throw new Error(result.error || 'Não foi possível validar a prévia.');
      }
      setNotice('Prévia 1.02 assinada e validada no XSD oficial. Nenhuma nota foi emitida; regras tributárias e aceite SEFIN continuam pendentes.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Falha ao validar prévia 1.02.'); }
    finally { setPreviewBusy(false); if (sendTest) issueLock.current = false; }
  }

  async function issueInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (issueLock.current || busy) return;
    if (!readyToIssue || !auditReport.canEmit || fiscalLayoutBlocked(issueForm.competence, new Date()) || !validCompetence(issueForm.competence, new Date())) {
      setError(auditReport.blockers[0] || auditReport.pending[0] || 'Confira os dados fiscais, o certificado e a competência antes de emitir.');
      return;
    }
    const pending = invoices.some(i => i.environment === config?.environment && ['pending', 'pending_reconciliation'].includes(i.status));
    if (pending) { setError('Consulte a operação pendente no histórico antes de emitir outra nota.'); setTab('invoices'); return; }
    const value_cents = Math.round(Number(issueForm.value_brl.replace(/\./g, '').replace(',', '.')) * 100);
    if (!Number.isSafeInteger(value_cents) || value_cents <= 0) { setError('Informe um valor válido em reais.'); return; }
    if (!window.confirm('Confirmar emissão em ' + (config?.environment === 'production' ? 'PRODUÇÃO (nota real)' : 'HOMOLOGAÇÃO (teste)') + ' no valor de ' + formatCentsBRL(value_cents) + '?')) return;
    issueLock.current = true;
    setBusy(true); setError(''); setNotice('');
    try {
      const payload = { company_id: companyId, competence: issueForm.competence, service_code: issueForm.service_code,
        nbs_code: issueForm.nbs_code || undefined, description: issueForm.description, value_cents,
        taker: issueForm.taker_tax_id ? { tax_id: onlyDigits(issueForm.taker_tax_id), name: issueForm.taker_name, email: issueForm.taker_email || '' } : undefined };
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([config?.environment, payload])));
      const fingerprint = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      const storageKey = 'atentai:nfse:operation:' + fingerprint;
      let key = operationKeys.current.get(storageKey);
      try { key = localStorage.getItem(storageKey) || key; } catch { /* unavailable storage */ }
      key ||= crypto.randomUUID();
      operationKeys.current.set(storageKey, key);
      try { localStorage.setItem(storageKey, key); } catch { /* in-memory fallback */ }
      const res = await nfseApiFetch('/invoices', { method: 'POST', body: JSON.stringify({ ...payload, idempotency_key: key }) });
      const body = await res.json();
      if (body.data?.status === 'authorized' && body.data?.access_key && res.ok) {
        operationKeys.current.delete(storageKey);
        try { localStorage.removeItem(storageKey); } catch { /* unavailable storage */ }
        setServiceCodeManual(false);
        setIssueForm(prev => ({ ...prev, service_code: '', description: '', value_brl: '', taker_tax_id: '', taker_name: '', taker_email: '' }));
        await loadAll(); setTab('invoices'); setNotice((body.idempotent ? 'Já existe uma NFS-e autorizada para esta operação. Nenhuma nova nota foi emitida. Chave: ' : 'NFS-e autorizada! Chave: ') + body.data.access_key);
      } else {
        await loadAll(); setTab('invoices');
        setError(body.error || body.data?.error_message || 'Emissão não confirmada. Consulte o histórico; não reenvie a nota.');
      }
    } catch {
      await loadAll(); setTab('invoices'); setError('Não foi possível confirmar a emissão. A identificação da operação foi preservada; consulte o histórico antes de reenviar.');
    } finally { issueLock.current = false; setBusy(false); }
  }

  async function reconcileInvoice(invoice: NfseInvoiceRow) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await nfseApiFetch('/invoices/reconcile', { method: 'POST', body: JSON.stringify({ company_id: companyId, invoice_id: invoice.id }) });
      const body = await res.json();
      await loadAll();
      if (res.ok && ['authorized', 'cancelled'].includes(body.data?.status)) setNotice('Situação fiscal confirmada pelo governo.');
      else setError(body.error || 'Não foi possível confirmar a operação. Consulte o emissor oficial.');
    } catch { setError('Consulta indisponível. A operação continua pendente; não reenvie.'); }
    finally { setBusy(false); }
  }

  async function cancelInvoice(invoice: NfseInvoiceRow) {
    const reason = window.prompt('Motivo do cancelamento (mínimo 15 caracteres):', 'Erro no preenchimento da nota fiscal');
    if (!reason || reason.trim().length < 15) return;
    if (!window.confirm('Confirma o pedido de cancelamento desta nota? A operação pode ser irreversível.')) return;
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
      await loadAll();
      if (!res.ok || body.data?.status !== 'cancelled') { setError(body.error || 'Cancelamento ainda não confirmado. Consulte a nota.'); return; }
      setNotice('Nota cancelada no Sistema Nacional NFS-e.');
    } catch (err) {
      await loadAll();
      setError('Não foi possível confirmar o cancelamento. Consulte a nota antes de reenviar.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadXml(invoice: NfseInvoiceRow) {
    setBusy(true);
    setError('');
    try {
      const res = await nfseApiFetch(`/invoices/xml?company_id=${companyId}&invoice_id=${invoice.id}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'XML fiscal indisponível.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'NFSe-' + invoice.access_key + '.xml'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao baixar XML fiscal.');
    } finally {
      setBusy(false);
    }
  }

  if (loading && tab !== 'start') {
    return <p role="status" className="p-6 text-sm text-muted-foreground">Carregando Atentaí Fiscal…</p>;
  }

  const signerMessage = ({
    verified: signerScope === 'restricted' ? 'Conexão autorizada · exclusiva de homologação.' : 'Conexão autorizada · ambiente compatível.',
    not_configured: 'Integração fiscal ainda não configurada pelo administrador.',
    unauthorized: 'Token do assinador não autorizado. Solicite a conferência ao administrador.',
    update_required: 'O assinador precisa de atualização para verificar a autorização e o ambiente.',
    scope_mismatch: 'O ambiente selecionado não é compatível com a configuração do assinador.',
    unavailable: 'Assinador indisponível. Tente novamente ou fale com o administrador.',
  } as Record<string, string>)[signerStatus] || 'Conexão fiscal ainda não verificada.';
  const readyToIssue = backendReady && signerReady && Boolean(config?.has_certificate) &&
    certificateMatches(config?.cnpj, config?.cert_cnpj, config?.cert_valid_until);
  const parsedVal = Number(issueForm.value_brl.replace(/\./g, '').replace(',', '.'));
  const valueCents = Number.isFinite(parsedVal) && parsedVal > 0 ? Math.round(parsedVal * 100) : null;
  const auditReport = runFiscalAudit({
    issuer: {
      cnpj: config?.cnpj || cfgForm.cnpj || null,
      cityCode: config?.city_code || cfgForm.city_code || null,
      simplesOption: config?.simples_option || cfgForm.simples_option,
      dpsSeries: config?.dps_series || cfgForm.dps_series,
      environment: config?.environment || cfgForm.environment,
      hasCertificate: Boolean(config?.has_certificate),
      certCnpj: config?.cert_cnpj,
      certValidUntil: config?.cert_valid_until,
      integrationReady: backendReady && signerReady,
    },
    recipient: {
      name: issueForm.taker_name || null,
      taxId: issueForm.taker_tax_id || null,
    },
    operation: {
      documentType: 'NFS-e',
      serviceCode: issueForm.service_code,
      description: issueForm.description,
      valueCents,
      competenceDate: issueForm.competence,
    },
    recentInvoices: invoices.map((i) => ({
      takerTaxId: i.taker_tax_id,
      takerName: i.taker_name,
      valueCents: i.value_cents,
      competence: i.competence,
      status: i.status,
    })),
  });

  return (
    <section className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs uppercase tracking-wide text-muted-foreground">{companyName}</span>
          <h2 className="text-xl font-semibold flex flex-wrap items-center gap-2">
            Atentaí Fiscal
          </h2>
        </div>
      </header>
      <ModuleNavigation label="NFSe" value={tab} onSelect={key => setTab(key as NfseTab)} items={[
        { key: 'start', label: 'Começar', icon: ShieldCheck },
        { key: 'issue', label: 'Emitir nota', icon: FileText },
        { key: 'invoices', label: 'Notas emitidas', icon: CheckCircle2 },
        { key: 'config', label: 'Configuração fiscal', icon: Settings },
        { key: 'simulation', label: 'Simulação WhatsApp', icon: MessageCircle },
      ]} />

      {tab === 'start' && <NfseEasyStart companyConfigured={Boolean(config?.has_certificate)} backendReady={!loading && backendReady} hasCompany={Boolean(companyId)} onConfigure={() => setTab('config')} onIssue={() => setTab('issue')} onSimulation={() => setTab('simulation')} />}

      {/* Checklist de prontidão em 3 passos */}
      {tab !== 'start' && <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <button
          type="button"
          onClick={() => setTab('config')}
          className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-left hover:border-primary/50 transition"
        >
          <div>
            <span className="text-muted-foreground block">1. Dados Fiscais</span>
            <strong className="text-foreground">{config?.cnpj ? formatCpfCnpj(config.cnpj) : 'Pendente'}</strong>
          </div>
          <span className={cn('rounded-full px-2 py-0.5 font-medium', config?.cnpj ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-800 dark:text-amber-300')}>
            {config?.cnpj ? 'OK' : 'Configurar'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab('config')}
          className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-left hover:border-primary/50 transition"
        >
          <div>
            <span className="text-muted-foreground block">2. Certificado A1 (.pfx)</span>
            <strong className="text-foreground">
              {config?.has_certificate
                ? certDaysLeft !== null && certDaysLeft <= 30
                  ? `Vence em ${certDaysLeft}d`
                  : 'Ativo e criptografado'
                : 'Não enviado'}
            </strong>
          </div>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 font-medium',
              config?.has_certificate && (certDaysLeft === null || certDaysLeft > 30)
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
            )}
          >
            {config?.has_certificate ? (certDaysLeft !== null && certDaysLeft <= 30 ? 'Renovar' : 'OK') : 'Enviar'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab('config')}
          className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-left hover:border-primary/50 transition"
        >
          <div>
            <span className="text-muted-foreground block">3. Ambiente</span>
            <strong className="text-foreground">
              {config?.environment === 'production' ? 'Produção (Real)' : 'Homologação (Testes)'}
            </strong>
          </div>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 font-medium',
              config?.environment === 'production'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-muted text-muted-foreground',
            )}
          >
            {config?.environment === 'production' ? 'Validade fiscal' : 'Seguro'}
          </span>
        </button>
      </div>}

      {!backendReady && tab !== 'start' && (
        <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <strong>Modo demonstração ativo:</strong> teste a <strong>Simulação WhatsApp</strong> com extração inteligente de valor, CNPJ e código de serviço. Para emitir notas com valor fiscal real, ative as tabelas e Secrets no Lovable Cloud.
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
        <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-4">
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
                      : 'mr-auto max-w-[92%] rounded-xl bg-muted text-foreground px-3 py-2 text-xs'
                  }
                >
                  {m.text}
                </div>
              ))}
            </div>

            {simPending && (
              <div className="rounded-xl border border-primary/40 bg-primary/5 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-foreground">Confirmação antes de emitir</strong>
                  <span className="font-semibold text-primary">{formatCentsBRL(simPending.valueCents!)}</span>
                </div>
                <p className="text-muted-foreground m-0">
                  Tomador: <strong>{simPending.takerName || 'Não informado'}</strong>
                  {simPending.takerTaxId ? ` · ${formatCpfCnpj(simPending.takerTaxId)}` : ''} · Serviço:{' '}
                  <strong>{simPending.suggestedService.code}</strong> ({simPending.suggestedService.label})
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="button" size="sm" onClick={confirmSimIssue}>
                    <Check className="h-3.5 w-3.5 mr-1" /> Confirmar e emitir (simulação)
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => transferSimToRealForm(simPending)}>
                    Abrir no formulário
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setSimPending(null)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {[
                'Emitir NF de R$ 450,00 para Clínica Central por manutenção preventiva',
                'Emitir NF de R$ 1.200,00 para Padaria Sol por consultoria empresarial mensal',
                'Nota de 890 reais para Tech Ltda por suporte técnico de TI',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => handleSimSubmit(sample)}
                  className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground transition truncate max-w-full"
                >
                  {sample.slice(0, 48)}…
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSimSubmit();
              }}
              className="flex gap-2 pt-2 border-t border-border"
            >
              <input
                className="flex-1 min-w-0 text-xs"
                aria-label="Mensagem de simulação de NFS-e"
                placeholder="Ex.: Emitir NF de R$ 320,00 para João Silva por consultoria"
                value={simInput}
                onChange={(e) => setSimInput(e.target.value)}
              />
              <Button type="submit" size="sm">
                <Send className="h-3.5 w-3.5 mr-1" /> Enviar
              </Button>
            </form>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <strong className="text-sm block">Prévias sem valor fiscal ({simInvoices.length})</strong>
            {simInvoices.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Envie uma mensagem e confirme para visualizar a prévia de teste. Nenhuma nota fiscal será emitida.
              </p>
            ) : (
              <div className="space-y-2.5">
                {simInvoices.map((inv) => (
                  <div key={inv.id} className="rounded-lg border border-border bg-muted/20 p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <strong>Prévia #{inv.nfse_number}</strong>
                      <span className="rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-medium">
                        Sem valor fiscal
                      </span>
                    </div>
                    <p className="text-muted-foreground m-0">
                      <strong>{formatCentsBRL(inv.value_cents)}</strong> · {inv.taker_name} · cód. {inv.service_code}
                    </p>
                    <p className="text-[11px] text-muted-foreground m-0 line-clamp-2">{inv.description}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <a
                        href={buildClientWhatsappShareUrl({
                          companyName,
                          nfseNumber: inv.nfse_number || String(inv.dps_number),
                          valueCents: inv.value_cents,
                          takerName: inv.taker_name || undefined,
                          environment: 'simulation',
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary no-underline text-foreground"
                      >
                        <Share2 className="h-3 w-3 text-primary" /> Compartilhar prévia de teste
                      </a>
                    </div>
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

          {savedTakers.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">Clientes frequentes (preenchimento em 1 clique):</span>
              <div className="flex flex-wrap gap-1.5">
                {savedTakers.map((t) => (
                  <button
                    key={t.tax_id}
                    type="button"
                    onClick={() => applyTaker(t)}
                    className="rounded-full border border-border bg-muted/30 px-3 py-1 text-xs hover:border-primary transition"
                  >
                    {t.name} <span className="text-muted-foreground">({formatCpfCnpj(t.tax_id)})</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium">
              Valor do serviço (R$)
              <input
                required
                placeholder="450,00"
                className="w-full mt-1"
                value={issueForm.value_brl}
                onChange={(e) => setIssueForm({ ...issueForm, value_brl: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Tipo de serviço (Catálogo Nacional — preenche o código automaticamente)
              <select
                className="admin-select w-full mt-1 text-xs"
                value={!issueForm.service_code ? '' : COMMON_NFSE_SERVICES.some((s) => s.code === issueForm.service_code) ? issueForm.service_code : 'custom'}
                onChange={(e) => {
                  setServiceCodeManual(Boolean(e.target.value));
                  setIssueForm({ ...issueForm, service_code: e.target.value === 'custom' ? '' : e.target.value });
                }}
              >
                <option value="">Selecione ou descreva o serviço</option>
                {COMMON_NFSE_SERVICES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.label}
                  </option>
                ))}
                <option value="custom">Outro código de 6 dígitos (digitar abaixo)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium">
              Código Tributação Nacional (6 dígitos)
              <input
                required
                maxLength={6}
                placeholder="010701"
                className="w-full mt-1 font-mono"
                value={issueForm.service_code}
                onChange={(e) => { setServiceCodeManual(true); setIssueForm({ ...issueForm, service_code: onlyDigits(e.target.value) }); }}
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
            <label className="text-xs font-medium">
              Código NBS (opcional · 9 dígitos)
              <input
                maxLength={9}
                placeholder="Opcional"
                className="w-full mt-1 font-mono"
                value={issueForm.nbs_code}
                onChange={(e) => setIssueForm({ ...issueForm, nbs_code: onlyDigits(e.target.value) })}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium">
              <span className="flex items-center justify-between">
                <span>CPF ou CNPJ do Tomador</span>
                {takerCheck && (
                  <span className={takerCheck.valid ? 'text-emerald-600 font-semibold' : 'text-destructive font-semibold'}>
                    {takerCheck.valid ? `${takerCheck.type.toUpperCase()} válido` : 'Dígito inválido'}
                  </span>
                )}
              </span>
              <input
                className="w-full mt-1"
                placeholder="Somente números"
                value={issueForm.taker_tax_id}
                maxLength={30}
                onChange={(e) => setIssueForm({ ...issueForm, taker_tax_id: e.target.value })}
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
              onChange={(e) => {
                const desc = e.target.value;
                const suggested = suggestServiceFromDescription(desc);
                setIssueForm((prev) => ({
                  ...prev,
                  description: desc,
                  service_code: serviceCodeManual ? prev.service_code : suggested.code,
                }));
              }}
            />
          </label>

          {(() => {
            const liveAudit = auditReport;
            return (
              <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-foreground">Auditoria Fiscal Automática (pré-emissão)</strong>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 font-semibold text-[11px]',
                      liveAudit.status === 'APROVADA'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : liveAudit.status === 'BLOQUEADA'
                        ? 'bg-destructive/15 text-destructive'
                        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
                    )}
                  >
                    {liveAudit.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {liveAudit.checks.map((c) => (
                    <div key={c.key} className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-card px-2.5 py-1.5">
                      <span className="text-muted-foreground">{c.label}</span>
                      <span
                        className={cn(
                          'font-medium text-[11px]',
                          c.state === 'VALIDADO'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : c.state === 'BLOQUEADO'
                            ? 'text-destructive'
                            : 'text-amber-700 dark:text-amber-300',
                        )}
                      >
                        {c.state}
                      </span>
                    </div>
                  ))}
                </div>
                {liveAudit.blockers.length > 0 && (
                  <p role="alert" className="text-destructive font-medium m-0 pt-1">
                    {liveAudit.blockers[0]}
                  </p>
                )}
              </div>
            );
          })()}

          {!signerReady && <p role="status" className="text-sm text-muted-foreground">{signerMessage} <button type="button" className="underline" disabled={busy} onClick={() => void loadAll()}>Verificar novamente</button>.</p>}
          {fiscalLayoutBlocked(issueForm.competence, new Date()) && <p role="alert" className="text-sm text-destructive">Emissão integrada de 2027 aguardando homologação do leiaute 1.02 e IBS/CBS. <a className="underline" href={NATIONAL_NFSE_PORTAL_URL} target="_blank" rel="noopener noreferrer">Utilizar emissor oficial</a>.</p>}
          {config?.environment === 'restricted' && (
            <section className="rounded-xl border border-border p-4 space-y-3">
              <h3 className="font-semibold text-sm">Validar leiaute 1.02 (IBS/CBS)</h3>
              <p className="text-xs text-muted-foreground">Prévia local com certificado A1, sem envio à SEFIN e sem criar nota. Use apenas uma operação regular cujo tomador seja o próprio destinatário. Confirme os códigos com o responsável fiscal.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs font-medium">Uso ou consumo pessoal
                  <select className="w-full mt-1 rounded-md border border-border bg-background p-2 text-sm" value={previewTax.ind_final} onChange={e => setPreviewTax(v => ({ ...v, ind_final: e.target.value }))}>
                    <option value="">Selecione</option><option value="0">Não</option><option value="1">Sim</option>
                  </select>
                </label>
                {([{ key: 'ind_op', label: 'Indicador de operação (6 dígitos)', length: 6 }, { key: 'cst', label: 'CST (3 dígitos)', length: 3 }, { key: 'class_trib', label: 'Classificação tributária (6 dígitos)', length: 6 }] as const).map(f => (
                  <label key={f.key} className="text-xs font-medium">{f.label}
                    <input className="w-full mt-1 rounded-md border border-border bg-background p-2 text-sm" inputMode="numeric" maxLength={f.length} value={previewTax[f.key]} onChange={e => setPreviewTax(v => ({ ...v, [f.key]: onlyDigits(e.target.value) }))} />
                  </label>
                ))}
              </div>
              <Button type="button" variant="outline" disabled={previewBusy || busy || !readyToIssue || !takerCheck?.valid || !issueForm.taker_name.trim() || !previewTax.ind_final || previewTax.ind_op.length !== 6 || previewTax.cst.length !== 3 || previewTax.class_trib.length !== 6} onClick={() => void preview102()}>
                {previewBusy ? 'Validando XML e assinatura…' : 'Validar prévia 1.02'}
              </Button>
              {pilotCompany === companyId && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Piloto autorizado: uma única operação de teste por empresa. Não gera faturamento real nem libera produção.</p>
                  <Button type="button" disabled={previewBusy || busy || !readyToIssue || !takerCheck?.valid || !issueForm.taker_name.trim() || !previewTax.ind_final || previewTax.ind_op.length !== 6 || previewTax.cst.length !== 3 || previewTax.class_trib.length !== 6} onClick={() => void preview102(true)}>
                    Enviar teste 1.02
                  </Button>
                </div>
              )}
            </section>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button type="submit" disabled={busy || !readyToIssue || !auditReport.canEmit || !validCompetence(issueForm.competence, new Date()) || fiscalLayoutBlocked(issueForm.competence, new Date()) || invoices.some(i => i.environment === config?.environment && ['pending', 'pending_reconciliation'].includes(i.status))}>
              {busy ? 'Emitindo no Sistema Nacional…' : `Emitir NFS-e (${config?.environment === 'production' ? 'Produção' : 'Homologação'})`}
            </Button>
            {takerCheck?.valid && issueForm.taker_name.trim() && (
              <Button type="button" variant="outline" size="sm" onClick={saveCurrentTaker}>
                <BookmarkPlus className="h-3.5 w-3.5 mr-1" /> Salvar cliente nos favoritos
              </Button>
            )}
          </div>
        </form>
      )}

      {tab === 'invoices' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-border bg-card p-3.5">
              <span className="text-xs text-muted-foreground block">Total faturado (produção)</span>
              <strong className="text-lg font-semibold tabular-nums">{formatCentsBRL(invoiceStats.totalAuthorizedCents)}</strong>
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <span className="text-xs text-muted-foreground block">Notas autorizadas</span>
              <strong className="text-lg font-semibold tabular-nums">{invoiceStats.authorizedCount}</strong>
              {invoiceStats.testCount > 0 && <span className="text-xs text-muted-foreground block">{invoiceStats.testCount} de teste · sem valor fiscal</span>}
            </div>
            <div className="rounded-xl border border-border bg-card p-3.5">
              <span className="text-xs text-muted-foreground block">Canceladas</span>
              <strong className="text-lg font-semibold tabular-nums">{invoiceStats.cancelledCount}</strong>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Buscar notas emitidas"
              className="w-full pl-9 text-sm"
              placeholder="Buscar por cliente, CNPJ/CPF, descrição ou número da nota…"
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
            />
          </div>

          <div className="rounded-xl border border-border bg-card divide-y divide-border">
            {filteredInvoices.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">Nenhuma nota fiscal encontrada.</p>
            ) : (
              filteredInvoices.map((inv) => (
                <div key={inv.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{inv.nfse_number ? `NFS-e #${inv.nfse_number}` : `DPS #${inv.dps_number}`}</strong>
                      <span
                        className={cn(
                          'text-xs rounded px-2 py-0.5 font-medium',
                          inv.status === 'authorized'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : inv.status === 'cancelled'
                            ? 'bg-muted text-muted-foreground'
                            : 'bg-destructive/15 text-destructive',
                        )}
                      >
                        {{authorized: 'Autorizada', cancelled: 'Cancelada', rejected: 'Rejeitada', pending: 'Aguardando confirmação', pending_reconciliation: 'Consulta necessária'}[inv.status]}
                      </span>
                      <span className="text-xs text-muted-foreground">{inv.environment === 'production' ? 'Produção' : 'Homologação'}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <strong>{formatCentsBRL(inv.value_cents)}</strong> · {inv.taker_name || 'Sem tomador'}
                      {inv.taker_tax_id ? ` (${formatCpfCnpj(inv.taker_tax_id)})` : ''} · {inv.competence}
                    </p>
                    {inv.error_message && <p className="text-xs text-destructive mt-1">{inv.error_message}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button type="button" size="sm" variant="ghost" disabled={busy || ['pending', 'pending_reconciliation'].includes(inv.status)} onClick={() => duplicateIntoForm(inv)}>
                      <Repeat className="h-3.5 w-3.5 mr-1" /> Duplicar
                    </Button>
                    {['pending', 'pending_reconciliation'].includes(inv.status) && <>
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void reconcileInvoice(inv)}>Consultar governo</Button>
                      <a className="text-xs underline" href={NATIONAL_NFSE_PORTAL_URL} target="_blank" rel="noopener noreferrer">Emissor oficial</a>
                    </>}
                    {inv.status === 'authorized' && inv.access_key && (
                      <>
                        <a
                          href={buildClientWhatsappShareUrl({
                            companyName,
                            nfseNumber: inv.nfse_number || String(inv.dps_number),
                            valueCents: inv.value_cents,
                            takerName: inv.taker_name || undefined,
                            accessKey: inv.access_key,
                            environment: inv.environment,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium hover:border-primary no-underline text-foreground"
                        >
                          <Share2 className="h-3.5 w-3.5 text-primary" /> {inv.environment === 'production' ? 'WhatsApp' : 'Compartilhar teste'}
                        </a>
                        <Button type="button" size="sm" variant="outline" onClick={() => copyKey(inv.id, inv.access_key!)}>
                          {copiedId === inv.id ? <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                          {copiedId === inv.id ? 'Copiada' : 'Chave'}
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void downloadXml(inv)}>
                          <Download className="h-3.5 w-3.5 mr-1" /> XML fiscal
                        </Button>
                        <a className="text-xs underline" href={NATIONAL_NFSE_PORTAL_URL} target="_blank" rel="noopener noreferrer">DANFSe no portal oficial</a>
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
        </div>
      )}

      {tab === 'config' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-border bg-card p-5 space-y-3" aria-label="Conexão fiscal">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Conexão fiscal</h3>
                <p role="status" className={cn('text-sm', signerReady ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}>{signerMessage}</p>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void loadAll()}>Verificar conexão</Button>
            </div>
            <p className="text-xs text-muted-foreground">Este teste verifica o acesso ao assinador, sem enviar nota ou certificado. A emissão de 2027 permanece bloqueada até a homologação do leiaute 1.02 e IBS/CBS.</p>
            <a className="text-xs underline" href={NATIONAL_NFSE_PORTAL_URL} target="_blank" rel="noopener noreferrer">Acessar emissor oficial</a>
          </section>
          <form onSubmit={(e) => void saveConfig(e)} className="rounded-xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-semibold">1. Dados Fiscais da Empresa</h3>
            <p className="text-xs text-muted-foreground">Configuração do emissor integrado para MEI e ME/EPP do Simples com CNPJ numérico. Para CPF, CNPJ técnico ou alfanumérico, consulte a área Começar.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs font-medium">
                Ambiente
                <select
                  className="admin-select w-full mt-1"
                  value={cfgForm.environment}
                  onChange={(e) => setCfgForm({ ...cfgForm, environment: e.target.value as 'restricted' | 'production' })}
                >
                  <option value="restricted">Produção Restrita (Testes)</option>
                  <option value="production" disabled={signerScope === 'restricted'}>Produção (Validade Jurídica)</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                <span className="flex items-center justify-between">
                  <span>CNPJ (14 dígitos)</span>
                  {cfgCnpjCheck && (
                    <span className={cfgCnpjCheck.valid && cfgCnpjCheck.type === 'cnpj' ? 'text-emerald-600 font-semibold' : 'text-destructive font-semibold'}>
                      {cfgCnpjCheck.valid && cfgCnpjCheck.type === 'cnpj' ? 'Formato válido' : 'Não suportado ou inválido'}
                    </span>
                  )}
                </span>
                <input
                  required
                  className="w-full mt-1"
                  value={cfgForm.cnpj}
                  maxLength={30}
                  onChange={(e) => setCfgForm({ ...cfgForm, cnpj: e.target.value })}
                />
              </label>
              <label className="text-xs font-medium">
                Código IBGE Município (7 dígitos)
                <input
                  required
                  className="w-full mt-1"
                  placeholder="Ex.: 3550308"
                  value={cfgForm.city_code}
                  onChange={(e) => setCfgForm({ ...cfgForm, city_code: onlyDigits(e.target.value).slice(0, 7) })}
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
                  onChange={(e) => setCfgForm({ ...cfgForm, dps_series: onlyDigits(e.target.value).slice(0, 5) })}
                />
              </label>
              <label className="text-xs font-medium sm:col-span-3">
                Serviço padrão da empresa (usado automaticamente no WhatsApp)
                <select
                  className="admin-select w-full mt-1 text-xs"
                  value={cfgForm.default_service_code}
                  onChange={(e) => setCfgForm({ ...cfgForm, default_service_code: e.target.value })}
                >
                  {COMMON_NFSE_SERVICES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button type="submit" disabled={busy || !companyId || !cfgCnpjCheck?.valid || cfgCnpjCheck.type !== 'cnpj'}>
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
            {config?.cert_subject && <p className="text-xs text-muted-foreground">Titular: {config.cert_subject}</p>}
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
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="outline" disabled={busy || !pfxFile || !pfxPassword || !config || !signerReady}>
                <Upload className="h-4 w-4 mr-1" /> Validar e salvar certificado A1
              </Button>
              {config?.has_certificate && (
                <Button type="button" variant="outline" disabled={busy || !signerReady} onClick={() => void checkSavedCertificate()}>
                  Verificar certificado salvo
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">A validação confere identidade, senha e vigência. Não transmite uma nota nem confirma habilitação fiscal municipal.</p>
          </form>
        </div>
      )}
    </section>
  );
}

