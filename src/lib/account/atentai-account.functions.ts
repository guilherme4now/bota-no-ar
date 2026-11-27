import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export type AtentaiAccountPreferences = {
  email_notifications: boolean;
  in_app_notifications: boolean;
  billing_alerts: boolean;
  renewal_notices: boolean;
  payment_failed_alerts: boolean;
  product_updates: boolean;
  marketing_emails: boolean;
  cookie_analytics: boolean;
};

export const DEFAULT_ATENTAI_PREFERENCES: AtentaiAccountPreferences = {
  email_notifications: true,
  in_app_notifications: true,
  billing_alerts: true,
  renewal_notices: true,
  payment_failed_alerts: true,
  product_updates: true,
  marketing_emails: false,
  cookie_analytics: true,
};

export type AtentaiAccountDetails = {
  avatar_url: string;
  full_name: string;
  display_name: string;
  phone: string;
  tax_id: string;
  birth_date: string;
  address_line: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  language: string;
  timezone: string;
  billing_name: string;
  billing_tax_id: string;
  billing_address: string;
  referral_code: string;
  preferences: AtentaiAccountPreferences;
};

function buildReferralCode(userId: string): string {
  return `AT-${userId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export const getAtentaiAccountOverview = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    const [authRes, detailsRes, subRes, ledgerRes, usageRes, auditRes] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(userId),
      supabaseAdmin
        .from('user_account_details' as never)
        .select('*')
        .eq('user_id', userId)
        .maybeSingle()
        .then((r) => r, () => ({ data: null, error: null })),
      supabaseAdmin
        .from('user_subscriptions' as never)
        .select('*, subscription_plans(*)')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
        .then((r) => r, () => ({ data: null, error: null })),
      supabaseAdmin
        .from('token_ledger' as never)
        .select('id, entry_type, tokens_delta, amount_cents, description, status, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50)
        .then((r) => r, () => ({ data: [], error: null })),
      supabaseAdmin
        .from('usage_events' as never)
        .select('id, total_tokens, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200)
        .then((r) => r, () => ({ data: [], error: null })),
      supabaseAdmin
        .from('audit_logs' as never)
        .select('id, action, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(30)
        .then((r) => r, () => ({ data: [], error: null })),
    ]);

    const authUser = authRes.data?.user;
    const meta = (authUser?.user_metadata ?? {}) as Record<string, unknown>;
    const metaDetails = (meta['atentai_account_details'] ?? {}) as Partial<AtentaiAccountDetails>;
    const dbDetails = (detailsRes?.data ?? null) as Partial<AtentaiAccountDetails> | null;

    const preferences: AtentaiAccountPreferences = {
      ...DEFAULT_ATENTAI_PREFERENCES,
      ...(metaDetails.preferences ?? {}),
      ...(dbDetails?.preferences ?? {}),
    };

    const details: AtentaiAccountDetails = {
      avatar_url: dbDetails?.avatar_url ?? metaDetails.avatar_url ?? '',
      full_name: dbDetails?.full_name ?? metaDetails.full_name ?? (typeof meta['full_name'] === 'string' ? meta['full_name'] : ''),
      display_name: dbDetails?.display_name ?? metaDetails.display_name ?? (typeof meta['name'] === 'string' ? meta['name'] : ''),
      phone: dbDetails?.phone ?? metaDetails.phone ?? '',
      tax_id: dbDetails?.tax_id ?? metaDetails.tax_id ?? '',
      birth_date: dbDetails?.birth_date ?? metaDetails.birth_date ?? '',
      address_line: dbDetails?.address_line ?? metaDetails.address_line ?? '',
      city: dbDetails?.city ?? metaDetails.city ?? '',
      state: dbDetails?.state ?? metaDetails.state ?? '',
      postal_code: dbDetails?.postal_code ?? metaDetails.postal_code ?? '',
      country: dbDetails?.country ?? metaDetails.country ?? 'Brasil',
      language: dbDetails?.language ?? metaDetails.language ?? 'pt-BR',
      timezone: dbDetails?.timezone ?? metaDetails.timezone ?? 'America/Sao_Paulo',
      billing_name: dbDetails?.billing_name ?? metaDetails.billing_name ?? '',
      billing_tax_id: dbDetails?.billing_tax_id ?? metaDetails.billing_tax_id ?? '',
      billing_address: dbDetails?.billing_address ?? metaDetails.billing_address ?? '',
      referral_code: dbDetails?.referral_code ?? metaDetails.referral_code ?? buildReferralCode(userId),
      preferences,
    };

    const ledgerRows = ((ledgerRes?.data ?? []) as Array<{
      id: string;
      entry_type?: string;
      tokens_delta?: number;
      amount_cents?: number | null;
      description?: string | null;
      status?: string | null;
      created_at: string;
    }>);

    const transactions = ledgerRows
      .filter((r) => (r.amount_cents ?? 0) > 0 || r.entry_type === 'purchase' || r.entry_type === 'credit')
      .map((r) => ({
        id: r.id,
        description: r.description || (r.entry_type === 'purchase' ? 'Compra de tokens Atentai' : 'Crédito de saldo'),
        createdAt: r.created_at,
        amountCents: Number(r.amount_cents ?? 0),
        method: 'Gateway configurado',
        status: (r.status === 'failed' ? 'failed' : r.status === 'pending' ? 'pending' : r.status === 'refunded' ? 'refunded' : 'paid') as
          | 'paid'
          | 'pending'
          | 'failed'
          | 'refunded',
      }));

    const usageRows = ((usageRes?.data ?? []) as Array<{ id: string; total_tokens?: number; created_at: string }>);
    const now = new Date();
    const dailyUsage: Array<{ label: string; tokens: number; runs: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const dayRows = usageRows.filter((u) => u.created_at?.slice(0, 10) === key);
      dailyUsage.push({
        label: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
        tokens: dayRows.reduce((sum, u) => sum + Number(u.total_tokens ?? 0), 0),
        runs: dayRows.length,
      });
    }

    const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const monthlyUsage: Array<{ label: string; tokens: number; runs: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const t = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const prefix = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
      const mRows = usageRows.filter((u) => u.created_at?.startsWith(prefix));
      monthlyUsage.push({
        label: `${monthNames[t.getMonth()]}/${String(t.getFullYear()).slice(-2)}`,
        tokens: mRows.reduce((sum, u) => sum + Number(u.total_tokens ?? 0), 0),
        runs: mRows.length,
      });
    }

    const timeline: Array<{ id: string; title: string; detail: string; createdAt: string }> = [];
    if (authUser?.created_at) {
      timeline.push({
        id: 'created',
        title: 'Conta criada no Atentai',
        detail: `Cadastro realizado com ${authUser.email ?? 'e-mail autenticado'}.`,
        createdAt: authUser.created_at,
      });
    }
    if (authUser?.last_sign_in_at) {
      timeline.push({
        id: 'signin',
        title: 'Último acesso',
        detail: 'Sessão autenticada com sucesso.',
        createdAt: authUser.last_sign_in_at,
      });
    }
    for (const tx of transactions.slice(0, 10)) {
      timeline.push({
        id: `tx-${tx.id}`,
        title: tx.description,
        detail: tx.amountCents > 0 ? `Valor: ${(tx.amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : 'Movimentação registrada.',
        createdAt: tx.createdAt,
      });
    }
    for (const ev of ((auditRes?.data ?? []) as Array<{ id: string; action?: string; created_at: string }>).slice(0, 10)) {
      timeline.push({
        id: `aud-${ev.id}`,
        title: ev.action || 'Evento de conta',
        detail: 'Operação auditada na plataforma.',
        createdAt: ev.created_at,
      });
    }
    timeline.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const sub = (subRes?.data ?? null) as {
      status?: string;
      current_period_start?: string;
      current_period_end?: string;
      subscription_plans?: { name?: string; price_cents?: number };
    } | null;

    const factors = (authUser?.factors ?? []) as Array<{ status: string }>;
    const totalInvestedCents = transactions.filter((t) => t.status === 'paid').reduce((sum, t) => sum + t.amountCents, 0);

    return {
      user: {
        id: userId,
        email: authUser?.email ?? '',
        createdAt: authUser?.created_at ?? new Date().toISOString(),
        lastSignInAt: authUser?.last_sign_in_at ?? null,
        mfaEnabled: factors.some((f) => f.status === 'verified'),
      },
      details,
      subscription: sub
        ? {
            planName: sub.subscription_plans?.name ?? 'Plano Atentai',
            priceCents: Number(sub.subscription_plans?.price_cents ?? 0),
            status: sub.status ?? 'active',
            periodStart: sub.current_period_start ?? null,
            periodEnd: sub.current_period_end ?? null,
          }
        : null,
      financial: {
        totalInvestedCents,
        approvedCount: transactions.filter((t) => t.status === 'paid').length,
        pendingCount: transactions.filter((t) => t.status === 'pending').length,
        failedCount: transactions.filter((t) => t.status === 'failed').length,
        transactions,
      },
      usage: {
        daily: dailyUsage,
        monthly: monthlyUsage,
        totalEvents: usageRows.length,
      },
      timeline: timeline.slice(0, 30),
    };
  });

