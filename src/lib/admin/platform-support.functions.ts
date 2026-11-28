import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface AdminSupportTicket {
  id: string;
  user_id: string;
  company_id: string | null;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  created_at: string;
  updated_at?: string | null;
  user_email?: string;
}

export interface AdminSupportReply {
  id: string;
  ticket_id: string;
  author_id: string;
  body: string;
  is_internal: boolean;
  created_at: string;
}

async function assertPlatformAdmin(userId: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data } = await supabaseAdmin
    .from('platform_admins' as never)
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
    .then((r) => r, () => ({ data: null }));
  if (!data) throw new Error('Acesso restrito ao administrador da plataforma.');
  return supabaseAdmin;
}

export const getAdminSupportTickets = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const { data, error } = await supabaseAdmin
      .from('support_tickets' as never)
      .select('id, requester_user_id, company_id, subject, description, category, priority, status, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100)
      .then((r) => r, () => ({ data: [], error: new Error('load_failed') }));

    if (error || !Array.isArray(data)) {
      return { tickets: [] as AdminSupportTicket[] };
    }

    // Resolve emails in batch via auth admin list (best effort)
    const emailMap = new Map<string, string>();
    try {
      const usersRes = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
      for (const u of usersRes.data?.users ?? []) {
        if (u.id && u.email) emailMap.set(u.id, u.email);
      }
    } catch {
      // fallback without emails
    }

    const tickets: AdminSupportTicket[] = (data as any[]).map((t) => ({
      ...t,
      user_id: t.requester_user_id,
      user_email: emailMap.get(t.requester_user_id) || `ID ${String(t.requester_user_id || '').slice(0, 8)}`,
    }));

    return { tickets };
  });

const ticketRepliesSchema = z.object({ ticketId: z.string().uuid() });

export const getAdminTicketReplies = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ticketRepliesSchema.parse(input))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);
    const { data: replies } = await supabaseAdmin
      .from('ticket_replies' as never)
      .select('id, ticket_id, author_user_id, body, is_internal, created_at')
      .eq('ticket_id', data.ticketId)
      .order('created_at', { ascending: true })
      .then((r) => r, () => ({ data: [] }));

    return {
      replies: (Array.isArray(replies) ? replies : []).map((r: any) => ({
        ...r,
        author_id: r.author_user_id,
      })) as AdminSupportReply[],
    };
  });

const replyTicketSchema = z.object({
  ticketId: z.string().uuid(),
  body: z.string().trim().min(1).max(4000).optional(),
  status: z.enum(['open', 'in_progress', 'waiting_client', 'resolved']).optional(),
  isInternal: z.boolean().optional().default(false),
});

export const replyAdminSupportTicket = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => replyTicketSchema.parse(input))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await assertPlatformAdmin(context.userId);

    if (data.body) {
      const { error: replyErr } = await supabaseAdmin
        .from('ticket_replies' as never)
        .insert({
          ticket_id: data.ticketId,
          author_user_id: context.userId,
          body: data.body,
          is_internal: data.isInternal,
        } as never)
        .then((r) => r, () => ({ error: new Error('reply_failed') }));
      if (replyErr) return { ok: false as const, message: 'Não foi possível enviar a resposta.' };
    }

    if (data.status) {
      const { error: statusErr } = await supabaseAdmin
        .from('support_tickets' as never)
        .update({ status: data.status, updated_at: new Date().toISOString() } as never)
        .eq('id', data.ticketId)
        .then((r) => r, () => ({ error: new Error('status_failed') }));
      if (statusErr) return { ok: false as const, message: 'Não foi possível atualizar o status.' };
    }

    return { ok: true as const, message: 'Ticket atualizado com sucesso.' };
  });
