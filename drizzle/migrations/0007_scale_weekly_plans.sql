CREATE TABLE public.scale_weekly_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,
 period_start date NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),assignments jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(assignments)='array'),summary jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(summary)='object'),setup_version integer NOT NULL,version integer NOT NULL DEFAULT 1,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz,published_at timestamptz,
 CHECK(extract(isodow FROM period_start)=1)
);
GRANT SELECT ON public.scale_weekly_plans TO authenticated;
GRANT ALL ON public.scale_weekly_plans TO service_role;
ALTER TABLE public.scale_weekly_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY weekly_plans_manager_read ON public.scale_weekly_plans FOR SELECT TO authenticated USING(public.has_company_access(company_id,unit_id,true));
CREATE INDEX scale_weekly_plans_scope_idx ON public.scale_weekly_plans(company_id,unit_id,period_start);
ALTER TABLE public.scale_shifts ADD COLUMN plan_id uuid REFERENCES public.scale_weekly_plans(id) ON DELETE RESTRICT;
ALTER TABLE public.scale_shifts ADD COLUMN sector_name text;
ALTER TABLE public.scale_shifts ADD COLUMN shift_name text;
CREATE INDEX scale_shifts_plan_idx ON public.scale_shifts(plan_id);
CREATE FUNCTION public.protect_published_plan_shifts() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN IF OLD.plan_id IS NOT NULL AND OLD.status='published' THEN RAISE EXCEPTION 'Published plan shifts are immutable'; END IF; IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END; $$;
CREATE TRIGGER protect_published_plan_shifts BEFORE UPDATE OR DELETE ON public.scale_shifts FOR EACH ROW EXECUTE FUNCTION public.protect_published_plan_shifts();
CREATE FUNCTION public.commit_scale_week(p_company uuid,p_unit uuid,p_actor uuid,p_start date,p_assignments jsonb,p_summary jsonb,p_setup_version integer,p_plan uuid,p_version integer,p_publish boolean) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_id uuid;v_plan public.scale_weekly_plans;v_setup public.scale_setup_configs;v_row jsonb;v_shift jsonb;v_publication uuid;BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_members m WHERE m.company_id=p_company AND m.user_id=p_actor AND m.role IN ('owner','admin','manager') AND (m.unit_id IS NULL OR m.unit_id=p_unit)) OR NOT EXISTS(SELECT 1 FROM public.company_units u WHERE u.id=p_unit AND u.company_id=p_company) THEN RAISE EXCEPTION 'Manager required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_unit::text));
 SELECT * INTO v_setup FROM public.scale_setup_configs WHERE unit_id=p_unit AND company_id=p_company FOR SHARE;
 IF v_setup.id IS NULL OR v_setup.version<>p_setup_version OR v_setup.status<>'completed' THEN RAISE EXCEPTION 'Configuration changed'; END IF;
 IF p_plan IS NOT NULL THEN SELECT * INTO v_plan FROM public.scale_weekly_plans WHERE id=p_plan AND company_id=p_company AND unit_id=p_unit FOR UPDATE;IF v_plan.id IS NULL OR v_plan.status<>'draft' OR v_plan.version<>p_version THEN RAISE EXCEPTION 'Proposal changed'; END IF;END IF;
 IF extract(isodow FROM p_start)<>1 OR jsonb_typeof(p_assignments)<>'array' OR jsonb_array_length(p_assignments)>280 THEN RAISE EXCEPTION 'Invalid week'; END IF;
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_assignments) LOOP
 IF NOT EXISTS(SELECT 1 FROM public.scale_employees e WHERE e.id=(v_row->>'employee_id')::uuid AND e.company_id=p_company AND e.unit_id=p_unit AND e.active) OR (v_row->>'date')::date<p_start OR (v_row->>'date')::date>p_start+6 THEN RAISE EXCEPTION 'Invalid employee or date'; END IF;
 END LOOP;
 IF p_publish AND (jsonb_array_length(p_summary->'issues')<>0 OR jsonb_array_length(p_assignments)=0) THEN RAISE EXCEPTION 'Resolve conflicts before publishing'; END IF;
 IF EXISTS(SELECT 1 FROM public.scale_weekly_plans WHERE unit_id=p_unit AND period_start=p_start AND status='published') THEN RAISE EXCEPTION 'This week is already published'; END IF;
 IF p_plan IS NULL THEN INSERT INTO public.scale_weekly_plans(company_id,unit_id,period_start,assignments,summary,setup_version,created_by) VALUES(p_company,p_unit,p_start,p_assignments,p_summary,p_setup_version,p_actor) RETURNING id INTO v_id;
 ELSE v_id=p_plan;UPDATE public.scale_weekly_plans SET assignments=p_assignments,summary=p_summary,setup_version=p_setup_version,version=version+1,updated_at=now() WHERE id=v_id;END IF;
 IF p_publish THEN
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_assignments) LOOP
 SELECT value INTO v_shift FROM jsonb_array_elements(v_setup.answers->'shifts') WHERE value->>'id'=v_row->>'shift_id';
 IF EXISTS(SELECT 1 FROM public.scale_shifts s WHERE s.employee_id=(v_row->>'employee_id')::uuid AND s.status<>'cancelled' AND s.starts_at<(v_row->>'ends_at')::timestamptz AND s.ends_at>(v_row->>'starts_at')::timestamptz) THEN RAISE EXCEPTION 'Conflicting shift'; END IF;
 INSERT INTO public.scale_shifts(company_id,unit_id,employee_id,starts_at,ends_at,break_minutes,status,created_by,plan_id,sector_name,shift_name) VALUES(p_company,p_unit,(v_row->>'employee_id')::uuid,(v_row->>'starts_at')::timestamptz,(v_row->>'ends_at')::timestamptz,(v_row->>'break_minutes')::integer,'published',p_actor,v_id,v_shift->>'sector',v_shift->>'name');
 END LOOP;
 INSERT INTO public.scale_publications(company_id,unit_id,period_start,period_end,published_by) VALUES(p_company,p_unit,p_start,p_start+6,p_actor) ON CONFLICT(unit_id,period_start,period_end) DO UPDATE SET published_by=EXCLUDED.published_by,published_at=now() RETURNING id INTO v_publication;
 INSERT INTO public.scale_schedule_versions(company_id,unit_id,publication_id,version_label,shift_snapshot,rules_snapshot,period_start,period_end,published_by) VALUES(p_company,p_unit,v_publication,'Escala 5x2 '||p_start,p_assignments,v_setup.answers,p_start,p_start+6,p_actor);
 UPDATE public.scale_weekly_plans SET status='published',published_at=now() WHERE id=v_id;
 END IF;RETURN v_id;END;$$;
REVOKE ALL ON FUNCTION public.commit_scale_week(uuid,uuid,uuid,date,jsonb,jsonb,integer,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_scale_week(uuid,uuid,uuid,date,jsonb,jsonb,integer,uuid,integer,boolean) TO service_role;