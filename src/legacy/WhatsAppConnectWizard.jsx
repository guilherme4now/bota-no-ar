import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert, Clock3, Loader2, MessageCircle, QrCode, RefreshCw, ScanLine, Smartphone } from 'lucide-react';
import { evolutionApiFetch } from './lib/api';
import { Button } from '@/components/ui/button';
import { ContextHelp } from '@/components/ui/context-tooltip';
import './whatsapp-connect.css';

const POLL_MS = 5000;

async function readJson(res) {
  try { return await res.json(); } catch { return {}; }
}
function failureMessage(data, fallback) {
  return typeof data?.error === 'string' ? data.error : fallback;
}
function qrSource(base64) {
  return base64.startsWith('data:image/') ? base64 : `data:image/png;base64,${base64}`;
}
const validInstance = (value) => value && typeof value.id === 'string' && value.id.length > 0;
const labels = {
  sent: 'Envio das boas-vindas aceito. Confira a conversa consigo mesmo no celular.',
  failed: 'Não conseguimos confirmar as boas-vindas. Confira seu WhatsApp; não reenviamos automaticamente.',
  sending: 'Boas-vindas aguardando confirmação do envio.',
};

export default function WhatsAppConnectWizard({ activeOrg, moduleKey = 'wallet', onConnected }) {
  const companyId = activeOrg?.company_id;
  if (!companyId) return <div className="wa-connect-notice" role="status"><CircleAlert aria-hidden="true" size={20} /><div><strong>Organização necessária</strong><p>Crie ou entre em uma organização para conectar seu WhatsApp.</p></div></div>;
  // Never carry a QR code, phone number or pending request into another module or organization.
  return <ConnectionPanel key={`${companyId}:${moduleKey}`} companyId={companyId} moduleKey={moduleKey} onConnected={onConnected} />;
}

