-- Gamdir security and onboarding overhaul (13 Dec 2026)
-- 1. Network access control: IP bans, country bans and last-seen network data.
-- 2. AI voice interview: automatic approval at 40/100 and a 10-attempt lifetime limit.
-- 3. Task QA: a rejection is terminal and the task cannot be reassigned to that worker.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Access control
-- ---------------------------------------------------------------------------
ALTER TABLE public.gamdir_profiles
  ADD COLUMN IF NOT EXISTS last_ip inet,
  ADD COLUMN IF NOT EXISTS last_country text,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

CREATE TABLE IF NOT EXISTS public.ip_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address inet NOT NULL UNIQUE,
  reason text NOT NULL,
  banned_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.gamdir_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ip_bans_reason_length CHECK (char_length(reason) BETWEEN 4 AND 600)
);

CREATE TABLE IF NOT EXISTS public.country_bans (
  country_code text PRIMARY KEY,
  reason text NOT NULL DEFAULT 'Service is not available in this country.',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.gamdir_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT country_bans_code_format CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT country_bans_reason_length CHECK (char_length(reason) BETWEEN 4 AND 600)
);

CREATE INDEX IF NOT EXISTS ip_bans_active_idx
  ON public.ip_bans (ip_address)
  WHERE is_active;
CREATE INDEX IF NOT EXISTS country_bans_active_idx
  ON public.country_bans (country_code)
  WHERE is_active;

ALTER TABLE public.ip_bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.country_bans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ip_bans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.country_bans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ip_bans TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.country_bans TO service_role;

