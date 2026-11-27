-- Radar Legislativo e Notícias de Mudanças na Escala 5x2 (sincronizado com o software)
CREATE TABLE IF NOT EXISTS public.scale_5x2_news (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  summary text NOT NULL,
  category text NOT NULL DEFAULT 'legislacao',
  impact_tag text NOT NULL DEFAULT 'Escala 5x2',
  source_url text,
  effective_date date,
  is_active boolean NOT NULL DEFAULT true,
  published_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scale_5x2_news_active_published
  ON public.scale_5x2_news (is_active, published_at DESC);

ALTER TABLE public.scale_5x2_news ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'scale_5x2_news' AND policyname = 'scale_5x2_news_read_authenticated'
  ) THEN
    CREATE POLICY scale_5x2_news_read_authenticated
      ON public.scale_5x2_news
      FOR SELECT
      TO authenticated
      USING (is_active = true);
  END IF;
END $$;

-- Seed inicial de referências sobre Escala 5x2 e CLT no Brasil
INSERT INTO public.scale_5x2_news (title, summary, category, impact_tag, published_at)
SELECT * FROM (VALUES
  (
    'Transição da Escala 6x1 para 5x2 (40h e 44h)',
    'Acompanhe no Atentai os regimes 5x2 de 44h (8h48/dia), 40h (8h/dia) e 36h (7h12/dia) já prontos para simulação de impacto na folha e cobertura.',
    'legislacao',
    'Jornada 5x2',
    now() - interval '1 day'
  ),
  (
    'Trabalho em domingos e feriados exige atenção à CCT',
    'Portaria do MTE reforça a necessidade de previsão em Convenção Coletiva para trabalho em feriados no comércio. Configure regras individuais por data no Atentai.',
    'cct',
    'Domingos & Feriados',
    now() - interval '3 days'
  ),
  (
    'Hora noturna reduzida (52m30s) e descanso de 11h',
    'Turnos entre 22h e 05h seguem o Art. 73 §1º da CLT com redução da hora noturna e intervalo mínimo de 11h entre jornadas, auditados automaticamente.',
    'clt',
    'Auditoria CLT',
    now() - interval '7 days'
  )
) AS v(title, summary, category, impact_tag, published_at)
WHERE NOT EXISTS (SELECT 1 FROM public.scale_5x2_news LIMIT 1);
