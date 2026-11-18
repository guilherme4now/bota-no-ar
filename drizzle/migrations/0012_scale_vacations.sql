CREATE TABLE public.scale_vacations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE,employee_id uuid NOT NULL REFERENCES public.scale_employees(id) ON DELETE CASCADE,start_date date NOT NULL,end_date date NOT NULL,note text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','cancelled')),version integer NOT NULL DEFAULT 1,approved_by uuid,cancelled_by uuid,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz,CHECK(end_date>=start_date AND end_date-start_date<366),CHECK(length(note)<=500));
GRANT SELECT,INSERT,UPDATE ON public.scale_vacations TO authenticated;GRANT ALL ON public.scale_vacations TO service_role;
ALTER TABLE public.scale_vacations ENABLE ROW LEVEL SECURITY;
CREATE POLICY vacations_read ON public.scale_vacations FOR SELECT TO authenticated USING(public.has_company_access(company_id,unit_id,true) OR EXISTS(SELECT 1 FROM public.scale_employees e WHERE e.id=employee_id AND e.user_id=auth.uid()));
CREATE POLICY vacations_insert ON public.scale_vacations FOR INSERT TO authenticated WITH CHECK(public.has_company_access(company_id,unit_id,true));
CREATE POLICY vacations_update ON public.scale_vacations FOR UPDATE TO authenticated USING(public.has_company_access(company_id,unit_id,true)) WITH CHECK(public.has_company_access(company_id,unit_id,true));
CREATE INDEX vacations_employee_dates_idx ON public.scale_vacations(employee_id,start_date,end_date);CREATE INDEX vacations_unit_idx ON public.scale_vacations(unit_id,company_id,status);
CREATE FUNCTION public.guard_scale_vacation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE tz text;BEGIN
 PERFORM 1 FROM public.company_units WHERE id=NEW.unit_id AND company_id=NEW.company_id FOR UPDATE;
 SELECT timezone INTO tz FROM public.company_units WHERE id=NEW.unit_id AND company_id=NEW.company_id;
 IF tz IS NULL OR NOT EXISTS(SELECT 1 FROM public.scale_employees WHERE id=NEW.employee_id AND unit_id=NEW.unit_id AND company_id=NEW.company_id AND active) THEN RAISE EXCEPTION 'Invalid employee';END IF;
 IF TG_OP='UPDATE' THEN
 IF OLD.status<>'approved' OR NEW.status<>'cancelled' OR NEW.employee_id<>OLD.employee_id OR NEW.company_id<>OLD.company_id OR NEW.unit_id<>OLD.unit_id OR NEW.start_date<>OLD.start_date OR NEW.end_date<>OLD.end_date OR NEW.note<>OLD.note OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN RAISE EXCEPTION 'Only cancellation allowed';END IF;
 NEW.version=OLD.version+1;NEW.approved_by=OLD.approved_by;NEW.cancelled_by=auth.uid();
 ELSE
 IF NEW.status<>'approved' THEN RAISE EXCEPTION 'Invalid vacation status';END IF;
 NEW.approved_by=auth.uid();NEW.cancelled_by=NULL;NEW.version=1;
 END IF;
 IF NEW.status='approved' THEN
 IF EXISTS(SELECT 1 FROM public.scale_vacations WHERE employee_id=NEW.employee_id AND status='approved' AND id<>NEW.id AND start_date<=NEW.end_date AND end_date>=NEW.start_date) THEN RAISE EXCEPTION 'Overlapping vacation';END IF;
 IF EXISTS(SELECT 1 FROM public.scale_shifts WHERE employee_id=NEW.employee_id AND status='published' AND starts_at<((NEW.end_date+1)::timestamp AT TIME ZONE tz) AND ends_at>(NEW.start_date::timestamp AT TIME ZONE tz)) THEN RAISE EXCEPTION 'Published shift conflict';END IF;
 END IF;
 NEW.updated_at=now();RETURN NEW;END;$$;
CREATE TRIGGER guard_scale_vacation BEFORE INSERT OR UPDATE ON public.scale_vacations FOR EACH ROW EXECUTE FUNCTION public.guard_scale_vacation();
CREATE FUNCTION public.scale_vacation_workdays(p_employee uuid,p_start date,p_setup jsonb) RETURNS integer LANGUAGE sql STABLE SET search_path=public AS $$ SELECT least(5,count(*)::integer) FROM generate_series(0,6) d WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_setup->'operating_days') x WHERE x::integer=d) AND NOT EXISTS(SELECT 1 FROM public.scale_vacations v WHERE v.employee_id=p_employee AND v.status='approved' AND v.start_date<=p_start+d AND v.end_date>=p_start+d) $$;
CREATE FUNCTION public.guard_scale_week_vacations() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE tz text;r jsonb;BEGIN
 IF NEW.status<>'published' THEN RETURN NEW;END IF;
 PERFORM 1 FROM public.company_units WHERE id=NEW.unit_id AND company_id=NEW.company_id FOR UPDATE;
 SELECT timezone INTO tz FROM public.company_units WHERE id=NEW.unit_id;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.assignments) LOOP
 IF EXISTS(SELECT 1 FROM public.scale_vacations v WHERE v.employee_id=(r->>'employee_id')::uuid AND v.status='approved' AND (r->>'starts_at')::timestamptz<((v.end_date+1)::timestamp AT TIME ZONE tz) AND (r->>'ends_at')::timestamptz>(v.start_date::timestamp AT TIME ZONE tz)) THEN RAISE EXCEPTION 'Vacation conflict';END IF;
 END LOOP;RETURN NEW;END;$$;
CREATE TRIGGER a_guard_scale_week_vacations BEFORE INSERT OR UPDATE ON public.scale_weekly_plans FOR EACH ROW EXECUTE FUNCTION public.guard_scale_week_vacations();
DO $$ DECLARE definition text;BEGIN
 definition=pg_get_functiondef('public.guard_scale_week()'::regprocedure);
 IF position('actual<>5' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected weekly guard';END IF;
 definition=replace(definition,'actual<>5','actual<>public.scale_vacation_workdays((e#>>''{}'')::uuid,NEW.period_start,setup)');
 definition=replace(definition,')<>5 THEN RAISE',')<>public.scale_vacation_workdays((e#>>''{}'')::uuid,NEW.period_start,setup) THEN RAISE');
 EXECUTE definition;
END;$$;