-- One round trip for the proxy to validate the signed session and role.
CREATE OR REPLACE FUNCTION public.gamdir_access_identity(p_user_id uuid)
RETURNS TABLE(email text, status text, session_version integer, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT account.email, account.status, account.session_version, profile.role
    FROM public.gamdir_accounts AS account
    LEFT JOIN public.gamdir_profiles AS profile ON profile.id = account.id
   WHERE account.id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.gamdir_access_identity(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_access_identity(uuid) TO service_role;

-- A single query answers whether this network is blocked and why. Expired IP
-- bans are ignored without deleting their audit trail.
CREATE OR REPLACE FUNCTION public.gamdir_access_ban_check(p_ip inet, p_country text)
RETURNS TABLE(blocked boolean, scope text, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_country text := nullif(upper(trim(coalesce(p_country, ''))), '');
  v_reason text;
BEGIN
  IF v_country IS NOT NULL AND v_country ~ '^[A-Z]{2}$' THEN
    SELECT coalesce(nullif(trim(ban.reason), ''), 'This country is not currently served by Gamdir.')
      INTO v_reason
      FROM public.country_bans AS ban
     WHERE ban.country_code = v_country AND ban.is_active
     LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT true, 'country'::text, v_reason;
      RETURN;
    END IF;
  END IF;

  IF p_ip IS NOT NULL THEN
    SELECT coalesce(nullif(trim(ban.reason), ''), 'This network is not permitted to access Gamdir.')
      INTO v_reason
      FROM public.ip_bans AS ban
     WHERE ban.ip_address = p_ip
       AND ban.is_active
       AND (ban.banned_until IS NULL OR ban.banned_until > clock_timestamp())
     LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT true, 'ip'::text, v_reason;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT false, NULL::text, NULL::text;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_access_ban_check(inet, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_access_ban_check(inet, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. AI voice interview: auto-approval and lifetime attempts
-- ---------------------------------------------------------------------------
ALTER TABLE public.gamdir_voice_interviews
  ADD COLUMN IF NOT EXISTS auto_approved boolean NOT NULL DEFAULT false;

-- Automatic approval is a first-class approval. Legacy manual approvals still
-- require an administrator id and timestamp.
CREATE OR REPLACE FUNCTION public.gamdir_voice_interview_is_approved(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_voice_interviews i
     WHERE i.user_id = p_user_id AND i.status = 'approved'
       AND jsonb_array_length(i.answers) = 5
       AND (i.auto_approved IS TRUE OR (i.reviewed_by IS NOT NULL AND i.reviewed_at IS NOT NULL))
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) TO service_role;

-- The return shape grows, so the old function must be dropped first.
DROP FUNCTION IF EXISTS public.gamdir_interview_complete_final(uuid, uuid, text, text, text, text);

-- The final platform question closes the attempt. Scores at or above 40 are
-- approved immediately; scores below 40 are rejected immediately. Both paths
-- schedule the 24-hour audio retention window.
CREATE OR REPLACE FUNCTION public.gamdir_interview_complete_final(
  p_interview_id uuid,
  p_user_id uuid,
  p_final_question text,
  p_final_transcript text,
  p_final_answer text,
  p_final_audio_path text
)
RETURNS TABLE(status text, overall_score numeric, recommendation text, auto_approved boolean, attempts_remaining integer, locked boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.gamdir_voice_interviews%ROWTYPE;
  v_score numeric;
  v_recommendation text;
  v_status text;
  v_used integer;
  v_remaining integer;
  v_reason text;
  v_summary text;
BEGIN
  SELECT * INTO v_row
    FROM public.gamdir_voice_interviews
   WHERE id = p_interview_id AND user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'interview_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.status <> 'in_progress'
     OR v_row.current_index <> 5
     OR jsonb_array_length(coalesce(v_row.answers, '[]'::jsonb)) <> 5
     OR v_row.final_transcript IS NOT NULL THEN
    RAISE EXCEPTION 'interview_final_question_already_submitted' USING ERRCODE = 'P0001';
  END IF;

  SELECT round(avg((item ->> 'score')::numeric), 1) INTO v_score
    FROM jsonb_array_elements(v_row.answers) AS item;

  SELECT count(*) INTO v_used
    FROM public.gamdir_voice_interviews
   WHERE user_id = v_row.user_id;
  v_remaining := greatest(0, 10 - v_used);

  IF v_score >= 40 THEN
    v_status := 'approved';
    v_recommendation := 'approve';
    v_reason := NULL;
    v_summary := format(
      'Completed 5 of 5 questions plus the final platform question. Average score %s/100 meets the 40/100 pass mark. Automatically approved; document upload unlocked without manual review.',
      v_score
    );
  ELSE
    v_status := 'rejected';
    v_recommendation := 'reject';
    v_reason := format(
      'Your interview score was %s/100, below the 40/100 pass mark. %s',
      v_score,
      CASE WHEN v_remaining > 0
        THEN format('You have %s attempt%s left.', v_remaining, CASE WHEN v_remaining = 1 THEN '' ELSE 's' END)
        ELSE 'You have used all 10 interview attempts.'
      END
    );
    v_summary := format(
      'Completed 5 of 5 questions plus the final platform question. Average score %s/100 is below the 40/100 pass mark. Automatically rejected.',
      v_score
    );
  END IF;

  UPDATE public.gamdir_voice_interviews
     SET final_question = p_final_question,
         final_transcript = p_final_transcript,
         final_answer = p_final_answer,
         final_audio_path = p_final_audio_path,
         status = v_status,
         completed_at = clock_timestamp(),
         last_activity_at = clock_timestamp(),
         overall_score = v_score,
         recommendation = v_recommendation,
         summary = v_summary,
         auto_approved = (v_status = 'approved'),
         reviewed_by = NULL,
         reviewed_at = clock_timestamp(),
         rejection_reason = v_reason,
         audio_delete_after = clock_timestamp() + interval '24 hours',
         updated_at = clock_timestamp()
   WHERE id = p_interview_id;

  RETURN QUERY SELECT v_status, v_score, v_recommendation, (v_status = 'approved'), v_remaining, (v_status <> 'approved' AND v_remaining <= 0);
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_interview_complete_final(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_complete_final(uuid, uuid, text, text, text, text) TO service_role;

-- Interview first. A worker has ten lifetime attempts; ten used attempts
-- permanently lock the interview. The five-per-day limit still applies.
CREATE OR REPLACE FUNCTION public.gamdir_interview_start(
  p_user_id uuid,
  p_room_name text,
  p_question text
)
RETURNS TABLE (interview_id uuid, attempt_number integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_attempt integer;
  v_used integer;
  v_failed integer;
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

  UPDATE public.gamdir_voice_interviews
     SET status = 'expired', updated_at = clock_timestamp()
   WHERE user_id = p_user_id AND status = 'in_progress'
     AND last_activity_at < clock_timestamp() - interval '2 hours';

  SELECT count(*), count(*) FILTER (WHERE status = 'rejected')
    INTO v_used, v_failed
    FROM public.gamdir_voice_interviews
   WHERE user_id = p_user_id;

  IF v_used >= 10 OR v_failed >= 10 THEN
    RAISE EXCEPTION 'interview_attempts_exhausted' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM public.gamdir_voice_interviews WHERE user_id = p_user_id AND status IN ('in_progress', 'pending_review')) THEN
    RAISE EXCEPTION 'interview_already_open' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.gamdir_voice_interviews WHERE user_id = p_user_id AND created_at > clock_timestamp() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'interview_attempt_limit' USING ERRCODE = 'P0001';
  END IF;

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

-- Keep the finale helpers service-role only as well (005 granted authenticated).
REVOKE ALL ON FUNCTION public.gamdir_interview_final_context(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_final_context(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_record_answer(uuid, uuid, integer, text, text, numeric, text, text, integer, text, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Permanent task rejection
-- ---------------------------------------------------------------------------
-- A rejected submission is terminal: the assignment is cancelled, not returned
-- to in_progress, so the worker cannot resubmit or reopen the task.
CREATE OR REPLACE FUNCTION public.admin_review_gamdir_task_submission(
  p_admin_id uuid,
  p_submission_id uuid,
  p_decision text,
  p_note text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_submission public.gamdir_task_submissions%ROWTYPE;
  v_task public.gamdir_tasks%ROWTYPE;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_amount numeric := 0;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'review_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'rejected' AND (v_note IS NULL OR length(v_note) < 12) THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_submission
    FROM public.gamdir_task_submissions AS submission
   WHERE submission.id = p_submission_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_submission.status <> 'submitted' THEN
    RAISE EXCEPTION 'submission_not_pending' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_task FROM public.gamdir_tasks AS task WHERE task.id = v_submission.task_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF p_decision = 'approved' THEN
    v_amount := CASE WHEN v_task.is_sample THEN 0 ELSE round(v_submission.pay_rate_usd, 2) END;

    IF v_amount > 0 THEN
      UPDATE public.gamdir_profiles AS profile
         SET wallet_balance_usd = coalesce(profile.wallet_balance_usd, 0) + v_amount
       WHERE profile.id = v_submission.user_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'worker_profile_missing' USING ERRCODE = 'P0002';
      END IF;
      INSERT INTO public.gamdir_wallet_ledger (
        user_id, amount_usd, kind, submission_id, note, created_by, created_at
      ) VALUES (
        v_submission.user_id, v_amount, 'task_payment', v_submission.id,
        'Task approved: ' || v_task.title, p_admin_id, v_now
      );
    END IF;

    UPDATE public.gamdir_task_submissions AS submission
       SET status = 'approved',
           reviewed_at = v_now,
           reviewed_by = p_admin_id,
           reviewer_note = v_note,
           paid_at = CASE WHEN v_amount > 0 THEN v_now ELSE NULL END,
           payout_amount_usd = v_amount
     WHERE submission.id = p_submission_id;

    UPDATE public.gamdir_task_assignments AS assignment
       SET status = 'completed', completed_at = v_now, updated_at = v_now
     WHERE assignment.id = v_submission.assignment_id;
  ELSE
    UPDATE public.gamdir_task_submissions AS submission
       SET status = 'rejected',
           reviewed_at = v_now,
           reviewed_by = p_admin_id,
           reviewer_note = v_note,
           paid_at = NULL,
           payout_amount_usd = 0
     WHERE submission.id = p_submission_id;

    -- Terminal. The worker queue reads this as "Task Rejected" and the
    -- assignment cannot be started, submitted or reassigned again.
    UPDATE public.gamdir_task_assignments AS assignment
       SET status = 'cancelled', updated_at = v_now
     WHERE assignment.id = v_submission.assignment_id;
  END IF;

  RETURN v_amount;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text) TO service_role;

-- Reassignment must not resurrect a permanently rejected task.
CREATE OR REPLACE FUNCTION public.admin_assign_gamdir_task(
  p_admin_id uuid,
  p_task_id uuid,
  p_user_id uuid,
  p_due_at timestamptz,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_task_status text;
  v_account_status text;
  v_role text;
  v_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'assignment_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND length(v_note) > 600 THEN
    RAISE EXCEPTION 'assignment_note_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_due_at IS NOT NULL AND p_due_at < v_now - interval '1 day' THEN
    RAISE EXCEPTION 'assignment_due_date_invalid' USING ERRCODE = '22023';
  END IF;

  SELECT task.status INTO v_task_status
    FROM public.gamdir_tasks AS task
   WHERE task.id = p_task_id
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_task_status <> 'open' THEN RAISE EXCEPTION 'task_not_open' USING ERRCODE = 'P0001'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.gamdir_task_submissions AS submission
     WHERE submission.task_id = p_task_id
       AND submission.user_id = p_user_id
       AND submission.status = 'rejected'
  ) THEN
    RAISE EXCEPTION 'task_rejected_permanent' USING ERRCODE = 'P0001';
  END IF;

  SELECT account.status INTO v_account_status
    FROM public.gamdir_accounts AS account
   WHERE account.id = p_user_id
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_account_status <> 'active' THEN RAISE EXCEPTION 'worker_inactive' USING ERRCODE = '42501'; END IF;

  SELECT profile.role INTO v_role FROM public.gamdir_profiles AS profile WHERE profile.id = p_user_id;
  IF v_role IS DISTINCT FROM 'worker' AND v_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_role = 'admin' THEN RAISE EXCEPTION 'worker_must_be_contributor' USING ERRCODE = '42501'; END IF;
  IF NOT public.gamdir_qualification_is_complete(p_user_id) THEN
    RAISE EXCEPTION 'worker_not_qualified' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.gamdir_task_assignments (
    task_id, user_id, assigned_by, status, note, due_at, assigned_at, updated_at
  ) VALUES (
    p_task_id, p_user_id, p_admin_id, 'assigned', v_note, p_due_at, v_now, v_now
  )
  ON CONFLICT (task_id, user_id) DO UPDATE
    SET assigned_by = EXCLUDED.assigned_by,
        status = 'assigned',
        note = EXCLUDED.note,
        due_at = EXCLUDED.due_at,
        assigned_at = v_now,
        updated_at = v_now,
        completed_at = NULL
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text) TO service_role;

COMMIT;
