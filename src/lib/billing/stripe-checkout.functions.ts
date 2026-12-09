import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const ATENTAI_PLANS_CATALOG = {
  wallet: { name: 'Atentai no Bolso', priceCents: 4900, interval: 'month' as const },
  scale: { name: 'Atentai Escala 5x2', priceCents: 5900, interval: 'month' as const },
  protege: { name: 'Atentai Protege', priceCents: 4900, interval: 'month' as const },
  combo: { name: 'Combo Bolso + Escala', priceCents: 8900, interval: 'month' as const },
  combo_total: { name: 'Combo Total 3 em 1 (Bolso + Escala + Protege)', priceCents: 11900, interval: 'month' as const },
} as const;

export const ATENTAI_TOKEN_PACKS_CATALOG = {
  starter: { name: 'Pacote Inicial · 50.000 tokens IA', tokens: 50_000, priceCents: 1900 },
  pro: { name: 'Pacote Profissional · 500.000 tokens IA', tokens: 500_000, priceCents: 8900 },
  business: { name: 'Pacote Empresarial · 5.000.000 tokens IA', tokens: 5_000_000, priceCents: 44900 },
  enterprise: { name: 'Pacote Corporativo · 50.000.000 tokens IA', tokens: 50_000_000, priceCents: 349900 },
} as const;

function sanitizeOrigin(origin?: string): string {
  const allowed = [
    process.env['APP_URL'],
    process.env['VITE_APP_URL'],
    'https://atentai.com.br',
    'https://www.atentai.com.br',
    'https://bota-no-ar.lovable.app',
    'http://localhost:3000',
    'http://localhost:5173',
  ].filter(Boolean) as string[];

  if (origin) {
    try {
      const parsed = new URL(origin);
      if (allowed.some((a) => new URL(a).origin === parsed.origin)) {
        return parsed.origin;
      }
    } catch {
      // fallback below
    }
  }
  return allowed[0] || 'https://atentai.com.br';
}

async function getStripeSecretKey(): Promise<string | null> {
  if (process.env['STRIPE_SECRET_KEY']) return process.env['STRIPE_SECRET_KEY'];
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data } = await supabaseAdmin
      .from('app_secrets' as never)
      .select('value')
      .eq('key', 'STRIPE_SECRET_KEY')
      .maybeSingle();
    return (data as { value?: string } | null)?.value || null;
  } catch {
    return null;
  }
}

const tokenCheckoutSchema = z.object({
  packId: z.enum(['starter', 'pro', 'business', 'enterprise']),
  couponCode: z.string().trim().max(40).optional(),
  origin: z.string().optional(),
});

export const createAtentaiTokenCheckout = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => tokenCheckoutSchema.parse(input))
  .handler(async ({ data, context }) => {
    const stripeKey = await getStripeSecretKey();
    if (!stripeKey) {
      return {
        ok: false as const,
        code: 'stripe_not_configured' as const,
        message: 'Stripe pronta para ativação. Adicione STRIPE_SECRET_KEY nas variáveis de ambiente para liberar pagamentos online.',
      };
    }

    const pack = ATENTAI_TOKEN_PACKS_CATALOG[data.packId];
    let finalPriceCents: number = pack.priceCents;

    // Authoritative server-side coupon lookup
    if (data.couponCode) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { data: coupon } = await supabaseAdmin
        .from('token_coupons' as never)
        .select('discount_percent, active, expires_at')
        .eq('code', data.couponCode.toUpperCase())
        .maybeSingle()
        .then((r) => r, () => ({ data: null }));

      const c = coupon as { discount_percent?: number; active?: boolean; expires_at?: string | null } | null;
      if (c?.active && (!c.expires_at || new Date(c.expires_at) > new Date())) {
        const discount = Math.min(90, Math.max(0, Number(c.discount_percent ?? 0)));
        finalPriceCents = Math.max(100, Math.round(pack.priceCents * (1 - discount / 100)));
      }
    }

    const returnOrigin = sanitizeOrigin(data.origin);
    const params = new URLSearchParams();
    // Zero card storage on Atentai: hosted Stripe Checkout with automatic 3D Secure (no setup_future_usage).
    params.set('mode', 'payment');
    params.set('payment_method_options[card][request_three_d_secure]', 'automatic');
    params.set('success_url', `${returnOrigin}/#/tokens?checkout=success`);
    params.set('cancel_url', `${returnOrigin}/#/tokens?checkout=cancel`);
    params.set('client_reference_id', context.userId);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', 'brl');
    params.set('line_items[0][price_data][unit_amount]', String(finalPriceCents));
    params.set('line_items[0][price_data][product_data][name]', pack.name);
    params.set('metadata[kind]', 'token_pack');
    params.set('metadata[user_id]', context.userId);
    params.set('metadata[pack_id]', data.packId);
    params.set('metadata[tokens]', String(pack.tokens));

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!res.ok || !body.url) {
      return {
        ok: false as const,
        code: 'stripe_error' as const,
        message: body.error?.message || 'Não foi possível iniciar o checkout da Stripe.',
      };
    }

    return { ok: true as const, url: body.url };
  });

