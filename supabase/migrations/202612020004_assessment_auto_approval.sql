-- Assessment scoring is automatic. Documents remain independently admin-reviewed.
BEGIN;

-- Resolve existing manual-review rows under the new automatic 8/10 rule.
-- A pass is approved by the system; any inconsistent/failed pending row is a
-- failure and receives the same 24-hour retake cooldown as a new failed attempt.
UPDATE public.gamdir_assessment_attempts
   SET review_status = CASE WHEN passed IS TRUE AND score >= 8 THEN 'approved' ELSE 'not_required' END,
       reviewer_note = CASE WHEN passed IS TRUE AND score >= 8
         THEN 'Automatically approved by the system: assessment score met the 8/10 pass mark.'
         ELSE reviewer_note END,
       reviewed_by = NULL,
       reviewed_at = CASE WHEN passed IS TRUE AND score >= 8 THEN COALESCE(reviewed_at, submitted_at) ELSE NULL END,
       cooldown_until = CASE WHEN passed IS TRUE AND score >= 8 THEN cooldown_until
         ELSE COALESCE(cooldown_until, submitted_at + interval '24 hours') END
 WHERE review_status IN ('pending_review', 'pending_admin_review');

CREATE OR REPLACE FUNCTION public.gamdir_qualification_is_complete(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.gamdir_verifications v
      JOIN public.gamdir_assessment_challenges c
        ON c.verification_id = v.id AND c.user_id = v.user_id AND c.assessment_version = '2026-11-v3'
      JOIN public.gamdir_assessment_attempts a
        ON a.challenge_id = c.id AND a.user_id = v.user_id
     WHERE v.id = (SELECT id FROM public.gamdir_verifications WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
       AND v.status = 'approved' AND v.reviewed_by IS NOT NULL AND v.reviewed_at IS NOT NULL
       AND c.created_at >= v.reviewed_at
       AND v.certificate_file_path IS NOT NULL AND v.resume_file_path IS NOT NULL
       AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.certificate_file_path)
       AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.resume_file_path)
       AND a.assessment_version = '2026-11-v3' AND a.passed IS TRUE AND a.score >= 8
       AND a.review_status = 'approved' AND a.reviewed_at IS NOT NULL
       AND a.id = (SELECT id FROM public.gamdir_assessment_attempts WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
       AND a.submitted_at >= v.reviewed_at
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_qualification_is_complete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_qualification_is_complete(uuid) TO service_role;

-- Existing open challenges remain bound to the currently approved document record.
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

-- The trusted server grades the exact issued question set. Passing is approved
-- and raises Tier 1 in the same transaction; failure retains the 24-hour lockout.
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
REVOKE ALL ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) TO service_role;

-- Retain the historical RPC signature for dependency safety, but prohibit new
-- human assessment decisions. Document review remains unchanged and manual.
CREATE OR REPLACE FUNCTION public.review_gamdir_assessment_attempt(
  p_attempt_id uuid, p_reviewer_id uuid, p_decision text, p_note text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'automatic_assessment_review_disabled' USING ERRCODE = '0A000';
END;
$$;
REVOKE ALL ON FUNCTION public.review_gamdir_assessment_attempt(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- Existing passing results are approved by score; only users whose current
-- documents and latest assessment satisfy the strict flow receive tier access.
UPDATE public.gamdir_profiles p
   SET tier_level = greatest(p.tier_level, 1),
       verification_method = 'assessment',
       verified_at = COALESCE(p.verified_at, a.reviewed_at)
  FROM public.gamdir_assessment_attempts a
  JOIN public.gamdir_assessment_challenges c ON c.id = a.challenge_id AND c.user_id = a.user_id
  JOIN public.gamdir_verifications v ON v.id = c.verification_id AND v.user_id = a.user_id
 WHERE p.id = a.user_id
   AND a.id = (SELECT latest.id FROM public.gamdir_assessment_attempts latest WHERE latest.user_id = p.id ORDER BY latest.submitted_at DESC, latest.id DESC LIMIT 1)
   AND a.assessment_version = '2026-11-v3' AND c.assessment_version = '2026-11-v3'
   AND a.passed IS TRUE AND a.score >= 8 AND a.review_status = 'approved'
   AND v.id = (SELECT current_doc.id FROM public.gamdir_verifications current_doc WHERE current_doc.user_id = p.id ORDER BY current_doc.submitted_at DESC, current_doc.id DESC LIMIT 1)
   AND v.status = 'approved' AND v.reviewed_by IS NOT NULL AND v.reviewed_at IS NOT NULL
   AND c.created_at >= v.reviewed_at AND a.submitted_at >= v.reviewed_at
   AND v.certificate_file_path IS NOT NULL AND v.resume_file_path IS NOT NULL
   AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.certificate_file_path)
   AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.resume_file_path);

COMMIT;
