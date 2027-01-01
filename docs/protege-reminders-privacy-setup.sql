-- Reference for Lovable only. Apply after protege-sos-setup.sql in the Atentaí project.
BEGIN;
CREATE TABLE IF NOT EXISTS public.protege_reminder_consents (
  user_id uuid PRIMARY KEY,
  phone_fingerprint text NOT NULL CHECK (phone_fingerprint ~ '^[0-9a-f]{64}$'),
  consented_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.protege_reminder_dispatches (
  user_id uuid NOT NULL,
  day date NOT NULL,
  status text NOT NULL CHECK (status IN ('reserved','accepted','rejected','unconfirmed')),
  PRIMARY KEY(user_id, day)
);
ALTER TABLE public.protege_reminder_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.protege_reminder_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protege_reminder_consents, public.protege_reminder_dispatches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.protege_reminder_consents, public.protege_reminder_dispatches TO service_role;
CREATE OR REPLACE FUNCTION public.claim_protege_reminder(p_user_id uuid,p_day date,p_phone_fingerprint text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF p_day IS DISTINCT FROM (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RETURN false; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-reminder:'||p_user_id::text,0));
  IF NOT EXISTS (SELECT 1 FROM public.protege_reminder_consents WHERE user_id=p_user_id AND phone_fingerprint=p_phone_fingerprint) THEN RETURN false; END IF;
  INSERT INTO public.protege_reminder_dispatches(user_id,day,status) VALUES(p_user_id,p_day,'reserved')
    ON CONFLICT(user_id,day) DO NOTHING;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_protege_reminder(uuid,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_protege_reminder(uuid,date,text) TO service_role;

-- Extension: check-ins, Antigolpe and one-off breach queries, no content stored.
CREATE TABLE IF NOT EXISTS public.protege_checkin_runtime (id integer PRIMARY KEY CHECK(id=1),last_run_at timestamptz NOT NULL);
ALTER TABLE public.protege_checkin_runtime ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protege_checkin_runtime FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.protege_checkin_runtime TO service_role;
CREATE TABLE IF NOT EXISTS public.protege_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  contact_id uuid NOT NULL,
  phone_hash text NOT NULL CHECK (phone_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('waiting','arrived','cancelled','reserved','accepted','rejected','unconfirmed','expired'))
);
CREATE UNIQUE INDEX IF NOT EXISTS protege_checkins_active ON public.protege_checkins(user_id) WHERE status='waiting';
CREATE INDEX IF NOT EXISTS protege_checkins_due ON public.protege_checkins(due_at) WHERE status='waiting';
CREATE INDEX IF NOT EXISTS protege_checkins_owner ON public.protege_checkins(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.protege_antiscam_dispatches (
 user_id uuid NOT NULL, fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL CHECK(status IN ('reserved','accepted','rejected','unconfirmed')),
 PRIMARY KEY(user_id,fingerprint)
);
CREATE INDEX IF NOT EXISTS protege_antiscam_owner_time ON public.protege_antiscam_dispatches(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.protege_breach_checks (
 user_id uuid NOT NULL, day date NOT NULL, PRIMARY KEY(user_id,day)
);
ALTER TABLE public.protege_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.protege_antiscam_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.protege_breach_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protege_checkins,public.protege_antiscam_dispatches,public.protege_breach_checks FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.protege_checkins,public.protege_antiscam_dispatches,public.protege_breach_checks TO service_role;
CREATE OR REPLACE FUNCTION public.start_protege_checkin(p_user_id uuid,p_contact_id uuid,p_phone_hash text,p_minutes integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE created_row public.protege_checkins%ROWTYPE;
BEGIN
 IF p_user_id IS NULL OR p_contact_id IS NULL OR p_phone_hash IS NULL OR p_minutes IS NULL OR p_minutes NOT IN (15,30,60,120,240,480) THEN RETURN NULL; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-checkin:'||p_user_id::text,0));
 IF EXISTS(SELECT 1 FROM public.protege_checkins WHERE user_id=p_user_id AND status IN ('waiting','reserved') AND created_at>now()-interval '24 hours')
 OR (SELECT count(*) FROM public.protege_checkins WHERE user_id=p_user_id AND created_at>now()-interval '24 hours')>=6 THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.protege_profiles WHERE user_id=p_user_id) THEN RETURN NULL; END IF;
 INSERT INTO public.protege_checkins(user_id,contact_id,phone_hash,due_at,status) VALUES(p_user_id,p_contact_id,p_phone_hash,now()+p_minutes*interval '1 minute','waiting') RETURNING * INTO created_row;
 RETURN to_jsonb(created_row);
END;
$$;
REVOKE ALL ON FUNCTION public.start_protege_checkin(uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.start_protege_checkin(uuid,uuid,text,integer) TO service_role;
CREATE OR REPLACE FUNCTION public.claim_protege_antiscam(p_user_id uuid,p_fingerprint text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF p_user_id IS NULL OR p_fingerprint IS NULL THEN RETURN false; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-antiscam:'||p_user_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.protege_profiles WHERE user_id=p_user_id AND state->>'antiscamPhone' IS NOT NULL) THEN RETURN false; END IF;
 IF (SELECT count(*) FROM public.protege_antiscam_dispatches WHERE user_id=p_user_id AND created_at>now()-interval '1 hour')>=10 OR
 (SELECT count(*) FROM public.protege_antiscam_dispatches WHERE user_id=p_user_id AND created_at>now()-interval '24 hours')>=20 THEN RETURN false; END IF;
 INSERT INTO public.protege_antiscam_dispatches(user_id,fingerprint,status) VALUES(p_user_id,p_fingerprint,'reserved') ON CONFLICT DO NOTHING;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_protege_antiscam(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_protege_antiscam(uuid,text) TO service_role;
CREATE OR REPLACE FUNCTION public.claim_protege_breach(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF p_user_id IS NULL THEN RETURN false; END IF;
 INSERT INTO public.protege_breach_checks(user_id,day) VALUES(p_user_id,(now() AT TIME ZONE 'America/Sao_Paulo')::date) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_protege_breach(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_protege_breach(uuid) TO service_role;

-- Optional WhatsApp registration pilot; no direct client access.
CREATE TABLE IF NOT EXISTS public.protege_whatsapp_drafts (
 user_id uuid PRIMARY KEY,
 profile_version integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('asset','contact')),
 payload jsonb NOT NULL,
 code text NOT NULL CHECK(code ~ '^[0-9]{6}$'),
 expires_at timestamptz NOT NULL
);
ALTER TABLE public.protege_whatsapp_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protege_whatsapp_drafts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.protege_whatsapp_drafts TO service_role;
CREATE OR REPLACE FUNCTION public.stage_protege_whatsapp_draft(p_user_id uuid,p_phone text,p_version integer,p_kind text,p_payload jsonb,p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-antiscam:'||p_user_id::text,0));
 PERFORM 1 FROM public.protege_profiles WHERE user_id=p_user_id AND version=p_version AND state->>'antiscamPhone'=p_phone AND state->>'registrationPhone'=p_phone FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.protege_whatsapp_drafts(user_id,profile_version,kind,payload,code,expires_at)
 VALUES(p_user_id,p_version,p_kind,p_payload,p_code,now()+interval '10 minutes')
 ON CONFLICT(user_id) DO UPDATE SET profile_version=excluded.profile_version,kind=excluded.kind,payload=excluded.payload,code=excluded.code,expires_at=excluded.expires_at;
 RETURN true;
END;
$$;
CREATE OR REPLACE FUNCTION public.confirm_protege_whatsapp_draft(p_user_id uuid,p_phone text,p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE d public.protege_whatsapp_drafts%ROWTYPE;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-antiscam:'||p_user_id::text,0));
 SELECT * INTO d FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF d.expires_at<=now() THEN DELETE FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id; RETURN false; END IF;
 IF d.code IS DISTINCT FROM p_code THEN RETURN false; END IF;
 PERFORM 1 FROM public.protege_profiles WHERE user_id=p_user_id AND version=d.profile_version AND state->>'antiscamPhone'=p_phone AND state->>'registrationPhone'=p_phone FOR UPDATE;
 IF NOT FOUND THEN DELETE FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id; RETURN false; END IF;
 IF d.kind='asset' THEN
 INSERT INTO public.protege_assets(id,user_id,details) VALUES(gen_random_uuid(),p_user_id,d.payload);
 ELSIF d.kind='contact' THEN
 UPDATE public.protege_profiles SET state=jsonb_set(state,'{sos}',d.payload,true) WHERE user_id=p_user_id;
 ELSE RETURN false;
 END IF;
 DELETE FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.stage_protege_whatsapp_draft(uuid,text,integer,text,jsonb,text),public.confirm_protege_whatsapp_draft(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.stage_protege_whatsapp_draft(uuid,text,integer,text,jsonb,text),public.confirm_protege_whatsapp_draft(uuid,text,text) TO service_role;

-- Account scope is always supplied by authenticated server code, never a client parameter.
-- Dry run checks all required tables before the Storage API removes documents.
CREATE OR REPLACE FUNCTION public.purge_protege_personal_data(p_user_id uuid,p_dry_run boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF p_user_id IS NULL OR p_dry_run IS NULL THEN RAISE EXCEPTION 'Invalid purge'; END IF;
  PERFORM 1 FROM public.protege_profiles WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_assets WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_records WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_record_events WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_sos_dispatches WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_reminder_consents WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_reminder_dispatches WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_checkins WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_antiscam_dispatches WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_breach_checks WHERE user_id=p_user_id LIMIT 1;
  PERFORM 1 FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id LIMIT 1;
  IF p_dry_run THEN RETURN true; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-reminder:'||p_user_id::text,0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-sos:'||p_user_id::text,0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-checkin:'||p_user_id::text,0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-antiscam:'||p_user_id::text,0));
  DELETE FROM public.protege_whatsapp_drafts WHERE user_id=p_user_id;
  DELETE FROM public.protege_checkins WHERE user_id=p_user_id;
  DELETE FROM public.protege_antiscam_dispatches WHERE user_id=p_user_id;
  DELETE FROM public.protege_breach_checks WHERE user_id=p_user_id;
  DELETE FROM public.protege_reminder_consents WHERE user_id=p_user_id;
  DELETE FROM public.protege_reminder_dispatches WHERE user_id=p_user_id;
  DELETE FROM public.protege_sos_dispatches WHERE user_id=p_user_id;
  DELETE FROM public.protege_records WHERE user_id=p_user_id;
  DELETE FROM public.protege_assets WHERE user_id=p_user_id;
  -- Delete events after deleting records because the audit trigger creates deletion events.
  DELETE FROM public.protege_record_events WHERE user_id=p_user_id;
  DELETE FROM public.protege_profiles WHERE user_id=p_user_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_protege_personal_data(uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_protege_personal_data(uuid,boolean) TO service_role;
COMMIT;
