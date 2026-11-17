CREATE TABLE IF NOT EXISTS public.platform_token_pool (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  total_tokens bigint NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  reserved_tokens bigint NOT NULL DEFAULT 0 CHECK (reserved_tokens >= 0),
  consumed_tokens bigint NOT NULL DEFAULT 0 CHECK (consumed_tokens >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.platform_token_pool (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.platform_token_pool_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('recharge', 'reserve', 'consume', 'adjustment')),
  tokens bigint NOT NULL,
  balance_after bigint NOT NULL,
  note text,
  actor_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_token_pool_history_created_idx ON public.platform_token_pool_history (created_at DESC);
CREATE TABLE IF NOT EXISTS public.token_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  description text,
  discount_percent integer NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  max_redemptions integer NOT NULL DEFAULT 1 CHECK (max_redemptions >= 1),
  redemptions_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS token_coupons_code_upper_idx ON public.token_coupons (UPPER(code));
CREATE TABLE IF NOT EXISTS public.token_coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.token_coupons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  package_id text NOT NULL,
  tokens_purchased bigint NOT NULL,
  discount_applied_percent integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS token_coupon_redemptions_user_coupon_idx ON public.token_coupon_redemptions (coupon_id, user_id);
CREATE INDEX IF NOT EXISTS token_coupon_redemptions_user_idx ON public.token_coupon_redemptions (user_id, created_at DESC);
GRANT SELECT ON public.platform_token_pool, public.platform_token_pool_history, public.token_coupons, public.token_coupon_redemptions TO authenticated;
ALTER TABLE public.platform_token_pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_token_pool_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_coupon_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_select_token_pool" ON public.platform_token_pool FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY "admin_select_pool_history" ON public.platform_token_pool_history FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY "admin_select_coupons" ON public.token_coupons FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE POLICY "user_select_active_coupons" ON public.token_coupons FOR SELECT TO authenticated USING (is_active = true AND (expires_at IS NULL OR expires_at > now()) AND redemptions_count < max_redemptions);
CREATE POLICY "user_select_own_redemptions" ON public.token_coupon_redemptions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "admin_select_all_redemptions" ON public.token_coupon_redemptions FOR SELECT TO authenticated USING (public.is_platform_admin());
CREATE OR REPLACE FUNCTION public.admin_get_token_pool()
RETURNS TABLE (total_tokens bigint, reserved_tokens bigint, consumed_tokens bigint, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT p.total_tokens, p.reserved_tokens, p.consumed_tokens, p.updated_at FROM platform_token_pool p WHERE p.id = 1;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_adjust_token_pool(p_kind text, p_tokens bigint, p_note text)
RETURNS TABLE (total_tokens bigint, reserved_tokens bigint, consumed_tokens bigint, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_total bigint; v_reserved bigint; v_consumed bigint;
  v_new_total bigint; v_new_reserved bigint; v_new_consumed bigint;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  IF p_kind NOT IN ('recharge', 'reserve', 'adjustment') THEN RAISE EXCEPTION 'invalid kind' USING ERRCODE = '22023'; END IF;
  IF p_tokens IS NULL THEN RAISE EXCEPTION 'tokens required' USING ERRCODE = '22023'; END IF;
  SELECT p.total_tokens, p.reserved_tokens, p.consumed_tokens INTO v_total, v_reserved, v_consumed FROM platform_token_pool p WHERE p.id = 1;
  v_new_total := v_total; v_new_reserved := v_reserved; v_new_consumed := v_consumed;
  IF p_kind = 'recharge' THEN
    IF p_tokens <= 0 THEN RAISE EXCEPTION 'recharge must be positive' USING ERRCODE = '22023'; END IF;
    v_new_total := v_total + p_tokens;
  ELSIF p_kind = 'reserve' THEN
    IF p_tokens <= 0 THEN RAISE EXCEPTION 'reserve must be positive' USING ERRCODE = '22023'; END IF;
    v_new_reserved := v_reserved + p_tokens;
    IF v_new_reserved > v_new_total THEN RAISE EXCEPTION 'reserved cannot exceed total' USING ERRCODE = '22023'; END IF;
  ELSIF p_kind = 'adjustment' THEN
    v_new_total := GREATEST(v_total + p_tokens, 0);
  END IF;
  UPDATE platform_token_pool SET total_tokens = v_new_total, reserved_tokens = v_new_reserved, consumed_tokens = v_new_consumed, updated_at = now() WHERE id = 1;
  INSERT INTO platform_token_pool_history (kind, tokens, balance_after, note, actor_user_id) VALUES (p_kind, p_tokens, v_new_total, left(coalesce(p_note, ''), 500), auth.uid());
  RETURN QUERY SELECT v_new_total, v_new_reserved, v_new_consumed, now();
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_list_pool_history()
RETURNS TABLE (id uuid, kind text, tokens bigint, balance_after bigint, note text, actor_user_id uuid, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT h.id, h.kind, h.tokens, h.balance_after, h.note, h.actor_user_id, h.created_at FROM platform_token_pool_history h ORDER BY h.created_at DESC LIMIT 200;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_global_consumption()
RETURNS TABLE (user_id uuid, email text, balance_tokens bigint, total_consumed bigint, is_suspended boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT u.id, u.email::text, COALESCE(b.balance_tokens, 0)::bigint,
    COALESCE((SELECT SUM(ABS(tl.tokens)) FROM token_ledger tl WHERE tl.user_id = u.id AND tl.kind = 'usage'), 0)::bigint,
    COALESCE(b.is_suspended, false)
  FROM auth.users u LEFT JOIN user_token_balances b ON b.user_id = u.id
  ORDER BY COALESCE((SELECT SUM(ABS(tl.tokens)) FROM token_ledger tl WHERE tl.user_id = u.id AND tl.kind = 'usage'), 0) DESC
  LIMIT 500;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_list_users()
RETURNS TABLE (user_id uuid, email text, created_at timestamptz, balance_tokens bigint, is_suspended boolean, suspended_reason text, organization_count bigint, whatsapp_connections bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT u.id, u.email::text, u.created_at, COALESCE(b.balance_tokens, 0)::bigint, COALESCE(b.is_suspended, false), b.suspended_reason,
    (SELECT count(*) FROM company_members cm WHERE cm.user_id = u.id),
    (SELECT count(*) FROM company_members cm JOIN whatsapp_instances wi ON wi.company_id = cm.company_id WHERE cm.user_id = u.id)
  FROM auth.users u LEFT JOIN user_token_balances b ON b.user_id = u.id
  ORDER BY u.created_at DESC LIMIT 500;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_create_coupon(p_code text, p_description text, p_discount_percent integer, p_max_redemptions integer, p_expires_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid; v_code text;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  v_code := upper(trim(p_code));
  IF v_code = '' THEN RAISE EXCEPTION 'code required' USING ERRCODE = '22023'; END IF;
  IF p_discount_percent IS NULL OR p_discount_percent < 0 OR p_discount_percent > 100 THEN RAISE EXCEPTION 'discount_percent must be 0-100' USING ERRCODE = '22023'; END IF;
  IF p_max_redemptions IS NULL OR p_max_redemptions < 1 THEN RAISE EXCEPTION 'max_redemptions must be >= 1' USING ERRCODE = '22023'; END IF;
  INSERT INTO token_coupons (code, description, discount_percent, max_redemptions, expires_at, created_by)
  VALUES (v_code, left(coalesce(p_description, ''), 500), p_discount_percent, p_max_redemptions, p_expires_at, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_update_coupon(p_coupon_id uuid, p_is_active boolean, p_description text, p_discount_percent integer, p_max_redemptions integer, p_expires_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  IF p_discount_percent IS NOT NULL AND (p_discount_percent < 0 OR p_discount_percent > 100) THEN RAISE EXCEPTION 'discount_percent must be 0-100' USING ERRCODE = '22023'; END IF;
  IF p_max_redemptions IS NOT NULL AND p_max_redemptions < 1 THEN RAISE EXCEPTION 'max_redemptions must be >= 1' USING ERRCODE = '22023'; END IF;
  UPDATE token_coupons
     SET is_active = COALESCE(p_is_active, is_active),
         description = COALESCE(left(coalesce(p_description, ''), 500), description),
         discount_percent = COALESCE(p_discount_percent, discount_percent),
         max_redemptions = COALESCE(p_max_redemptions, max_redemptions),
         expires_at = COALESCE(p_expires_at, expires_at),
         updated_at = now()
   WHERE id = p_coupon_id;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_list_coupons()
RETURNS TABLE (id uuid, code text, description text, discount_percent integer, max_redemptions integer, redemptions_count integer, expires_at timestamptz, is_active boolean, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'platform admin required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT c.id, c.code, c.description, c.discount_percent, c.max_redemptions, c.redemptions_count, c.expires_at, c.is_active, c.created_at FROM token_coupons c ORDER BY c.created_at DESC;
END;
$$;
CREATE OR REPLACE FUNCTION public.validate_token_coupon(p_code text)
RETURNS TABLE (id uuid, code text, discount_percent integer, description text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_id uuid; v_code text; v_disc integer; v_desc text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  v_code := upper(trim(p_code));
  SELECT c.id, c.code, c.discount_percent, c.description INTO v_id, v_code, v_disc, v_desc
    FROM token_coupons c
   WHERE c.code = v_code AND c.is_active = true AND (c.expires_at IS NULL OR c.expires_at > now()) AND c.redemptions_count < c.max_redemptions
     AND NOT EXISTS (SELECT 1 FROM token_coupon_redemptions r WHERE r.coupon_id = c.id AND r.user_id = v_uid)
   LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN QUERY SELECT v_id, v_code, v_disc, v_desc; END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_get_token_pool() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_adjust_token_pool(text, bigint, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_pool_history() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_global_consumption() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_users() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_create_coupon(text, text, integer, integer, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_coupon(uuid, boolean, text, integer, integer, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_coupons() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.validate_token_coupon(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_token_pool() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_token_pool(text, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_pool_history() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_global_consumption() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_coupon(text, text, integer, integer, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_coupon(uuid, boolean, text, integer, integer, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_coupons() TO authenticated;
GRANT EXECUTE ON FUNCTION public.validate_token_coupon(text) TO authenticated;
REVOKE ALL ON public.user_subscriptions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.user_subscriptions FROM authenticated;
GRANT SELECT ON public.user_subscriptions TO authenticated;
DROP POLICY IF EXISTS "subs_insert_own" ON public.user_subscriptions;
DROP POLICY IF EXISTS "subs_update_own_admin" ON public.user_subscriptions;
CREATE OR REPLACE FUNCTION public.consume_agent_tokens(p_tokens bigint, p_agent_slug text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid(); v_after bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501'; END IF;
  IF p_tokens IS NULL OR p_tokens < 0 THEN RAISE EXCEPTION 'invalid token amount' USING ERRCODE = '22023'; END IF;
  INSERT INTO user_token_balances (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  UPDATE user_token_balances SET balance_tokens = balance_tokens - p_tokens, updated_at = now() WHERE user_id = v_uid AND balance_tokens >= p_tokens RETURNING balance_tokens INTO v_after;
  IF v_after IS NULL THEN RAISE EXCEPTION 'insufficient token balance' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO token_ledger (user_id, kind, tokens, balance_after, agent_slug) VALUES (v_uid, 'usage', -p_tokens, v_after, left(coalesce(p_agent_slug, ''), 120));
  RETURN v_after;
END;
$$;
CREATE OR REPLACE FUNCTION public.reserve_agent_tokens(p_user uuid, p_tokens bigint, p_agent_slug text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_after bigint;
BEGIN
  IF p_user IS NULL OR p_tokens IS NULL OR p_tokens <= 0 THEN RAISE EXCEPTION 'invalid reservation' USING ERRCODE = '22023'; END IF;
  UPDATE user_token_balances SET balance_tokens = balance_tokens - p_tokens, updated_at = now() WHERE user_id = p_user AND balance_tokens >= p_tokens AND NOT is_suspended RETURNING balance_tokens INTO v_after;
  IF v_after IS NULL THEN RAISE EXCEPTION 'insufficient token balance' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO token_ledger (user_id, kind, tokens, balance_after, agent_slug, note) VALUES (p_user, 'usage', -p_tokens, v_after, left(coalesce(p_agent_slug, ''), 120), 'reserva');
  RETURN v_after;
END;
$$;
CREATE OR REPLACE FUNCTION public.refund_agent_tokens(p_user uuid, p_tokens bigint, p_agent_slug text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_after bigint;
BEGIN
  IF p_user IS NULL OR p_tokens IS NULL OR p_tokens <= 0 THEN RAISE EXCEPTION 'invalid refund' USING ERRCODE = '22023'; END IF;
  UPDATE user_token_balances SET balance_tokens = balance_tokens + p_tokens, updated_at = now() WHERE user_id = p_user RETURNING balance_tokens INTO v_after;
  IF v_after IS NULL THEN RAISE EXCEPTION 'balance not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO token_ledger (user_id, kind, tokens, balance_after, agent_slug, note) VALUES (p_user, 'adjustment', p_tokens, v_after, left(coalesce(p_agent_slug, ''), 120), 'estorno de reserva');
  RETURN v_after;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reserve_agent_tokens(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refund_agent_tokens(uuid, bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_agent_tokens(uuid, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.refund_agent_tokens(uuid, bigint, text) TO service_role;
CREATE TABLE IF NOT EXISTS public.agent_request_claims (
  request_id text PRIMARY KEY CHECK (char_length(request_id) BETWEEN 1 AND 200),
  channel text NOT NULL CHECK (channel IN ('app', 'whatsapp')),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.agent_request_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.agent_request_claims TO service_role;
ALTER TABLE public.agent_request_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_tickets FROM anon;
REVOKE ALL ON public.ticket_replies FROM anon;
REVOKE TRUNCATE, TRIGGER, REFERENCES, DELETE, UPDATE ON public.support_tickets FROM authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES, UPDATE, DELETE ON public.ticket_replies FROM authenticated;
GRANT SELECT, INSERT ON public.support_tickets TO authenticated;
GRANT UPDATE (status, priority, assignee_id, updated_at) ON public.support_tickets TO authenticated;
GRANT SELECT, INSERT ON public.ticket_replies TO authenticated;
DROP POLICY IF EXISTS "tickets_select_scoped" ON public.support_tickets;
CREATE POLICY "tickets_select_scoped" ON public.support_tickets FOR SELECT TO authenticated USING (requester_user_id = auth.uid() OR public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE platform_admins.user_id = auth.uid()));
DROP POLICY IF EXISTS "tickets_update_scoped" ON public.support_tickets;
CREATE POLICY "tickets_update_scoped" ON public.support_tickets FOR UPDATE TO authenticated USING (public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE platform_admins.user_id = auth.uid())) WITH CHECK (public.has_company_access(company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE platform_admins.user_id = auth.uid()));
DROP POLICY IF EXISTS "replies_insert_scoped" ON public.ticket_replies;
CREATE POLICY "replies_insert_scoped" ON public.ticket_replies FOR INSERT TO authenticated WITH CHECK (author_user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = ticket_replies.ticket_id AND ((t.requester_user_id = auth.uid() AND NOT ticket_replies.is_internal) OR public.has_company_access(t.company_id, NULL::uuid, true) OR EXISTS (SELECT 1 FROM public.platform_admins WHERE platform_admins.user_id = auth.uid()))));
DROP POLICY IF EXISTS "scale_avail_insert_member" ON public.scale_employee_availability;
CREATE POLICY "scale_avail_insert_member" ON public.scale_employee_availability FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_employee_availability.employee_id AND e.company_id = scale_employee_availability.company_id AND (e.user_id = auth.uid() OR public.has_company_access(e.company_id, e.unit_id, true))));
DROP POLICY IF EXISTS "scale_avail_update_member" ON public.scale_employee_availability;
CREATE POLICY "scale_avail_update_member" ON public.scale_employee_availability FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_employee_availability.employee_id AND e.company_id = scale_employee_availability.company_id AND (e.user_id = auth.uid() OR public.has_company_access(e.company_id, e.unit_id, true)))) WITH CHECK (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_employee_availability.employee_id AND e.company_id = scale_employee_availability.company_id AND (e.user_id = auth.uid() OR public.has_company_access(e.company_id, e.unit_id, true))));
DROP POLICY IF EXISTS "scale_avail_delete_member" ON public.scale_employee_availability;
CREATE POLICY "scale_avail_delete_member" ON public.scale_employee_availability FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_employee_availability.employee_id AND e.company_id = scale_employee_availability.company_id AND (e.user_id = auth.uid() OR public.has_company_access(e.company_id, e.unit_id, true))));
DROP POLICY IF EXISTS "scale_publications_select_scope" ON public.scale_publications;
DROP POLICY IF EXISTS scale_publications_select_scope ON public.scale_publications;
CREATE POLICY "scale_publications_select_scope" ON public.scale_publications FOR SELECT TO authenticated USING (public.has_company_access(company_id, unit_id, false) OR EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.user_id = auth.uid() AND e.company_id = scale_publications.company_id AND e.unit_id IS NOT DISTINCT FROM scale_publications.unit_id));
DROP POLICY IF EXISTS "scale_requests_insert_employee" ON public.scale_shift_requests;
DROP POLICY IF EXISTS scale_requests_insert_employee ON public.scale_shift_requests;
CREATE POLICY "scale_requests_insert_employee" ON public.scale_shift_requests FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_shift_requests.requester_employee_id AND e.user_id = auth.uid() AND e.company_id = scale_shift_requests.company_id AND e.unit_id IS NOT DISTINCT FROM scale_shift_requests.unit_id));
DROP POLICY IF EXISTS "scale_conf_insert_member" ON public.scale_shift_confirmations;
CREATE POLICY "scale_conf_insert_member" ON public.scale_shift_confirmations FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = scale_shift_confirmations.employee_id AND e.company_id = scale_shift_confirmations.company_id AND (e.user_id = auth.uid() OR public.has_company_access(e.company_id, e.unit_id, true))) AND EXISTS (SELECT 1 FROM public.scale_shifts s WHERE s.id = scale_shift_confirmations.shift_id AND s.employee_id = scale_shift_confirmations.employee_id));
ALTER TABLE public.webhook_events ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.webhook_events ADD COLUMN IF NOT EXISTS locked_at timestamptz;
ALTER TABLE public.webhook_events DROP CONSTRAINT IF EXISTS webhook_events_processing_status_check;
ALTER TABLE public.webhook_events ADD CONSTRAINT webhook_events_processing_status_check CHECK (processing_status = ANY (ARRAY['received'::text, 'processing'::text, 'processed'::text, 'ignored'::text, 'failed'::text]));
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;