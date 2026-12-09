import { createFileRoute } from '@tanstack/react-router';
import { timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

function validSecret(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const Route = createFileRoute('/api/public/pix/webhook')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const expectedSecret = process.env["ABACATEPAY_WEBHOOK_SECRET"] || '';
        if (!expectedSecret) {
          return new Response(JSON.stringify({ error: 'ABACATEPAY_WEBHOOK_SECRET not configured' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const url = new URL(request.url);
        const provided = url.searchParams.get('webhookSecret') || request.headers.get('x-webhook-secret');
        if (!validSecret(provided, expectedSecret)) {
          return new Response(JSON.stringify({ error: 'Invalid PIX webhook secret' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        let body: { id?: string; event?: string; data?: { billing?: any } };
        try {
          body = await request.json();
        } catch {
          return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
        }

        const rawEventId = String(body.id || body.data?.billing?.id || '').trim();
        if (!rawEventId) {
          return new Response(JSON.stringify({ error: 'Missing PIX event identifier' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const eventId = `abacate:${rawEventId}`;
        const { error: claimErr } = await supabaseAdmin
          .from('stripe_webhook_events' as never)
          .insert({
            event_id: eventId,
            event_type: body.event || 'billing.paid',
            payload: body.data ?? null,
          } as never);

        if (claimErr) {
          if ((claimErr as { code?: string }).code === '23505') {
            return new Response(JSON.stringify({ received: true, duplicate: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          console.error('[pix-webhook] idempotency claim failed', { eventId, code: claimErr.code, message: claimErr.message });
          return new Response(JSON.stringify({ error: 'Webhook persistence unavailable' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (body.event === 'billing.paid') {
          const billing = body.data?.billing || {};
          const meta = billing.metadata || {};
          const userId = String(meta.user_id || '');
          const kind = String(meta.kind || '');
          const itemId = String(meta.item_id || '');

          if (userId && kind === 'token_pack') {
            const tokens = Math.max(0, Math.round(Number(meta.tokens || 0)));
            if (tokens > 0) {
              const note = `PIX AbacatePay (${itemId || 'pacote'}) · ${billing.id || rawEventId}`;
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
                  console.error('[pix-webhook] token balance read failed', { eventId, message: readErr.message });
                  return new Response(JSON.stringify({ error: 'Token credit failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
                }
                const nextBalance = Number((current as any)?.balance_tokens ?? 0) + tokens;
                const { error: upErr } = await supabaseAdmin
                  .from('user_token_balances' as never)
                  .upsert({ user_id: userId, balance_tokens: nextBalance } as never, { onConflict: 'user_id' });
                if (upErr) {
                  console.error('[pix-webhook] token balance upsert failed', { eventId, message: upErr.message });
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

          if (userId && kind === 'subscription') {
            const { data: memberships } = await supabaseAdmin
              .from('company_members' as never)
              .select('company_id')
              .eq('user_id', userId)
              .in('role', ['owner', 'admin'])
              .limit(1)
              .then((r) => r, () => ({ data: [] }));

            const companyId = Array.isArray(memberships) && memberships[0] ? (memberships[0] as any).company_id : null;
            if (companyId) {
              if (['wallet', 'combo', 'combo_total'].includes(itemId)) {
                await supabaseAdmin
                  .from('company_modules' as never)
                  .upsert({ company_id: companyId, module_key: 'wallet', enabled: true } as never, { onConflict: 'company_id,module_key' })
                  .then((r) => r, () => null);
              }
              if (['scale', 'combo', 'combo_total'].includes(itemId)) {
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
              console.error('[pix-webhook] subscription activation failed', { eventId, message: subErr.message });
              return new Response(JSON.stringify({ error: 'Subscription activation failed' }), {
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
