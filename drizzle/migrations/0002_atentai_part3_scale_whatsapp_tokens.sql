ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS daily_max_minutes integer NOT NULL DEFAULT 480;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS weekly_max_minutes integer NOT NULL DEFAULT 2880;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS min_intrajourney_break_minutes integer NOT NULL DEFAULT 60;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS weekly_rest_minutes integer NOT NULL DEFAULT 1320;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS rest_day text NOT NULL DEFAULT 'domingo';
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'contrato' CHECK (source IN ('lei','acordo_coletivo','contrato','costume'));
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS responsible_user_id uuid;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS version_number integer NOT NULL DEFAULT 1;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT true;
ALTER TABLE public.scale_rules ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.scale_rules ADD CONSTRAINT scale_rules_rest_day_check CHECK (rest_day = ANY (ARRAY['domingo'::text, 'segunda'::text, 'flexible'::text, 'sabado_domingo'::text]));
CREATE TABLE IF NOT EXISTS public.scale_rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES public.scale_rules(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  daily_max_minutes integer,
  weekly_max_minutes integer,
  min_rest_minutes integer,
  min_intrajourney_break_minutes integer,
  weekly_rest_minutes integer,
  rest_day text,
  min_coverage integer,
  source text,
  effective_from date,
  effective_to date,
  notes text,
  archived_by uuid,
  archived_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.scale_rule_versions TO authenticated;
ALTER TABLE public.scale_rule_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scale_rule_versions_select_member" ON public.scale_rule_versions FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_rules sr WHERE sr.id = scale_rule_versions.rule_id AND EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = sr.company_id AND cm.user_id = auth.uid())));
CREATE TABLE IF NOT EXISTS public.scale_shift_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id uuid NOT NULL REFERENCES public.scale_shifts(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.scale_employees(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  response text NOT NULL CHECK (response IN ('available','unavailable','swap','talk_manager')),
  message text,
  responded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(shift_id, employee_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scale_shift_confirmations TO authenticated;
ALTER TABLE public.scale_shift_confirmations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scale_conf_select_member" ON public.scale_shift_confirmations FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_shift_confirmations.company_id AND cm.user_id = auth.uid()));
CREATE POLICY "scale_conf_insert_member" ON public.scale_shift_confirmations FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_shift_confirmations.company_id AND cm.user_id = auth.uid()));
CREATE TABLE IF NOT EXISTS public.scale_schedule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  publication_id uuid REFERENCES public.scale_publications(id) ON DELETE SET NULL,
  version_label text NOT NULL DEFAULT '',
  shift_snapshot jsonb NOT NULL DEFAULT '[]',
  rules_snapshot jsonb NOT NULL DEFAULT '{}',
  period_start date NOT NULL,
  period_end date NOT NULL,
  published_by uuid NOT NULL DEFAULT auth.uid(),
  published_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text
);
GRANT SELECT, INSERT, UPDATE ON public.scale_schedule_versions TO authenticated;
ALTER TABLE public.scale_schedule_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scale_versions_select_member" ON public.scale_schedule_versions FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_schedule_versions.company_id AND cm.user_id = auth.uid()));
CREATE POLICY "scale_versions_insert_manager" ON public.scale_schedule_versions FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_schedule_versions.company_id AND cm.user_id = auth.uid() AND cm.role IN ('owner','admin','manager')));
CREATE POLICY "scale_versions_update_manager" ON public.scale_schedule_versions FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_schedule_versions.company_id AND cm.user_id = auth.uid() AND cm.role IN ('owner','admin','manager'))) WITH CHECK (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_schedule_versions.company_id AND cm.user_id = auth.uid() AND cm.role IN ('owner','admin','manager')));
CREATE TABLE IF NOT EXISTS public.scale_employee_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.scale_employees(id) ON DELETE CASCADE,
  day_of_week integer NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
  start_time text NOT NULL DEFAULT '00:00',
  end_time text NOT NULL DEFAULT '23:59',
  is_available boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scale_employee_availability TO authenticated;
