import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type AiProviderKey = 'gemini' | 'deepseek' | 'groq' | 'openai' | 'anthropic' | 'openrouter' | 'litellm';

export interface AdminAiProviderView {
  provider_key: AiProviderKey;
  display_name: string;
  configured: boolean;
  masked_key: string;
  default_model: string;
  base_url: string;
  is_enabled: boolean;
  is_default: boolean;
  markup_multiplier: number;
  last_status: string | null;
  last_tested_at: string | null;
}

const DEFAULT_PROVIDERS: Omit<AdminAiProviderView, 'configured' | 'masked_key' | 'last_status' | 'last_tested_at'>[] = [
  {
    provider_key: 'gemini',
    display_name: 'Google Gemini Flash-Lite (Mais barato · ~$0,10/1M)',
    default_model: 'gemini-2.5-flash-lite',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.5,
  },
  {
    provider_key: 'deepseek',
    display_name: 'DeepSeek-V3 (Ultra-econômico · ~$0,14/1M)',
    default_model: 'deepseek-chat',
    base_url: 'https://api.deepseek.com/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.5,
  },
  {
    provider_key: 'groq',
    display_name: 'Groq Llama 3.3 (Ultra-rápido e barato)',
    default_model: 'llama-3.3-70b-versatile',
    base_url: 'https://api.groq.com/openai/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.3,
  },
  {
    provider_key: 'openrouter',
    display_name: 'OpenRouter (100+ IAs em 1 chave)',
    default_model: 'google/gemini-2.5-flash-lite',
    base_url: 'https://openrouter.ai/api/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.5,
  },
  {
    provider_key: 'litellm',
    display_name: 'LiteLLM Proxy (BerriAI · Gateway SaaS 100+ IAs)',
    default_model: 'atentai-default',
    base_url: 'https://litellm.suaempresa.com/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.3,
  },
  {
    provider_key: 'openai',
    display_name: 'OpenAI (GPT-4o-mini / GPT-4.1)',
    default_model: 'gpt-4o-mini',
    base_url: 'https://api.openai.com/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.5,
  },
  {
    provider_key: 'anthropic',
    display_name: 'Anthropic Claude',
    default_model: 'claude-3-5-sonnet-latest',
    base_url: 'https://api.anthropic.com/v1',
    is_enabled: false,
    is_default: false,
    markup_multiplier: 1.5,
  },
];

function maskKey(key: string | null | undefined): string {
  if (!key || key.length < 8) return '';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

async function assertPlatformAdmin(userId: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data } = await supabaseAdmin
    .from('platform_admins' as never)
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
    .then((r) => r, () => ({ data: null }));
  if (!data) {
    throw new Error('Acesso restrito ao administrador da plataforma.');
  }
  return supabaseAdmin;
}

export const getAdminAiProviders = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const { data, error } = await supabaseAdmin
      .from('platform_ai_providers' as never)
      .select('provider_key, display_name, api_key, default_model, base_url, is_enabled, is_default, markup_multiplier, last_status, last_tested_at')
      .order('provider_key', { ascending: true })
      .then((r) => r, () => ({ data: null, error: new Error('table_missing') }));

    if (error || !Array.isArray(data)) {
      return {
        persisted: false,
        providers: DEFAULT_PROVIDERS.map((p) => ({
          ...p,
          configured: false,
          masked_key: '',
          last_status: null,
          last_tested_at: null,
        })),
      };
    }

    const byKey = new Map<string, any>();
    for (const row of data as any[]) byKey.set(row.provider_key, row);

    const providers: AdminAiProviderView[] = DEFAULT_PROVIDERS.map((base) => {
      const row = byKey.get(base.provider_key);
      if (!row) {
        return { ...base, configured: false, masked_key: '', last_status: null, last_tested_at: null };
      }
      return {
        provider_key: base.provider_key,
        display_name: row.display_name || base.display_name,
        configured: Boolean(row.api_key),
        masked_key: maskKey(row.api_key),
        default_model: row.default_model || base.default_model,
        base_url: row.base_url || base.base_url,
        is_enabled: Boolean(row.is_enabled),
        is_default: Boolean(row.is_default),
        markup_multiplier: Number(row.markup_multiplier ?? base.markup_multiplier),
        last_status: row.last_status ?? null,
        last_tested_at: row.last_tested_at ?? null,
      };
    });

    return { persisted: true, providers };
  });

