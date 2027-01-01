-- Reference for Lovable to apply to the Atentaí database. Not an auto-run migration.
-- The ledger intentionally contains no latitude, longitude, location URL, message text or full phone.
CREATE TABLE IF NOT EXISTS public.protege_sos_dispatches (
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  has_location boolean NOT NULL,
  recipients jsonb NOT NULL CHECK (
    jsonb_typeof(recipients) = 'array'
    AND jsonb_array_length(recipients) BETWEEN 1 AND 3
  ),
  PRIMARY KEY (user_id, request_id)
);
CREATE INDEX IF NOT EXISTS protege_sos_user_created_idx
  ON public.protege_sos_dispatches (user_id, created_at DESC);
ALTER TABLE public.protege_sos_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protege_sos_dispatches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.protege_sos_dispatches TO service_role;

-- Server-only claim, serialized per account. A duplicate returns the original reservation.
-- No provider call is permitted before the reservation is committed.
CREATE OR REPLACE FUNCTION public.claim_protege_sos_dispatch(
  p_user_id uuid,
  p_request_id uuid,
  p_has_location boolean,
  p_recipients jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  existing public.protege_sos_dispatches%ROWTYPE;
  inserted public.protege_sos_dispatches%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_has_location IS NULL
     OR jsonb_typeof(p_recipients) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_recipients) NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'Invalid SOS request';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('protege-sos:' || p_user_id::text, 0));
  SELECT * INTO existing FROM public.protege_sos_dispatches
    WHERE user_id = p_user_id AND request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('claimed', false, 'entry', to_jsonb(existing));
  END IF;
  -- Max one new alert per two minutes, six per hour, twelve per day.
  IF EXISTS (SELECT 1 FROM public.protege_sos_dispatches
      WHERE user_id=p_user_id AND created_at > now()-interval '2 minutes')
    OR (SELECT count(*) FROM public.protege_sos_dispatches
      WHERE user_id=p_user_id AND created_at > now()-interval '1 hour') >= 6
    OR (SELECT count(*) FROM public.protege_sos_dispatches
      WHERE user_id=p_user_id AND created_at > now()-interval '24 hours') >= 12 THEN
    RETURN jsonb_build_object('claimed', false, 'rate_limited', true);
  END IF;
  INSERT INTO public.protege_sos_dispatches(user_id,request_id,has_location,recipients)
    VALUES (p_user_id,p_request_id,p_has_location,p_recipients) RETURNING * INTO inserted;
  RETURN jsonb_build_object('claimed', true, 'entry', to_jsonb(inserted));
END;
$$;
REVOKE ALL ON FUNCTION public.claim_protege_sos_dispatch(uuid,uuid,boolean,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_protege_sos_dispatch(uuid,uuid,boolean,jsonb) TO service_role;