ALTER TABLE public.scale_employee_availability ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scale_avail_select_member" ON public.scale_employee_availability FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_employee_availability.company_id AND cm.user_id = auth.uid()));
CREATE POLICY "scale_avail_insert_member" ON public.scale_employee_availability FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_employee_availability.company_id AND cm.user_id = auth.uid()));
CREATE POLICY "scale_avail_update_member" ON public.scale_employee_availability FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_employee_availability.company_id AND cm.user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_employee_availability.company_id AND cm.user_id = auth.uid()));
CREATE POLICY "scale_avail_delete_member" ON public.scale_employee_availability FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members cm WHERE cm.company_id = scale_employee_availability.company_id AND cm.user_id = auth.uid()));
CREATE INDEX IF NOT EXISTS idx_scale_conf_shift ON public.scale_shift_confirmations(shift_id);
CREATE INDEX IF NOT EXISTS idx_scale_versions_unit ON public.scale_schedule_versions(unit_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_scale_avail_emp ON public.scale_employee_availability(employee_id);
CREATE INDEX IF NOT EXISTS idx_scale_rules_unit_current ON public.scale_rules(unit_id, is_current);
CREATE INDEX IF NOT EXISTS idx_scale_rule_versions_rule ON public.scale_rule_versions(rule_id, version_number DESC);
CREATE TABLE IF NOT EXISTS public.whatsapp_provider_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('evolution', 'meta')),
  base_url text,
  instance_name text,
  phone_number_id text,
  waba_id text,
  whatsapp_number text,
  environment text NOT NULL DEFAULT 'test' CHECK (environment IN ('test', 'production')),
  api_key_masked text,
  access_token_masked text,
  verify_token_masked text,
  status text NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured', 'pending', 'configured', 'connected', 'error', 'disconnected')),
  last_tested_at timestamptz,
  last_test_result text,
  webhook_validated boolean DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_provider_configs TO authenticated;
ALTER TABLE public.whatsapp_provider_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "select_whatsapp_config_managers" ON public.whatsapp_provider_configs FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_provider_configs.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "insert_whatsapp_config_managers" ON public.whatsapp_provider_configs FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_provider_configs.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "update_whatsapp_config_managers" ON public.whatsapp_provider_configs FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_provider_configs.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager'))) WITH CHECK (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_provider_configs.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "delete_whatsapp_config_managers" ON public.whatsapp_provider_configs FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_provider_configs.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE TABLE IF NOT EXISTS public.app_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  value text NOT NULL,
  description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
