ALTER TABLE public.audit_events DROP CONSTRAINT IF EXISTS audit_events_event_type_check;
CREATE OR REPLACE FUNCTION public.set_company_module(p_company_id uuid, p_module_key text, p_enabled boolean)
RETURNS public.organization_modules
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_module public.organization_modules;
BEGIN
  IF NOT public.has_company_admin_access(p_company_id) OR p_module_key NOT IN ('wallet', 'scale') THEN RAISE EXCEPTION 'Module unavailable'; END IF;
  INSERT INTO public.organization_modules(company_id, module_key, enabled, updated_by)
  VALUES (p_company_id, p_module_key, p_enabled, auth.uid())
  ON CONFLICT (company_id, module_key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_by = auth.uid(), updated_at = now()
  RETURNING * INTO v_module;
  INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details)
  VALUES (p_company_id, 'organization_module_changed', 'organization_module', v_module.id, jsonb_build_object('module_key', p_module_key, 'enabled', p_enabled));
  RETURN v_module;
END;
$$;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'));
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS suspended_reason text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS suspended_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS suspended_by uuid REFERENCES auth.users(id);
ALTER TABLE public.audit_events ADD CONSTRAINT audit_events_event_type_check CHECK (event_type IN ('shift_created', 'shift_updated', 'request_created', 'request_approved', 'request_rejected', 'schedule_published', 'organization_module_changed', 'member_removed', 'member_role_changed', 'unit_created', 'organization_suspended', 'organization_reactivated'));
CREATE OR REPLACE FUNCTION public.set_member_role(p_member_id uuid, p_new_role text)
RETURNS public.company_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.company_members;
  v_owner_count integer;
BEGIN
  SELECT * INTO v_member FROM public.company_members WHERE id = p_member_id;
  IF v_member.id IS NULL THEN RAISE EXCEPTION 'Member unavailable'; END IF;
  IF NOT public.has_company_admin_access(v_member.company_id) THEN RAISE EXCEPTION 'Member unavailable'; END IF;
  IF p_new_role NOT IN ('owner', 'admin', 'manager', 'employee') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  IF v_member.role = 'owner' AND p_new_role <> 'owner' THEN
    SELECT COUNT(*) INTO v_owner_count FROM public.company_members WHERE company_id = v_member.company_id AND role = 'owner';
    IF v_owner_count <= 1 THEN RAISE EXCEPTION 'Cannot demote last owner'; END IF;
  END IF;
  UPDATE public.company_members SET role = p_new_role WHERE id = p_member_id RETURNING * INTO v_member;
  INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details)
  VALUES (v_member.company_id, 'member_role_changed', 'company_member', v_member.id, jsonb_build_object('new_role', p_new_role));
  RETURN v_member;
END;
$$;
CREATE OR REPLACE FUNCTION public.remove_company_member(p_member_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member public.company_members;
  v_owner_count integer;
BEGIN
  SELECT * INTO v_member FROM public.company_members WHERE id = p_member_id;
  IF v_member.id IS NULL THEN RAISE EXCEPTION 'Member unavailable'; END IF;
  IF NOT public.has_company_admin_access(v_member.company_id) THEN RAISE EXCEPTION 'Member unavailable'; END IF;
  IF v_member.role = 'owner' THEN
    SELECT COUNT(*) INTO v_owner_count FROM public.company_members WHERE company_id = v_member.company_id AND role = 'owner';
    IF v_owner_count <= 1 THEN RAISE EXCEPTION 'Cannot remove last owner'; END IF;
  END IF;
  DELETE FROM public.company_members WHERE id = p_member_id;
  INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details)
  VALUES (v_member.company_id, 'member_removed', 'company_member', v_member.id, jsonb_build_object('removed_role', v_member.role));
