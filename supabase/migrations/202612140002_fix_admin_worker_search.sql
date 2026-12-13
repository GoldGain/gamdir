-- 202612140002_fix_admin_worker_search.sql
-- The assignment dialog previously filtered on gamdir_qualification_is_complete,
-- which requires an approved voice interview AND two approved documents in
-- storage. That left only one worker visible. Administrators must be able to
-- assign open tasks to every active worker or contributor whose identity or
-- latest verification is approved/verified (and, as before, to fully
-- qualified workers). This migration also lets the dialog label who is fully
-- qualified versus approved-but-not-yet-fully-qualified.
BEGIN;

CREATE OR REPLACE FUNCTION public.gamdir_worker_is_assignable(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.gamdir_accounts AS account
      JOIN public.gamdir_profiles AS profile ON profile.id = account.id
     WHERE account.id = p_user_id
       AND account.status = 'active'
       AND profile.role IN ('worker', 'contributor')
       AND (
         public.gamdir_qualification_is_complete(p_user_id)
         OR profile.identity_status IN ('approved', 'verified')
         OR EXISTS (
           SELECT 1 FROM public.gamdir_verifications AS verification
            WHERE verification.user_id = p_user_id
              AND verification.status IN ('approved', 'verified')
         )
         OR public.gamdir_voice_interview_is_approved(p_user_id)
       )
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_worker_is_assignable(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_worker_is_assignable(uuid) TO service_role;

-- The return type gains qualified/identity_status columns, so the function
-- must be dropped before it can be recreated.
DROP FUNCTION IF EXISTS public.search_gamdir_workers(uuid, text, integer);

CREATE FUNCTION public.search_gamdir_workers(
  p_admin_id uuid,
  p_query text DEFAULT NULL,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  certificate_id text,
  assessment_score smallint,
  active_assignments bigint,
  qualified boolean,
  identity_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_query text := nullif(trim(coalesce(p_query, '')), '');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'worker_search_limit_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN
    RAISE EXCEPTION 'worker_search_query_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT
      account.id,
      account.email,
      (
        SELECT verification.holder_name
          FROM public.gamdir_verifications AS verification
         WHERE verification.user_id = account.id
           AND verification.status IN ('approved', 'verified')
           AND verification.holder_name IS NOT NULL
         ORDER BY verification.reviewed_at DESC NULLS LAST
         LIMIT 1
      ) AS display_name,
      (
        SELECT verification.certificate_id
          FROM public.gamdir_verifications AS verification
         WHERE verification.user_id = account.id AND verification.certificate_id IS NOT NULL
         ORDER BY verification.submitted_at DESC
         LIMIT 1
      ) AS certificate_id,
      (
        SELECT assessment.score
          FROM public.gamdir_assessment_attempts AS assessment
         WHERE assessment.user_id = account.id AND assessment.review_status = 'approved'
         ORDER BY assessment.submitted_at DESC
         LIMIT 1
      ) AS assessment_score,
      (
        SELECT count(*) FROM public.gamdir_task_assignments AS assignment
         WHERE assignment.user_id = account.id
           AND assignment.status IN ('assigned', 'in_progress', 'submitted')
      )::bigint AS active_assignments,
      public.gamdir_qualification_is_complete(account.id) AS qualified,
      profile.identity_status
    FROM public.gamdir_accounts AS account
    JOIN public.gamdir_profiles AS profile ON profile.id = account.id
    WHERE account.status = 'active'
      AND profile.role IN ('worker', 'contributor')
      AND public.gamdir_worker_is_assignable(account.id)
  )
  SELECT candidates.id, candidates.email, candidates.display_name, candidates.certificate_id,
         candidates.assessment_score, candidates.active_assignments, candidates.qualified,
         candidates.identity_status
    FROM candidates
   WHERE v_query IS NULL
      OR candidates.email ILIKE '%' || v_query || '%'
      OR candidates.display_name ILIKE '%' || v_query || '%'
      OR candidates.certificate_id ILIKE '%' || v_query || '%'
   ORDER BY candidates.qualified DESC, candidates.display_name NULLS LAST, candidates.email
   LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.search_gamdir_workers(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_gamdir_workers(uuid, text, integer) TO service_role;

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
  IF v_role = 'admin' THEN RAISE EXCEPTION 'worker_must_be_contributor' USING ERRCODE = '42501'; END IF;
  IF v_role IS DISTINCT FROM 'worker' AND v_role IS DISTINCT FROM 'contributor' THEN
    RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.gamdir_worker_is_assignable(p_user_id) THEN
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
