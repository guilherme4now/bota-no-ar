import { useCallback, useEffect, useState } from 'react';
import { evolutionApiFetch } from './lib/api';
import { Button } from '@/components/ui/button';

const POLL_MS = 5000;

const STEPS = [
  'Abra o WhatsApp no celular que vai receber as mensagens da equipe.',
  'Toque em Mais opções (os três pontos) e depois em Aparelhos conectados.',
  'Toque em Conectar um aparelho e aponte a câmera para o QR code ao lado.',
];

function qrSource(base64) {
  return base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function failureMessage(data, fallback) {
  return data?.error || fallback;
}

export default function WhatsAppConnectWizard({ activeOrg, moduleKey = 'wallet', onConnected }) {
  const companyId = activeOrg?.company_id;
  const [instance, setInstance] = useState(undefined);
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [awaitingQr, setAwaitingQr] = useState(false);

  const loadInstance = useCallback(async () => {
    const res = await evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=${moduleKey}`);
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível carregar a conexão.'));
    setInstance(data.instance ?? null);
  }, [companyId, moduleKey]);

  const refreshStatus = useCallback(async (instanceId) => {
    const res = await evolutionApiFetch(`/api/evolution/instances/${instanceId}/status`);
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível consultar o status da conexão.'));
    setInstance((current) => (current && current.id === data.id
      ? { ...current, connection_status: data.status, phone_number: data.phone_number, profile_name: data.profile_name, welcome_status: data.welcome_status }
      : current));
    if (data.status === 'open') {
      setQr(null);
      onConnected?.();
    }
  }, [onConnected]);

  const fetchQr = useCallback(async (instanceId) => {
    const res = await evolutionApiFetch(`/api/evolution/instances/${instanceId}/qrcode`);
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não conseguimos gerar o QR code agora.'));
    if (data.connected) {
      setQr(null);
      setAwaitingQr(false);
      await refreshStatus(instanceId);
      return;
    }
    setQr(data.qrcode_base64);
    setAwaitingQr(!data.qrcode_base64);
  }, [refreshStatus]);

  useEffect(() => {
    if (!companyId) return;
    setError('');
    loadInstance().catch((err) => setError(err.message || 'Não foi possível carregar a conexão. Atualize a página e tente novamente.'));
  }, [companyId, loadInstance]);

  const instanceId = instance?.id;
  const loaded = instance !== undefined;
  const connected = instance?.connection_status === 'open';

  useEffect(() => {
    if (!instanceId || connected) return undefined;
    const timer = setInterval(() => {
      refreshStatus(instanceId).catch((err) => setError(err.message));
      if (awaitingQr) fetchQr(instanceId).catch((err) => setError(err.message));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [instanceId, connected, awaitingQr, refreshStatus, fetchQr]);

  const [retrying, setRetrying] = useState(false);

  async function handleGenerateQr() {
    setBusy(true);
    setError('');
    setRetrying(false);
    try {
      let current = instance;
      if (!current) {
        const res = await evolutionApiFetch('/api/evolution/instances', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, module_key: moduleKey }),
        });
        const data = await readJson(res);
        if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível criar a conexão do WhatsApp.'));
        current = data.instance;
        setInstance(current);
      }
      await fetchQr(current.id);
    } catch (err) {
      setError(err.message || 'Não conseguimos gerar o QR code agora. Tente novamente em alguns segundos.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry() {
    setRetrying(true);
    setError('');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await handleGenerateQr();
    setRetrying(false);
  }
  if (error && !loaded) return <div className="auth-error">{error}</div>;
  if (!loaded) return <p className="empty-state">Carregando conexão...</p>;

  if (connected) {
    return (
      <div className="admin-row">
        <div>
          <span className="row-title">WhatsApp conectado</span>
          <span className="row-sub">
            {instance.phone_number ? `Número +${instance.phone_number}. ` : ''}{moduleKey === 'scale' ? 'Canal da equipe conectado.' : 'Seu WhatsApp pessoal está conectado.'}
          </span>
          <span className="row-sub">{instance.welcome_status === 'sent' ? 'Envio das boas-vindas aceito. Confira a conversa consigo mesmo no celular.' : instance.welcome_status === 'failed' ? 'Não conseguimos confirmar as boas-vindas. Confira seu WhatsApp; não reenviamos automaticamente.' : instance.welcome_status === 'sending' ? 'Boas-vindas aguardando confirmação do envio.' : 'As boas-vindas vão para a sua conversa consigo mesmo.'}</span>
          <Button variant="outline" size="sm" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await refreshStatus(instance.id);}catch(err){setError(err.message);}finally{setBusy(false);}}}>{busy?'Conferindo…':'Conferir conexão e boas-vindas'}</Button>
          {error&&<p className="auth-error" role="alert">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="whatsapp-wizard">
      <div className="whatsapp-wizard-steps">
        <span className="section-label">Conectar WhatsApp em 3 passos</span>
        <ol>
          {STEPS.map((step,i) => <li key={step}>{i===0&&moduleKey==='wallet'?'Abra seu próprio WhatsApp no celular.':step}</li>)}
        </ol>
      </div>
      <div className="whatsapp-wizard-qr">
        {qr ? (
          <>
            <img src={qrSource(qr)} alt="QR code para conectar o WhatsApp" width="240" height="240" />
            <span className="row-sub">Aguardando leitura do QR code...</span>
          </>
        ) : awaitingQr ? (
          <span className="row-sub">Gerando o QR code, aguarde alguns segundos...</span>
        ) : (
          <span className="row-sub">Clique em gerar para ver o QR code.</span>
        )}
        {error && (
          <div className="auth-error" style={{ alignItems: 'flex-start', gap: 10 }}>
            <span style={{ flex: 1 }}>{error}</span>
            <button className="toggle-btn on" style={{ fontSize: 11, padding: '6px 12px', whiteSpace: 'nowrap' }} disabled={busy || retrying} onClick={handleRetry}>{retrying ? 'Tentando...' : 'Tentar de novo'}</button>
          </div>
        )}
        <Button disabled={busy || retrying} onClick={handleGenerateQr}>
          {busy ? 'Gerando...' : retrying ? 'Tentando novamente...' : qr ? 'Gerar novo QR code' : 'Gerar QR code'}
        </Button>
      </div>
    </div>
  );
}
