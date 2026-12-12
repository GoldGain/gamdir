-- Strict onboarding order: voice interview -> admin interview review -> documents
-- -> admin document review -> written assessment -> task access.
-- The qualification predicate already requires written approval (documents plus
-- assessment) AND an approved interview; these RPC changes make the order
-- enforceable so no later step can be started before the interview is approved.

BEGIN;

CREATE OR REPLACE FUNCTION public.gamdir_interview_start(
  p_user_id uuid,
  p_room_name text,
  p_question text
)
RETURNS TABLE (interview_id uuid, attempt_number integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_attempt integer;
  v_id uuid;
  v_question text := trim(coalesce(p_question, ''));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_accounts a
    JOIN public.gamdir_profiles p ON p.id = a.id
    WHERE a.id = p_user_id AND a.status = 'active' AND a.email_verified_at IS NOT NULL AND p.role = 'worker'
  ) THEN
    RAISE EXCEPTION 'interview_account_ineligible' USING ERRCODE = '42501';
  END IF;

  IF public.gamdir_qualification_is_complete(p_user_id) THEN
    RAISE EXCEPTION 'interview_not_required' USING ERRCODE = 'P0001';
  END IF;
  -- Interview first: the written assessment is step 5 and must not be required here.
  IF public.gamdir_voice_interview_is_approved(p_user_id) THEN
    RAISE EXCEPTION 'interview_not_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_room_name IS NULL OR p_room_name !~ '^gamdir_interview_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'interview_room_invalid' USING ERRCODE = '22023';
  END IF;
  IF length(v_question) < 8 OR length(v_question) > 600 THEN
    RAISE EXCEPTION 'interview_question_invalid' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 2));

  -- Abandoned tabs must not block a retake forever.
  UPDATE public.gamdir_voice_interviews
     SET status = 'expired', updated_at = clock_timestamp()
   WHERE user_id = p_user_id AND status = 'in_progress'
     AND last_activity_at < clock_timestamp() - interval '2 hours';

  IF EXISTS (SELECT 1 FROM public.gamdir_voice_interviews WHERE user_id = p_user_id AND status IN ('in_progress', 'pending_review')) THEN
    RAISE EXCEPTION 'interview_already_open' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.gamdir_voice_interviews WHERE user_id = p_user_id AND created_at > clock_timestamp() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'interview_attempt_limit' USING ERRCODE = 'P0001';
  END IF;

  -- Qualify the column: the RETURNS TABLE output variable is also named attempt_number.
  SELECT coalesce(max(existing.attempt_number), 0) + 1 INTO v_attempt
    FROM public.gamdir_voice_interviews existing WHERE existing.user_id = p_user_id;

  INSERT INTO public.gamdir_voice_interviews (user_id, room_name, attempt_number, questions)
  VALUES (
    p_user_id,
    p_room_name,
    v_attempt,
    jsonb_build_array(jsonb_build_object('index', 0, 'text', v_question, 'created_at', clock_timestamp()))
  )
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, v_attempt;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_gamdir_verification_v2(
  p_user_id uuid, p_certificate_id text, p_issuer text, p_holder_name text,
  p_holder_attested boolean, p_evidence_url text, p_certificate_file_path text, p_resume_file_path text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_last timestamptz; v_tier integer; v_now timestamptz;
BEGIN
  IF p_user_id IS NULL OR length(trim(coalesce(p_certificate_id, ''))) NOT BETWEEN 2 AND 160
     OR length(trim(coalesce(p_issuer, ''))) NOT BETWEEN 2 AND 100
     OR length(trim(coalesce(p_holder_name, ''))) NOT BETWEEN 2 AND 150
     OR p_holder_attested IS DISTINCT FROM true
     OR (p_evidence_url IS NOT NULL AND (length(p_evidence_url) > 2048 OR p_evidence_url !~ '^https://'))
     OR p_certificate_file_path IS NULL OR p_resume_file_path IS NULL
     OR p_certificate_file_path !~ ('^' || p_user_id::text || '/[0-9a-f-]{36}/certificate\.(pdf|png|jpg|webp)$')
     OR p_resume_file_path !~ ('^' || p_user_id::text || '/[0-9a-f-]{36}/resume\.pdf$')
     OR split_part(p_certificate_file_path, '/', 2) <> split_part(p_resume_file_path, '/', 2)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = p_certificate_file_path)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = p_resume_file_path) THEN
    RAISE EXCEPTION 'invalid_certificate_submission' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT tier_level INTO v_tier FROM public.gamdir_profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'already_qualified' USING ERRCODE = 'P0001'; END IF;
  -- Step 3 only opens after an administrator approves the Step 1 voice interview.
  IF NOT public.gamdir_voice_interview_is_approved(p_user_id) THEN
    RAISE EXCEPTION 'interview_not_approved' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_verifications WHERE user_id = p_user_id AND status = 'pending') THEN
    RAISE EXCEPTION 'certificate_pending' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_assessment_attempts WHERE user_id = p_user_id AND review_status IN ('pending_review', 'pending_admin_review')) THEN
    RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001';
  END IF;
  SELECT submitted_at INTO v_last FROM public.gamdir_verifications WHERE user_id = p_user_id ORDER BY submitted_at DESC LIMIT 1;
  IF v_last IS NOT NULL AND v_last > v_now - interval '60 seconds' THEN RAISE EXCEPTION 'certificate_rate_limited' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_verifications (user_id, certificate_id, issuer, holder_name, holder_attested, holder_attested_at,
     evidence_url, tier_awarded, status, reviewer_note, submitted_at, certificate_file_path, resume_file_path)
  VALUES (p_user_id, trim(p_certificate_id), trim(p_issuer), trim(p_holder_name), true, v_now,
     p_evidence_url, NULL, 'pending', 'Awaiting document and identity review.', v_now, p_certificate_file_path, p_resume_file_path)
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.submit_gamdir_assessment_v2(
  p_user_id uuid,
  p_challenge_id uuid,
  p_score smallint,
  p_answers jsonb,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (attempt_id uuid, score smallint, passed boolean, review_status text, cooldown_until timestamptz, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_profile_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_document_id uuid;
  v_answer_ids text[];
  v_now timestamptz;
  v_cooldown_until timestamptz;
  v_review_status text;
  v_attempt_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_challenge_id IS NULL OR p_score IS NULL OR p_score < 0 OR p_score > 10
     OR p_version IS DISTINCT FROM '2026-11-v3' OR p_question_ids IS NULL THEN
    RAISE EXCEPTION 'invalid_assessment_submission' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_assessment_answers' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_answers) <> 10 THEN RAISE EXCEPTION 'invalid_assessment_answer_count' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT profile.tier_level INTO v_profile_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.gamdir_voice_interview_is_approved(p_user_id) THEN
    RAISE EXCEPTION 'interview_not_approved' USING ERRCODE = 'P0001';
  END IF;
  v_document_id := public.require_gamdir_approved_documents(p_user_id);

  SELECT attempt.cooldown_until INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC, attempt.id DESC
   LIMIT 1 FOR UPDATE;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN
    RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001';
  END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.id = p_challenge_id AND challenge.user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_challenge.status <> 'open' OR v_challenge.expires_at <= v_now
     OR v_challenge.assessment_version <> p_version OR v_challenge.verification_id IS DISTINCT FROM v_document_id
     OR v_challenge.question_ids IS DISTINCT FROM p_question_ids THEN
    RAISE EXCEPTION 'assessment_challenge_expired_or_invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(answer.value ->> 'question_id' ORDER BY answer.ordinality)
    INTO v_answer_ids
    FROM jsonb_array_elements(p_answers) WITH ORDINALITY AS answer(value, ordinality);
  IF v_answer_ids IS DISTINCT FROM v_challenge.question_ids THEN
    RAISE EXCEPTION 'assessment_answer_set_mismatch' USING ERRCODE = '22023';
  END IF;

  IF p_score >= 8 THEN
    v_review_status := 'approved';
  ELSE
    v_review_status := 'not_required';
    v_cooldown_until := v_now + interval '24 hours';
  END IF;

  INSERT INTO public.gamdir_assessment_attempts (
    user_id, score, passed, answers, assessment_version, cooldown_until, submitted_at,
    review_status, question_ids, challenge_id, reviewer_note, reviewed_at, reviewed_by
  ) VALUES (
    p_user_id, p_score, p_score >= 8, p_answers, p_version, v_cooldown_until, v_now,
    v_review_status, p_question_ids, p_challenge_id,
    CASE WHEN p_score >= 8 THEN 'Automatically approved by the system: assessment score met the 8/10 pass mark.' ELSE NULL END,
    CASE WHEN p_score >= 8 THEN v_now ELSE NULL END,
    NULL
  ) RETURNING id INTO v_attempt_id;

  UPDATE public.gamdir_assessment_challenges
     SET status = 'submitted', submitted_at = v_now
   WHERE id = p_challenge_id;

  IF p_score >= 8 THEN
    UPDATE public.gamdir_profiles
       SET tier_level = greatest(tier_level, 1),
           verification_method = 'assessment',
           verified_at = v_now
     WHERE id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  END IF;

  RETURN QUERY SELECT v_attempt_id, p_score, p_score >= 8, v_review_status, v_cooldown_until, v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.gamdir_interview_start(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_start(uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.submit_gamdir_verification_v2(uuid,text,text,text,boolean,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_verification_v2(uuid,text,text,text,boolean,text,text,text) TO service_role;

REVOKE ALL ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) TO service_role;

COMMIT;