END;
$$;
CREATE OR REPLACE FUNCTION public.create_company_unit(p_company_id uuid, p_name text, p_timezone text DEFAULT 'America/Sao_Paulo')
RETURNS public.company_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit public.company_units;
BEGIN
  IF NOT public.has_company_admin_access(p_company_id) THEN RAISE EXCEPTION 'Unit unavailable'; END IF;
  IF length(trim(p_name)) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Invalid unit name'; END IF;
  INSERT INTO public.company_units(company_id, name, timezone) VALUES (p_company_id, trim(p_name), COALESCE(NULLIF(trim(p_timezone), ''), 'America/Sao_Paulo')) RETURNING * INTO v_unit;
  INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details)
  VALUES (p_company_id, 'unit_created', 'company_unit', v_unit.id, jsonb_build_object('name', v_unit.name));
  RETURN v_unit;
END;
$$;
CREATE OR REPLACE FUNCTION public.suspend_organization(p_company_id uuid, p_reason text, p_suspend boolean)
RETURNS public.companies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company public.companies;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Platform admin required'; END IF;
  IF length(trim(p_reason)) < 3 THEN RAISE EXCEPTION 'Reason required'; END IF;
  IF p_suspend THEN
    UPDATE public.companies SET status = 'suspended', suspended_reason = trim(p_reason), suspended_at = now(), suspended_by = auth.uid() WHERE id = p_company_id RETURNING * INTO v_company;
    INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details) VALUES (p_company_id, 'organization_suspended', 'company', p_company_id, jsonb_build_object('reason', trim(p_reason)));
  ELSE
    UPDATE public.companies SET status = 'active', suspended_reason = NULL, suspended_at = NULL, suspended_by = NULL WHERE id = p_company_id RETURNING * INTO v_company;
    INSERT INTO public.audit_events(company_id, event_type, entity_type, entity_id, details) VALUES (p_company_id, 'organization_reactivated', 'company', p_company_id, jsonb_build_object('reason', trim(p_reason)));
  END IF;
  RETURN v_company;
