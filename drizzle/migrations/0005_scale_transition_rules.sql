-- Tabela parametrizada de regras de transição legal da Escala 5x2 (evita regras fixas espalhadas)
CREATE TABLE IF NOT EXISTS public.scale_legal_transition_rules (
  id text PRIMARY KEY,
  start_date date,
  end_date date,
  reference_weekly_hours integer NOT NULL,
  reference_daily_minutes_5x2 integer NOT NULL,
  stage_label text NOT NULL,
  description text NOT NULL,
  official_source text,
  last_updated_at timestamptz NOT NULL DEFAULT now(),
  rule_scope text NOT NULL DEFAULT 'geral',
  alert_message text NOT NULL,
  severity text NOT NULL DEFAULT 'legal_review',
  is_active boolean NOT NULL DEFAULT true
);

ALTER TABLE public.scale_legal_transition_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'scale_legal_transition_rules' AND policyname = 'scale_legal_transition_rules_read_auth'
  ) THEN
    CREATE POLICY scale_legal_transition_rules_read_auth
      ON public.scale_legal_transition_rules
      FOR SELECT
      TO authenticated
      USING (is_active = true);
  END IF;
END $$;

INSERT INTO public.scale_legal_transition_rules
  (id, start_date, end_date, reference_weekly_hours, reference_daily_minutes_5x2, stage_label, description, official_source, rule_scope, alert_message, severity)
VALUES
  (
    'stage-pre-transition-44h',
    NULL,
    '2026-12-15',
    44,
    528,
    'Referência anterior à 1ª etapa da transição',
    'Até 15/12/2026, 44h semanais representam a referência geral anterior à primeira etapa da transição. 42h ou 40h podem ser adotadas antecipadamente.',
    'https://www.gov.br/trabalho-e-emprego/pt-br/noticias-e-conteudo/2026/novembro/governo-do-brasil-regulamenta-jornada-de-trabalho-na-escala-5x2',
    'geral',
    'Referência geral de até 44h semanais vigente até 15/12/2026.',
    'info'
  ),
  (
    'stage-intermediate-42h',
    '2026-12-16',
    '2027-12-15',
    42,
    504,
    'Etapa intermediária da transição (42h)',
    'De 16/12/2026 a 15/12/2027, 42h semanais representam a referência geral da etapa intermediária (média 8h24/dia em 5x2).',
    'https://www.gov.br/planalto/pt-br/acompanhe-o-planalto/noticias/2026/11/presidente-lula-assina-decreto-que-regulamenta-a-jornada-5x2',
    'geral',
    'Para esta data, 42h semanais é a referência geral da etapa intermediária. Revise jornadas de 44h.',
    'legal_review'
  ),
  (
    'stage-final-40h',
    '2027-12-16',
    NULL,
    40,
    480,
    'Etapa final da transição (40h)',
    'A partir de 16/12/2027, 40h semanais representam a referência geral da etapa final da escala 5x2 sem redução salarial.',
    'https://www.camara.leg.br/noticias/1311797-congresso-promulga-emenda-que-acaba-com-escala-6x1-e-estabelece-jornada-maxima-de-40-horas-semanais',
    'geral',
    'A partir de 16/12/2027, 40h semanais é a referência geral da etapa final. Revise jornadas de 42h ou 44h.',
    'legal_review'
  )
ON CONFLICT (id) DO UPDATE SET
  start_date = EXCLUDED.start_date,
  end_date = EXCLUDED.end_date,
  reference_weekly_hours = EXCLUDED.reference_weekly_hours,
  reference_daily_minutes_5x2 = EXCLUDED.reference_daily_minutes_5x2,
  stage_label = EXCLUDED.stage_label,
  description = EXCLUDED.description,
  official_source = EXCLUDED.official_source,
  alert_message = EXCLUDED.alert_message,
  severity = EXCLUDED.severity,
  last_updated_at = now();
