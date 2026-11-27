-- Approved Collective Bargaining Agreement (CCT) rules per company
-- Multi-tenant isolated by company_id

CREATE TABLE IF NOT EXISTS public.scale_cct_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  document_name TEXT NOT NULL,
  union_name TEXT NOT NULL,
  category TEXT,
  territory TEXT,
  validity TEXT,
  salary_floor TEXT,
  rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  approved_by UUID NOT NULL REFERENCES auth.users(id),
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scale_cct_rules_company ON public.scale_cct_rules(company_id, approved_at DESC);

ALTER TABLE public.scale_cct_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'scale_cct_rules' AND policyname = 'Members read own company CCT rules'
  ) THEN
    CREATE POLICY "Members read own company CCT rules"
      ON public.scale_cct_rules FOR SELECT
      USING (
        EXISTS (
          SELECT 1 FROM public.company_memberships m
          WHERE m.company_id = scale_cct_rules.company_id AND m.user_id = auth.uid()
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'scale_cct_rules' AND policyname = 'Managers insert company CCT rules'
  ) THEN
    CREATE POLICY "Managers insert company CCT rules"
      ON public.scale_cct_rules FOR INSERT
      WITH CHECK (
        approved_by = auth.uid() AND EXISTS (
          SELECT 1 FROM public.company_memberships m
          WHERE m.company_id = scale_cct_rules.company_id
            AND m.user_id = auth.uid()
            AND m.role IN ('owner', 'admin', 'manager')
        )
      );
  END IF;
END $$;
