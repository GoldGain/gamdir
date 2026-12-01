-- Ordinary task catalog visibility and kind metadata, plus scoped catalog/access RPCs.
-- No voice session, invitation, recording, credit, or review objects are created here.

ALTER TABLE public.gamdir_tasks
  ADD COLUMN IF NOT EXISTS marketplace_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS task_kind text NOT NULL DEFAULT 'standard';

-- Preserve the existing public catalog: only open, non-sample tasks were shown there.
UPDATE public.gamdir_tasks
   SET marketplace_visible = true
 WHERE status = 'open' AND is_sample = false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
     WHERE conname = 'gamdir_tasks_task_kind_check'
       AND conrelid = 'public.gamdir_tasks'::regclass
  ) THEN
    ALTER TABLE public.gamdir_tasks
      ADD CONSTRAINT gamdir_tasks_task_kind_check
      CHECK (task_kind IN ('standard', 'voice_conversation'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
     WHERE conname = 'gamdir_tasks_voice_public_check'
       AND conrelid = 'public.gamdir_tasks'::regclass
  ) THEN
    ALTER TABLE public.gamdir_tasks
      ADD CONSTRAINT gamdir_tasks_voice_public_check
      CHECK (task_kind <> 'voice_conversation' OR marketplace_visible = true);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS gamdir_tasks_public_catalog_idx
  ON public.gamdir_tasks (status, marketplace_visible, tier_requirement, title, id);
CREATE INDEX IF NOT EXISTS gamdir_task_assignments_owner_active_idx
  ON public.gamdir_task_assignments (user_id, task_id)
  WHERE status <> 'cancelled';
ALTER TABLE public.gamdir_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_tasks FROM PUBLIC, anon, authenticated;

-- Admin-only complete library listing. The existing RPC remains unchanged so its
-- deployed return shape is not replaced; this one includes visibility and kind.
CREATE OR REPLACE FUNCTION public.list_gamdir_admin_task_library(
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
  category_id uuid,
  category_name text,
  tier_requirement integer,
  pay_rate_usd numeric,
  is_sample boolean,
  status text,
  marketplace_visible boolean,
  task_kind text,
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
    SELECT task.id, task.title, task.description, task.category_id,
      category.name AS category_name, task.tier_requirement, task.pay_rate_usd,
      task.is_sample, task.status, task.marketplace_visible, task.task_kind,
      task.archived_at, task.created_at,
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
      AND (v_query IS NULL OR task.title ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
           OR task.description ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
           OR task.instructions ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!')
  )
  SELECT filtered.*, count(*) OVER () AS total_count
    FROM filtered
   ORDER BY (filtered.status = 'open') DESC, filtered.created_at DESC, filtered.id
   LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_task_library(uuid, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_task_library(uuid, text, uuid, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_set_gamdir_task_marketplace_visibility(
  p_admin_id uuid,
  p_task_id uuid,
  p_marketplace_visible boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_kind text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_marketplace_visible IS NULL THEN
    RAISE EXCEPTION 'task_visibility_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT task.task_kind INTO v_kind
    FROM public.gamdir_tasks AS task WHERE task.id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_kind = 'voice_conversation' AND p_marketplace_visible = false THEN
    RAISE EXCEPTION 'voice_task_must_be_public' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.gamdir_tasks AS task
     SET marketplace_visible = p_marketplace_visible, updated_at = clock_timestamp()
   WHERE task.id = p_task_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_gamdir_task_marketplace_visibility(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_gamdir_task_marketplace_visibility(uuid, uuid, boolean) TO service_role;

-- Database-backed worker catalog. All user-provided filters are bound RPC values;
-- literal substring search escapes LIKE metacharacters and is not SQL text.
CREATE OR REPLACE FUNCTION public.list_gamdir_public_tasks(
  p_query text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 24
)
RETURNS TABLE (
  id uuid,
  title text,
  description text,
  tier_requirement integer,
  category_id uuid,
  category_name text,
  status text,
  is_sample boolean,
  pay_rate_usd numeric,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_query text := nullif(trim(coalesce(p_query, '')), '');
  v_category text := nullif(trim(coalesce(p_category, '')), '');
BEGIN
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'public_task_page_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_query IS NOT NULL AND length(v_query) > 100 THEN
    RAISE EXCEPTION 'public_task_query_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_category IS NOT NULL AND length(v_category) > 120 THEN
    RAISE EXCEPTION 'public_task_category_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT task.id, task.title, task.description, task.tier_requirement,
      task.category_id, category.name AS category_name, task.status,
      task.is_sample, task.pay_rate_usd
    FROM public.gamdir_tasks AS task
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    WHERE task.status = 'open'
      AND task.marketplace_visible = true
      AND task.task_kind = 'standard'
      AND (v_category IS NULL OR category.name = v_category)
      AND (v_query IS NULL
        OR task.title ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
        OR coalesce(task.description, '') ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
        OR coalesce(category.name, '') ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!')
  )
  SELECT filtered.*, count(*) OVER () AS total_count
    FROM filtered
   ORDER BY filtered.tier_requirement, filtered.title, filtered.id
   LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_public_tasks(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_public_tasks(text, text, integer, integer) TO service_role;

-- The authenticated server passes its resolved session user id. An assignment
-- owner keeps access after archive/hide; other users get no row, with no details.
CREATE OR REPLACE FUNCTION public.get_gamdir_worker_task_details(
  p_user_id uuid,
  p_task_id uuid
)
RETURNS TABLE (
  instructions text,
  pay_rate_usd numeric,
  tier_requirement integer,
  is_sample boolean,
  status text,
  marketplace_visible boolean,
  task_kind text,
  assignment_owned boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_user_id IS NULL OR p_task_id IS NULL THEN
    RAISE EXCEPTION 'task_access_invalid_request' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT task.instructions, task.pay_rate_usd, task.tier_requirement,
         task.is_sample, task.status, task.marketplace_visible, task.task_kind,
         EXISTS (
           SELECT 1 FROM public.gamdir_task_assignments AS assignment
            WHERE assignment.task_id = task.id
              AND assignment.user_id = p_user_id
              AND assignment.status <> 'cancelled'
         ) AS assignment_owned
    FROM public.gamdir_tasks AS task
    JOIN public.gamdir_accounts AS account ON account.id = p_user_id
    JOIN public.gamdir_profiles AS profile ON profile.id = account.id
   WHERE task.id = p_task_id
     AND task.task_kind = 'standard'
     AND account.status = 'active'
     AND profile.role = 'worker'
     AND ((task.status = 'open' AND task.marketplace_visible = true)
       OR EXISTS (
           SELECT 1 FROM public.gamdir_task_assignments AS assignment
            WHERE assignment.task_id = task.id
              AND assignment.user_id = p_user_id
              AND assignment.status <> 'cancelled'
         ));
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_worker_task_details(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_worker_task_details(uuid, uuid) TO service_role;

-- Private assignment stays available to hidden open standard tasks, but voice
-- conversation records are categorically excluded from this RPC.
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
  v_task_kind text;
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

  SELECT task.status, task.task_kind INTO v_task_status, v_task_kind
    FROM public.gamdir_tasks AS task WHERE task.id = p_task_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_task_kind = 'voice_conversation' THEN
    RAISE EXCEPTION 'voice_task_private_assignment_forbidden' USING ERRCODE = 'P0001';
  END IF;
  IF v_task_status <> 'open' THEN RAISE EXCEPTION 'task_not_open' USING ERRCODE = 'P0001'; END IF;

  SELECT account.status INTO v_account_status
    FROM public.gamdir_accounts AS account WHERE account.id = p_user_id FOR SHARE;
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
  ) VALUES (p_task_id, p_user_id, p_admin_id, 'assigned', v_note, p_due_at, v_now, v_now)
  ON CONFLICT (task_id, user_id) DO UPDATE
    SET assigned_by = EXCLUDED.assigned_by, status = 'assigned', note = EXCLUDED.note,
        due_at = EXCLUDED.due_at, assigned_at = v_now, updated_at = v_now,
        completed_at = NULL
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text) TO service_role;
