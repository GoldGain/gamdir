-- AI Voice Interview onboarding.
-- Written qualification (documents + assessment) remains step 3. A completed,
-- admin-approved five-question voice interview is now required before task
-- access. Contributors who were already qualified before this migration are
-- grandfathered via gamdir_profiles.voice_interview_exempt so the change never
-- revokes existing access.

BEGIN;

ALTER TABLE public.gamdir_profiles
  ADD COLUMN IF NOT EXISTS voice_interview_exempt boolean NOT NULL DEFAULT false;

-- Capture the current qualified population using the pre-interview definition.
UPDATE public.gamdir_profiles AS profile
   SET voice_interview_exempt = true
 WHERE profile.voice_interview_exempt = false
   AND public.gamdir_qualification_is_complete(profile.id);

CREATE TABLE IF NOT EXISTS public.gamdir_voice_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'pending_review', 'approved', 'rejected', 'expired')),
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number BETWEEN 1 AND 50),
  room_name text NOT NULL UNIQUE,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_index integer NOT NULL DEFAULT 0 CHECK (current_index BETWEEN 0 AND 5),
  overall_score numeric(4,1) CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 100)),
  recommendation text CHECK (recommendation IS NULL OR recommendation IN ('approve', 'reject')),
  summary text,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_activity_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  reviewed_by uuid REFERENCES public.gamdir_profiles(id),
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT gamdir_voice_interviews_questions_array CHECK (jsonb_typeof(questions) = 'array'),
  CONSTRAINT gamdir_voice_interviews_answers_array CHECK (jsonb_typeof(answers) = 'array')
);

