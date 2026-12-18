import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { SCALE_LEGAL_SOURCES, type LegalSourceResult } from '@/lib/scale/scale-legal-sources';
import { LEGAL_BASE_UPDATED_AT } from '@/lib/scale/scale-transition-rules';
import { consultScaleLegalSources } from '@/lib/scale/scale-legal-sources.functions';

export default function ScaleLegalUpdatePanel() {
  const consult = useServerFn(consultScaleLegalSources);
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState('');
  const [results, setResults] = useState<LegalSourceResult[]>([]);
  const [previous, setPrevious] = useState<Record<string, string>>({});
  const [changed, setChanged] = useState<string[]>([]);
  const [error, setError] = useState(false);
  async function check() {
    setBusy(true);
    setError(false);
    try {
      const report = await consult();
      setChanged(report.sources.filter((s) => s.fingerprint && previous[s.id] && previous[s.id] !== s.fingerprint).map((s) => s.id));
      setPrevious((old) => ({ ...old, ...Object.fromEntries(report.sources.filter((s) => s.fingerprint).map((s) => [s.id, s.fingerprint!])) }));
      setResults(report.sources);
      setCheckedAt(report.checkedAt);
    } catch {
      setError(true);
      setResults([]);
      setCheckedAt('');
      setChanged([]);
    } finally { setBusy(false); }
  }
  return (
    <section className="mb-4 rounded-xl border border-border bg-card p-4 space-y-2" aria-label="Atualização das regras trabalhistas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Regras trabalhistas e sindicato</h3>
          <p className="text-xs text-muted-foreground">Base do sistema revisada em {LEGAL_BASE_UPDATED_AT.split('-').reverse().join('/')}</p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>
          {busy ? 'Consultando fontes…' : 'Verificar atualizações'}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">42h é o teto semanal geral da etapa de transição. Acima de 8h por dia, confira compensação, CCT/ACT ou decisão judicial aplicável. A consulta não altera jornadas nem confirma conformidade.</p>
      <details open={checkedAt ? true : undefined} className="text-xs">
        <summary className="cursor-pointer font-medium">Consultar fontes oficiais e convenções</summary>
        <ul className="mt-2 space-y-1">
          {SCALE_LEGAL_SOURCES.map((source) => {
            const result = results.find((r) => r.id === source.id);
            return <li key={source.id}><a className="underline" href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>{result ? ' — ' + (result.status === 'unavailable' ? 'Não foi possível consultar' : changed.includes(source.id) ? 'Conteúdo mudou nesta sessão; revisar' : 'Página acessível') : ''}</li>;
          })}
        </ul>
        <p className="mt-2 text-muted-foreground">Confira categoria, território, vigência e aditivos no Mediador. Configure as regras aplicáveis a cada unidade; não basta importar o documento.</p>
      </details>
      {checkedAt && <p className="text-xs" role="status">Consulta em {new Date(checkedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. {results.filter((s) => s.status === 'available').length}/{SCALE_LEGAL_SOURCES.length} páginas acessíveis. A comparação só vale nesta sessão; conteúdo atualizado não comprova mudança legal.</p>}
      {error && <p className="text-xs text-destructive" role="alert">Não foi possível verificar agora. Consulte os links oficiais diretamente.</p>}
    </section>
  );
}
