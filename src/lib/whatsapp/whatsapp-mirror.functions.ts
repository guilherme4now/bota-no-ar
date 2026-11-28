import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface MirroredWhatsAppMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  remote_phone: string;
  channel: 'whatsapp';
}

const mirrorSchema = z.object({
  moduleContext: z.enum(['bolso', 'escala']),
});

export const getMirroredWhatsAppMessages = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => mirrorSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;
    const moduleKey = data.moduleContext === 'escala' ? 'scale' : 'wallet';

    const { data: memberships } = await supabaseAdmin
      .from('company_members' as never)
      .select('company_id, role')
      .eq('user_id', userId)
      .limit(5)
      .then((r) => r, () => ({ data: [] }));

    const companyIds = (Array.isArray(memberships) ? memberships : [])
      .map((m: any) => m.company_id)
      .filter(Boolean);

    if (companyIds.length === 0) {
      return { connected: false, phone: null as string | null, messages: [] as MirroredWhatsAppMessage[] };
    }

    const { data: instance } = await supabaseAdmin
      .from('whatsapp_instances' as never)
      .select('id, connection_status, phone_number')
      .in('company_id', companyIds)
      .eq('module_key', moduleKey)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then((r) => r, () => ({ data: null }));

    const inst = instance as { id?: string; connection_status?: string; phone_number?: string | null } | null;
    if (!inst?.id) {
      return { connected: false, phone: null as string | null, messages: [] as MirroredWhatsAppMessage[] };
    }

    const { data: rows } = await supabaseAdmin
      .from('whatsapp_messages' as never)
      .select('id, direction, body, remote_phone, created_at')
      .eq('instance_id', inst.id)
      .not('body', 'is', null)
      .order('created_at', { ascending: false })
      .limit(20)
      .then((r) => r, () => ({ data: [] }));

    const messages: MirroredWhatsAppMessage[] = (Array.isArray(rows) ? rows : [])
      .reverse()
      .map((m: any) => ({
        id: `wa-${m.id}`,
        role: m.direction === 'outbound' ? 'assistant' : 'user',
        content: String(m.body || ''),
        created_at: String(m.created_at || new Date().toISOString()),
        remote_phone: String(m.remote_phone || ''),
        channel: 'whatsapp' as const,
      }));

    return {
      connected: inst.connection_status === 'open',
      phone: inst.phone_number ?? null,
      messages,
    };
  });