const updateAtentaiSchema = z.object({
  avatar_url: z.string().trim().max(500).optional().default(''),
  full_name: z.string().trim().min(2).max(120),
  display_name: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  tax_id: z.string().trim().max(32).optional().default(''),
  birth_date: z.string().trim().max(20).optional().default(''),
  address_line: z.string().trim().max(200).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(60).optional().default(''),
  postal_code: z.string().trim().max(24).optional().default(''),
  country: z.string().trim().max(80).optional().default('Brasil'),
  language: z.string().trim().max(20).optional().default('pt-BR'),
  timezone: z.string().trim().max(60).optional().default('America/Sao_Paulo'),
  billing_name: z.string().trim().max(140).optional().default(''),
  billing_tax_id: z.string().trim().max(32).optional().default(''),
  billing_address: z.string().trim().max(240).optional().default(''),
  preferences: z
    .object({
      email_notifications: z.boolean(),
      in_app_notifications: z.boolean(),
      billing_alerts: z.boolean(),
      renewal_notices: z.boolean(),
      payment_failed_alerts: z.boolean(),
      product_updates: z.boolean(),
      marketing_emails: z.boolean(),
      cookie_analytics: z.boolean(),
    })
    .optional(),
});

export const updateAtentaiAccountDetails = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateAtentaiSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    const payload = {
      user_id: userId,
      ...data,
      display_name: data.display_name || data.full_name,
      referral_code: buildReferralCode(userId),
      preferences: data.preferences ?? DEFAULT_ATENTAI_PREFERENCES,
      updated_at: new Date().toISOString(),
    };

    await supabaseAdmin
      .from('user_account_details' as never)
      .upsert(payload as never, { onConflict: 'user_id' })
      .then(() => undefined, () => undefined);

    const { data: existingAuth } = await supabaseAdmin.auth.admin.getUserById(userId);
    const prevMeta = (existingAuth?.user?.user_metadata ?? {}) as Record<string, unknown>;
    await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: {
        ...prevMeta,
        name: payload.display_name,
        full_name: payload.full_name,
        atentai_account_details: payload,
      },
    });

    return { ok: true as const, displayName: payload.display_name };
  });

