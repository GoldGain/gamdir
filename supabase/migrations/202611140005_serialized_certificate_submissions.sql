-- Ensure timestamps follow per-user execution order after the advisory lock is held.
CREATE OR REPLACE FUNCTION public.submit_gamdir_assessment(
  p_user_id uuid,
  p_score smallint,
  p_answers jsonb,
  p_version text
)
RETURNS TABLE (
  attempt_id uuid,
  score smallint,
  passed boolean,
  cooldown_until timestamptz,
  submitted_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_latest_cooldown timestamptz;
  v_attempt_id uuid;
  v_submitted_at timestamptz;
  v_cooldown_until timestamptz;
BEGIN
  IF p_user_id IS NULL OR p_score < 0 OR p_score > 10 OR p_answers IS NULL
     OR jsonb_typeof(p_answers) <> 'object' OR p_version <> '2026-11-v1' THEN
    RAISE EXCEPTION 'invalid_assessment_submission' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_submitted_at := clock_timestamp();

  SELECT a.cooldown_until
    INTO v_latest_cooldown
    FROM public.gamdir_assessment_attempts AS a
   WHERE a.user_id = p_user_id
   ORDER BY a.submitted_at DESC
   LIMIT 1
   FOR UPDATE;

  IF v_latest_cooldown IS NOT NULL AND v_latest_cooldown > clock_timestamp() THEN
    RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001';
  END IF;

  IF p_score < 9 THEN
    v_cooldown_until := v_submitted_at + interval '24 hours';
  END IF;

  INSERT INTO public.gamdir_assessment_attempts (
    user_id, score, passed, answers, assessment_version, cooldown_until, submitted_at
  ) VALUES (
    p_user_id, p_score, p_score >= 9, p_answers, p_version, v_cooldown_until, v_submitted_at
  ) RETURNING id INTO v_attempt_id;

  IF p_score >= 9 THEN
    UPDATE public.gamdir_profiles
       SET tier_level = 1,
           verification_method = 'assessment',
           verified_at = v_submitted_at
     WHERE id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN QUERY SELECT v_attempt_id, p_score, p_score >= 9, v_cooldown_until, v_submitted_at;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_gamdir_assessment(uuid, smallint, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment(uuid, smallint, jsonb, text) TO service_role;

-- One pending request per user, with a short retry throttle, before any outbound issuer request.
CREATE OR REPLACE FUNCTION public.submit_gamdir_verification(
  p_user_id uuid,
  p_certificate_id text,
  p_issuer text,
  p_holder_name text,
  p_holder_attested boolean,
  p_evidence_url text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pending_id uuid;
  v_last_submission timestamptz;
  v_now timestamptz;
  v_verification_id uuid;
BEGIN
  IF p_user_id IS NULL OR length(trim(coalesce(p_certificate_id, ''))) < 2 OR length(p_certificate_id) > 160
     OR length(trim(coalesce(p_issuer, ''))) < 2 OR length(p_issuer) > 100
     OR length(trim(coalesce(p_holder_name, ''))) < 2 OR length(p_holder_name) > 150
     OR p_holder_attested IS DISTINCT FROM true
     OR (p_evidence_url IS NOT NULL AND (length(p_evidence_url) > 2048 OR p_evidence_url !~ '^https://')) THEN
    RAISE EXCEPTION 'invalid_certificate_submission' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
  v_now := clock_timestamp();

  SELECT v.id INTO v_pending_id
    FROM public.gamdir_verifications AS v
   WHERE v.user_id = p_user_id AND v.status = 'pending'
   LIMIT 1;
  IF v_pending_id IS NOT NULL THEN
    RAISE EXCEPTION 'certificate_pending' USING ERRCODE = 'P0001';
  END IF;

  SELECT v.submitted_at INTO v_last_submission
    FROM public.gamdir_verifications AS v
   WHERE v.user_id = p_user_id
   ORDER BY v.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_last_submission IS NOT NULL AND v_last_submission > v_now - interval '60 seconds' THEN
    RAISE EXCEPTION 'certificate_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.gamdir_verifications (
    user_id, certificate_id, issuer, holder_name, holder_attested, holder_attested_at,
    evidence_url, tier_awarded, status, reviewer_note, submitted_at
  ) VALUES (
    p_user_id, trim(p_certificate_id), trim(p_issuer), trim(p_holder_name), true, v_now,
    p_evidence_url, NULL, 'pending',
    'Awaiting issuer verification and an independent holder-to-applicant identity match.', v_now
  ) RETURNING id INTO v_verification_id;

  RETURN v_verification_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_gamdir_verification(uuid, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_verification(uuid, text, text, text, boolean, text) TO service_role;
