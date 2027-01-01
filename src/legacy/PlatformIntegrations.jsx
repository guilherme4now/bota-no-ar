import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';

const STATUS_LABEL = {
  ready: 'Funcionando',
  invalid: 'Chave recusada',
  unreachable: 'Sem resposta',
  missing: 'Não configurada',
  pending: 'Homologação pendente',
};

function statusOf(item) {
  if (!item.configured) return 'missing';
  if(item.key==='mercadopago')return item.gateway_ready?(item.mode==='test'?'pending':'ready'):'pending';
  if (item.http_status === 200) return 'ready';
  if (item.http_status === null) return item.key === 'stripe' ? 'missing' : 'unreachable';
  return 'invalid';
}

export default function PlatformIntegrations() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true); setError('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(`/api/public/fn/platform-integrations`, {
        headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Erro ao verificar integrações.');
      if (!Array.isArray(body.data)) throw new Error('Resposta inesperada ao verificar integrações.');
      setItems(body.data);
    } catch (err) {
      setError(err.message || 'Erro ao verificar integrações.');
      setItems(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="admin-section">
      <div className="admin-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h3>Integrações</h3>
        <button className="secondary-cta" style={{ borderRadius: 10, padding: '6px 12px', fontSize: 11 }} onClick={load} disabled={loading}>
          {loading ? 'Verificando...' : 'Verificar agora'}
        </button>
      </div>
      {error && <div className="auth-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="admin-list">
        {items?.map((item) => {
          const status = statusOf(item);
          return (
            <div key={item.key} className="admin-row">
              <div>
                <span className="row-title">{item.label}</span>
                <span className="row-sub">
                  {item.key==='mercadopago'
                    ? (item.gateway_ready?(item.mode==='test'?'Ambiente de teste · sem cobranças reais':'Checkout habilitado · confirmação pelo servidor'):'Configure credenciais, webhook e banco transacional no Lovable')
                    : status === 'missing' && item.key === 'stripe'
                    ? 'Aguardando a chave secreta da Stripe'
                    : status === 'missing' && item.key === 'nfse_signer'
                    ? 'Aguardando NFSE_SIGNER_URL, NFSE_SIGNER_TOKEN e NFSE_CERT_ENCRYPTION_KEY nos Secrets'
                    : STATUS_LABEL[status]}
                </span>
              </div>
              <span className={`demo-status ${status === 'ready' ? 'approved' : status === 'missing' ? 'pending' : 'adjustment'}`}>{STATUS_LABEL[status]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
