import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { CheckCircle2, Cpu, LoaderCircle, RefreshCw, Save, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getAdminAiProviders,
  saveAdminAiProvider,
  testAdminAiProvider,
  type AdminAiProviderView,
} from '@/lib/admin/platform-ai.functions';

export default function PlatformAiProvidersTab() {
  const fetchProviders = useServerFn(getAdminAiProviders);
  const saveProvider = useServerFn(saveAdminAiProvider);
  const testProvider = useServerFn(testAdminAiProvider);

  const [providers, setProviders] = useState<AdminAiProviderView[]>([]);
  const [persisted, setPersisted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, { api_key: string; default_model: string; base_url: string; is_enabled: boolean; is_default: boolean; markup_multiplier: number }>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchProviders();
      setProviders(res.providers);
      setPersisted(res.persisted);
      const nextDrafts: typeof drafts = {};
      for (const p of res.providers) {
        nextDrafts[p.provider_key] = {
          api_key: '',
          default_model: p.default_model,
          base_url: p.base_url,
          is_enabled: p.is_enabled,
          is_default: p.is_default,
          markup_multiplier: p.markup_multiplier,
        };
      }
      setDrafts(nextDrafts);
    } catch {
      setNotice('Não foi possível carregar os provedores de IA.');
    } finally {
      setLoading(false);
    }
  }, [fetchProviders]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(providerKey: AdminAiProviderView['provider_key']) {
    const d = drafts[providerKey];
    if (!d) return;
    setBusyKey(providerKey);
    setNotice('');
    try {
      const res = await saveProvider({
        data: {
          provider_key: providerKey,
          api_key: d.api_key.trim() || undefined,
          default_model: d.default_model.trim(),
          base_url: d.base_url.trim(),
          is_enabled: d.is_enabled,
          is_default: d.is_default,
          markup_multiplier: Number(d.markup_multiplier) || 1.5,
        },
      });
      setNotice(res.message);
      if (res.ok) await load();
    } catch {
      setNotice('Erro ao salvar provedor.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTest(providerKey: AdminAiProviderView['provider_key']) {
    setBusyKey(`test-${providerKey}`);
    setNotice('');
    try {
      const res = await testProvider({ data: { provider_key: providerKey } });
      setNotice(res.message);
      await load();
    } catch {
      setNotice('Erro ao testar conexão com a IA.');
    } finally {
      setBusyKey(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" /> Carregando provedores de IA…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-4">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Cpu className="h-4 w-4 text-primary" /> Hub Multi-IA (Revenda de Tokens)
          </h3>
          <p className="text-xs text-muted-foreground">
            Conecte OpenAI, Gemini, Claude, Groq ou OpenRouter. O provedor marcado como <strong>Padrão</strong> atende todos os agentes e aplica sua margem automática nos tokens dos usuários.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </Button>
      </div>

      {!persisted && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
          Execute a migration <code>0004_ai_providers_and_stripe.sql</code> no Supabase para ativar o salvamento das chaves Multi-IA.
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
          {notice}
        </div>
      )}

      <div className="space-y-3">
        {providers.map((p) => {
          const d = drafts[p.provider_key];
          if (!d) return null;
          return (
            <div key={p.provider_key} className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-sm font-semibold text-foreground">{p.display_name}</strong>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {p.configured ? `Chave salva: ${p.masked_key}` : 'Sem chave cadastrada'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {p.is_default && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      <Sparkles className="h-3 w-3" /> Padrão ativo
                    </span>
                  )}
                  {p.last_status === 'ready' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600">
                      <CheckCircle2 className="h-3 w-3" /> Validada
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="text-xs font-medium text-foreground">
                  Chave de API (deixe em branco para manter)
                  <input
                    type="password"
                    value={d.api_key}
                    onChange={(e) => setDrafts({ ...drafts, [p.provider_key]: { ...d, api_key: e.target.value } })}
                    placeholder={p.configured ? p.masked_key : 'sk-... / AIza... / gsk_...'}
                    className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-foreground">
                  Modelo padrão
                  <input
                    value={d.default_model}
                    onChange={(e) => setDrafts({ ...drafts, [p.provider_key]: { ...d, default_model: e.target.value } })}
                    className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                  />
                </label>
                <label className="text-xs font-medium text-foreground">
                  Multiplicador de margem (tokens)
                  <input
                    type="number"
                    min={1}
                    max={10}
                    step={0.1}
                    value={d.markup_multiplier}
                    onChange={(e) => setDrafts({ ...drafts, [p.provider_key]: { ...d, markup_multiplier: Number(e.target.value) } })}
                    className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.is_enabled}
                      onChange={(e) => setDrafts({ ...drafts, [p.provider_key]: { ...d, is_enabled: e.target.checked } })}
                    />
                    Ativar provedor
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={d.is_default}
                      onChange={(e) => setDrafts({ ...drafts, [p.provider_key]: { ...d, is_default: e.target.checked, is_enabled: e.target.checked ? true : d.is_enabled } })}
                    />
                    Usar como IA padrão da plataforma
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!p.configured || busyKey === `test-${p.provider_key}`}
                    onClick={() => void handleTest(p.provider_key)}
                  >
                    {busyKey === `test-${p.provider_key}` ? 'Testando…' : 'Testar chave'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyKey === p.provider_key}
                    onClick={() => void handleSave(p.provider_key)}
                  >
                    <Save className="h-3.5 w-3.5" /> {busyKey === p.provider_key ? 'Salvando…' : 'Salvar'}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
