-- Strict onboarding order: the written assessment cannot be started before the
-- Step 1 AI voice interview has been approved by an administrator. Submission is
-- already gated in 202612120003; this closes the challenge-creation path too.

BEGIN;

CREATE OR REPLACE FUNCTION public.start_gamdir_assessment(
  p_user_id uuid,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (challenge_id uuid, question_ids text[], expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_document_id uuid;
  v_now timestamptz;
  v_unique_count integer;
BEGIN
  IF p_user_id IS NULL OR p_version IS DISTINCT FROM '2026-11-v3' OR p_question_ids IS NULL THEN
    RAISE EXCEPTION 'invalid_assessment_challenge' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_question_ids) <> 10 THEN
    RAISE EXCEPTION 'invalid_assessment_question_count' USING ERRCODE = '22023';
  END IF;
  SELECT count(DISTINCT item_id) INTO v_unique_count FROM unnest(p_question_ids) AS items(item_id);
  IF v_unique_count <> 10 OR EXISTS (SELECT 1 FROM unnest(p_question_ids) AS items(item_id) WHERE length(item_id) < 3 OR length(item_id) > 80) THEN
    RAISE EXCEPTION 'invalid_assessment_question_set' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT profile.tier_level INTO v_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.gamdir_voice_interview_is_approved(p_user_id) THEN
    RAISE EXCEPTION 'interview_not_approved' USING ERRCODE = 'P0001';
  END IF;
  v_document_id := public.require_gamdir_approved_documents(p_user_id);

  SELECT attempt.cooldown_until, attempt.question_ids
    INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN
    RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001';
  END IF;
  IF v_latest.question_ids IS NOT NULL AND p_question_ids && v_latest.question_ids THEN
    RAISE EXCEPTION 'assessment_repeated_question' USING ERRCODE = '22023';
  END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open'
     AND challenge.expires_at > v_now AND challenge.assessment_version = p_version
     AND challenge.verification_id = v_document_id
   ORDER BY challenge.created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    RETURN QUERY SELECT v_challenge.id, v_challenge.question_ids, v_challenge.expires_at;
    RETURN;
  END IF;

  UPDATE public.gamdir_assessment_challenges AS challenge
     SET status = 'expired'
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open'
     AND (challenge.expires_at <= v_now OR challenge.assessment_version <> p_version
       OR challenge.verification_id IS DISTINCT FROM v_document_id);

  RETURN QUERY
  INSERT INTO public.gamdir_assessment_challenges (user_id, question_ids, assessment_version, verification_id, created_at, expires_at)
  VALUES (p_user_id, p_question_ids, p_version, v_document_id, v_now, v_now + interval '45 minutes')
  RETURNING id, gamdir_assessment_challenges.question_ids, gamdir_assessment_challenges.expires_at;
END;
$$;
REVOKE ALL ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) TO service_role;

COMMIT;
