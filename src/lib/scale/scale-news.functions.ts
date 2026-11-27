import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface ScaleNewsItem {
  id: string;
  title: string;
  summary: string;
  category: 'legislacao' | 'cct' | 'clt' | 'produto';
  impact_tag: string;
  source_url: string | null;
  effective_date: string | null;
  published_at: string;
}

const FALLBACK_NEWS: ScaleNewsItem[] = [
  {
    id: 'fallback-1',
    title: 'Transição da Escala 6x1 para 5x2 (40h e 44h)',
    summary:
      'Os regimes 5x2 de 44h (8h48/dia), 40h (8h/dia) e 36h (7h12/dia) já estão ativos no Atentai Escala para simular cobertura e horas extras.',
    category: 'legislacao',
    impact_tag: 'Jornada 5x2',
    source_url: null,
    effective_date: null,
    published_at: new Date().toISOString(),
  },
  {
    id: 'fallback-2',
    title: 'Trabalho em domingos e feriados exige atenção à CCT',
    summary:
      'Regras do MTE reforçam previsão em Convenção Coletiva para feriados no comércio. Use a aba Datas Especiais para personalizar por funcionário.',
    category: 'cct',
    impact_tag: 'Domingos & Feriados',
    source_url: null,
    effective_date: null,
    published_at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
  },
  {
    id: 'fallback-3',
    title: 'Hora noturna reduzida (52m30s) e descanso de 11h',
    summary:
      'Turnos entre 22h e 05h seguem o Art. 73 §1º da CLT e o intervalo interjornada mínimo de 11h, verificados automaticamente na auditoria.',
    category: 'clt',
    impact_tag: 'Auditoria CLT',
    source_url: null,
    effective_date: null,
    published_at: new Date(Date.now() - 86_400_000 * 7).toISOString(),
  },
];

export const getScaleNewsUpdates = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data, error } = await supabaseAdmin
      .from('scale_5x2_news' as never)
      .select('id, title, summary, category, impact_tag, source_url, effective_date, published_at')
      .eq('is_active', true)
      .order('published_at', { ascending: false })
      .limit(12)
      .then(
        (r) => r,
        () => ({ data: null, error: new Error('table_missing') }),
      );

    if (error || !Array.isArray(data) || data.length === 0) {
      return {
        items: FALLBACK_NEWS,
        source: 'fallback' as const,
      };
    }

    return {
      items: data as ScaleNewsItem[],
      source: 'database' as const,
    };
  });

const upsertNewsSchema = z.object({
  title: z.string().trim().min(5, 'Título muito curto').max(140),
  summary: z.string().trim().min(10, 'Resumo muito curto').max(600),
  category: z.enum(['legislacao', 'cct', 'clt', 'produto']).default('legislacao'),
  impact_tag: z.string().trim().min(2).max(40).default('Escala 5x2'),
  source_url: z.string().trim().url().optional().or(z.literal('')),
});

export const upsertScaleNewsUpdate = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => upsertNewsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const userId = context.userId;

    const { data: adminCheck } = await supabaseAdmin
      .from('platform_admins' as never)
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then((r) => r, () => ({ data: null }));

    const { data: ownerCheck } = await supabaseAdmin
      .from('company_memberships' as never)
      .select('role')
      .eq('user_id', userId)
      .in('role', ['owner', 'admin'])
      .limit(1)
      .then((r) => r, () => ({ data: null }));

    const allowed = Boolean(adminCheck) || (Array.isArray(ownerCheck) && ownerCheck.length > 0);
    if (!allowed) {
      return {
        ok: false as const,
        message: 'Apenas administradores podem publicar atualizações da Escala 5x2.',
      };
    }

    const { error } = await supabaseAdmin
      .from('scale_5x2_news' as never)
      .insert({
        title: data.title,
        summary: data.summary,
        category: data.category,
        impact_tag: data.impact_tag,
        source_url: data.source_url || null,
        is_active: true,
        published_at: new Date().toISOString(),
        updated_by: userId,
      } as never)
      .then((r) => r, () => ({ error: new Error('table_missing') }));

    if (error) {
      return {
        ok: false as const,
        message: 'Execute a migration 0003_scale_news_updates.sql no Supabase para gravar novas notícias no banco.',
      };
    }

    return {
      ok: true as const,
      message: 'Atualização publicada no banco de dados com sucesso.',
    };
  });