const ALLOWED_AI_HOSTS = new Set([
  'api.openai.com',
  'api.deepseek.com',
  'generativelanguage.googleapis.com',
  'api.anthropic.com',
  'api.groq.com',
  'openrouter.ai',
]);

function isPrivateOrInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1') return true;
  if (host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  return false;
}

function isSafeAiBaseUrl(rawUrl: string, providerKey: AiProviderKey): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (providerKey === 'litellm') {
      return !isPrivateOrInternalHost(parsed.hostname);
    }
    return ALLOWED_AI_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const AI_PROVIDER_ENUM = z.enum(['gemini', 'deepseek', 'groq', 'openai', 'anthropic', 'openrouter', 'litellm']);

const saveProviderSchema = z
  .object({
    provider_key: AI_PROVIDER_ENUM,
    api_key: z.string().trim().max(300).optional(),
    default_model: z.string().trim().min(2).max(120),
    base_url: z.string().trim().url().max(240),
    is_enabled: z.boolean(),
    is_default: z.boolean(),
    markup_multiplier: z.number().min(1).max(10).default(1.5),
  })
  .refine(
    (data) => isSafeAiBaseUrl(data.base_url, data.provider_key),
    {
      path: ['base_url'],
      message: 'URL do provedor de IA não autorizada (use HTTPS público oficial ou domínio HTTPS do seu LiteLLM Proxy).',
    },
  );

export const saveAdminAiProvider = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveProviderSchema.parse(input))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const meta = DEFAULT_PROVIDERS.find((p) => p.provider_key === data.provider_key)!;

    if (data.is_default) {
      await supabaseAdmin
        .from('platform_ai_providers' as never)
        .update({ is_default: false } as never)
        .neq('provider_key', data.provider_key)
        .then((r) => r, () => null);
    }

    const { data: existing } = await supabaseAdmin
      .from('platform_ai_providers' as never)
      .select('api_key')
      .eq('provider_key', data.provider_key)
      .maybeSingle()
      .then((r) => r, () => ({ data: null }));

    const nextKey = data.api_key && data.api_key.length > 0 ? data.api_key : (existing as any)?.api_key ?? null;

    const { error } = await supabaseAdmin
      .from('platform_ai_providers' as never)
      .upsert(
        {
          provider_key: data.provider_key,
          display_name: meta.display_name,
          api_key: nextKey,
          default_model: data.default_model,
          base_url: data.base_url,
          is_enabled: data.is_enabled,
          is_default: data.is_default,
          markup_multiplier: data.markup_multiplier,
          updated_by: context.userId,
          updated_at: new Date().toISOString(),
        } as never,
        { onConflict: 'provider_key' },
      )
      .then((r) => r, () => ({ error: new Error('table_missing') }));

    if (error) {
      return {
        ok: false as const,
        message: 'Execute a migration 0004_ai_providers_and_stripe.sql no Supabase para salvar chaves de IA no banco.',
      };
    }

    // Sync OPENAI_API_KEY into app_secrets when OpenAI is updated so legacy diagnostics stay green
    if (data.provider_key === 'openai' && data.api_key) {
      await supabaseAdmin
        .from('app_secrets' as never)
        .upsert({ key: 'OPENAI_API_KEY', value: data.api_key } as never, { onConflict: 'key' })
        .then((r) => r, () => null);
    }

    return { ok: true as const, message: `${meta.display_name} salvo com sucesso.` };
  });

const testProviderSchema = z.object({
  provider_key: AI_PROVIDER_ENUM,
});

