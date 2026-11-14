-- Persist one private, expiring randomized challenge per account and require admin approval after a pass.
CREATE TABLE IF NOT EXISTS public.gamdir_assessment_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  question_ids text[] NOT NULL,
  assessment_version text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  submitted_at timestamptz
);
CREATE INDEX IF NOT EXISTS gamdir_assessment_challenges_user_status_idx
  ON public.gamdir_assessment_challenges (user_id, status, expires_at DESC);
ALTER TABLE public.gamdir_assessment_challenges ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gamdir_assessment_attempts
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS question_ids text[],
  ADD COLUMN IF NOT EXISTS challenge_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_assessment_attempts_review_status_check'
       AND conrelid = 'public.gamdir_assessment_attempts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_assessment_attempts
      ADD CONSTRAINT gamdir_assessment_attempts_review_status_check
      CHECK (review_status IN ('pending_review', 'approved', 'rejected', 'not_required', 'legacy_approved'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_assessment_attempts_challenge_id_fkey'
       AND conrelid = 'public.gamdir_assessment_attempts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_assessment_attempts
      ADD CONSTRAINT gamdir_assessment_attempts_challenge_id_fkey
      FOREIGN KEY (challenge_id) REFERENCES public.gamdir_assessment_challenges(id);
  END IF;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS gamdir_assessment_attempts_challenge_id_uidx
  ON public.gamdir_assessment_attempts (challenge_id) WHERE challenge_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS gamdir_assessment_attempts_review_status_submitted_idx
  ON public.gamdir_assessment_attempts (review_status, submitted_at ASC);

CREATE TABLE IF NOT EXISTS public.gamdir_assessment_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL UNIQUE REFERENCES public.gamdir_assessment_attempts(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  note text NOT NULL CHECK (length(trim(note)) >= 12),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gamdir_assessment_reviews ENABLE ROW LEVEL SECURITY;

-- Issue or return the existing open challenge; do not repeat an item from the previous attempt.
CREATE OR REPLACE FUNCTION public.start_gamdir_assessment(
  p_user_id uuid,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (challenge_id uuid, question_ids text[], expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_now timestamptz;
  v_unique_count integer;
BEGIN
  IF p_user_id IS NULL OR p_version IS DISTINCT FROM '2026-11-v2' OR p_question_ids IS NULL THEN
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
  IF v_tier >= 1 THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;

  SELECT attempt.cooldown_until, attempt.review_status, attempt.question_ids
    INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_latest.review_status = 'pending_review' THEN RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.question_ids IS NOT NULL AND p_question_ids && v_latest.question_ids THEN
    RAISE EXCEPTION 'assessment_repeated_question' USING ERRCODE = '22023';
  END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open' AND challenge.expires_at > v_now
   ORDER BY challenge.created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    RETURN QUERY SELECT v_challenge.id, v_challenge.question_ids, v_challenge.expires_at;
    RETURN;
  END IF;

  UPDATE public.gamdir_assessment_challenges AS challenge
     SET status = 'expired'
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open' AND challenge.expires_at <= v_now;

  RETURN QUERY
  INSERT INTO public.gamdir_assessment_challenges (user_id, question_ids, assessment_version, expires_at)
  VALUES (p_user_id, p_question_ids, p_version, v_now + interval '45 minutes')
  RETURNING id, gamdir_assessment_challenges.question_ids, gamdir_assessment_challenges.expires_at;
END;
$$;
REVOKE ALL ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) TO service_role;

-- Score once against the exact, unexpired, user-owned challenge. A pass waits for explicit admin review.
CREATE OR REPLACE FUNCTION public.submit_gamdir_assessment_v2(
  p_user_id uuid,
  p_challenge_id uuid,
  p_score smallint,
  p_answers jsonb,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (attempt_id uuid, score smallint, passed boolean, review_status text, cooldown_until timestamptz, submitted_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_answer_ids text[];
  v_now timestamptz;
  v_cooldown_until timestamptz;
  v_review_status text;
  v_attempt_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_challenge_id IS NULL OR p_score IS NULL OR p_score < 0 OR p_score > 10
     OR p_version IS DISTINCT FROM '2026-11-v2' OR p_question_ids IS NULL THEN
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
  IF v_profile_tier >= 1 THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;

  SELECT attempt.cooldown_until, attempt.review_status
    INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_latest.review_status = 'pending_review' THEN RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001'; END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.id = p_challenge_id AND challenge.user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_challenge.status <> 'open' OR v_challenge.expires_at <= v_now
     OR v_challenge.assessment_version <> p_version OR v_challenge.question_ids IS DISTINCT FROM p_question_ids THEN
    RAISE EXCEPTION 'assessment_challenge_expired_or_invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(answer.value ->> 'question_id' ORDER BY answer.ordinality)
    INTO v_answer_ids
    FROM jsonb_array_elements(p_answers) WITH ORDINALITY AS answer(value, ordinality);
  IF v_answer_ids IS DISTINCT FROM v_challenge.question_ids THEN
    RAISE EXCEPTION 'assessment_answer_set_mismatch' USING ERRCODE = '22023';
  END IF;

  IF p_score >= 9 THEN
    v_review_status := 'pending_review';
  ELSE
    v_review_status := 'not_required';
    v_cooldown_until := v_now + interval '24 hours';
  END IF;

  INSERT INTO public.gamdir_assessment_attempts (
    user_id, score, passed, answers, assessment_version, cooldown_until, submitted_at,
    review_status, question_ids, challenge_id
  ) VALUES (
    p_user_id, p_score, p_score >= 9, p_answers, p_version, v_cooldown_until, v_now,
    v_review_status, p_question_ids, p_challenge_id
  ) RETURNING id INTO v_attempt_id;

  UPDATE public.gamdir_assessment_challenges
     SET status = 'submitted', submitted_at = v_now
   WHERE id = p_challenge_id;

  RETURN QUERY SELECT v_attempt_id, p_score, p_score >= 9, v_review_status, v_cooldown_until, v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) TO service_role;

-- Review attempts transactionally. A pass only unlocks after this independent admin decision.
CREATE OR REPLACE FUNCTION public.review_gamdir_assessment_attempt(
  p_attempt_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_score smallint;
  v_passed boolean;
  v_review_status text;
  v_reviewer_role text;
  v_profile_tier integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT profile.role INTO v_reviewer_role
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_reviewer_id;
  IF v_reviewer_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_decision NOT IN ('approved', 'rejected') OR length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'assessment_review_note_and_decision_required' USING ERRCODE = '22023';
  END IF;

  SELECT attempt.user_id INTO v_user_id
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.id = p_attempt_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'assessment_not_pending_review' USING ERRCODE = 'P0001'; END IF;
  IF v_user_id = p_reviewer_id THEN RAISE EXCEPTION 'reviewer_cannot_approve_self' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  SELECT profile.tier_level INTO v_profile_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_profile_tier >= 1 THEN RAISE EXCEPTION 'assessment_user_already_qualified' USING ERRCODE = 'P0001'; END IF;

  SELECT attempt.score, attempt.passed, attempt.review_status
    INTO v_score, v_passed, v_review_status
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.id = p_attempt_id
   FOR UPDATE;
  IF NOT FOUND OR v_review_status <> 'pending_review' OR v_passed IS DISTINCT FROM true OR v_score < 9 THEN
    RAISE EXCEPTION 'assessment_not_pending_review' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.gamdir_assessment_reviews (attempt_id, reviewer_id, decision, note, created_at)
  VALUES (p_attempt_id, p_reviewer_id, p_decision, trim(p_note), v_now);

  UPDATE public.gamdir_assessment_attempts
     SET review_status = p_decision,
         reviewer_note = trim(p_note),
         reviewed_by = p_reviewer_id,
         reviewed_at = v_now,
         cooldown_until = CASE WHEN p_decision = 'rejected' THEN v_now + interval '24 hours' ELSE cooldown_until END
   WHERE id = p_attempt_id;

  IF p_decision = 'approved' THEN
    UPDATE public.gamdir_profiles
       SET tier_level = 1,
           verification_method = 'assessment',
           verified_at = v_now
     WHERE id = v_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.review_gamdir_assessment_attempt(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_gamdir_assessment_attempt(uuid, uuid, text, text) TO service_role;

-- Neutralize the previous RPC that unlocked applicants immediately on a raw score.
CREATE OR REPLACE FUNCTION public.submit_gamdir_assessment(
  p_user_id uuid,
  p_score smallint,
  p_answers jsonb,
  p_version text
)
RETURNS TABLE (attempt_id uuid, score smallint, passed boolean, cooldown_until timestamptz, submitted_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'legacy_assessment_disabled' USING ERRCODE = '0A000';
END;
$$;
REVOKE ALL ON FUNCTION public.submit_gamdir_assessment(uuid, smallint, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment(uuid, smallint, jsonb, text) TO service_role;
