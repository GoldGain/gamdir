-- December 2026 operations console: task library authorship, private task
-- assignment, notification audit trail, and the RPCs that power the rebuilt
-- admin portal and the worker "My Assigned Tasks" view.
--
-- Every function below is SECURITY DEFINER with a fixed search path, re-checks
-- the caller's administrator role from the database, receives all values as
-- bound parameters (no dynamic SQL), and is executable only by service_role.

-- ---------------------------------------------------------------------------
-- Task library metadata
-- ---------------------------------------------------------------------------
ALTER TABLE public.gamdir_tasks
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS gamdir_tasks_created_idx
  ON public.gamdir_tasks (created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_tasks_title_search_idx
  ON public.gamdir_tasks (lower(title));

-- ---------------------------------------------------------------------------
-- Private assignments: one worker per task assignment row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gamdir_task_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'assigned',
  note text,
  due_at timestamptz,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT gamdir_task_assignments_status_check
    CHECK (status IN ('assigned', 'in_progress', 'submitted', 'completed', 'cancelled')),
  CONSTRAINT gamdir_task_assignments_unique UNIQUE (task_id, user_id)
);
CREATE INDEX IF NOT EXISTS gamdir_task_assignments_user_idx
  ON public.gamdir_task_assignments (user_id, assigned_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_task_assignments_task_idx
  ON public.gamdir_task_assignments (task_id);
CREATE INDEX IF NOT EXISTS gamdir_task_assignments_assigned_idx
  ON public.gamdir_task_assignments (assigned_at DESC);
ALTER TABLE public.gamdir_task_assignments ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Notification audit trail. Only outcome metadata is stored; never the body
-- of the message or any credential.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gamdir_email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  recipient text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL,
  detail text,
  related_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gamdir_email_events_kind_check
    CHECK (kind IN ('task_assigned', 'task_reminder', 'account_banned')),
  CONSTRAINT gamdir_email_events_status_check
    CHECK (status IN ('sent', 'failed', 'skipped'))
);
CREATE INDEX IF NOT EXISTS gamdir_email_events_user_kind_created_idx
  ON public.gamdir_email_events (user_id, kind, created_at DESC);
ALTER TABLE public.gamdir_email_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.gamdir_task_assignments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.gamdir_email_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_task_assignments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_email_events TO service_role;

