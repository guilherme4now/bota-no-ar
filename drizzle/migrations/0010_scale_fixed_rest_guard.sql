CREATE FUNCTION public.guard_scale_fixed_rest() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE setup jsonb; mode text; employee jsonb; fixed jsonb; assignment jsonb; required integer;
BEGIN
 IF NEW.status <> 'published' THEN RETURN NEW; END IF;
 SELECT answers INTO setup FROM public.scale_setup_configs WHERE company_id=NEW.company_id AND unit_id=NEW.unit_id;
 mode=setup->>'rest_mode';
 IF mode NOT IN ('fixed','mixed') THEN RETURN NEW; END IF;
 required=CASE WHEN mode='fixed' THEN 2 ELSE 1 END;
 FOR employee IN SELECT value FROM jsonb_array_elements(setup->'employee_ids') LOOP
  IF EXISTS(SELECT 1 FROM public.scale_employees WHERE id=(employee#>>'{}')::uuid AND company_id=NEW.company_id AND unit_id=NEW.unit_id AND active) THEN
   fixed=coalesce(setup->'fixed_rest_days'->(employee#>>'{}'),'[]'::jsonb);
   IF jsonb_typeof(fixed)<>'array' OR jsonb_array_length(fixed)<>required THEN RAISE EXCEPTION 'Fixed rest days need approval'; END IF;
   IF (SELECT count(DISTINCT value) FROM jsonb_array_elements(fixed))<>required OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(fixed) d WHERE d::integer<0 OR d::integer>6) THEN RAISE EXCEPTION 'Invalid fixed rest days'; END IF;
   FOR assignment IN SELECT value FROM jsonb_array_elements(NEW.assignments) WHERE value->>'employee_id'=employee#>>'{}' LOOP
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(fixed) d WHERE d::integer=((extract(isodow FROM (assignment->>'date')::date)::integer+6)%7)) THEN RAISE EXCEPTION 'Approved fixed rest not respected'; END IF;
   END LOOP;
  END IF;
 END LOOP;
 RETURN NEW;
END;$$;
CREATE TRIGGER guard_scale_fixed_rest BEFORE INSERT OR UPDATE ON public.scale_weekly_plans FOR EACH ROW EXECUTE FUNCTION public.guard_scale_fixed_rest();