export const testAdminAiProvider = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => testProviderSchema.parse(input))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const { data: row } = await supabaseAdmin
      .from('platform_ai_providers' as never)
      .select('provider_key, api_key, base_url')
      .eq('provider_key', data.provider_key)
      .maybeSingle()
      .then((r) => r, () => ({ data: null }));

    const apiKey = (row as any)?.api_key as string | undefined;
    if (!apiKey) {
      return { ok: false as const, status: 'missing', message: 'Salve uma chave de API antes de testar.' };
    }

    const baseUrl = String((row as any)?.base_url || '').replace(/\/$/, '');
    let ok = false;
    let statusLabel = 'invalid';

    try {
      const headers: Record<string, string> =
        data.provider_key === 'anthropic'
          ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
          : { Authorization: `Bearer ${apiKey}` };
      const res = await fetch(`${baseUrl}/models`, { headers, signal: AbortSignal.timeout(6000) });
      ok = res.ok;
      statusLabel = res.ok ? 'ready' : `http_${res.status}`;
    } catch {
      statusLabel = 'unreachable';
    }

    await supabaseAdmin
      .from('platform_ai_providers' as never)
      .update({ last_status: statusLabel, last_tested_at: new Date().toISOString() } as never)
      .eq('provider_key', data.provider_key)
      .then((r) => r, () => null);

    return {
      ok,
      status: statusLabel,
      message: ok ? 'Conexão verificada com sucesso!' : `Falha ao validar chave (${statusLabel}).`,
    };
  });

export const getAdminRevenueSummary = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const [subsRes, ledgerRes, usersRes, poolRes] = await Promise.all([
      supabaseAdmin
        .from('user_subscriptions' as never)
        .select('status, subscription_plans(name, price_cents)')
        .then((r) => r, () => ({ data: [] })),
      supabaseAdmin
        .from('token_ledger' as never)
        .select('kind, tokens, created_at')
        .order('created_at', { ascending: false })
        .limit(200)
        .then((r) => r, () => ({ data: [] })),
      supabaseAdmin
        .from('user_token_balances' as never)
        .select('balance_tokens, is_suspended')
        .then((r) => r, () => ({ data: [] })),
      supabaseAdmin
        .from('platform_token_pool' as never)
        .select('total_tokens, reserved_tokens, consumed_tokens')
        .limit(1)
        .maybeSingle()
        .then((r) => r, () => ({ data: null })),
    ]);

    const subs = Array.isArray(subsRes.data) ? (subsRes.data as any[]) : [];
    const activeSubs = subs.filter((s) => s.status === 'active');
    const mrrCents = activeSubs.reduce((sum, s) => sum + Number(s.subscription_plans?.price_cents ?? 0), 0);

    const balances = Array.isArray(usersRes.data) ? (usersRes.data as any[]) : [];
    const totalUserTokens = balances.reduce((sum, b) => sum + Math.max(0, Number(b.balance_tokens ?? 0)), 0);
    const suspendedUsers = balances.filter((b) => b.is_suspended).length;

    const ledger = Array.isArray(ledgerRes.data) ? (ledgerRes.data as any[]) : [];
    const rechargesCount = ledger.filter((l) => l.kind === 'recharge').length;
    const totalRechargedTokens = ledger
      .filter((l) => l.kind === 'recharge')
      .reduce((sum, l) => sum + Math.max(0, Number(l.tokens ?? 0)), 0);

    const stripeConfigured = Boolean(process.env['STRIPE_SECRET_KEY']);

    return {
      mrrCents,
      activeSubscriptions: activeSubs.length,
      totalSubscriptions: subs.length,
      totalUsers: balances.length,
      suspendedUsers,
      totalUserTokens,
      rechargesCount,
      totalRechargedTokens,
      poolConsumedTokens: Number((poolRes.data as any)?.consumed_tokens ?? 0),
      stripeConfigured,
    };
  });
