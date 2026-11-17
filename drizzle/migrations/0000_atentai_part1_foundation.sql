CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.company_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);
CREATE TABLE IF NOT EXISTS public.company_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES public.company_units(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'employee')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.wallet_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'both' CHECK (kind IN ('income', 'expense', 'both')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE TABLE IF NOT EXISTS public.wallet_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  opening_balance_cents bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'BRL' CHECK (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE TABLE IF NOT EXISTS public.wallet_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.wallet_categories(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.wallet_accounts(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  entry_date date NOT NULL,
  description text CHECK (description IS NULL OR length(description) <= 500),
  recurrence text NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'monthly', 'weekly')),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.wallet_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.wallet_categories(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  limit_cents bigint NOT NULL CHECK (limit_cents > 0),
  alert_percent smallint NOT NULL DEFAULT 80 CHECK (alert_percent BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE TABLE IF NOT EXISTS public.scale_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 160),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.scale_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES public.company_units(id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  effective_to date,
  min_rest_minutes integer NOT NULL DEFAULT 660 CHECK (min_rest_minutes BETWEEN 0 AND 10080),
  min_coverage integer NOT NULL DEFAULT 1 CHECK (min_coverage >= 0),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE TABLE IF NOT EXISTS public.scale_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.scale_employees(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  break_minutes integer NOT NULL DEFAULT 0 CHECK (break_minutes BETWEEN 0 AND 1440),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS public.scale_shift_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  requester_employee_id uuid NOT NULL REFERENCES public.scale_employees(id) ON DELETE CASCADE,
  target_shift_id uuid REFERENCES public.scale_shifts(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (request_type IN ('time_off', 'swap', 'unavailability', 'correction')),
  requested_starts_at timestamptz,
  requested_ends_at timestamptz,
  reason text CHECK (reason IS NULL OR length(reason) <= 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requested_ends_at IS NULL OR requested_starts_at IS NULL OR requested_ends_at > requested_starts_at)
);
CREATE TABLE IF NOT EXISTS public.scale_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  published_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (unit_id, period_start, period_end),
  CHECK (period_end >= period_start)
);
CREATE TABLE IF NOT EXISTS public.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES public.company_units(id) ON DELETE SET NULL,
  actor_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  event_type text NOT NULL CHECK (event_type IN ('shift_created', 'shift_updated', 'request_created', 'request_approved', 'request_rejected', 'schedule_published')),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_members_user_scope_idx ON public.company_members(user_id, company_id, unit_id);
CREATE INDEX IF NOT EXISTS wallet_entries_owner_date_idx ON public.wallet_entries(user_id, entry_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS wallet_entries_owner_kind_idx ON public.wallet_entries(user_id, kind) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS scale_shifts_unit_time_idx ON public.scale_shifts(unit_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS scale_shifts_employee_time_idx ON public.scale_shifts(employee_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS scale_requests_unit_status_idx ON public.scale_shift_requests(unit_id, status, created_at);
CREATE INDEX IF NOT EXISTS audit_events_company_time_idx ON public.audit_events(company_id, created_at DESC);
CREATE OR REPLACE FUNCTION public.has_company_access(p_company_id uuid, p_unit_id uuid DEFAULT NULL, p_manager_only boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.company_members m
    WHERE m.company_id = p_company_id
      AND m.user_id = auth.uid()
      AND (p_unit_id IS NULL OR m.unit_id IS NULL OR m.unit_id = p_unit_id)
      AND (NOT p_manager_only OR m.role IN ('owner', 'admin', 'manager'))
  );
$$;
CREATE OR REPLACE FUNCTION public.approve_shift_request(p_request_id uuid, p_approve boolean)
RETURNS public.scale_shift_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.scale_shift_requests;
  v_employee public.scale_employees;
  v_shift public.scale_shifts;
  v_conflict boolean;
BEGIN
  SELECT * INTO v_request FROM public.scale_shift_requests WHERE id = p_request_id AND status = 'pending' FOR UPDATE;
  IF v_request.id IS NULL OR NOT public.has_company_access(v_request.company_id, v_request.unit_id, true) THEN
    RAISE EXCEPTION 'Request unavailable';
  END IF;
  IF p_approve AND v_request.requested_starts_at IS NOT NULL AND v_request.requested_ends_at IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.scale_shifts s
      WHERE s.employee_id = v_request.requester_employee_id
        AND s.status <> 'cancelled'
        AND s.starts_at < v_request.requested_ends_at
        AND s.ends_at > v_request.requested_starts_at
        AND (v_request.target_shift_id IS NULL OR s.id <> v_request.target_shift_id)
    ) INTO v_conflict;
    IF v_conflict THEN RAISE EXCEPTION 'Schedule conflict'; END IF;
  END IF;
  UPDATE public.scale_shift_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      reviewed_by = auth.uid(), reviewed_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_request;
  INSERT INTO public.audit_events(company_id, unit_id, event_type, entity_type, entity_id, details)
  VALUES (v_request.company_id, v_request.unit_id, CASE WHEN p_approve THEN 'request_approved' ELSE 'request_rejected' END, 'scale_shift_request', v_request.id, jsonb_build_object('approved', p_approve));
  RETURN v_request;
END;
$$;
CREATE OR REPLACE FUNCTION public.publish_schedule(p_unit_id uuid, p_period_start date, p_period_end date)
RETURNS public.scale_publications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_publication public.scale_publications;
BEGIN
  SELECT company_id INTO v_company_id FROM public.company_units WHERE id = p_unit_id;
  IF v_company_id IS NULL OR p_period_end < p_period_start OR NOT public.has_company_access(v_company_id, p_unit_id, true) THEN
    RAISE EXCEPTION 'Publication unavailable';
  END IF;
  INSERT INTO public.scale_publications(company_id, unit_id, period_start, period_end, published_by)
  VALUES (v_company_id, p_unit_id, p_period_start, p_period_end, auth.uid())
  ON CONFLICT (unit_id, period_start, period_end)
  DO UPDATE SET published_by = auth.uid(), published_at = now()
  RETURNING * INTO v_publication;
  UPDATE public.scale_shifts
  SET status = 'published'
  WHERE unit_id = p_unit_id
    AND starts_at >= p_period_start::timestamptz
    AND starts_at < (p_period_end + 1)::timestamptz
    AND status = 'draft';
  INSERT INTO public.audit_events(company_id, unit_id, event_type, entity_type, entity_id, details)
  VALUES (v_company_id, p_unit_id, 'schedule_published', 'scale_publication', v_publication.id, jsonb_build_object('period_start', p_period_start, 'period_end', p_period_end));
  RETURN v_publication;
END;
$$;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_shift_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scale_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wallet_categories_select_own ON public.wallet_categories;
CREATE POLICY wallet_categories_select_own ON public.wallet_categories FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_categories_insert_own ON public.wallet_categories;
CREATE POLICY wallet_categories_insert_own ON public.wallet_categories FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_categories_update_own ON public.wallet_categories;
CREATE POLICY wallet_categories_update_own ON public.wallet_categories FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_categories_delete_own ON public.wallet_categories;
CREATE POLICY wallet_categories_delete_own ON public.wallet_categories FOR DELETE TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_accounts_select_own ON public.wallet_accounts;
CREATE POLICY wallet_accounts_select_own ON public.wallet_accounts FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_accounts_insert_own ON public.wallet_accounts;
CREATE POLICY wallet_accounts_insert_own ON public.wallet_accounts FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_accounts_update_own ON public.wallet_accounts;
CREATE POLICY wallet_accounts_update_own ON public.wallet_accounts FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_accounts_delete_own ON public.wallet_accounts;
CREATE POLICY wallet_accounts_delete_own ON public.wallet_accounts FOR DELETE TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_entries_select_own ON public.wallet_entries;
CREATE POLICY wallet_entries_select_own ON public.wallet_entries FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_entries_insert_own ON public.wallet_entries;
CREATE POLICY wallet_entries_insert_own ON public.wallet_entries FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.wallet_categories c WHERE c.id = category_id AND c.user_id = auth.uid()) AND EXISTS (SELECT 1 FROM public.wallet_accounts a WHERE a.id = account_id AND a.user_id = auth.uid()));
DROP POLICY IF EXISTS wallet_entries_update_own ON public.wallet_entries;
CREATE POLICY wallet_entries_update_own ON public.wallet_entries FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.wallet_categories c WHERE c.id = category_id AND c.user_id = auth.uid()) AND EXISTS (SELECT 1 FROM public.wallet_accounts a WHERE a.id = account_id AND a.user_id = auth.uid()));
DROP POLICY IF EXISTS wallet_entries_delete_own ON public.wallet_entries;
CREATE POLICY wallet_entries_delete_own ON public.wallet_entries FOR DELETE TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_budgets_select_own ON public.wallet_budgets;
CREATE POLICY wallet_budgets_select_own ON public.wallet_budgets FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS wallet_budgets_insert_own ON public.wallet_budgets;
CREATE POLICY wallet_budgets_insert_own ON public.wallet_budgets FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND (category_id IS NULL OR EXISTS (SELECT 1 FROM public.wallet_categories c WHERE c.id = category_id AND c.user_id = auth.uid())));
DROP POLICY IF EXISTS wallet_budgets_update_own ON public.wallet_budgets;
CREATE POLICY wallet_budgets_update_own ON public.wallet_budgets FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND (category_id IS NULL OR EXISTS (SELECT 1 FROM public.wallet_categories c WHERE c.id = category_id AND c.user_id = auth.uid())));
DROP POLICY IF EXISTS wallet_budgets_delete_own ON public.wallet_budgets;
CREATE POLICY wallet_budgets_delete_own ON public.wallet_budgets FOR DELETE TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS company_members_select_scope ON public.company_members;
CREATE POLICY company_members_select_scope ON public.company_members FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS company_units_select_scope ON public.company_units;
CREATE POLICY company_units_select_scope ON public.company_units FOR SELECT TO authenticated USING (public.has_company_access(company_id, id, false));
DROP POLICY IF EXISTS companies_select_scope ON public.companies;
CREATE POLICY companies_select_scope ON public.companies FOR SELECT TO authenticated USING (public.has_company_access(id, NULL, false));
DROP POLICY IF EXISTS scale_employees_select_scope ON public.scale_employees;
CREATE POLICY scale_employees_select_scope ON public.scale_employees FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_employees_insert_manager ON public.scale_employees;
CREATE POLICY scale_employees_insert_manager ON public.scale_employees FOR INSERT TO authenticated WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_employees_update_manager ON public.scale_employees;
CREATE POLICY scale_employees_update_manager ON public.scale_employees FOR UPDATE TO authenticated USING (public.has_company_access(company_id, unit_id, true)) WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_employees_delete_manager ON public.scale_employees;
CREATE POLICY scale_employees_delete_manager ON public.scale_employees FOR DELETE TO authenticated USING (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_rules_select_scope ON public.scale_rules;
CREATE POLICY scale_rules_select_scope ON public.scale_rules FOR SELECT TO authenticated USING (public.has_company_access(company_id, unit_id, false));
DROP POLICY IF EXISTS scale_rules_insert_manager ON public.scale_rules;
CREATE POLICY scale_rules_insert_manager ON public.scale_rules FOR INSERT TO authenticated WITH CHECK (public.has_company_access(company_id, unit_id, true) AND created_by = auth.uid());
DROP POLICY IF EXISTS scale_rules_update_manager ON public.scale_rules;
CREATE POLICY scale_rules_update_manager ON public.scale_rules FOR UPDATE TO authenticated USING (public.has_company_access(company_id, unit_id, true)) WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_rules_delete_manager ON public.scale_rules;
CREATE POLICY scale_rules_delete_manager ON public.scale_rules FOR DELETE TO authenticated USING (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_shifts_select_scope ON public.scale_shifts;
CREATE POLICY scale_shifts_select_scope ON public.scale_shifts FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = employee_id AND e.user_id = auth.uid()) OR public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_shifts_update_manager ON public.scale_shifts;
CREATE POLICY scale_shifts_update_manager ON public.scale_shifts FOR UPDATE TO authenticated USING (public.has_company_access(company_id, unit_id, true)) WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_shifts_delete_manager ON public.scale_shifts;
CREATE POLICY scale_shifts_delete_manager ON public.scale_shifts FOR DELETE TO authenticated USING (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_requests_select_scope ON public.scale_shift_requests;
CREATE POLICY scale_requests_select_scope ON public.scale_shift_requests FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = requester_employee_id AND e.user_id = auth.uid()) OR public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_requests_insert_employee ON public.scale_shift_requests;
CREATE POLICY scale_requests_insert_employee ON public.scale_shift_requests FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = requester_employee_id AND e.user_id = auth.uid() AND e.company_id = company_id AND e.unit_id = unit_id));
DROP POLICY IF EXISTS scale_requests_update_manager ON public.scale_shift_requests;
CREATE POLICY scale_requests_update_manager ON public.scale_shift_requests FOR UPDATE TO authenticated USING (public.has_company_access(company_id, unit_id, true)) WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_requests_delete_owner_or_manager ON public.scale_shift_requests;
CREATE POLICY scale_requests_delete_owner_or_manager ON public.scale_shift_requests FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.id = requester_employee_id AND e.user_id = auth.uid()) OR public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_publications_select_scope ON public.scale_publications;
CREATE POLICY scale_publications_select_scope ON public.scale_publications FOR SELECT TO authenticated USING (public.has_company_access(company_id, unit_id, false) OR EXISTS (SELECT 1 FROM public.scale_employees e WHERE e.unit_id = unit_id AND e.user_id = auth.uid()));
DROP POLICY IF EXISTS scale_publications_insert_manager ON public.scale_publications;
CREATE POLICY scale_publications_insert_manager ON public.scale_publications FOR INSERT TO authenticated WITH CHECK (public.has_company_access(company_id, unit_id, true) AND published_by = auth.uid());
DROP POLICY IF EXISTS scale_publications_update_manager ON public.scale_publications;
CREATE POLICY scale_publications_update_manager ON public.scale_publications FOR UPDATE TO authenticated USING (public.has_company_access(company_id, unit_id, true)) WITH CHECK (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS scale_publications_delete_manager ON public.scale_publications;
CREATE POLICY scale_publications_delete_manager ON public.scale_publications FOR DELETE TO authenticated USING (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS audit_events_select_manager ON public.audit_events;
CREATE POLICY audit_events_select_manager ON public.audit_events FOR SELECT TO authenticated USING (public.has_company_access(company_id, unit_id, true));
DROP POLICY IF EXISTS audit_events_insert_manager ON public.audit_events;
CREATE POLICY audit_events_insert_manager ON public.audit_events FOR INSERT TO authenticated WITH CHECK (public.has_company_access(company_id, unit_id, true) AND actor_user_id = auth.uid());
DROP POLICY IF EXISTS audit_events_update_none ON public.audit_events;
CREATE POLICY audit_events_update_none ON public.audit_events FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS audit_events_delete_none ON public.audit_events;
CREATE POLICY audit_events_delete_none ON public.audit_events FOR DELETE TO authenticated USING (false);
REVOKE ALL ON FUNCTION public.has_company_access(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_company_access(uuid, uuid, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.approve_shift_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_shift_request(uuid, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.publish_schedule(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_schedule(uuid, date, date) TO authenticated;
CREATE OR REPLACE FUNCTION public.create_company_with_unit(p_company_name text, p_unit_name text, p_timezone text DEFAULT 'America/Sao_Paulo')
RETURNS TABLE(company_id uuid, unit_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_unit_id uuid;
BEGIN
  IF auth.uid() IS NULL OR length(trim(p_company_name)) NOT BETWEEN 1 AND 160 OR length(trim(p_unit_name)) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Invalid company data';
  END IF;
  INSERT INTO public.companies(name) VALUES (trim(p_company_name)) RETURNING id INTO v_company_id;
  INSERT INTO public.company_units(company_id, name, timezone) VALUES (v_company_id, trim(p_unit_name), COALESCE(NULLIF(trim(p_timezone), ''), 'America/Sao_Paulo')) RETURNING id INTO v_unit_id;
  INSERT INTO public.company_members(company_id, unit_id, user_id, role) VALUES (v_company_id, v_unit_id, auth.uid(), 'owner');
  RETURN QUERY SELECT v_company_id, v_unit_id;
END;
$$;
DROP POLICY IF EXISTS scale_shifts_insert_manager ON public.scale_shifts;
CREATE POLICY scale_shifts_insert_manager ON public.scale_shifts FOR INSERT TO authenticated
WITH CHECK (
  public.has_company_access(company_id, unit_id, true)
  AND created_by = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.scale_employees e
    WHERE e.id = public.scale_shifts.employee_id
      AND e.company_id = public.scale_shifts.company_id
      AND e.unit_id = public.scale_shifts.unit_id
  )
);
CREATE INDEX IF NOT EXISTS company_units_company_idx ON public.company_units(company_id);
CREATE INDEX IF NOT EXISTS company_members_company_unit_idx ON public.company_members(company_id, unit_id);
CREATE INDEX IF NOT EXISTS wallet_entries_category_idx ON public.wallet_entries(category_id);
CREATE INDEX IF NOT EXISTS wallet_entries_account_idx ON public.wallet_entries(account_id);
CREATE INDEX IF NOT EXISTS wallet_budgets_category_idx ON public.wallet_budgets(category_id);
CREATE INDEX IF NOT EXISTS scale_employees_company_unit_idx ON public.scale_employees(company_id, unit_id);
CREATE INDEX IF NOT EXISTS scale_rules_company_unit_idx ON public.scale_rules(company_id, unit_id, effective_from);
CREATE INDEX IF NOT EXISTS scale_shifts_employee_idx ON public.scale_shifts(employee_id);
CREATE INDEX IF NOT EXISTS scale_requests_requester_idx ON public.scale_shift_requests(requester_employee_id);
CREATE INDEX IF NOT EXISTS scale_requests_target_shift_idx ON public.scale_shift_requests(target_shift_id);
CREATE INDEX IF NOT EXISTS audit_events_actor_idx ON public.audit_events(actor_user_id);
CREATE INDEX IF NOT EXISTS audit_events_unit_idx ON public.audit_events(unit_id);
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE ALL ON FUNCTION public.create_company_with_unit(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_company_with_unit(text, text, text) TO authenticated;
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.organization_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  module_key text NOT NULL CHECK (module_key IN ('wallet', 'scale')),
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, module_key)
);
CREATE TABLE IF NOT EXISTS public.organization_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unit_id uuid REFERENCES public.company_units(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (length(trim(email)) BETWEEN 3 AND 320),
  role text NOT NULL CHECK (role IN ('admin', 'manager', 'employee')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id),
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organization_invites_lookup_idx ON public.organization_invites(lower(email), company_id) WHERE accepted_at IS NULL;
CREATE INDEX IF NOT EXISTS organization_modules_company_idx ON public.organization_modules(company_id, module_key);
CREATE OR REPLACE FUNCTION public.has_company_admin_access(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.company_members m
    WHERE m.company_id = p_company_id
      AND m.user_id = auth.uid()
      AND m.role IN ('owner', 'admin')
  );
$$;
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid());
$$;
CREATE OR REPLACE FUNCTION public.create_company_invite(p_company_id uuid, p_email text, p_role text, p_unit_id uuid DEFAULT NULL, p_expires_at timestamptz DEFAULT now() + interval '48 hours')
RETURNS TABLE(invite_id uuid, invite_token text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id uuid;
  v_token text;
  v_hash text;
  v_expires timestamptz;
BEGIN
  IF NOT public.has_company_admin_access(p_company_id) THEN RAISE EXCEPTION 'Invite unavailable'; END IF;
  IF p_role NOT IN ('admin', 'manager', 'employee') OR p_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RAISE EXCEPTION 'Invalid invite'; END IF;
  IF p_expires_at <= now() OR p_expires_at > now() + interval '7 days' THEN RAISE EXCEPTION 'Invalid expiry'; END IF;
  IF p_unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.company_units u WHERE u.id = p_unit_id AND u.company_id = p_company_id) THEN RAISE EXCEPTION 'Invalid unit'; END IF;
  v_token := encode(gen_random_bytes(32), 'hex');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires := p_expires_at;
  INSERT INTO public.organization_invites(company_id, unit_id, email, role, token_hash, expires_at, created_by)
  VALUES (p_company_id, p_unit_id, lower(trim(p_email)), p_role, v_hash, v_expires, auth.uid())
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, v_token, v_expires;
END;
$$;
CREATE OR REPLACE FUNCTION public.accept_company_invite(p_token text)
RETURNS public.company_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_invite public.organization_invites;
  v_email text;
  v_member public.company_members;
BEGIN
  v_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  IF auth.uid() IS NULL OR length(p_token) < 32 OR v_email = '' THEN RAISE EXCEPTION 'Invite unavailable'; END IF;
  UPDATE public.organization_invites
  SET accepted_at = now(), accepted_by = auth.uid()
  WHERE token_hash = encode(digest(p_token, 'sha256'), 'hex')
    AND accepted_at IS NULL
    AND expires_at > now()
    AND lower(email) = v_email
  RETURNING * INTO v_invite;
  IF v_invite.id IS NULL THEN RAISE EXCEPTION 'Invite unavailable'; END IF;
  INSERT INTO public.company_members(company_id, unit_id, user_id, role)
  VALUES (v_invite.company_id, v_invite.unit_id, auth.uid(), v_invite.role)
  ON CONFLICT (company_id, user_id) DO UPDATE SET unit_id = EXCLUDED.unit_id, role = EXCLUDED.role
  RETURNING * INTO v_member;
  RETURN v_member;
END;
$$;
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
  VALUES (p_company_id, 'shift_updated', 'organization_module', v_module.id, jsonb_build_object('module_key', p_module_key, 'enabled', p_enabled));
  RETURN v_module;
END;
$$;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_select_own ON public.platform_admins;
CREATE POLICY platform_admins_select_own ON public.platform_admins FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS organization_modules_select_member ON public.organization_modules;
CREATE POLICY organization_modules_select_member ON public.organization_modules FOR SELECT TO authenticated USING (public.has_company_access(company_id, NULL, false));
DROP POLICY IF EXISTS organization_modules_update_admin ON public.organization_modules;
CREATE POLICY organization_modules_update_admin ON public.organization_modules FOR UPDATE TO authenticated USING (public.has_company_admin_access(company_id)) WITH CHECK (public.has_company_admin_access(company_id));
DROP POLICY IF EXISTS organization_invites_select_admin ON public.organization_invites;
CREATE POLICY organization_invites_select_admin ON public.organization_invites FOR SELECT TO authenticated USING (public.has_company_admin_access(company_id));
DROP POLICY IF EXISTS organization_invites_insert_admin ON public.organization_invites;
CREATE POLICY organization_invites_insert_admin ON public.organization_invites FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS organization_invites_update_none ON public.organization_invites;
CREATE POLICY organization_invites_update_none ON public.organization_invites FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS organization_invites_delete_admin ON public.organization_invites;
CREATE POLICY organization_invites_delete_admin ON public.organization_invites FOR DELETE TO authenticated USING (public.has_company_admin_access(company_id));
REVOKE ALL ON FUNCTION public.has_company_admin_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_company_admin_access(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
REVOKE ALL ON FUNCTION public.create_company_invite(uuid, text, text, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_company_invite(uuid, text, text, uuid, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.accept_company_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_company_invite(text) TO authenticated;
REVOKE ALL ON FUNCTION public.set_company_module(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_company_module(uuid, text, boolean) TO authenticated;