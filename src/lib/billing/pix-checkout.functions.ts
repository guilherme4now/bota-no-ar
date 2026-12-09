import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { ATENTAI_PLANS_CATALOG, ATENTAI_TOKEN_PACKS_CATALOG } from './stripe-checkout.functions';

function sanitizeOrigin(origin?: string): string {
  const allowed = [
    process.env["APP_URL"],
    process.env["VITE_APP_URL"],
    'https://atentai.com.br',
    'https://www.atentai.com.br',
    'https://bota-no-ar.lovable.app',
    'http://localhost:3000',
    'http://localhost:5173',
  ].filter(Boolean) as string[];
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (allowed.some((a) => new URL(a).origin === parsed.origin)) return parsed.origin;
    } catch {
      // fallback
    }
  }
  return allowed[0] || 'https://atentai.com.br';
}

async function getAbacatePayKey(): Promise<string | null> {
  if (process.env["ABACATEPAY_API_KEY"]) return process.env["ABACATEPAY_API_KEY"];
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data } = await supabaseAdmin
      .from('app_secrets' as never)
      .select('value')
      .eq('key', 'ABACATEPAY_API_KEY')
      .maybeSingle();
    return (data as { value?: string } | null)?.value || null;
  } catch {
    return null;
  }
}

const pixCheckoutSchema = z.object({
  kind: z.enum(['token_pack', 'subscription']),
  itemId: z.string().min(1).max(40),
  couponCode: z.string().trim().max(40).optional(),
  origin: z.string().optional(),
});

export const createAtentaiPixCheckout = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => pixCheckoutSchema.parse(input))
  .handler(async ({ data, context }) => {
    const apiKey = await getAbacatePayKey();
    if (!apiKey) {
      return {
        ok: false as const,
        code: 'pix_not_configured' as const,
        message: 'PIX (AbacatePay · ~R$ 0,80/PIX) pronto para ativação. Adicione ABACATEPAY_API_KEY nas variáveis de ambiente para liberar QR Code PIX.',
      };
    }

    let productName = '';
    let priceCents = 0;
    let tokens = 0;

    if (data.kind === 'token_pack') {
      const pack = ATENTAI_TOKEN_PACKS_CATALOG[data.itemId as keyof typeof ATENTAI_TOKEN_PACKS_CATALOG];
      if (!pack) return { ok: false as const, code: 'invalid_item' as const, message: 'Pacote inválido.' };
      productName = pack.name;
      priceCents = pack.priceCents;
      tokens = pack.tokens;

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
          priceCents = Math.max(100, Math.round(priceCents * (1 - discount / 100)));
        }
      }
    } else {
      const plan = ATENTAI_PLANS_CATALOG[data.itemId as keyof typeof ATENTAI_PLANS_CATALOG];
      if (!plan) return { ok: false as const, code: 'invalid_item' as const, message: 'Plano inválido.' };
      productName = `${plan.name} (Mensal via PIX)`;
      priceCents = plan.priceCents;
    }

    const returnOrigin = sanitizeOrigin(data.origin);
    const returnPath = data.kind === 'token_pack' ? '/#/tokens' : '/#/subscription';

    const res = await fetch('https://api.abacatepay.com/v1/billing/create', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        frequency: 'ONE_TIME',
        methods: ['PIX'],
        products: [
          {
            externalId: `${data.kind}:${data.itemId}:${context.userId}`,
            name: productName,
            quantity: 1,
            price: priceCents,
          },
        ],
        returnUrl: `${returnOrigin}${returnPath}?pix=return`,
        completionUrl: `${returnOrigin}${returnPath}?pix=success`,
        metadata: {
          user_id: context.userId,
          kind: data.kind,
          item_id: data.itemId,
          tokens: String(tokens),
        },
      }),
    });

    const body = (await res.json().catch(() => ({}))) as { data?: { url?: string }; error?: string };
    if (!res.ok || !body.data?.url) {
      return {
        ok: false as const,
        code: 'pix_error' as const,
        message: body.error || 'Não foi possível gerar o QR Code PIX agora.',
      };
    }

    return { ok: true as const, url: body.data.url };
  });
