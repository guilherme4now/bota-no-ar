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
  IF p_dry_run THEN RETURN true; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-reminder:'||p_user_id::text,0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-sos:'||p_user_id::text,0));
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
