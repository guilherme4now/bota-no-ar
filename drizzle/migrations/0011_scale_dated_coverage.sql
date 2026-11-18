CREATE FUNCTION public.scale_effective_setup(p_setup jsonb,p_start date) RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT jsonb_set(p_setup,'{coverage}',coalesce((SELECT jsonb_agg(CASE WHEN coalesce((special->>'closed')::boolean,false) THEN cov||jsonb_build_object('minimum',0,'ideal',0) WHEN special IS NOT NULL THEN cov||jsonb_build_object('minimum',override->'minimum','ideal',override->'ideal') ELSE cov END) FROM jsonb_array_elements(p_setup->'coverage') cov LEFT JOIN LATERAL (SELECT value special FROM jsonb_array_elements(coalesce(p_setup->'special_dates','[]'::jsonb)) WHERE value->>'date'=(p_start+(cov->>'day')::integer)::text LIMIT 1) d ON true LEFT JOIN LATERAL (SELECT value override FROM jsonb_array_elements(coalesce(special->'coverage','[]'::jsonb)) WHERE value->>'shift_id'=cov->>'shift_id' LIMIT 1) o ON true),'[]'::jsonb)) $$;
CREATE OR REPLACE FUNCTION public.guard_scale_week() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE setup jsonb;tz text;r jsonb;s jsonb;e jsonb;cov jsonb;actual integer;weekly integer;local_start timestamp;local_end timestamp;BEGIN
 IF TG_OP='DELETE' THEN IF OLD.status='published' THEN RAISE EXCEPTION 'Published plan immutable'; END IF;RETURN OLD;END IF;
 IF TG_OP='UPDATE' AND OLD.status='published' THEN RAISE EXCEPTION 'Published plan immutable'; END IF;
 SELECT answers INTO setup FROM public.scale_setup_configs WHERE unit_id=NEW.unit_id AND company_id=NEW.company_id;
 SELECT timezone INTO tz FROM public.company_units WHERE id=NEW.unit_id AND company_id=NEW.company_id;
 NEW.timezone_snapshot=tz;
 IF NEW.status<>'published' THEN RETURN NEW; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.assignments) LOOP
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(setup->'special_dates','[]'::jsonb)) d WHERE d->>'date'=r->>'date' AND coalesce((d->>'closed')::boolean,false)) THEN RAISE EXCEPTION 'Closed date';END IF;
 END LOOP;
 setup=public.scale_effective_setup(setup,NEW.period_start);
 IF jsonb_array_length(setup->'coverage')<>jsonb_array_length(setup->'operating_days')*jsonb_array_length(setup->'shifts') THEN RAISE EXCEPTION 'Incomplete coverage'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(NEW.assignments) LOOP
 SELECT value INTO s FROM jsonb_array_elements(setup->'shifts') WHERE value->>'id'=r->>'shift_id';
 IF s IS NULL OR NOT (setup->'employee_ids') ? (r->>'employee_id') OR NOT (setup->'employee_shifts'->(r->>'employee_id')) ? (r->>'shift_id') THEN RAISE EXCEPTION 'Invalid assignment'; END IF;
 local_start=(r->>'date')::date+(s->>'start')::time;local_end=(r->>'date')::date+(s->>'end')::time;
 IF (s->>'end')::time<=(s->>'start')::time THEN local_end=local_end+interval '1 day'; END IF;
 IF (r->>'starts_at')::timestamptz<>local_start AT TIME ZONE tz OR (r->>'ends_at')::timestamptz<>local_end AT TIME ZONE tz OR (r->>'break_minutes')::integer<>(s->>'pause')::integer THEN RAISE EXCEPTION 'Shift mismatch'; END IF;
 IF extract(epoch FROM ((r->>'ends_at')::timestamptz-(r->>'starts_at')::timestamptz))/60-(r->>'break_minutes')::integer>(setup->>'daily_minutes')::integer THEN RAISE EXCEPTION 'Daily limit'; END IF;
 IF EXISTS(SELECT 1 FROM public.scale_shift_requests a WHERE a.requester_employee_id=(r->>'employee_id')::uuid AND a.status='approved' AND a.request_type IN ('time_off','unavailability') AND a.requested_starts_at<(r->>'ends_at')::timestamptz AND a.requested_ends_at>(r->>'starts_at')::timestamptz) THEN RAISE EXCEPTION 'Approved absence'; END IF;
 END LOOP;
 FOR e IN SELECT value FROM jsonb_array_elements(setup->'employee_ids') LOOP
 IF EXISTS(SELECT 1 FROM public.scale_employees WHERE id=(e#>>'{}')::uuid AND active) THEN
 SELECT count(*),sum(extract(epoch FROM ((value->>'ends_at')::timestamptz-(value->>'starts_at')::timestamptz))/60-(value->>'break_minutes')::integer) INTO actual,weekly FROM jsonb_array_elements(NEW.assignments) WHERE value->>'employee_id'=e#>>'{}';
 IF actual<>5 OR weekly>(setup->>'weekly_minutes')::integer OR (SELECT count(DISTINCT value->>'date') FROM jsonb_array_elements(NEW.assignments) WHERE value->>'employee_id'=e#>>'{}')<>5 THEN RAISE EXCEPTION 'Invalid 5x2 week'; END IF;
 END IF;END LOOP;
 FOR cov IN SELECT value FROM jsonb_array_elements(setup->'coverage') LOOP
 IF cov->>'minimum' IS NULL OR cov->>'ideal' IS NULL THEN RAISE EXCEPTION 'Incomplete dated coverage';END IF;
 SELECT count(*) INTO actual FROM jsonb_array_elements(NEW.assignments) WHERE value->>'date'=(NEW.period_start+(cov->>'day')::integer)::text AND value->>'shift_id'=cov->>'shift_id';
 IF actual<(cov->>'minimum')::integer THEN RAISE EXCEPTION 'Minimum coverage not met'; END IF;END LOOP;
 RETURN NEW;END;$$;