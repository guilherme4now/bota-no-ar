import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { nfseApiFetch } from './lib/api';

type Result = {
  signer_status: string;
  signer_scope: string | null;
  vault_configured: boolean;
  config_readable: boolean;
  history_readable: boolean;
  company_configured: boolean;
  environment_compatible: boolean;
  checked_at: string;
  fiscal_submission: false;
};

const signerLabels: Record<string, string> = {
  verified: 'HTTPS e autenticação conferidos',
  not_configured: 'URL ou token ainda não configurado no backend',
  unauthorized: 'Token rejeitado pelo assinador',
  unavailable: 'Assinador indisponível ou tempo de resposta excedido',
  update_required: 'Assinador precisa de atualização',
  scope_mismatch: 'Escopo incompatível com a homologação',
};

export function NfseConnectionDiagnostic({ companyId, onSimulation }: {
  companyId: string; onSimulation: () => void;
}) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  async function check() {
    if (running.current || !companyId) return;
    running.current = true;
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await nfseApiFetch('/diagnostic?' + new URLSearchParams({ company_id: companyId }), {
        method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 401) throw new Error('Sua sessão expirou. Entre novamente para verificar a conexão.');
      if (response.status === 403) throw new Error('Somente gestores autorizados da empresa podem verificar a integração.');
      if (response.status === 404) throw new Error('Diagnóstico ainda não publicado. Atualize a versão do Atentaí.');
      if (!response.ok) throw new Error('O backend não concluiu a verificação. Tente novamente ou fale com o administrador.');
      const data: Result = await response.json();
      if (data.fiscal_submission !== false || !Object.hasOwn(signerLabels, data.signer_status) ||
          typeof data.vault_configured !== 'boolean' || typeof data.config_readable !== 'boolean' ||
          typeof data.history_readable !== 'boolean' || typeof data.company_configured !== 'boolean' ||
          typeof data.environment_compatible !== 'boolean' || !Number.isFinite(Date.parse(data.checked_at))) {
        throw new Error('Resposta do diagnóstico inválida. Nenhuma emissão foi solicitada.');
      }
      setResult(data);
    } catch (e) {
      setError(e instanceof Error && e.message === 'Unauthorized' ? 'Entre novamente para verificar a conexão.' :
        e instanceof Error && e.name === 'TimeoutError' ? 'O diagnóstico excedeu 15 segundos. Tente novamente.' :
        e instanceof Error && ['TypeError','SyntaxError'].includes(e.name) ? 'Não foi possível ler a resposta do backend. Confira a conexão.' :
        e instanceof Error ? e.message : 'Falha ao verificar a conexão.');
    } finally { running.current = false; setBusy(false); }
  }
  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3" aria-label="Conexão fiscal">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold">Conexão fiscal</h3>
          <p className="text-xs text-muted-foreground mt-1">Confira o backend, o assinador e o armazenamento sem cadastrar CNPJ ou A1.</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy || !companyId} onClick={() => void check()}>
          {busy ? 'Verificando…' : 'Verificar conexão'}
        </Button>
      </div>
      {!companyId && <p role="status" className="text-sm text-muted-foreground">Selecione uma organização da qual seja gestor para verificar o backend. Para experimentar, use a simulação.</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">Conferindo conexão e permissões. Nenhuma nota será enviada.</p>}
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {result && <div role="status" className="space-y-2">
        <dl className="grid gap-2 sm:grid-cols-2 text-sm">
          {[
            ['Assinador', signerLabels[result.signer_status], result.signer_status === 'verified'],
            ['Cofre de certificados', result.vault_configured ? 'Chave configurada' : 'Chave de criptografia pendente', result.vault_configured],
            ['Dados fiscais', !result.config_readable ? 'Consulta indisponível' : result.company_configured ? 'Cadastro encontrado' : 'Cadastro ainda não preenchido', result.config_readable],
            ['Histórico', result.history_readable ? 'Consulta disponível' : 'Consulta indisponível', result.history_readable],
            ['Ambiente', result.environment_compatible ? 'Homologação compatível' : 'Compatibilidade ainda não confirmada', result.environment_compatible],
          ].map(([label, detail, ok]) => <div key={String(label)} className="rounded-lg border border-border px-3 py-2 min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={ok ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'font-medium text-foreground'}>{detail}</dd>
          </div>)}
        </dl>
        <p className="text-xs text-muted-foreground">Último teste: {new Date(result.checked_at).toLocaleString('pt-BR')}. Sem transmissão fiscal; não confirma aceite da SEFIN.</p>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onSimulation}>Experimentar sem CNPJ ou A1</Button>
      </div>
    </section>
  );
}
