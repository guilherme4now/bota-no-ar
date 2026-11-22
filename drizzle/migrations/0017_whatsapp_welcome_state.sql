ALTER TABLE public.whatsapp_instances
  ADD COLUMN IF NOT EXISTS welcome_status text CHECK (welcome_status IN ('sending','sent','failed')),
  ADD COLUMN IF NOT EXISTS welcome_claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS welcome_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS welcome_message_id text,
  ADD COLUMN IF NOT EXISTS welcome_error text;