-- Hub Multi-IA no Admin + Idempotência de Webhooks Stripe
CREATE TABLE IF NOT EXISTS public.platform_ai_providers (
  provider_key text PRIMARY KEY,
  display_name text NOT NULL,
  api_key text,
  default_model text NOT NULL,
  base_url text,
  is_enabled boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  markup_multiplier numeric(5,2) NOT NULL DEFAULT 1.50,
  last_status text,
  last_tested_at timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_ai_providers ENABLE ROW LEVEL SECURITY;

-- Somente service_role (server functions com checagem is_platform_admin) acessa chaves de API
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'platform_ai_providers' AND policyname = 'platform_ai_providers_deny_client'
  ) THEN
    CREATE POLICY platform_ai_providers_deny_client
      ON public.platform_ai_providers
      FOR ALL
      TO authenticated, anon
      USING (false)
      WITH CHECK (false);
  END IF;
END $$;

INSERT INTO public.platform_ai_providers (provider_key, display_name, default_model, base_url, is_enabled, is_default, markup_multiplier)
SELECT * FROM (VALUES
  ('openai', 'OpenAI (GPT-4o / GPT-4.1)', 'gpt-4o-mini', 'https://api.openai.com/v1', false, false, 1.50),
  ('gemini', 'Google Gemini', 'gemini-2.5-flash', 'https://generativelanguage.googleapis.com/v1beta/openai', false, false, 1.50),
  ('anthropic', 'Anthropic Claude', 'claude-3-5-sonnet-latest', 'https://api.anthropic.com/v1', false, false, 1.50),
  ('groq', 'Groq (Ultra-rápido)', 'llama-3.3-70b-versatile', 'https://api.groq.com/openai/v1', false, false, 1.30),
  ('openrouter', 'OpenRouter (Todas as IAs)', 'openai/gpt-4o-mini', 'https://openrouter.ai/api/v1', false, false, 1.50)
) AS v(provider_key, display_name, default_model, base_url, is_enabled, is_default, markup_multiplier)
ON CONFLICT (provider_key) DO NOTHING;

-- Idempotência de eventos Stripe (evita crédito duplicado de tokens/assinaturas)
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb
);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
