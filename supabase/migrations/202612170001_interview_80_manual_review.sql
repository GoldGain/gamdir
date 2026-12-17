-- Voice interview: 80% automatic pass, otherwise administrator review.
-- Manual approval uses the same `approved` status and qualification gate.
BEGIN;

CREATE TABLE public.gamdir_interview_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id uuid NOT NULL REFERENCES public.gamdir_voice_interviews(id),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  admin_id uuid NOT NULL REFERENCES public.gamdir_profiles(id),
  previous_status text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  score numeric,
  note text NOT NULL CHECK (length(note) BETWEEN 12 AND 600),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gamdir_interview_review_events_created_idx ON public.gamdir_interview_review_events(created_at DESC);
ALTER TABLE public.gamdir_interview_review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_interview_review_events FROM PUBLIC, anon, authenticated, service_role;
-- Decisions are inserted only by the SECURITY DEFINER review transaction.
GRANT SELECT ON public.gamdir_interview_review_events TO service_role;

-- Old low-score automatic approvals must not bypass the new bar. Preserve
-- genuine administrator decisions and existing explicit administrator exemptions.
-- Historical failures remain reviewable, but only the latest attempt is queued.
UPDATE public.gamdir_voice_interviews
   SET status = 'rejected', auto_approved = false, reviewed_at = NULL,
       recommendation = 'reject',
       rejection_reason = format('Your interview score was %s/100, below the 80/100 (80%%) pass mark. This attempt is eligible for administrator review.', overall_score),
       summary = 'Below the current 80/100 (80%) pass mark; administrator approval is required.',
       updated_at = clock_timestamp()
 WHERE status = 'approved' AND auto_approved IS TRUE AND reviewed_by IS NULL
   AND (overall_score IS NULL OR overall_score < 80);

CREATE OR REPLACE FUNCTION public.gamdir_voice_interview_is_approved(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT p.voice_interview_exempt FROM public.gamdir_profiles p WHERE p.id = p_user_id), false)
    OR EXISTS (
      SELECT 1 FROM public.gamdir_voice_interviews i
       WHERE i.user_id = p_user_id AND i.status = 'approved'
         AND jsonb_array_length(i.answers) = 5
         AND (
           (i.auto_approved IS TRUE AND i.overall_score >= 80
             AND (SELECT avg((a ->> 'score')::numeric) FROM jsonb_array_elements(i.answers) a) >= 80)
           OR (i.auto_approved IS FALSE AND i.reviewed_by IS NOT NULL AND i.reviewed_at IS NOT NULL)
         )
    );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) TO service_role;

-- Normalize the latest historical automatic failures into the current pending
-- state. Older attempts and final administrator rejections stay unchanged.
UPDATE public.gamdir_voice_interviews i
   SET status = 'pending_review', reviewed_at = NULL, rejection_reason = NULL,
       summary = 'Below the current 80/100 (80%) automatic pass mark or awaiting a confirmed score. Pending administrator review; document upload remains locked.',
       updated_at = clock_timestamp()
  FROM public.gamdir_accounts a JOIN public.gamdir_profiles p ON p.id = a.id
 WHERE i.user_id = a.id AND a.status = 'active' AND p.role = 'worker'
   AND i.status = 'rejected' AND i.reviewed_by IS NULL
   AND (i.overall_score < 80 OR i.overall_score IS NULL)
   AND i.completed_at IS NOT NULL AND jsonb_array_length(i.answers) = 5
   AND i.id = (SELECT latest.id FROM public.gamdir_voice_interviews latest
       WHERE latest.user_id = i.user_id ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1)
   AND NOT public.gamdir_voice_interview_is_approved(i.user_id);