function ConnectionPanel({ companyId, moduleKey, onConnected }) {
  const [instance, setInstance] = useState(undefined);
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [awaitingQr, setAwaitingQr] = useState(false);
  const [verified, setVerified] = useState(false);
  const controller = useRef(null);
  const inFlight = useRef(null);
  const errorOrigin = useRef(null);
  const onConnectedRef = useRef(onConnected);
  const announced = useRef(false);
  useEffect(() => { onConnectedRef.current = onConnected; }, [onConnected]);

  // One request chain at a time: a slow status check cannot race a new QR request.
  const run = useCallback(async (kind, task, signal = controller.current?.signal) => {
    if (!signal || signal.aborted || inFlight.current) return;
    const lock = {};
    inFlight.current = lock;
    setBusy(kind || 'poll');
    if (kind) { setError(''); errorOrigin.current = null; }
    try {
      await task(signal);
      if (!signal.aborted && (kind || errorOrigin.current === 'poll')) { setError(''); errorOrigin.current = null; }
    } catch (err) {
      if (!signal.aborted && (kind || !errorOrigin.current || errorOrigin.current === 'poll')) {
        errorOrigin.current = kind || 'poll';
        setError(err?.message || 'Não foi possível concluir. Tente novamente.');
      }
    } finally {
      if (inFlight.current === lock) {
        inFlight.current = null;
        if (!signal.aborted) setBusy(null);
      }
    }
  }, []);

  const loadInstance = useCallback(async (signal) => {
    const params = new URLSearchParams({ company_id: companyId, module_key: moduleKey });
    const res = await evolutionApiFetch(`/api/evolution/instances?${params}`, { signal });
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível carregar a conexão.'));
    if (data.instance !== null && !validInstance(data.instance)) throw new Error('Não foi possível identificar a conexão. Tente novamente.');
    if (signal.aborted) return null;
    setInstance(data.instance);
    return data.instance;
  }, [companyId, moduleKey]);

  const refreshStatus = useCallback(async (instanceId, signal) => {
    const res = await evolutionApiFetch(`/api/evolution/instances/${encodeURIComponent(instanceId)}/status`, { signal });
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível consultar o status da conexão.'));
    if (data.id !== instanceId || !['open', 'connecting', 'close', 'pending'].includes(data.status)) throw new Error('Não foi possível confirmar o estado da conexão.');
    if (signal.aborted) return false;
    setVerified(true);
    setInstance(current => current?.id === instanceId
      ? { ...current, connection_status: data.status, phone_number: data.phone_number, profile_name: data.profile_name, welcome_status: data.welcome_status }
      : current);
    if (data.status === 'open') {
      setError('');
      errorOrigin.current = null;
      setQr(null);
      setAwaitingQr(false);
      if (!announced.current) { announced.current = true; onConnectedRef.current?.(); }
      return true;
    }
    announced.current = false;
    return false;
  }, []);

  const fetchQr = useCallback(async (instanceId, signal) => {
    const res = await evolutionApiFetch(`/api/evolution/instances/${encodeURIComponent(instanceId)}/qrcode`, { signal });
    const data = await readJson(res);
    if (!res.ok) throw new Error(failureMessage(data, 'Não conseguimos gerar o QR Code agora.'));
    if (signal.aborted) return;
    if (data.connected === true) {
      setQr(null);
      setAwaitingQr(false);
      await refreshStatus(instanceId, signal);
      return;
    }
    const image = typeof data.qrcode_base64 === 'string' && data.qrcode_base64.trim() ? data.qrcode_base64 : null;
    setQr(image);
    setAwaitingQr(!image);
  }, [refreshStatus]);

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    void run('load', loadInstance, current.signal);
    return () => {
      current.abort();
      inFlight.current = null;
      if (controller.current === current) controller.current = null;
    };
  }, [run, loadInstance]);

  const instanceId = instance?.id;
  const loaded = instance !== undefined;
  const connected = instance?.connection_status === 'open';
  useEffect(() => {
    if (!instanceId || connected) return;
    const timer = setInterval(() => {
      void run(null, async signal => {
        const isConnected = await refreshStatus(instanceId, signal);
        if (!isConnected && awaitingQr && !signal.aborted) await fetchQr(instanceId, signal);
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [instanceId, connected, awaitingQr, run, refreshStatus, fetchQr]);

  const generateQr = () => run('qr', async signal => {
    setQr(null);
    setAwaitingQr(false);
    let current = instance;
    if (!current) {
      const res = await evolutionApiFetch('/api/evolution/instances', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, module_key: moduleKey }),
        signal,
      });
      const data = await readJson(res);
      if (signal.aborted) return;
      // A previously created instance may exist after an uncertain network response.
      if (res.status === 409) current = await loadInstance(signal);
      else {
        if (!res.ok) throw new Error(failureMessage(data, 'Não foi possível criar a conexão do WhatsApp.'));
        current = data.instance;
        if (!validInstance(current)) throw new Error('Não foi possível identificar a conexão. Tente novamente.');
        setInstance(current);
      }
    }
    if (signal.aborted) return;
    if (!validInstance(current)) throw new Error('Não foi possível localizar a conexão. Tente novamente.');
    await fetchQr(current.id, signal);
  });

  const checkConnection = () => run('status', signal => refreshStatus(instanceId, signal));
  const pending = !connected && (Boolean(qr) || awaitingQr || instance?.connection_status === 'connecting');
  const statusText = !loaded ? (error ? 'Consulta indisponível' : 'Verificando') : connected ? 'Conectado' : pending ? 'Conexão pendente' : 'Não conectado';
  const steps = [
    { icon: Smartphone, title: 'Abra o WhatsApp', text: moduleKey === 'scale' ? 'Use o celular do número responsável pela equipe.' : 'Use o celular do seu WhatsApp pessoal.' },
    { icon: MessageCircle, title: 'Aparelhos conectados', text: 'No Android, toque nos três pontos. No iPhone, abra Configurações. Selecione Aparelhos conectados.' },
    { icon: ScanLine, title: 'Escaneie o código', text: 'Toque em Conectar um aparelho e aponte a câmera para o QR Code gerado aqui.' },
  ];

  return (
    <section className="wa-connect" aria-label="Conexão do WhatsApp">
      <header className="wa-connect-header">
        <div className="wa-connect-heading">
          <span className="wa-connect-brand-icon"><MessageCircle size={25} aria-hidden="true" /></span>
          <div><h3>WhatsApp</h3><p>{moduleKey === 'scale' ? 'Conecte o canal de comunicação da equipe.' : 'Converse com seu assistente financeiro e receba alertas no celular.'}</p></div>
        </div>
        <span className={`wa-connect-status ${connected ? 'is-connected' : pending ? 'is-pending' : ''}`} role="status">
          {connected ? <CheckCircle2 size={15} aria-hidden="true" /> : pending ? <Clock3 size={15} aria-hidden="true" /> : <span className="wa-connect-dot" aria-hidden="true" />}
          {statusText}
        </span>
      </header>

      {!loaded ? <div className="wa-connect-state">
        {error ? <><CircleAlert size={28} aria-hidden="true" /><strong>Não foi possível consultar a conexão</strong><p role="alert">{error}</p><Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => run('load', loadInstance)}><RefreshCw />Tentar novamente</Button></> : <><Loader2 className="wa-connect-spin" aria-hidden="true" size={28} /><p role="status">Carregando conexão…</p></>}
      </div> : connected ? <div className="wa-connect-connected">
        <div className="wa-connect-success-icon"><CheckCircle2 size={26} aria-hidden="true" /></div>
        <div className="wa-connect-connected-copy">
          <h4>WhatsApp conectado</h4>
          {instance.phone_number && <p className="wa-connect-number">+{instance.phone_number}</p>}
          <p>{verified ? 'Última consulta confirmou a conexão.' : 'Estado registrado da conexão. Confira abaixo para atualizar.'}</p>
          <div className="wa-connect-welcome"><strong>Mensagem de boas-vindas</strong><p>{labels[instance.welcome_status] || 'As boas-vindas vão para a sua conversa consigo mesmo.'}</p></div>
          {error && <p className="wa-connect-error" role="alert">{error}</p>}
          <Button type="button" variant="outline" className="wa-connect-action" disabled={Boolean(busy)} onClick={checkConnection}>{busy ? <Loader2 className="wa-connect-spin" /> : <RefreshCw />}{busy ? 'Conferindo…' : 'Conferir conexão e boas-vindas'}</Button>
        </div>
      </div> : <div className="wa-connect-grid">
        <div className="wa-connect-instructions">
          <h4>Como conectar</h4>
          <p className="wa-connect-secondary">Siga os três passos no seu celular.</p>
          <ol className="wa-connect-steps">
            {steps.map(({ icon: StepIcon, title, text }, index) => <li key={title}>
              <span className="wa-connect-step-number" aria-hidden="true">{index + 1}</span>
              <div><strong>{title}</strong><p>{text}</p></div>
              <StepIcon size={20} aria-hidden="true" className="wa-connect-step-icon" />
            </li>)}
          </ol>
          <p className="wa-connect-tip"><Smartphone size={17} aria-hidden="true" /> Está usando o celular? Abra esta página em outra tela para escanear o código.</p>
        </div>
        <div className="wa-connect-qr-panel">
          <div className="wa-connect-qr-frame" data-state={qr ? 'ready' : busy === 'qr' || awaitingQr ? 'loading' : 'empty'}>
            {qr ? <img src={qrSource(qr)} alt="QR Code para conectar o WhatsApp" width="224" height="224" /> :
              busy === 'qr' || awaitingQr ? <Loader2 className="wa-connect-spin" size={42} aria-hidden="true" /> : <QrCode size={46} strokeWidth={1.45} aria-hidden="true" />}
          </div>
          <div className="wa-connect-qr-copy" aria-live="polite">
            <h4>{qr ? 'Escaneie o QR Code' : busy === 'qr' || awaitingQr ? 'Preparando seu QR Code' : 'Seu QR Code aparece aqui'}</h4>
            <p>{qr ? 'Aguardando a leitura. A conexão será atualizada automaticamente.' : busy === 'qr' || awaitingQr ? 'Aguarde alguns segundos. Se demorar, você pode tentar novamente.' : 'Gere o código para iniciar a conexão do seu WhatsApp.'}</p>
          </div>
          {error && <div className="wa-connect-error" role="alert"><CircleAlert size={17} aria-hidden="true" /><span>{error}</span></div>}
          <Button type="button" className="wa-connect-action wa-connect-primary" disabled={Boolean(busy)} onClick={generateQr}>
            {busy === 'qr' ? <Loader2 className="wa-connect-spin" /> : qr || awaitingQr || error ? <RefreshCw /> : <QrCode />}
            {busy === 'qr' ? 'Gerando…' : error ? 'Tentar novamente' : qr || awaitingQr ? 'Gerar novo QR Code' : 'Gerar QR Code'}
          </Button>
          {instanceId && <Button type="button" variant="ghost" className="wa-connect-action" disabled={Boolean(busy)} onClick={checkConnection}><RefreshCw />{busy === 'status' ? 'Conferindo…' : 'Já escaneei, verificar conexão'}</Button>}
          <ContextHelp label="QR Code não funcionou?" title="Ajuda para conectar" description="Veja como resolver problemas de leitura e conexão.">
            <ul className="list-disc space-y-2 pl-4">
              <li>Se o código expirar, gere um novo.</li>
              <li>Confira se está usando o número correto em Aparelhos conectados.</li>
              <li>Escaneie apenas o código desta tela. Não compartilhe seu QR Code.</li>
            </ul>
          </ContextHelp>
        </div>
      </div>}
    </section>
  );
}