-- ---------------------------------------------------------------------------
-- Overview metrics for the operations console.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_gamdir_admin_overview(p_admin_id uuid)
RETURNS TABLE (
  total_users bigint,
  pending_documents bigint,
  pending_assessments bigint,
  tasks_assigned bigint,
  active_assignments bigint,
  total_paid_usd numeric,
  open_tasks bigint,
  qualified_workers bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM public.gamdir_profiles AS profile
      JOIN public.gamdir_accounts AS account ON account.id = profile.id
     WHERE profile.id = p_admin_id AND profile.role = 'admin' AND account.status = 'active'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT
      (SELECT count(*) FROM public.gamdir_accounts)::bigint,
      (SELECT count(*) FROM public.gamdir_verifications WHERE status = 'pending')::bigint,
      (SELECT count(*) FROM public.gamdir_assessment_attempts
        WHERE review_status IN ('pending_review', 'pending_admin_review'))::bigint,
      (SELECT count(*) FROM public.gamdir_task_assignments)::bigint,
      (SELECT count(*) FROM public.gamdir_task_assignments
        WHERE status IN ('assigned', 'in_progress', 'submitted'))::bigint,
      (SELECT coalesce(sum(payout.amount_usd), 0)::numeric
         FROM public.gamdir_payouts AS payout WHERE payout.status = 'paid'),
      (SELECT count(*) FROM public.gamdir_tasks WHERE status = 'open')::bigint,
      (SELECT count(*) FROM public.gamdir_profiles AS profile
         JOIN public.gamdir_accounts AS account ON account.id = profile.id
        WHERE account.status = 'active' AND profile.role <> 'admin'
          AND public.gamdir_qualification_is_complete(profile.id))::bigint;
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_admin_overview(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_admin_overview(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Searchable, paginated user directory.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_gamdir_admin_users(
  p_admin_id uuid,
  p_query text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  certificate_id text,
  assessment_score smallint,
  wallet_balance_usd numeric,
  status text,
  role text,
  created_at timestamptz,
  ban_reason text,
  document_status text,
  qualified boolean,
  total_count bigint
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
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'admin_user_page_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN
    RAISE EXCEPTION 'admin_user_query_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      account.id,
      account.email,
      account.status,
      account.created_at,
      account.ban_reason,
      profile.role,
      coalesce(profile.wallet_balance_usd, 0)::numeric AS wallet_balance_usd,
      (
        SELECT verification.holder_name
          FROM public.gamdir_verifications AS verification
         WHERE verification.user_id = account.id
           AND verification.status = 'approved'
           AND verification.holder_name IS NOT NULL
         ORDER BY verification.reviewed_at DESC NULLS LAST, verification.submitted_at DESC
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
         WHERE assessment.user_id = account.id
         ORDER BY assessment.submitted_at DESC
         LIMIT 1
      ) AS assessment_score,
      (
        SELECT verification.status
          FROM public.gamdir_verifications AS verification
         WHERE verification.user_id = account.id
         ORDER BY verification.submitted_at DESC
         LIMIT 1
      ) AS document_status,
      public.gamdir_qualification_is_complete(account.id) AS qualified
    FROM public.gamdir_accounts AS account
    LEFT JOIN public.gamdir_profiles AS profile ON profile.id = account.id
  ), filtered AS (
    SELECT base.*
      FROM base
     WHERE v_query IS NULL
        OR base.email ILIKE '%' || v_query || '%'
        OR base.display_name ILIKE '%' || v_query || '%'
  )
  SELECT
    filtered.id,
    filtered.email,
    filtered.display_name,
    filtered.certificate_id,
    filtered.assessment_score,
    filtered.wallet_balance_usd,
    filtered.status,
    filtered.role,
    filtered.created_at,
    filtered.ban_reason,
    filtered.document_status,
    filtered.qualified,
    count(*) OVER () AS total_count
  FROM filtered
  ORDER BY filtered.created_at DESC, filtered.id
  LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_users(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_users(uuid, text, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- Task library listing with assignment rollups.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_gamdir_admin_tasks(
  p_admin_id uuid,
  p_query text DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  id uuid,
  title text,
  description text,
  instructions text,
  category_id uuid,
  category_name text,
  tier_requirement integer,
  pay_rate_usd numeric,
  is_sample boolean,
  status text,
  archived_at timestamptz,
  created_at timestamptz,
  assigned_count bigint,
  active_count bigint,
  completed_count bigint,
  total_count bigint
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
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'admin_task_page_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN
    RAISE EXCEPTION 'admin_task_query_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      task.id, task.title, task.description, task.instructions, task.category_id,
      category.name AS category_name, task.tier_requirement, task.pay_rate_usd,
      task.is_sample, task.status, task.archived_at, task.created_at,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id)::bigint AS assigned_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id
          AND assignment.status IN ('assigned', 'in_progress', 'submitted'))::bigint AS active_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id AND assignment.status = 'completed')::bigint AS completed_count
    FROM public.gamdir_tasks AS task
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    WHERE (p_category_id IS NULL OR task.category_id = p_category_id)
      AND (v_query IS NULL OR task.title ILIKE '%' || v_query || '%'
           OR task.description ILIKE '%' || v_query || '%'
           OR task.instructions ILIKE '%' || v_query || '%')
  )
  SELECT filtered.*, count(*) OVER () AS total_count
    FROM filtered
   ORDER BY (filtered.status = 'open') DESC, filtered.created_at DESC, filtered.id
   LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_tasks(uuid, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_tasks(uuid, text, uuid, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- Verified worker search used by the assignment dialog.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_gamdir_workers(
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
  active_assignments bigint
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
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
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
           AND verification.status = 'approved'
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
      )::bigint AS active_assignments
    FROM public.gamdir_accounts AS account
    JOIN public.gamdir_profiles AS profile ON profile.id = account.id
    WHERE account.status = 'active'
      AND profile.role <> 'admin'
      AND public.gamdir_qualification_is_complete(account.id)
  )
  SELECT candidates.id, candidates.email, candidates.display_name, candidates.certificate_id,
         candidates.assessment_score, candidates.active_assignments
    FROM candidates
   WHERE v_query IS NULL
      OR candidates.email ILIKE '%' || v_query || '%'
      OR candidates.display_name ILIKE '%' || v_query || '%'
   ORDER BY candidates.display_name NULLS LAST, candidates.email
   LIMIT p_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.search_gamdir_workers(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_gamdir_workers(uuid, text, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- Create / archive tasks in the library.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_gamdir_task(
  p_admin_id uuid,
  p_title text,
  p_description text,
  p_instructions text,
  p_category_id uuid,
  p_tier_requirement integer,
  p_pay_rate_usd numeric,
  p_is_sample boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_title text := trim(coalesce(p_title, ''));
  v_description text := nullif(trim(coalesce(p_description, '')), '');
  v_instructions text := trim(coalesce(p_instructions, ''));
  v_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF length(v_title) < 4 OR length(v_title) > 160 THEN
    RAISE EXCEPTION 'task_title_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_description IS NOT NULL AND length(v_description) > 2000 THEN
    RAISE EXCEPTION 'task_description_invalid' USING ERRCODE = '22023';
  END IF;
  IF length(v_instructions) < 10 OR length(v_instructions) > 8000 THEN
    RAISE EXCEPTION 'task_instructions_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_tier_requirement IS NULL OR p_tier_requirement < 1 OR p_tier_requirement > 5 THEN
    RAISE EXCEPTION 'task_tier_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_pay_rate_usd IS NULL OR p_pay_rate_usd < 0 OR p_pay_rate_usd > 100000 THEN
    RAISE EXCEPTION 'task_rate_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.gamdir_categories WHERE id = p_category_id
  ) THEN
    RAISE EXCEPTION 'task_category_invalid' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.gamdir_tasks (
    title, description, instructions, category_id, tier_requirement,
    pay_rate_usd, is_sample, status, created_by, created_at, updated_at
  ) VALUES (
    v_title, v_description, v_instructions, p_category_id, p_tier_requirement,
    round(p_pay_rate_usd, 2), coalesce(p_is_sample, true), 'open', p_admin_id,
    clock_timestamp(), clock_timestamp()
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_create_gamdir_task(uuid, text, text, text, uuid, integer, numeric, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_gamdir_task(uuid, text, text, text, uuid, integer, numeric, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_set_gamdir_task_archived(
  p_admin_id uuid,
  p_task_id uuid,
  p_archived boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_archived IS NULL THEN
    RAISE EXCEPTION 'task_archive_invalid' USING ERRCODE = '22023';
  END IF;

  UPDATE public.gamdir_tasks AS task
     SET status = CASE WHEN p_archived THEN 'archived' ELSE 'open' END,
         archived_at = CASE WHEN p_archived THEN clock_timestamp() ELSE NULL END,
         updated_at = clock_timestamp()
   WHERE task.id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_gamdir_task_archived(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_gamdir_task_archived(uuid, uuid, boolean) TO service_role;

-- ---------------------------------------------------------------------------
-- Assign an open task to exactly one verified worker.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Worker view: only rows owned by the supplied account are returned.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_gamdir_worker_assignments(p_user_id uuid)
RETURNS TABLE (
  assignment_id uuid,
  task_id uuid,
  title text,
  description text,
  instructions text,
  category_name text,
  status text,
  note text,
  due_at timestamptz,
  assigned_at timestamptz,
  is_sample boolean,
  pay_rate_usd numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'assignment_invalid_request' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT
      assignment.id,
      task.id,
      task.title,
      task.description,
      task.instructions,
      category.name,
      assignment.status,
      assignment.note,
      assignment.due_at,
      assignment.assigned_at,
      task.is_sample,
      task.pay_rate_usd
    FROM public.gamdir_task_assignments AS assignment
    JOIN public.gamdir_tasks AS task ON task.id = assignment.task_id
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    WHERE assignment.user_id = p_user_id
    ORDER BY (assignment.status IN ('assigned', 'in_progress', 'submitted')) DESC,
             assignment.assigned_at DESC
    LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_worker_assignments(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_worker_assignments(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Reminder throttle helper: at most one reminder per worker per 10 minutes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gamdir_reminder_allowed(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.gamdir_email_events AS event
     WHERE event.user_id = p_user_id
       AND event.kind = 'task_reminder'
       AND event.created_at > clock_timestamp() - interval '10 minutes'
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_reminder_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_reminder_allowed(uuid) TO service_role;
