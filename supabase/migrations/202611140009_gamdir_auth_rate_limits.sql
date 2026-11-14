CREATE TABLE IF NOT EXISTS public.gamdir_auth_rate_limits (
  action text NOT NULL CHECK (action IN ('signup', 'login', 'password_reset_request', 'confirmation_resend', 'password_reset_submit')),
  subject_hash text NOT NULL CHECK (subject_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts >= 0),
  blocked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (action, subject_hash)
);
CREATE INDEX IF NOT EXISTS gamdir_auth_rate_limits_updated_idx
  ON public.gamdir_auth_rate_limits (updated_at);
ALTER TABLE public.gamdir_auth_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.take_gamdir_auth_rate_limit(
  p_action text,
  p_subject_hash text,
  p_limit integer,
  p_window_seconds integer,
  p_block_seconds integer
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_window_started_at timestamptz;
  v_attempts integer;
  v_blocked_until timestamptz;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('signup', 'login', 'password_reset_request', 'confirmation_resend', 'password_reset_submit')
     OR p_subject_hash IS NULL OR p_subject_hash !~ '^[0-9a-f]{64}$'
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 200
     OR p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400
     OR p_block_seconds IS NULL OR p_block_seconds < 1 OR p_block_seconds > 86400 THEN
    RAISE EXCEPTION 'auth_rate_limit_invalid_request' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_action || ':' || p_subject_hash, 0));
  SELECT bucket.window_started_at, bucket.attempts, bucket.blocked_until
    INTO v_window_started_at, v_attempts, v_blocked_until
    FROM public.gamdir_auth_rate_limits AS bucket
   WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.gamdir_auth_rate_limits (action, subject_hash, window_started_at, attempts, updated_at)
    VALUES (p_action, p_subject_hash, v_now, 1, v_now);
    RETURN QUERY SELECT true, 0;
  ELSIF v_blocked_until IS NOT NULL AND v_blocked_until > v_now THEN
    RETURN QUERY SELECT false, greatest(1, ceil(extract(epoch FROM (v_blocked_until - v_now)))::integer);
  ELSIF v_window_started_at <= v_now - make_interval(secs => p_window_seconds) THEN
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET window_started_at = v_now, attempts = 1, blocked_until = NULL, updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT true, 0;
  ELSIF v_attempts < p_limit THEN
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET attempts = bucket.attempts + 1, updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT true, 0;
  ELSE
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET blocked_until = v_now + make_interval(secs => p_block_seconds), updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT false, p_block_seconds;
  END IF;

  IF random() < 0.001 THEN
    DELETE FROM public.gamdir_auth_rate_limits AS stale
     WHERE stale.updated_at < v_now - interval '30 days';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.take_gamdir_auth_rate_limit(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_gamdir_auth_rate_limit(text, text, integer, integer, integer) TO service_role;

-- Fix all email-token security-definer functions to resolve built-ins only from pg_catalog.
ALTER FUNCTION public.create_gamdir_auth_token(uuid, text, text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.check_gamdir_auth_token(text, text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.consume_gamdir_email_confirmation(text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.complete_gamdir_password_reset(text, text) SET search_path = pg_catalog, public, pg_temp;
