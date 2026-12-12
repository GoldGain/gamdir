-- Fix: gamdir_interview_start RETURNS TABLE declares attempt_number, which made
-- the unqualified max(attempt_number) reference ambiguous at runtime.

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

COMMIT;
