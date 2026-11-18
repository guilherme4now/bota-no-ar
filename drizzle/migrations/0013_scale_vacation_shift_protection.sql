CREATE FUNCTION public.guard_shift_vacation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE tz text;BEGIN
 IF NEW.status='cancelled' THEN RETURN NEW;END IF;
 PERFORM 1 FROM public.company_units WHERE id=NEW.unit_id AND company_id=NEW.company_id FOR UPDATE;
 SELECT timezone INTO tz FROM public.company_units WHERE id=NEW.unit_id;
 IF EXISTS(SELECT 1 FROM public.scale_vacations v WHERE v.employee_id=NEW.employee_id AND v.status='approved' AND NEW.starts_at<((v.end_date+1)::timestamp AT TIME ZONE tz) AND NEW.ends_at>(v.start_date::timestamp AT TIME ZONE tz)) THEN RAISE EXCEPTION 'Vacation conflict';END IF;
 RETURN NEW;END;$$;
CREATE TRIGGER guard_shift_vacation BEFORE INSERT OR UPDATE ON public.scale_shifts FOR EACH ROW EXECUTE FUNCTION public.guard_shift_vacation();
DO $$ DECLARE definition text;BEGIN
 definition=pg_get_functiondef('public.guard_scale_vacation()'::regprocedure);
 definition=replace(definition,'AND active) THEN','AND (active OR TG_OP=''UPDATE'')) THEN');
 definition=replace(definition,'NEW.version=OLD.version+1;','NEW.created_at=OLD.created_at;NEW.version=OLD.version+1;');
 EXECUTE definition;
END;$$;