const planCheckoutSchema = z.object({
  planId: z.enum(['wallet', 'scale', 'protege', 'combo', 'combo_total']),
  origin: z.string().optional(),
});

export const createAtentaiPlanCheckout = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => planCheckoutSchema.parse(input))
  .handler(async ({ data, context }) => {
    const stripeKey = await getStripeSecretKey();
    if (!stripeKey) {
      return {
        ok: false as const,
        code: 'stripe_not_configured' as const,
        message: 'Stripe pronta para ativação. Adicione STRIPE_SECRET_KEY nas variáveis de ambiente para liberar assinaturas online.',
      };
    }

    const plan = ATENTAI_PLANS_CATALOG[data.planId];
    const returnOrigin = sanitizeOrigin(data.origin);
    const params = new URLSearchParams();
    params.set('mode', 'subscription');
    params.set('success_url', `${returnOrigin}/#/subscription?checkout=success`);
    params.set('cancel_url', `${returnOrigin}/#/subscription?checkout=cancel`);
    params.set('client_reference_id', context.userId);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', 'brl');
    params.set('line_items[0][price_data][unit_amount]', String(plan.priceCents));
    params.set('line_items[0][price_data][recurring][interval]', plan.interval);
    params.set('line_items[0][price_data][product_data][name]', plan.name);
    params.set('metadata[kind]', 'subscription');
    params.set('metadata[user_id]', context.userId);
    params.set('metadata[plan_key]', data.planId);
    params.set('subscription_data[metadata][user_id]', context.userId);
    params.set('subscription_data[metadata][plan_key]', data.planId);

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const body = (await res.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!res.ok || !body.url) {
      return {
        ok: false as const,
        code: 'stripe_error' as const,
        message: body.error?.message || 'Não foi possível iniciar a assinatura na Stripe.',
      };
    }

    return { ok: true as const, url: body.url };
  });

const portalSchema = z.object({
  origin: z.string().optional(),
});

export const createAtentaiBillingPortal = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => portalSchema.parse(input))
  .handler(async ({ data, context }) => {
    const stripeKey = await getStripeSecretKey();
    if (!stripeKey) {
      return {
        ok: false as const,
        message: 'Stripe pronta para ativação. Adicione STRIPE_SECRET_KEY para liberar o portal de gerenciamento e cancelamento.',
      };
    }

    const email = String(context.claims?.email || '');
    if (!email) {
      return { ok: false as const, message: 'Não foi possível localizar o e-mail da sua conta na Stripe.' };
    }

    // Look up Stripe customer by authenticated user email
    const searchRes = await fetch(
      `https://api.stripe.com/v1/customers?email=${encodeURIComponent(email)}&limit=1`,
      { headers: { Authorization: `Bearer ${stripeKey}` } },
    );
    const searchBody = (await searchRes.json().catch(() => ({}))) as { data?: Array<{ id: string }> };
    const customerId = searchBody.data?.[0]?.id;
    if (!customerId) {
      return {
        ok: false as const,
        message: 'Nenhuma assinatura ativa na Stripe encontrada para este e-mail ainda.',
      };
    }

    const returnOrigin = sanitizeOrigin(data.origin);
    const params = new URLSearchParams();
    params.set('customer', customerId);
    params.set('return_url', `${returnOrigin}/#/subscription`);

    const portalRes = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const portalBody = (await portalRes.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!portalRes.ok || !portalBody.url) {
      return {
        ok: false as const,
        message: portalBody.error?.message || 'Não foi possível abrir o portal da Stripe agora.',
      };
    }

    return { ok: true as const, url: portalBody.url };
  });