REVOKE ALL ON public.app_secrets FROM PUBLIC, anon, authenticated;
ALTER TABLE public.app_secrets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_app_secrets" ON public.app_secrets FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE TABLE IF NOT EXISTS public.whatsapp_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  module_key text NOT NULL DEFAULT 'wallet',
  instance_name text NOT NULL,
  evolution_api_token text,
  connection_status text NOT NULL DEFAULT 'pending' CHECK (connection_status IN ('pending', 'connecting', 'open', 'close', 'error', 'deleting')),
  qr_code text,
  qr_code_base64 text,
  phone_number text,
  profile_name text,
  last_connected_at timestamptz,
  last_disconnected_at timestamptz,
  webhook_url text,
  webhook_configured boolean DEFAULT false,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT whatsapp_instances_company_module_key UNIQUE (company_id, module_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_instances_instance_name_key ON public.whatsapp_instances (instance_name);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_instances TO authenticated;
ALTER TABLE public.whatsapp_instances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "select_whatsapp_instances_managers" ON public.whatsapp_instances FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_instances.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "insert_whatsapp_instances_managers" ON public.whatsapp_instances FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_instances.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "update_whatsapp_instances_managers" ON public.whatsapp_instances FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_instances.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager'))) WITH CHECK (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_instances.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE POLICY "delete_whatsapp_instances_managers" ON public.whatsapp_instances FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_instances.company_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE TABLE IF NOT EXISTS public.whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  instance_id uuid NOT NULL REFERENCES public.whatsapp_instances(id) ON DELETE CASCADE,
  message_id text NOT NULL UNIQUE,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  remote_phone text NOT NULL,
  body text,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'sent', 'delivered', 'read', 'failed')),
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whatsapp_messages_tenant_created_idx ON public.whatsapp_messages (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS whatsapp_messages_instance_idx ON public.whatsapp_messages (instance_id);
GRANT SELECT ON public.whatsapp_messages TO authenticated;
ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "select_tenant_managers_whatsapp_messages" ON public.whatsapp_messages FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.company_members m WHERE m.company_id = whatsapp_messages.tenant_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin', 'manager')));
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text UNIQUE,
  event_type text NOT NULL,
  instance_name text,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  error_message text
);
CREATE INDEX IF NOT EXISTS webhook_events_instance_created_idx ON public.webhook_events (instance_name, created_at DESC);
ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_all_webhook_events" ON public.webhook_events FOR ALL TO authenticated USING (false) WITH CHECK (false);
GRANT EXECUTE ON FUNCTION public.create_company_with_unit(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_company_module(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_company_unit(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_company_invite(uuid, text, text, uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_company_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_invite(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_member_role(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_company_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_organization(uuid, text, boolean) TO authenticated;
CREATE TABLE IF NOT EXISTS public.user_token_balances (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance_tokens bigint NOT NULL DEFAULT 0 CHECK (balance_tokens >= 0),
  is_suspended boolean NOT NULL DEFAULT false,
  suspended_reason text,
  suspended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.token_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('recharge', 'usage', 'adjustment')),
  tokens bigint NOT NULL,
  balance_after bigint NOT NULL,
  note text,
  agent_slug text,
  actor_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS token_ledger_user_created_idx ON public.token_ledger (user_id, created_at DESC);
GRANT SELECT ON public.user_token_balances, public.token_ledger TO authenticated;
ALTER TABLE public.user_token_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "select_own_token_balance" ON public.user_token_balances FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "admin_select_token_balances" ON public.user_token_balances FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY "select_own_token_ledger" ON public.token_ledger FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "admin_select_token_ledger" ON public.token_ledger FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE OR REPLACE FUNCTION public.consume_agent_tokens(p_tokens bigint, p_agent_slug text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_after bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  IF p_tokens IS NULL OR p_tokens < 0 THEN RAISE EXCEPTION 'invalid token amount' USING ERRCODE = '22023'; END IF;
  INSERT INTO user_token_balances (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  UPDATE user_token_balances SET balance_tokens = GREATEST(balance_tokens - p_tokens, 0), updated_at = now() WHERE user_id = v_uid RETURNING balance_tokens INTO v_after;
  INSERT INTO token_ledger (user_id, kind, tokens, balance_after, agent_slug) VALUES (v_uid, 'usage', -p_tokens, v_after, left(coalesce(p_agent_slug, ''), 120));
  RETURN v_after;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_recharge_tokens(p_user uuid, p_tokens bigint, p_note text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_after bigint;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  IF p_tokens IS NULL OR p_tokens <= 0 THEN RAISE EXCEPTION 'recharge must be positive' USING ERRCODE = '22023'; END IF;
  INSERT INTO user_token_balances (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  UPDATE user_token_balances SET balance_tokens = balance_tokens + p_tokens, updated_at = now() WHERE user_id = p_user RETURNING balance_tokens INTO v_after;
  INSERT INTO token_ledger (user_id, kind, tokens, balance_after, note, actor_user_id) VALUES (p_user, 'recharge', p_tokens, v_after, left(coalesce(p_note, ''), 500), auth.uid());
  RETURN v_after;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_set_user_suspended(p_user uuid, p_suspended boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  INSERT INTO user_token_balances (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  UPDATE user_token_balances SET is_suspended = p_suspended, suspended_reason = CASE WHEN p_suspended THEN left(coalesce(p_reason, ''), 500) ELSE NULL END, suspended_at = CASE WHEN p_suspended THEN now() ELSE NULL END, updated_at = now() WHERE user_id = p_user;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_list_errors()
RETURNS TABLE (id uuid, event_type text, instance_name text, error_message text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT we.id, we.event_type, we.instance_name, we.error_message, we.created_at FROM webhook_events we WHERE we.processing_status = 'failed' ORDER BY we.created_at DESC LIMIT 100;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_agent_tokens(bigint, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_recharge_tokens(uuid, bigint, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_suspended(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_errors() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_agent_tokens(bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_recharge_tokens(uuid, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_suspended(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_errors() TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;