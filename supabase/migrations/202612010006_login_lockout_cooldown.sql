-- Keep login abuse protection while making lockout recovery bounded.
-- After a 60-second login cooldown, allow exactly one credential check; a failed
-- check is throttled again for at most 60 seconds. Email buckets use the
-- 60-second window configured by the application. Non-login auth throttles keep
-- their existing behavior. When the full IP window expires, prior attempts are
-- out of scope and a fresh 15-minute window starts with the current request.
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
  -- Translate the currently deployed app's old arguments until its next deploy.
  v_limit integer := CASE WHEN p_action = 'login' AND p_limit = 20 THEN 50 ELSE p_limit END;
  v_window_seconds integer := CASE WHEN p_action = 'login' AND p_limit = 8 THEN 60 ELSE p_window_seconds END;
  v_block_seconds integer := CASE WHEN p_action = 'login' THEN least(p_block_seconds, 60) ELSE p_block_seconds END;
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
  -- The active policy window takes precedence over an expired cooldown: once
  -- the full window has expired, its threshold is reset rather than extending
  -- a stale lock beyond the requested 15-minute limit.
  ELSIF v_window_started_at <= v_now - make_interval(secs => v_window_seconds) THEN
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET window_started_at = v_now, attempts = 1, blocked_until = NULL, updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT true, 0;
  ELSIF v_attempts < v_limit THEN
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET attempts = bucket.attempts + 1, updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT true, 0;
  ELSIF p_action = 'login' AND v_blocked_until IS NOT NULL THEN
    -- One recovery credential check is permitted after each bounded cooldown.
    -- If it fails, the next check is delayed by at most 60 seconds.
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET blocked_until = v_now + make_interval(secs => v_block_seconds), updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT true, 0;
  ELSE
    UPDATE public.gamdir_auth_rate_limits AS bucket
       SET blocked_until = v_now + make_interval(secs => v_block_seconds), updated_at = v_now
     WHERE bucket.action = p_action AND bucket.subject_hash = p_subject_hash;
    RETURN QUERY SELECT false, v_block_seconds;
  END IF;

  IF random() < 0.001 THEN
    DELETE FROM public.gamdir_auth_rate_limits AS stale
     WHERE stale.updated_at < v_now - interval '30 days';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.take_gamdir_auth_rate_limit(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_gamdir_auth_rate_limit(text, text, integer, integer, integer) TO service_role;

-- Clear only known login subject hashes after successful authentication.
CREATE OR REPLACE FUNCTION public.clear_gamdir_login_rate_limits(p_subject_hashes text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF p_subject_hashes IS NULL OR cardinality(p_subject_hashes) < 1 OR cardinality(p_subject_hashes) > 2
     OR EXISTS (
       SELECT 1 FROM unnest(p_subject_hashes) AS supplied(subject_hash)
        WHERE supplied.subject_hash IS NULL OR supplied.subject_hash !~ '^[0-9a-f]{64}$'
     ) THEN
    RAISE EXCEPTION 'auth_rate_limit_clear_invalid_request' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.gamdir_auth_rate_limits AS bucket
   WHERE bucket.action = 'login' AND bucket.subject_hash = ANY(p_subject_hashes);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;
REVOKE ALL ON FUNCTION public.clear_gamdir_login_rate_limits(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_gamdir_login_rate_limits(text[]) TO service_role;