export const exportAtentaiPersonalDataLgpd = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    const [authRes, subRes, ledgerRes, usageRes] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(userId),
      supabaseAdmin.from('user_subscriptions' as never).select('*').eq('user_id', userId).then((r) => r, () => ({ data: [] })),
      supabaseAdmin.from('token_ledger' as never).select('*').eq('user_id', userId).limit(200).then((r) => r, () => ({ data: [] })),
      supabaseAdmin.from('usage_events' as never).select('id, total_tokens, created_at').eq('user_id', userId).limit(200).then((r) => r, () => ({ data: [] })),
    ]);

    return {
      ok: true as const,
      exportedAt: new Date().toISOString(),
      account: {
        id: userId,
        email: authRes.data?.user?.email ?? null,
        created_at: authRes.data?.user?.created_at ?? null,
        last_sign_in_at: authRes.data?.user?.last_sign_in_at ?? null,
        details: authRes.data?.user?.user_metadata?.['atentai_account_details'] ?? null,
      },
      subscriptions: subRes.data ?? [],
      ledger: ledgerRes.data ?? [],
      usage_events: usageRes.data ?? [],
    };
  });

const deletionSchema = z.object({
  confirmation: z.literal('EXCLUIR MINHA CONTA'),
  reason: z.string().trim().max(500).optional().default(''),
});

export const requestAtentaiAccountDeletion = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => deletionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    const { data: existingAuth } = await supabaseAdmin.auth.admin.getUserById(userId);
    const prevMeta = (existingAuth?.user?.user_metadata ?? {}) as Record<string, unknown>;
    await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: {
        ...prevMeta,
        lgpd_deletion_requested_at: new Date().toISOString(),
        lgpd_deletion_reason: data.reason || null,
      },
    });

    return {
      ok: true as const,
      message: 'Solicitação LGPD de exclusão registrada com sucesso. Nossa equipe confirmará a conclusão por e-mail.',
    };
  });
