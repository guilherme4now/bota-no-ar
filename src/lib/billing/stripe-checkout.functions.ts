import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

import { commercialSelectionSchema, verifyCommercialSelection } from './commercial-catalog';

export { tokenPacks as ATENTAI_TOKEN_PACKS_CATALOG } from './mercadopago-contract';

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
  .handler(async () => ({
    ok:false as const,code:'provider_migrated',message:'Novas recargas serão realizadas diretamente pelo Mercado Pago. Consulte a tela de tokens.',
  }));


const planCheckoutSchema = commercialSelectionSchema.extend({ origin: z.string().optional() });

export const createAtentaiPlanCheckout = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => planCheckoutSchema.parse(input))
  .handler(async ({ data }) => {
    const { loadCommercialCatalog } = await import('./commercial-catalog.server');
    const { catalog, revision } = await loadCommercialCatalog();
    try {
      verifyCommercialSelection(catalog, revision, {
        planId:data.planId,interval:data.interval,couponCode:data.couponCode,revision:data.revision,expectedCents:data.expectedCents,
      }, Date.now());
    } catch(e) {
      return {ok:false as const,code:'offer_changed',message:e instanceof Error?e.message:'Oferta inválida.'};
    }
    // Do not create a recurring Stripe session before an immutable checkout and
    // atomic payment/entitlement reconciliation contract is installed and tested.
    return {ok:false as const,code:'subscription_not_ready',message:'Assinaturas em homologação. Nenhuma cobrança será iniciada.'};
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