CREATE INDEX IF NOT EXISTS gamdir_voice_interviews_user_idx
  ON public.gamdir_voice_interviews (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_voice_interviews_status_idx
  ON public.gamdir_voice_interviews (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS gamdir_voice_interviews_one_open_per_user
  ON public.gamdir_voice_interviews (user_id)
  WHERE status IN ('in_progress', 'pending_review');

ALTER TABLE public.gamdir_voice_interviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_interviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_interviews TO service_role;

-- Private, per-answer audio. Never public; playback is streamed by an
-- administrator-only route through the service role.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'gamdir-interview-recordings',
  'gamdir-interview-recordings',
  false,
  15728640,
  ARRAY['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/mpeg', 'audio/x-m4a']
)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Written stage only: documents approved and the latest v3 assessment passed.
CREATE OR REPLACE FUNCTION public.gamdir_written_assessment_is_approved(p_user_id uuid)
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
REVOKE ALL ON FUNCTION public.gamdir_written_assessment_is_approved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_written_assessment_is_approved(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_interview_is_approved(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_voice_interviews i
     WHERE i.user_id = p_user_id AND i.status = 'approved'
       AND i.reviewed_by IS NOT NULL AND i.reviewed_at IS NOT NULL
       AND jsonb_array_length(i.answers) = 5
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) TO service_role;

-- The single source of truth for task access. Written qualification plus an
-- approved interview (or a grandfathered/exempt profile), or an audited admin
-- qualification override.
CREATE OR REPLACE FUNCTION public.gamdir_qualification_is_complete(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.gamdir_qualification_overrides o
      JOIN public.gamdir_accounts account ON account.id = o.user_id AND account.status = 'active'
      JOIN public.gamdir_profiles profile ON profile.id = o.user_id AND profile.role = 'worker'
      WHERE o.user_id = p_user_id AND o.action = 'enabled'
        AND o.id = (SELECT latest.id FROM public.gamdir_qualification_overrides latest WHERE latest.user_id = p_user_id ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1)
    )
    OR (
      public.gamdir_written_assessment_is_approved(p_user_id)
      AND (
        public.gamdir_voice_interview_is_approved(p_user_id)
        OR coalesce((SELECT profile.voice_interview_exempt FROM public.gamdir_profiles profile WHERE profile.id = p_user_id), false)
      )
    );
$$;
REVOKE ALL ON FUNCTION public.gamdir_qualification_is_complete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_qualification_is_complete(uuid) TO service_role;

-- Start a new attempt. The browser supplies the generated opening question and
-- a server-generated room name; all eligibility, rate limits and uniqueness are
-- re-checked under a per-user lock.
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
  IF NOT public.gamdir_written_assessment_is_approved(p_user_id) THEN
    RAISE EXCEPTION 'interview_assessment_required' USING ERRCODE = 'P0001';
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
REVOKE ALL ON FUNCTION public.gamdir_interview_start(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_start(uuid, text, text) TO service_role;

-- Read the current question and the answer history before calling the AI.
CREATE OR REPLACE FUNCTION public.gamdir_interview_answer_context(
  p_interview_id uuid,
  p_user_id uuid,
  p_index integer
)
RETURNS TABLE (question text, question_index integer, total_questions integer, status text, answers jsonb, room_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.gamdir_voice_interviews%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.gamdir_voice_interviews WHERE id = p_interview_id;
  IF NOT FOUND OR v.user_id <> p_user_id THEN
    RAISE EXCEPTION 'interview_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v.status <> 'in_progress' OR p_index IS NULL OR p_index <> v.current_index OR p_index < 0 OR p_index >= 5 THEN
    RAISE EXCEPTION 'interview_question_out_of_order' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY SELECT
    coalesce((v.questions -> p_index ->> 'text'), ''),
    p_index,
    5,
    v.status,
    v.answers,
    v.room_name;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_answer_context(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_answer_context(uuid, uuid, integer) TO service_role;

-- Record one transcribed and evaluated answer. The fifth answer finalises the
-- attempt as pending_review and computes the weighted overall score.
CREATE OR REPLACE FUNCTION public.gamdir_interview_record_answer(
  p_interview_id uuid,
  p_user_id uuid,
  p_index integer,
  p_question text,
  p_transcript text,
  p_score numeric,
  p_feedback text,
  p_audio_path text,
  p_duration_ms integer,
  p_next_question text,
  p_fallback boolean DEFAULT false
)
RETURNS TABLE (status text, next_index integer, overall_score numeric, recommendation text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.gamdir_voice_interviews%ROWTYPE;
  v_transcript text := trim(coalesce(p_transcript, ''));
  v_question text := trim(coalesce(p_question, ''));
  v_feedback text := trim(coalesce(p_feedback, ''));
  v_next text := trim(coalesce(p_next_question, ''));
  v_answer jsonb;
  v_answers jsonb;
  v_next_index integer;
  v_avg numeric;
  v_recommendation text;
  v_summary text;
BEGIN
  SELECT * INTO v FROM public.gamdir_voice_interviews WHERE id = p_interview_id FOR UPDATE;
  IF NOT FOUND OR v.user_id <> p_user_id THEN
    RAISE EXCEPTION 'interview_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v.status <> 'in_progress' THEN
    RAISE EXCEPTION 'interview_not_active' USING ERRCODE = 'P0001';
  END IF;
  IF p_index IS NULL OR p_index <> v.current_index OR p_index < 0 OR p_index >= 5 THEN
    RAISE EXCEPTION 'interview_question_out_of_order' USING ERRCODE = 'P0001';
  END IF;
  IF length(v_transcript) < 2 OR length(v_transcript) > 4000 THEN
    RAISE EXCEPTION 'interview_transcript_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > 100 THEN
    RAISE EXCEPTION 'interview_score_invalid' USING ERRCODE = '22023';
  END IF;
  IF length(v_feedback) > 600 OR length(v_question) < 8 OR length(v_question) > 600 THEN
    RAISE EXCEPTION 'interview_evaluation_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_duration_ms IS NULL OR p_duration_ms < 2000 OR p_duration_ms > 120000 THEN
    RAISE EXCEPTION 'interview_duration_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_audio_path IS NULL
     OR p_audio_path !~ ('^' || p_user_id::text || '/' || p_interview_id::text || '/[0-9]+-[0-9a-f-]{36}\.(webm|ogg|wav|mp4|mpeg|m4a)$') THEN
    RAISE EXCEPTION 'interview_audio_path_invalid' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-interview-recordings' AND name = p_audio_path) THEN
    RAISE EXCEPTION 'interview_audio_missing' USING ERRCODE = 'P0001';
  END IF;

  v_answer := jsonb_build_object(
    'index', p_index,
    'question', v_question,
    'transcript', v_transcript,
    'score', round(greatest(0, least(100, p_score)), 1),
    'feedback', v_feedback,
    'audio_path', p_audio_path,
    'duration_ms', p_duration_ms,
    'fallback', coalesce(p_fallback, false),
    'created_at', clock_timestamp()
  );
  v_answers := v.answers || jsonb_build_array(v_answer);
  v_next_index := p_index + 1;

  IF v_next_index >= 5 THEN
    SELECT round(avg((answer ->> 'score')::numeric), 1) INTO v_avg
      FROM jsonb_array_elements(v_answers) AS answer;
    v_recommendation := CASE WHEN v_avg >= 70 THEN 'approve' ELSE 'reject' END;
    v_summary := format(
      'Completed 5 of 5 questions. Average score %s/100; AI recommendation: %s. Final decision requires administrator review.',
      v_avg, v_recommendation
    );
    UPDATE public.gamdir_voice_interviews
       SET answers = v_answers,
           current_index = 5,
           status = 'pending_review',
           overall_score = v_avg,
           recommendation = v_recommendation,
           summary = v_summary,
           completed_at = clock_timestamp(),
           last_activity_at = clock_timestamp(),
           updated_at = clock_timestamp()
     WHERE id = p_interview_id;
    RETURN QUERY SELECT 'pending_review'::text, 5, v_avg, v_recommendation;
    RETURN;
  END IF;

  IF length(v_next) < 8 OR length(v_next) > 600 THEN
    RAISE EXCEPTION 'interview_next_question_invalid' USING ERRCODE = '22023';
  END IF;

  UPDATE public.gamdir_voice_interviews
     SET answers = v_answers,
         questions = v.questions || jsonb_build_array(jsonb_build_object('index', v_next_index, 'text', v_next, 'created_at', clock_timestamp())),
         current_index = v_next_index,
         last_activity_at = clock_timestamp(),
         updated_at = clock_timestamp()
   WHERE id = p_interview_id;

  RETURN QUERY SELECT 'in_progress'::text, v_next_index, NULL::numeric, NULL::text;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_interview_expire(
  p_interview_id uuid,
  p_user_id uuid
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  UPDATE public.gamdir_voice_interviews
     SET status = 'expired', updated_at = clock_timestamp()
   WHERE id = p_interview_id AND user_id = p_user_id AND status = 'in_progress';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_expire(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_expire(uuid, uuid) TO service_role;

-- Administrator decision. Approval immediately satisfies the task-access gate;
-- rejection requires a reason and allows the contributor to retake.
CREATE OR REPLACE FUNCTION public.gamdir_interview_review(
  p_interview_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_reason text := trim(coalesce(p_reason, ''));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles p
    JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'interview_decision_invalid' USING ERRCODE = '22023';
  END IF;
  IF length(v_reason) < 12 OR length(v_reason) > 600 THEN
    RAISE EXCEPTION 'interview_reason_required' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_status FROM public.gamdir_voice_interviews WHERE id = p_interview_id FOR UPDATE;
  IF NOT FOUND OR v_status <> 'pending_review' THEN
    RAISE EXCEPTION 'interview_review_not_pending' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.gamdir_voice_interviews
     SET status = p_decision,
         reviewed_by = p_admin_id,
         reviewed_at = clock_timestamp(),
         rejection_reason = CASE WHEN p_decision = 'rejected' THEN v_reason ELSE NULL END,
         updated_at = clock_timestamp()
   WHERE id = p_interview_id;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_review(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_review(uuid, uuid, text, text) TO service_role;

COMMIT;
