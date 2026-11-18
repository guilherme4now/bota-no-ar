CREATE TABLE public.scale_setup_configs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE UNIQUE,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','completed')),
 step integer NOT NULL DEFAULT 0 CHECK(step BETWEEN 0 AND 10),
 answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(answers)='object'),
 updated_by uuid NOT NULL DEFAULT auth.uid(), version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
GRANT SELECT,INSERT,UPDATE ON public.scale_setup_configs TO authenticated;
GRANT ALL ON public.scale_setup_configs TO service_role;
ALTER TABLE public.scale_setup_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY setup_read ON public.scale_setup_configs FOR SELECT TO authenticated USING(public.has_company_access(company_id,unit_id,true));
CREATE POLICY setup_insert ON public.scale_setup_configs FOR INSERT TO authenticated WITH CHECK(public.has_company_access(company_id,unit_id,true) AND updated_by=auth.uid() AND EXISTS(SELECT 1 FROM public.company_units u WHERE u.id=unit_id AND u.company_id=company_id));
CREATE POLICY setup_update ON public.scale_setup_configs FOR UPDATE TO authenticated USING(public.has_company_access(company_id,unit_id,true)) WITH CHECK(public.has_company_access(company_id,unit_id,true) AND updated_by=auth.uid() AND EXISTS(SELECT 1 FROM public.company_units u WHERE u.id=unit_id AND u.company_id=company_id));
CREATE INDEX scale_setup_company_idx ON public.scale_setup_configs(company_id);
CREATE TABLE public.scale_setup_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 unit_id uuid NOT NULL REFERENCES public.company_units(id) ON DELETE CASCADE, actor_id uuid NOT NULL,
 old_value jsonb, new_value jsonb NOT NULL, source text NOT NULL DEFAULT 'guided_setup' CHECK(source='guided_setup'), created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.scale_setup_audit TO authenticated;
GRANT ALL ON public.scale_setup_audit TO service_role;
ALTER TABLE public.scale_setup_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY setup_audit_read ON public.scale_setup_audit FOR SELECT TO authenticated USING(public.has_company_access(company_id,unit_id,true));
CREATE INDEX scale_setup_audit_unit_idx ON public.scale_setup_audit(unit_id,created_at);
CREATE FUNCTION public.audit_scale_setup() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 NEW.updated_at=now(); NEW.updated_by=auth.uid();
 IF TG_OP='UPDATE' THEN NEW.version=OLD.version+1; END IF;
 INSERT INTO public.scale_setup_audit(company_id,unit_id,actor_id,old_value,new_value) VALUES(NEW.company_id,NEW.unit_id,auth.uid(),CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,to_jsonb(NEW));
 RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.audit_scale_setup() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER scale_setup_audit_trigger BEFORE INSERT OR UPDATE ON public.scale_setup_configs FOR EACH ROW EXECUTE FUNCTION public.audit_scale_setup();