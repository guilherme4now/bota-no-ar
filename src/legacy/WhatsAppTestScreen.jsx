import { useCallback, useEffect, useState } from 'react';
import { evolutionApiFetch } from './lib/api';
import Icon from './Icon';

const STATUS_LABELS = {
  open: { text: 'Conectado', cls: 'status-open' },
  connecting: { text: 'Conectando', cls: 'status-connecting' },
  close: { text: 'Desconectado', cls: 'status-close' },
  pending: { text: 'Aguardando QR code', cls: 'status-pending' },
};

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

export default function WhatsAppTestScreen({ activeOrg, moduleKey = 'wallet' }) {
  const companyId = activeOrg?.company_id;
  const [instance, setInstance] = useState(undefined);
  const [qr, setQr] = useState(null);
  const [lastCheck, setLastCheck] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const loadInstance = useCallback(async () => {
    const res = await evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=${moduleKey}`);
    const data = await readJson(res);
    if (!res.ok) throw new Error(data?.error || 'Não foi possível carregar a instância.');
    setInstance(data.instance ?? null);
    return data.instance ?? null;
  }, [companyId, moduleKey]);

  const checkStatus = useCallback(async () => {
    if (!companyId) return;
    setBusy('status');
    setError('');
    try {
      let current = instance;
      if (current === undefined || current === null) {
        current = await loadInstance();
      }
      if (!current) {
        setError('Nenhuma instância criada ainda. Gere o QR code para criar a conexão.');
        return;
      }
      const res = await evolutionApiFetch(`/api/evolution/instances/${current.id}/status`);
      const data = await readJson(res);
      if (!res.ok) throw new Error(data?.error || 'Falha ao consultar o status.');
      setInstance((prev) => ({ ...current, connection_status: data.status, phone_number: data.phone_number, profile_name: data.profile_name }));
      setLastCheck(new Date());
      if (data.status === 'open') setQr(null);
    } catch (err) {
      setError(err.message || 'Não foi possível consultar o status.');
    } finally {
      setBusy('');
    }
  }, [companyId, instance, loadInstance]);

  const generateQr = useCallback(async () => {
    if (!companyId) return;
    setBusy('qr');
    setError('');
    try {
      let current = instance;
      if (!current) {
        const res = await evolutionApiFetch('/api/evolution/instances', {
          method: 'POST',
          body: JSON.stringify({ company_id: companyId, module_key: moduleKey }),
        });
        const data = await readJson(res);
        if (!res.ok) throw new Error(data?.error || 'Não foi possível criar a conexão.');
        current = data.instance;
        setInstance(current);
      }
      const res = await evolutionApiFetch(`/api/evolution/instances/${current.id}/qrcode`);
      const data = await readJson(res);
      if (!res.ok) throw new Error(data?.error || 'Não foi possível gerar o QR code.');
      if (data.connected) {
        setQr(null);
        await checkStatus();
        return;
      }
      setQr(data.qrcode_base64);
      if (!data.qrcode_base64) setError('O servidor não retornou um QR code. Verifique o status em alguns segundos.');
      setLastCheck(new Date());
    } catch (err) {
      setError(err.message || 'Não foi possível gerar o QR code.');
    } finally {
      setBusy('');
    }
  }, [companyId, instance, moduleKey, checkStatus]);

  useEffect(() => {
    if (!companyId) return;
    loadInstance().catch((err) => setError(err.message));
  }, [companyId, loadInstance]);

  if (!companyId) return <p className="empty-state">Selecione uma organização para testar a conexão.</p>;

  const loaded = instance !== undefined;
  const status = STATUS_LABELS[instance?.connection_status] ?? STATUS_LABELS.pending;

  return (
    <div className="admin-panel">
      <div className="admin-header">
        <div>
          <span className="admin-breadcrumb">Diagnóstico</span>
          <h2>Teste de conexão do WhatsApp</h2>
        </div>
      </div>

      <div className="admin-list">
        <div className="admin-row">
          <div>
            <span className="row-title">Status da instância</span>
            <span className="row-sub">
              {loaded && instance
                ? `${instance.instance_name} · ${instance.phone_number ? `+${instance.phone_number}` : 'sem número vinculado'}`
                : loaded ? 'Nenhuma instância criada para esta organização.' : 'Carregando...'}
            </span>
          </div>
          <span className={`row-title ${status.cls}`} style={{ fontSize: 12 }}>{status.text}</span>
        </div>
        {instance?.profile_name && (
          <div className="admin-row">
            <div>
              <span className="row-title">Perfil do WhatsApp</span>
              <span className="row-sub">{instance.profile_name}</span>
            </div>
          </div>
        )}
        {lastCheck && (
          <div className="admin-row">
            <div>
              <span className="row-title">Última verificação</span>
              <span className="row-sub">{lastCheck.toLocaleString('pt-BR')}</span>
            </div>
          </div>
        )}
      </div>

      <div className="admin-form-row" style={{ marginTop: 16 }}>
        <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} disabled={Boolean(busy)} onClick={checkStatus}>
          <Icon name="search" size={16} /> {busy === 'status' ? 'Consultando...' : 'Consultar status'}
        </button>
        <button className="auth-submit" style={{ width: 'auto', padding: '0 16px' }} disabled={Boolean(busy)} onClick={generateQr}>
          <Icon name="zap" size={16} /> {busy === 'qr' ? 'Gerando...' : qr ? 'Gerar novo QR code' : 'Gerar QR code'}
        </button>
      </div>

      {error && <div className="auth-error" style={{ marginTop: 16 }}>{error}</div>}

      {qr && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, marginTop: 20 }}>
          <img src={qrSource(qr)} alt="QR code para conectar o WhatsApp" width="240" height="240" />
          <span className="row-sub">Abra o WhatsApp no celular e escaneie este código.</span>
        </div>
      )}
    </div>
  );
}
