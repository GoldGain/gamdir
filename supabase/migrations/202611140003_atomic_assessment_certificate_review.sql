-- Per-user serialized assessment submissions and auditable manual certificate review.
ALTER TABLE public.gamdir_verifications
  ADD COLUMN IF NOT EXISTS holder_name text,
  ADD COLUMN IF NOT EXISTS evidence_url text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.gamdir_accounts(id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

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
  v_submitted_at timestamptz := clock_timestamp();
  v_cooldown_until timestamptz;
BEGIN
  IF p_user_id IS NULL OR p_score < 0 OR p_score > 10 OR p_answers IS NULL
     OR jsonb_typeof(p_answers) <> 'object' OR p_version <> '2026-11-v1' THEN
    RAISE EXCEPTION 'invalid_assessment_submission' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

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

CREATE OR REPLACE FUNCTION public.review_gamdir_certificate(
  p_verification_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_note text,
  p_holder_confirmed boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_status text;
  v_reviewer_role text;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT p.role INTO v_reviewer_role
    FROM public.gamdir_profiles AS p
   WHERE p.id = p_reviewer_id;
  IF v_reviewer_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') OR length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'review_note_and_decision_required' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'approved' AND p_holder_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'certificate_holder_confirmation_required' USING ERRCODE = '22023';
  END IF;

  SELECT v.user_id, v.status INTO v_user_id, v_status
    FROM public.gamdir_verifications AS v
   WHERE v.id = p_verification_id
   FOR UPDATE;
  IF NOT FOUND OR v_status <> 'pending' THEN
    RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.gamdir_verifications
     SET status = p_decision,
         tier_awarded = CASE WHEN p_decision = 'approved' THEN 1 ELSE NULL END,
         reviewer_note = trim(p_note),
         reviewed_by = p_reviewer_id,
         reviewed_at = v_now
   WHERE id = p_verification_id;

  IF p_decision = 'approved' THEN
    UPDATE public.gamdir_profiles
       SET tier_level = 1,
           verification_method = 'certificate',
           verified_at = v_now
     WHERE id = v_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_gamdir_certificate(uuid, uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_gamdir_certificate(uuid, uuid, text, text, boolean) TO service_role;