CREATE OR REPLACE FUNCTION public.gamdir_interview_record_answer(
  p_interview_id uuid, p_user_id uuid, p_index integer, p_question text,
  p_transcript text, p_score numeric, p_feedback text, p_audio_path text,
  p_duration_ms integer, p_next_question text, p_fallback boolean DEFAULT false
) RETURNS TABLE(status text, next_index integer, overall_score numeric, recommendation text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.gamdir_voice_interviews%ROWTYPE;
  v_answers jsonb;
  v_score numeric;
  v_recommendation text;
BEGIN
  SELECT * INTO v_row FROM public.gamdir_voice_interviews WHERE id = p_interview_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found'; END IF;
  IF v_row.status <> 'in_progress' THEN RAISE EXCEPTION 'interview_not_active'; END IF;
  IF v_row.current_index <> p_index OR p_index < 0 OR p_index > 4 THEN RAISE EXCEPTION 'interview_question_out_of_order'; END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > 100 OR p_score::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'interview_score_invalid';
  END IF;
  v_answers := coalesce(v_row.answers, '[]'::jsonb);
  IF jsonb_array_length(v_answers) <> p_index THEN RAISE EXCEPTION 'interview_question_out_of_order'; END IF;
  v_answers := v_answers || jsonb_build_object('index', p_index, 'question', p_question,
    'transcript', p_transcript, 'score', round(p_score, 2), 'feedback', p_feedback,
    'audio_path', p_audio_path, 'duration_ms', p_duration_ms, 'fallback', p_fallback, 'created_at', clock_timestamp());
  IF p_index = 4 THEN
    -- Never round a sub-80 score up into a pass.
    SELECT trunc(avg((item ->> 'score')::numeric), 1) INTO v_score FROM jsonb_array_elements(v_answers) item;
    v_recommendation := CASE WHEN v_score >= 80 THEN 'approve' ELSE 'reject' END;
    UPDATE public.gamdir_voice_interviews SET answers = v_answers, current_index = 5,
      last_activity_at = clock_timestamp(), overall_score = v_score,
      recommendation = v_recommendation, summary = NULL WHERE id = p_interview_id;
    RETURN QUERY SELECT 'in_progress'::text, 5, v_score, v_recommendation;
    RETURN;
  END IF;
  UPDATE public.gamdir_voice_interviews SET answers = v_answers, current_index = p_index + 1,
    questions = questions || jsonb_build_object('index', p_index + 1, 'text', p_next_question, 'created_at', clock_timestamp()),
    last_activity_at = clock_timestamp() WHERE id = p_interview_id;
  RETURN QUERY SELECT 'in_progress'::text, p_index + 1, NULL::numeric, NULL::text;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_interview_complete_final(
  p_interview_id uuid, p_user_id uuid, p_final_question text,
  p_final_transcript text, p_final_answer text, p_final_audio_path text
) RETURNS TABLE(status text, overall_score numeric, recommendation text, auto_approved boolean, attempts_remaining integer, locked boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.gamdir_voice_interviews%ROWTYPE;
  v_score numeric;
  v_status text;
  v_recommendation text;
  v_remaining integer;
BEGIN
  -- Same per-worker lock as interview_start and manual review prevents a retry
  -- from racing with a decision on an older attempt.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 2));
  SELECT * INTO v_row FROM public.gamdir_voice_interviews
    WHERE id = p_interview_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_row.status <> 'in_progress' OR v_row.current_index <> 5
    OR jsonb_array_length(coalesce(v_row.answers, '[]'::jsonb)) <> 5
    OR v_row.final_transcript IS NOT NULL THEN
    RAISE EXCEPTION 'interview_final_question_already_submitted';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_row.answers) a
    WHERE (a ->> 'score') IS NULL OR (a ->> 'score')::numeric < 0 OR (a ->> 'score')::numeric > 100
      OR (a ->> 'score') IN ('NaN', 'Infinity', '-Infinity')) THEN
    RAISE EXCEPTION 'interview_score_invalid';
  END IF;
  SELECT trunc(avg((item ->> 'score')::numeric), 1) INTO v_score FROM jsonb_array_elements(v_row.answers) item;
  SELECT greatest(0, 10 - count(*)::integer) INTO v_remaining FROM public.gamdir_voice_interviews WHERE user_id = p_user_id;
  IF v_score >= 80 THEN
    v_status := 'approved'; v_recommendation := 'approve';
  ELSE
    v_status := 'pending_review'; v_recommendation := 'reject';
  END IF;
  UPDATE public.gamdir_voice_interviews
    SET final_question = p_final_question, final_transcript = p_final_transcript,
      final_answer = p_final_answer, final_audio_path = p_final_audio_path,
      status = v_status, completed_at = clock_timestamp(), last_activity_at = clock_timestamp(),
      overall_score = v_score, recommendation = v_recommendation,
      summary = CASE WHEN v_status = 'approved'
        THEN format('Average score %s/100 meets the 80/100 (80%%) pass mark. Automatically approved; document upload unlocked.', v_score)
        ELSE format('Average score %s/100 is below the 80/100 (80%%) pass mark. Pending administrator review; document upload remains locked.', v_score) END,
      auto_approved = (v_status = 'approved'), reviewed_by = NULL,
      reviewed_at = CASE WHEN v_status = 'approved' THEN clock_timestamp() ELSE NULL END,
      rejection_reason = NULL,
      -- Keep the existing 24-hour-after-result recording privacy policy.
      audio_delete_after = clock_timestamp() + interval '24 hours', updated_at = clock_timestamp()
    WHERE id = p_interview_id;
  RETURN QUERY SELECT v_status, v_score, v_recommendation, (v_status = 'approved'), v_remaining,
    (v_status <> 'approved' AND v_remaining <= 0);
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_complete_final(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_complete_final(uuid, uuid, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_interview_review(
  p_interview_id uuid, p_admin_id uuid, p_decision text, p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.gamdir_voice_interviews%ROWTYPE;
  v_user_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
      WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'interview_decision_invalid'; END IF;
  IF length(v_reason) NOT BETWEEN 12 AND 600 THEN RAISE EXCEPTION 'interview_reason_required'; END IF;
  SELECT user_id INTO v_user_id FROM public.gamdir_voice_interviews WHERE id = p_interview_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 2));
  SELECT * INTO v_row FROM public.gamdir_voice_interviews WHERE id = p_interview_id FOR UPDATE;
  IF NOT (v_row.status = 'pending_review' OR (v_row.status = 'rejected' AND v_row.reviewed_by IS NULL))
    OR v_row.reviewed_by IS NOT NULL
    OR jsonb_array_length(v_row.answers) <> 5 OR v_row.completed_at IS NULL
    OR v_row.id <> (SELECT i.id FROM public.gamdir_voice_interviews i WHERE i.user_id = v_user_id ORDER BY i.created_at DESC, i.id DESC LIMIT 1)
    OR public.gamdir_voice_interview_is_approved(v_user_id) THEN
    RAISE EXCEPTION 'interview_review_not_pending';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_accounts a JOIN public.gamdir_profiles p ON p.id = a.id
      WHERE a.id = v_user_id AND a.status = 'active' AND p.role = 'worker') THEN
    RAISE EXCEPTION 'interview_account_ineligible';
  END IF;
  UPDATE public.gamdir_voice_interviews SET status = p_decision, auto_approved = false,
    reviewed_by = p_admin_id, reviewed_at = v_now,
    rejection_reason = CASE WHEN p_decision = 'rejected' THEN v_reason ELSE NULL END,
    audio_delete_after = coalesce(audio_delete_after, v_now + interval '24 hours'),
    updated_at = v_now, last_activity_at = v_now WHERE id = p_interview_id;
  INSERT INTO public.gamdir_interview_review_events(interview_id, user_id, admin_id, previous_status, decision, score, note, created_at)
    VALUES(p_interview_id, v_user_id, p_admin_id, v_row.status, p_decision, v_row.overall_score, v_reason, v_now);
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_review(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_review(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_interview_review_queue(p_admin_id uuid, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
RETURNS TABLE(interview_id uuid, user_id uuid, email text, name text, overall_score numeric,
  attempts_used bigint, attempt_number integer, completed_at timestamptz, status text, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
      WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    WITH latest AS (
      SELECT DISTINCT ON (i.user_id) i.id, i.user_id, i.status, i.overall_score, i.attempt_number,
        i.completed_at, i.reviewed_by, i.answers
      FROM public.gamdir_voice_interviews i ORDER BY i.user_id, i.created_at DESC, i.id DESC
    ), candidates AS (
      SELECT l.*, a.email,
        (SELECT v.holder_name FROM public.gamdir_verifications v WHERE v.user_id = l.user_id AND nullif(trim(v.holder_name), '') IS NOT NULL
          ORDER BY v.submitted_at DESC, v.id DESC LIMIT 1) AS worker_name,
        (SELECT count(*) FROM public.gamdir_voice_interviews all_attempts WHERE all_attempts.user_id = l.user_id) AS used
      FROM latest l JOIN public.gamdir_accounts a ON a.id = l.user_id JOIN public.gamdir_profiles p ON p.id = a.id
      WHERE a.status = 'active' AND p.role = 'worker' AND l.reviewed_by IS NULL
        AND l.completed_at IS NOT NULL AND jsonb_array_length(l.answers) = 5
        AND (l.status = 'pending_review' OR (l.status = 'rejected' AND l.overall_score < 80))
        AND NOT public.gamdir_voice_interview_is_approved(l.user_id)
    )
    SELECT c.id, c.user_id, c.email, c.worker_name, c.overall_score, c.used, c.attempt_number, c.completed_at, c.status, count(*) OVER ()
      FROM candidates c ORDER BY c.completed_at, c.id
      LIMIT greatest(1, least(coalesce(p_limit, 25), 100)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_review_queue(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_review_queue(uuid, integer, integer) TO service_role;

COMMIT;