END;
$$;
CREATE OR REPLACE FUNCTION public.revoke_invite(p_invite_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.organization_invites;
BEGIN
  SELECT * INTO v_invite FROM public.organization_invites WHERE id = p_invite_id AND accepted_at IS NULL;
  IF v_invite.id IS NULL THEN RAISE EXCEPTION 'Invite unavailable'; END IF;
  IF NOT public.has_company_admin_access(v_invite.company_id) THEN RAISE EXCEPTION 'Invite unavailable'; END IF;
  DELETE FROM public.organization_invites WHERE id = p_invite_id;
END;
$$;
DROP POLICY IF EXISTS company_members_insert_admin ON public.company_members;
CREATE POLICY company_members_insert_admin ON public.company_members FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS company_members_update_admin ON public.company_members;
CREATE POLICY company_members_update_admin ON public.company_members FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS company_members_delete_admin ON public.company_members;
CREATE POLICY company_members_delete_admin ON public.company_members FOR DELETE TO authenticated USING (false);
DROP POLICY IF EXISTS company_units_insert_admin ON public.company_units;
CREATE POLICY company_units_insert_admin ON public.company_units FOR INSERT TO authenticated WITH CHECK (public.has_company_admin_access(company_id));
DROP POLICY IF EXISTS company_units_update_admin ON public.company_units;
CREATE POLICY company_units_update_admin ON public.company_units FOR UPDATE TO authenticated USING (public.has_company_admin_access(company_id)) WITH CHECK (public.has_company_admin_access(company_id));
DROP POLICY IF EXISTS company_units_delete_admin ON public.company_units;
CREATE POLICY company_units_delete_admin ON public.company_units FOR DELETE TO authenticated USING (public.has_company_admin_access(company_id));
DROP POLICY IF EXISTS companies_update_admin ON public.companies;
CREATE POLICY companies_update_admin ON public.companies FOR UPDATE TO authenticated USING (public.has_company_admin_access(id)) WITH CHECK (public.has_company_admin_access(id));
REVOKE ALL ON public.organization_invites FROM anon;
REVOKE ALL ON public.organization_modules FROM anon;
REVOKE ALL ON public.platform_admins FROM anon;
REVOKE EXECUTE ON FUNCTION public.accept_company_invite(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.approve_shift_request(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_company_invite(uuid, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_company_unit(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_company_with_unit(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.publish_schedule(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.remove_company_member(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_invite(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_company_module(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_member_role(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.suspend_organization(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  monthly_message_quota integer NOT NULL DEFAULT 100 CHECK (monthly_message_quota >= 0),
  monthly_token_quota integer NOT NULL DEFAULT 50000 CHECK (monthly_token_quota >= 0),
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_plans TO authenticated;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "plans_select_all" ON public.subscription_plans FOR SELECT TO authenticated USING (true);
CREATE POLICY "plans_insert_admin" ON public.subscription_plans FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "plans_update_admin" ON public.subscription_plans FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
INSERT INTO public.subscription_plans (name, price_cents, monthly_message_quota, monthly_token_quota, features) VALUES
  ('Essencial', 13000, 200, 30000, '["Agentes: contabilidade, suporte","Tickets de suporte","1 organização","Até 3 usuários"]'::jsonb),
  ('Profissional', 23800, 1000, 200000, '["Todos os agentes disponíveis","Tickets prioritários","Registros de chamadas","Organizações ilimitadas","Usuários ilimitados"]'::jsonb);
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'canceled', 'past_due')),
  billing_period_start date NOT NULL DEFAULT CURRENT_DATE,
  billing_period_end date NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON public.user_subscriptions(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_subscriptions TO authenticated;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "subs_select_own_admin" ON public.user_subscriptions FOR SELECT TO authenticated USING ((user_id = auth.uid()) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "subs_insert_own" ON public.user_subscriptions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "subs_update_own_admin" ON public.user_subscriptions FOR UPDATE TO authenticated USING ((user_id = auth.uid()) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  requester_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (length(trim(subject)) >= 3 AND length(subject) <= 200),
  description text NOT NULL CHECK (length(description) <= 5000),
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'billing', 'technical', 'agent', 'feature_request')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_client', 'resolved')),
  assignee_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tickets_company ON public.support_tickets(company_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.support_tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON public.support_tickets(requester_user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_tickets TO authenticated;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tickets_select_scoped" ON public.support_tickets FOR SELECT TO authenticated USING ((requester_user_id = auth.uid()) OR public.has_company_access(company_id, NULL::uuid, false) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "tickets_insert_own" ON public.support_tickets FOR INSERT TO authenticated WITH CHECK ((requester_user_id = auth.uid()) AND (company_id IS NULL OR public.has_company_access(company_id, NULL::uuid, false)));
CREATE POLICY "tickets_update_scoped" ON public.support_tickets FOR UPDATE TO authenticated USING ((requester_user_id = auth.uid()) OR public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid())) WITH CHECK ((requester_user_id = auth.uid()) OR public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE TABLE IF NOT EXISTS public.ticket_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) >= 1 AND length(body) <= 5000),
  is_internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_replies_ticket ON public.ticket_replies(ticket_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ticket_replies TO authenticated;
ALTER TABLE public.ticket_replies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "replies_select_scoped" ON public.ticket_replies FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_replies.ticket_id AND ((t.requester_user_id = auth.uid() AND NOT ticket_replies.is_internal) OR public.has_company_access(t.company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()))));
CREATE POLICY "replies_insert_scoped" ON public.ticket_replies FOR INSERT TO authenticated WITH CHECK (author_user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_replies.ticket_id AND ((t.requester_user_id = auth.uid()) OR public.has_company_access(t.company_id, NULL::uuid, false) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()))));
CREATE TABLE IF NOT EXISTS public.call_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  caller_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assignee_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subject text NOT NULL CHECK (length(trim(subject)) >= 3 AND length(subject) <= 200),
  notes text CHECK (length(notes) <= 5000),
  scheduled_at timestamptz,
  duration_minutes integer CHECK (duration_minutes >= 0 AND duration_minutes <= 600),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'canceled', 'no_answer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_calls_company ON public.call_records(company_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.call_records TO authenticated;
ALTER TABLE public.call_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "calls_select_scoped" ON public.call_records FOR SELECT TO authenticated USING ((caller_user_id = auth.uid()) OR public.has_company_access(company_id, NULL::uuid, false) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "calls_insert_scoped" ON public.call_records FOR INSERT TO authenticated WITH CHECK (public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "calls_update_scoped" ON public.call_records FOR UPDATE TO authenticated USING (public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid())) WITH CHECK (public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE TABLE IF NOT EXISTS public.agent_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  display_name text NOT NULL,
  category text NOT NULL CHECK (category IN ('accounting', 'support', 'whatsapp', 'legal')),
  source_path text NOT NULL,
  description text NOT NULL,
  instructions text NOT NULL DEFAULT '',
  is_enabled boolean NOT NULL DEFAULT true,
  license_notice text NOT NULL DEFAULT 'MIT License — msitarzewski/agency-agents',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_registry TO authenticated;
ALTER TABLE public.agent_registry ENABLE ROW LEVEL SECURITY;
CREATE POLICY "agents_select_all" ON public.agent_registry FOR SELECT TO authenticated USING (is_enabled = true);
CREATE POLICY "agents_insert_admin" ON public.agent_registry FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "agents_update_admin" ON public.agent_registry FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
INSERT INTO public.agent_registry (slug, display_name, category, source_path, description, instructions) VALUES
  ('finance-bookkeeper-controller', 'Controller de Contabilidade', 'accounting', 'finance/finance-bookkeeper-controller.md', 'Gestao de livros contabeis, conciliacao e fechamento mensal.', 'You are a bookkeeper controller agent. Help with accounting tasks: bookkeeping, reconciliation, monthly close. Be precise with numbers. Communicate in Portuguese. Never give investment advice.'),
  ('finance-financial-analyst', 'Analista Financeiro', 'accounting', 'finance/finance-financial-analyst.md', 'Analise de demonstracoes financeiras, fluxo de caixa e indicadores.', 'You are a financial analyst agent. Help analyze financial statements, cash flow, and KPIs. Communicate in Portuguese. Never recommend financial products.'),
  ('support-support-responder', 'Respondedor de Suporte', 'support', 'support/support-support-responder.md', 'Atendimento ao cliente com respostas claras e resolucao de problemas.', 'You are a support responder agent. Help users with clear answers and problem resolution. Be empathetic and concise. Communicate in Portuguese.'),
  ('customer-service', 'Atendimento ao Cliente', 'support', 'specialized/customer-service.md', 'Atendimento geral com foco em satisfacao do cliente.', 'You are a customer service agent. Help with general inquiries, complaints, and customer satisfaction. Communicate in Portuguese.'),
  ('specialized-whatsapp-assistant', 'Assistente WhatsApp', 'whatsapp', 'specialized/specialized-mcp-builder.md', 'Assistente para comunicacao via WhatsApp e automacao de mensagens.', 'You are a WhatsApp assistant agent. Help draft messages, organize conversations, and automate communication workflows. Communicate in Portuguese. Never send real messages.'),
  ('legal-document-review', 'Revisor de Documentos Juridicos', 'legal', 'specialized/legal-document-review.md', 'Revisao de contratos e documentos juridicos com analise de clausulas.', 'You are a legal document review agent. Help review contracts and legal documents, identify risky clauses. Communicate in Portuguese. This is not legal advice — always recommend consulting a licensed attorney.'),
  ('legal-client-intake', 'Intake de Clientes Juridicos', 'legal', 'specialized/legal-client-intake.md', 'Triagem inicial de clientes para escritorios de advocacia.', 'You are a legal client intake agent. Help with initial client screening for law firms. Communicate in Portuguese. This is not legal advice.')
ON CONFLICT (slug) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.agent_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_slug text NOT NULL,
  tokens_used integer NOT NULL CHECK (tokens_used >= 0),
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_usage_user ON public.agent_usage(user_id, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_usage TO authenticated;
ALTER TABLE public.agent_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "usage_select_own_admin" ON public.agent_usage FOR SELECT TO authenticated USING ((user_id = auth.uid()) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()));
CREATE POLICY "usage_insert_own" ON public.agent_usage FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE TABLE IF NOT EXISTS public.bolso_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  phone text,
  onboarding_step text NOT NULL DEFAULT 'signup',
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bolso_profiles TO authenticated;
ALTER TABLE public.bolso_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_profiles_select_own" ON public.bolso_profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_profiles_insert_own" ON public.bolso_profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_profiles_update_own" ON public.bolso_profiles FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_profiles_delete_own" ON public.bolso_profiles FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE TABLE IF NOT EXISTS public.bolso_personality (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  tone text NOT NULL DEFAULT 'direct' CHECK (tone IN ('direct','consultant','funny')),
  address_form text NOT NULL DEFAULT 'voce' CHECK (address_form IN ('voce','tu','senhor')),
  use_slang boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bolso_personality TO authenticated;
ALTER TABLE public.bolso_personality ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_personality_select_own" ON public.bolso_personality FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_personality_insert_own" ON public.bolso_personality FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_personality_update_own" ON public.bolso_personality FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_personality_delete_own" ON public.bolso_personality FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE TABLE IF NOT EXISTS public.bolso_notification_prefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  frequency text NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily','weekly','monthly')),
  alert_days text NOT NULL DEFAULT 'mon,tue,wed,thu,fri,sat,sun',
  alert_time text NOT NULL DEFAULT '09:00',
  quiet_start text,
  quiet_end text,
  max_messages_per_day integer NOT NULL DEFAULT 10 CHECK (max_messages_per_day >= 0 AND max_messages_per_day <= 100),
  paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bolso_notification_prefs TO authenticated;
ALTER TABLE public.bolso_notification_prefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_notif_select_own" ON public.bolso_notification_prefs FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_notif_insert_own" ON public.bolso_notification_prefs FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_notif_update_own" ON public.bolso_notification_prefs FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_notif_delete_own" ON public.bolso_notification_prefs FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE TABLE IF NOT EXISTS public.bolso_bank_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','disconnected')),
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bolso_bank_connections TO authenticated;
ALTER TABLE public.bolso_bank_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_bank_select_own" ON public.bolso_bank_connections FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_bank_insert_own" ON public.bolso_bank_connections FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_bank_update_own" ON public.bolso_bank_connections FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_bank_delete_own" ON public.bolso_bank_connections FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE TABLE IF NOT EXISTS public.bolso_message_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type IN ('whatsapp','data_processing')),
  granted boolean NOT NULL DEFAULT false,
  granted_at timestamptz,
  revoked_at timestamptz,
  consent_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, consent_type)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bolso_message_consents TO authenticated;
ALTER TABLE public.bolso_message_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_consents_select_own" ON public.bolso_message_consents FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_consents_insert_own" ON public.bolso_message_consents FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_consents_update_own" ON public.bolso_message_consents FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "bolso_consents_delete_own" ON public.bolso_message_consents FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE TABLE IF NOT EXISTS public.bolso_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.bolso_audit_events TO authenticated;
ALTER TABLE public.bolso_audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "bolso_audit_select_own" ON public.bolso_audit_events FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "bolso_audit_insert_own" ON public.bolso_audit_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_bolso_profiles_user ON public.bolso_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_bolso_audit_user ON public.bolso_audit_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bolso_consents_user ON public.bolso_message_consents(user_id, consent_type);
CREATE INDEX IF NOT EXISTS idx_bolso_bank_user ON public.bolso_bank_connections(user_id);
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;