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
    title: 'Cronograma oficial da Escala 5x2: 44h → 42h (16/12/2026) → 40h (16/12/2027)',
    summary:
      'Regulamentação define transição gradual sem redução salarial: até 15/12/2026 referência de 44h; de 16/12/2026 a 15/12/2027 etapa intermediária de 42h (8h24/dia); a partir de 16/12/2027 etapa final de 40h (8h/dia). Todos os 3 regimes já estão prontos no Atentai.',
    category: 'legislacao',
    impact_tag: 'Transição 5x2',
    source_url: 'https://www.gov.br/trabalho-e-emprego/pt-br/noticias-e-conteudo/2026/novembro/governo-do-brasil-regulamenta-jornada-de-trabalho-na-escala-5x2',
    effective_date: '2026-12-16',
    published_at: '2026-11-28T12:00:00Z',
  },
  {
    id: 'fallback-2',
    title: 'Trabalho em domingos e feriados exige atenção à Convenção Coletiva (CCT)',
    summary:
      'A mudança para 2 dias de repouso não obriga folgas fixas sábado/domingo, mas mantém atenção à folga preferencial aos domingos e regras da CCT. Personalize domingos e feriados por funcionário na aba Datas Especiais.',
    category: 'cct',
    impact_tag: 'Domingos & Feriados',
    source_url: 'https://www12.senado.leg.br/verifica/materias-especiais/2026/escala-5x2-tera-transicao-gradual-sem-reducao-salarial',
    effective_date: null,
    published_at: '2026-11-25T12:00:00Z',
  },
  {
    id: 'fallback-3',
    title: 'Hora noturna reduzida (52m30s) e descanso mínimo de 11h entre jornadas',
    summary:
      'Turnos entre 22h e 05h seguem o Art. 73 §1º da CLT com redução da hora noturna e intervalo interjornada de 11h, verificados automaticamente na auditoria do Atentai.',
    category: 'clt',
    impact_tag: 'Auditoria CLT',
    source_url: 'https://www.camara.leg.br/noticias/1311797-congresso-promulga-emenda-que-acaba-com-escala-6x1-e-estabelece-jornada-maxima-de-40-horas-semanais',
    effective_date: null,
    published_at: '2026-11-20T12:00:00Z',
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
