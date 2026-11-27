import { createFileRoute } from '@tanstack/react-router';
import { createHmac, timingSafeEqual } from 'node:crypto';

function verifyStripeSignature(payload: string, sigHeader: string | null, secret: string): boolean {
  if (!sigHeader || !secret) return false;
  const parts = Object.fromEntries(
    sigHeader.split(',').map((p) => {
      const idx = p.indexOf('=');
      return idx > 0 ? [p.slice(0, idx).trim(), p.slice(idx + 1).trim()] : ['', ''];
    }),
  );
  const timestamp = parts['t'];
  const signature = parts['v1'];
  if (!timestamp || !signature) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${payload}`, 'utf8').digest('hex');
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

export const Route = createFileRoute('/api/public/stripe/webhook')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const webhookSecret = process.env['STRIPE_WEBHOOK_SECRET'] || '';
        const rawBody = await request.text();
        const sig = request.headers.get('stripe-signature');

        if (!webhookSecret) {
          return new Response(JSON.stringify({ error: 'STRIPE_WEBHOOK_SECRET not configured' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (!verifyStripeSignature(rawBody, sig, webhookSecret)) {
          return new Response(JSON.stringify({ error: 'Invalid Stripe signature' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        let event: { id: string; type: string; data?: { object?: any } };
        try {
          event = JSON.parse(rawBody);
        } catch {
          return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
        }

        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        // Idempotency check
        const { error: claimErr } = await supabaseAdmin
          .from('stripe_webhook_events' as never)
          .insert({
            event_id: event.id,
            event_type: event.type,
            payload: event.data?.object ?? null,
          } as never)
          .then((r) => r, () => ({ error: null }));

        if ((claimErr as { code?: string } | null)?.code === '23505') {
          return new Response(JSON.stringify({ received: true, duplicate: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (event.type === 'checkout.session.completed') {
          const session = event.data?.object;
          const meta = session?.metadata || {};
          const userId = String(meta.user_id || session?.client_reference_id || '');

          if (userId && meta.kind === 'token_pack') {
            const tokens = Math.max(0, Number(meta.tokens || 0));
            if (tokens > 0) {
              const { data: current } = await supabaseAdmin
                .from('user_token_balances' as never)
                .select('balance_tokens')
                .eq('user_id', userId)
                .maybeSingle()
                .then((r) => r, () => ({ data: null }));

              const nextBalance = Number((current as any)?.balance_tokens ?? 0) + tokens;
              await supabaseAdmin
                .from('user_token_balances' as never)
                .upsert({ user_id: userId, balance_tokens: nextBalance } as never, { onConflict: 'user_id' });

              await supabaseAdmin.from('token_ledger' as never).insert({
                user_id: userId,
                kind: 'recharge',
                tokens,
                balance_after: nextBalance,
                note: `Stripe Checkout (${meta.pack_id || 'pacote'}) · ${session.id}`,
              } as never);
            }
          }
        }

        return new Response(JSON.stringify({ received: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  },
});
