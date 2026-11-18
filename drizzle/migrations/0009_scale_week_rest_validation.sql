CREATE FUNCTION public.guard_scale_week_rest() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE rules public.scale_rules;setup jsonb;tz text;r jsonb;o jsonb;a public.scale_employee_availability;day integer;v_start timestamp;v_end timestamp;gap numeric;net numeric;BEGIN
 IF NEW.status<>'published' THEN RETURN NEW;END IF;
 SELECT * INTO rules FROM public.scale_rules WHERE unit_id=NEW.unit_id AND company_id=NEW.company_id AND is_current LIMIT 1;
 SELECT answers INTO setup FROM public.scale_setup_configs WHERE unit_id=NEW.unit_id;
 SELECT timezone INTO tz FROM public.company_units WHERE id=NEW.unit_id;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.assignments) LOOP
 net=extract(epoch FROM ((r->>'ends_at')::timestamptz-(r->>'starts_at')::timestamptz))/60-(r->>'break_minutes')::integer;
 IF net>least((setup->>'daily_minutes')::integer,coalesce(rules.daily_max_minutes,(setup->>'daily_minutes')::integer)) OR (net+(r->>'break_minutes')::integer>360 AND (r->>'break_minutes')::integer<coalesce(rules.min_intrajourney_break_minutes,60)) THEN RAISE EXCEPTION 'Daily limit or break';END IF;
 FOR o IN SELECT value FROM jsonb_array_elements(NEW.assignments) WHERE value->>'employee_id'=r->>'employee_id' AND (value->>'starts_at')::timestamptz>(r->>'starts_at')::timestamptz LOOP
 gap=extract(epoch FROM ((o->>'starts_at')::timestamptz-(r->>'ends_at')::timestamptz))/60;
 IF gap<coalesce(rules.min_rest_minutes,660) THEN RAISE EXCEPTION 'Insufficient rest'; END IF;END LOOP;
 IF EXISTS(SELECT 1 FROM public.scale_shifts s WHERE s.employee_id=(r->>'employee_id')::uuid AND s.status<>'cancelled' AND s.plan_id IS DISTINCT FROM NEW.id AND s.starts_at<(r->>'ends_at')::timestamptz+make_interval(mins=>coalesce(rules.min_rest_minutes,660)) AND s.ends_at>(r->>'starts_at')::timestamptz-make_interval(mins=>coalesce(rules.min_rest_minutes,660))) THEN RAISE EXCEPTION 'Adjacent shift conflict';END IF;
 v_start=(r->>'starts_at')::timestamptz AT TIME ZONE tz;v_end=(r->>'ends_at')::timestamptz AT TIME ZONE tz;day=extract(dow FROM v_start);
 FOR a IN SELECT * FROM public.scale_employee_availability WHERE employee_id=(r->>'employee_id')::uuid AND day_of_week=day LOOP
 IF a.start_time!~'^([01][0-9]|2[0-3]):[0-5][0-9]' OR a.end_time!~'^([01][0-9]|2[0-3]):[0-5][0-9]' THEN RAISE EXCEPTION 'Invalid availability';END IF;
 IF NOT a.is_available AND v_start::time<a.end_time::time AND a.start_time::time<v_end::time THEN RAISE EXCEPTION 'Unavailable employee';END IF;
 IF a.is_available AND (v_start::time<a.start_time::time OR v_end::time>a.end_time::time) THEN RAISE EXCEPTION 'Outside availability';END IF;END LOOP;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.assignments) x GROUP BY x->>'employee_id' HAVING sum(extract(epoch FROM ((x->>'ends_at')::timestamptz-(x->>'starts_at')::timestamptz))/60-(x->>'break_minutes')::integer)>least((setup->>'weekly_minutes')::integer,coalesce(rules.weekly_max_minutes,(setup->>'weekly_minutes')::integer))) THEN RAISE EXCEPTION 'Weekly limit';END IF;
 RETURN NEW;END;$$;
CREATE TRIGGER guard_scale_week_rest BEFORE INSERT OR UPDATE ON public.scale_weekly_plans FOR EACH ROW EXECUTE FUNCTION public.guard_scale_week_rest();