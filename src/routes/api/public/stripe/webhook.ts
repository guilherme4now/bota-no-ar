import { createFileRoute } from '@tanstack/react-router';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

function verifyStripeSignature(payload: string, sigHeader: string | null, secret: string): boolean {
  if (!sigHeader || !secret) return false;
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of sigHeader.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 't' && !timestamp) timestamp = val;
    if (key === 'v1' && val) signatures.push(val);
  }
  if (!timestamp || signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${payload}`, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  return signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      return sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf);
    } catch {
      return false;
    }
  });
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

        let event: { id?: string; type?: string; data?: { object?: any } };
        try {
          event = JSON.parse(rawBody);
        } catch {
          return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
        }

        if (!event || typeof event !== 'object' || typeof event.id !== 'string' || !event.id.trim() || typeof event.type !== 'string' || !event.type.trim()) {
          return new Response(JSON.stringify({ error: 'Missing Stripe event id or type' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        // Strict idempotency check: duplicate (23505) returns 200, unexpected DB error returns 500 so Stripe retries safely.
        const { error: claimErr } = await supabaseAdmin
          .from('stripe_webhook_events' as never)
          .insert({
            event_id: event.id,
            event_type: event.type,
            payload: event.data?.object ?? null,
          } as never);

        if (claimErr) {
          if ((claimErr as { code?: string }).code === '23505') {
            return new Response(JSON.stringify({ received: true, duplicate: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          console.error('[stripe-webhook] idempotency claim failed', { eventId: event.id, code: claimErr.code, message: claimErr.message });
          return new Response(JSON.stringify({ error: 'Webhook persistence unavailable' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (event.type === 'checkout.session.completed') {
          const session = event.data?.object;
          const meta = session?.metadata || {};
          const userId = String(meta.user_id || session?.client_reference_id || '');

          if (userId && meta.kind === 'token_pack') {
            const tokens = Math.max(0, Math.round(Number(meta.tokens || 0)));
            if (tokens > 0) {
              const note = `Stripe Checkout (${meta.pack_id || 'pacote'}) · ${session.id}`;
              const { error: rpcErr } = await supabaseAdmin.rpc('admin_recharge_tokens', {
                p_user: userId,
                p_tokens: tokens,
                p_note: note,
              });
              if (rpcErr) {
                const { data: current, error: readErr } = await supabaseAdmin
                  .from('user_token_balances' as never)
                  .select('balance_tokens')
                  .eq('user_id', userId)
                  .maybeSingle();
                if (readErr) {
                  console.error('[stripe-webhook] token balance read failed', { eventId: event.id, message: readErr.message });
                  return new Response(JSON.stringify({ error: 'Token credit failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
                }
                const nextBalance = Number((current as any)?.balance_tokens ?? 0) + tokens;
                const { error: upErr } = await supabaseAdmin
                  .from('user_token_balances' as never)
                  .upsert({ user_id: userId, balance_tokens: nextBalance } as never, { onConflict: 'user_id' });
                if (upErr) {
                  console.error('[stripe-webhook] token balance upsert failed', { eventId: event.id, message: upErr.message });
                  return new Response(JSON.stringify({ error: 'Token credit failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
                }
                await supabaseAdmin.from('token_ledger' as never).insert({
                  user_id: userId,
                  kind: 'recharge',
                  tokens,
                  balance_after: nextBalance,
                  note,
                } as never);
              }
            }
          }

          if (userId && meta.kind === 'subscription') {
            const planKey = String(meta.plan_key || '');
            const { data: memberships } = await supabaseAdmin
              .from('company_members' as never)
              .select('company_id')
              .eq('user_id', userId)
              .in('role', ['owner', 'admin'])
              .limit(1)
              .then((r) => r, () => ({ data: [] }));

            const companyId = Array.isArray(memberships) && memberships[0] ? (memberships[0] as any).company_id : null;
            if (companyId) {
              const enableWallet = ['wallet', 'combo', 'combo_total'].includes(planKey);
              const enableScale = ['scale', 'combo', 'combo_total'].includes(planKey);
              if (enableWallet) {
                await supabaseAdmin
                  .from('company_modules' as never)
                  .upsert({ company_id: companyId, module_key: 'wallet', enabled: true } as never, { onConflict: 'company_id,module_key' })
                  .then((r) => r, () => null);
              }
              if (enableScale) {
                await supabaseAdmin
                  .from('company_modules' as never)
                  .upsert({ company_id: companyId, module_key: 'scale', enabled: true } as never, { onConflict: 'company_id,module_key' })
                  .then((r) => r, () => null);
              }
            }

            const nowIso = new Date().toISOString();
            const nextMonthIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
            const { error: subErr } = await supabaseAdmin
              .from('user_subscriptions' as never)
              .upsert(
                {
                  user_id: userId,
                  status: 'active',
                  current_period_start: nowIso,
                  current_period_end: nextMonthIso,
                  updated_at: nowIso,
                } as never,
                { onConflict: 'user_id' },
              );
            if (subErr) {
              console.error('[stripe-webhook] subscription activation failed', { eventId: event.id, message: subErr.message });
              return new Response(JSON.stringify({ error: 'Subscription activation failed' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
              });
            }
          }
        }

        if (event.type === 'customer.subscription.deleted' || event.type === 'invoice.payment_failed') {
          const obj = event.data?.object;
          const metaUserId = String(obj?.metadata?.user_id || obj?.subscription_details?.metadata?.user_id || '');
          const nextStatus = event.type === 'customer.subscription.deleted' ? 'canceled' : 'past_due';
          if (metaUserId) {
            const { error: updErr } = await supabaseAdmin
              .from('user_subscriptions' as never)
              .update({ status: nextStatus, updated_at: new Date().toISOString() } as never)
              .eq('user_id', metaUserId);
            if (updErr) {
              console.error('[stripe-webhook] subscription status update failed', { eventId: event.id, message: updErr.message });
              return new Response(JSON.stringify({ error: 'Subscription update failed' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
              });
            }
          }
        }

        if (event.type === 'invoice.paid') {
          const obj = event.data?.object;
          const metaUserId = String(obj?.metadata?.user_id || obj?.subscription_details?.metadata?.user_id || '');
          if (metaUserId) {
            const nowIso = new Date().toISOString();
            const nextMonthIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
            const { error: renewErr } = await supabaseAdmin
              .from('user_subscriptions' as never)
              .update({ status: 'active', current_period_end: nextMonthIso, updated_at: nowIso } as never)
              .eq('user_id', metaUserId);
            if (renewErr) {
              console.error('[stripe-webhook] subscription renewal failed', { eventId: event.id, message: renewErr.message });
              return new Response(JSON.stringify({ error: 'Subscription renewal failed' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
              });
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
