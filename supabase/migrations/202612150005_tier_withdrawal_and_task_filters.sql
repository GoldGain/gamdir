-- Gamdir operations follow-up: tier promotion, Binance Pay, withdrawal windows,
-- and complete admin task filtering. No user data or submissions are deleted.
BEGIN;

ALTER TABLE public.gamdir_profiles
  ADD COLUMN IF NOT EXISTS tier_promotion_notice text;

-- Normalize legacy Tier 4/5 requirements to the top supported Tier 3. Only the
-- access requirement changes: rates, assignments, submissions and audit survive.
UPDATE public.gamdir_tasks SET tier_requirement = 3 WHERE tier_requirement > 3;
UPDATE public.gamdir_profiles SET tier_level = 3 WHERE tier_level > 3;
ALTER TABLE public.gamdir_profiles DROP CONSTRAINT IF EXISTS gamdir_profiles_tier_level_check;
ALTER TABLE public.gamdir_profiles ADD CONSTRAINT gamdir_profiles_tier_level_check CHECK (tier_level BETWEEN 0 AND 3);
ALTER TABLE public.gamdir_tasks DROP CONSTRAINT IF EXISTS gamdir_tasks_tier_requirement_check;
ALTER TABLE public.gamdir_tasks ADD CONSTRAINT gamdir_tasks_tier_requirement_check CHECK (tier_requirement BETWEEN 1 AND 3);

ALTER TABLE public.gamdir_email_events DROP CONSTRAINT IF EXISTS gamdir_email_events_kind_check;
ALTER TABLE public.gamdir_email_events ADD CONSTRAINT gamdir_email_events_kind_check
  CHECK (kind IN ('task_assigned', 'task_reminder', 'account_banned', 'document_approved', 'document_rejected', 'tier_promoted'));

CREATE TABLE IF NOT EXISTS public.gamdir_tier_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  changed_by uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  from_tier smallint NOT NULL CHECK (from_tier >= 0 AND from_tier <= 3),
  to_tier smallint NOT NULL CONSTRAINT gamdir_tier_events_to_tier_check CHECK (to_tier BETWEEN 1 AND 3 AND to_tier = from_tier + 1),
  note text NOT NULL CHECK (length(trim(note)) BETWEEN 12 AND 600),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gamdir_tier_events_user_created_idx ON public.gamdir_tier_events(user_id, created_at DESC);
ALTER TABLE public.gamdir_tier_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_tier_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.gamdir_tier_events TO service_role;
-- Reuse the existing append-only history guard; never replace rejection guards.
DROP TRIGGER IF EXISTS gamdir_tier_events_immutable ON public.gamdir_tier_events;
CREATE TRIGGER gamdir_tier_events_immutable BEFORE UPDATE OR DELETE ON public.gamdir_tier_events
FOR EACH ROW EXECUTE FUNCTION public.gamdir_task_control_history_immutable();

CREATE OR REPLACE FUNCTION public.admin_promote_gamdir_worker(
  p_admin_id uuid, p_user_id uuid, p_target_tier integer, p_note text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_role text; v_status text; v_current integer; v_note text := trim(coalesce(p_note, ''));
BEGIN
  -- Hold the administrator's role/status through the change, not just a stale
  -- authorization read. Account-before-profile matches the payout lock order.
  SELECT a.status INTO v_status FROM public.gamdir_accounts a WHERE a.id = p_admin_id FOR SHARE;
  IF v_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  SELECT p.role INTO v_role FROM public.gamdir_profiles p WHERE p.id = p_admin_id FOR SHARE;
  IF v_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_user_id IS NULL OR p_target_tier IS NULL OR p_target_tier NOT BETWEEN 1 AND 3 OR length(v_note) < 12 OR length(v_note) > 600 THEN
    RAISE EXCEPTION 'tier_promotion_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT a.status INTO v_status FROM public.gamdir_accounts a WHERE a.id = p_user_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'worker_inactive' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(p.tier_level, 0) INTO v_current FROM public.gamdir_profiles p
   WHERE p.id = p_user_id AND p.role IN ('worker', 'contributor') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_target_tier <> v_current + 1 THEN RAISE EXCEPTION 'tier_promotion_order' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.gamdir_profiles SET tier_level = p_target_tier,
    tier_promotion_notice = format('Congratulations! You have been promoted to Tier %s. You now have access to higher-paying tasks.', p_target_tier)
   WHERE id = p_user_id;
  INSERT INTO public.gamdir_tier_events(user_id, changed_by, from_tier, to_tier, note)
  VALUES (p_user_id, p_admin_id, v_current, p_target_tier, v_note);
  RETURN p_target_tier;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_promote_gamdir_worker(uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_promote_gamdir_worker(uuid, uuid, integer, text) TO service_role;

ALTER TABLE public.gamdir_payout_methods DROP CONSTRAINT IF EXISTS gamdir_payout_methods_method_type_check;
ALTER TABLE public.gamdir_payout_methods ADD CONSTRAINT gamdir_payout_methods_method_type_check CHECK (method_type IN ('Wise', 'Bank', 'Airtm', 'Binance Pay (USDT)'));
ALTER TABLE public.gamdir_payouts DROP CONSTRAINT IF EXISTS gamdir_payouts_method_type_snapshot_check;
ALTER TABLE public.gamdir_payouts ADD CONSTRAINT gamdir_payouts_method_type_snapshot_check CHECK (payout_method_type_snapshot IS NULL OR payout_method_type_snapshot IN ('Wise', 'Bank', 'Airtm', 'Binance Pay (USDT)'));

-- The latest payout RPC uses Africa/Nairobi, not UTC or the session timezone.
-- An index is the final arbiter even at REPEATABLE READ, where a trigger's
-- advisory-lock + EXISTS check alone can see an old snapshot. All outcomes,
-- including rejected requests, consume the day's allowance. Legacy payouts do not.
-- If historical duplicates exist, fail without changing/deleting any history.
CREATE UNIQUE INDEX IF NOT EXISTS gamdir_payouts_worker_request_day_key
  ON public.gamdir_payouts (user_id, ((created_at AT TIME ZONE 'Africa/Nairobi')::date))
  WHERE request_origin = 'worker_request';

CREATE OR REPLACE FUNCTION public.gamdir_guard_worker_payout_window()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_day date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD.request_origin = 'worker_request' OR NEW.request_origin = 'worker_request')
       AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.request_origin IS DISTINCT FROM OLD.request_origin OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
      RAISE EXCEPTION 'payout_request_identity_immutable' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.request_origin = 'worker_request' THEN
    v_day := (NEW.created_at AT TIME ZONE 'Africa/Nairobi')::date;
    IF extract(isodow FROM (NEW.created_at AT TIME ZONE 'Africa/Nairobi')) <> 3 THEN RAISE EXCEPTION 'payout_wednesday_only' USING ERRCODE = 'P0001'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('gamdir:payout:' || NEW.user_id::text || ':' || v_day::text, 0));
    IF EXISTS (SELECT 1 FROM public.gamdir_payouts p WHERE p.user_id = NEW.user_id AND p.request_origin = 'worker_request' AND (p.created_at AT TIME ZONE 'Africa/Nairobi')::date = v_day) THEN
      RAISE EXCEPTION 'payout_one_per_wednesday' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS gamdir_worker_payout_window ON public.gamdir_payouts;
CREATE TRIGGER gamdir_worker_payout_window BEFORE INSERT OR UPDATE ON public.gamdir_payouts FOR EACH ROW EXECUTE FUNCTION public.gamdir_guard_worker_payout_window();
REVOKE ALL ON FUNCTION public.gamdir_guard_worker_payout_window() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_gamdir_payout_request(p_user_id uuid, p_amount numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_account_status text; v_tier integer; v_balance numeric; v_reserved numeric; v_method public.gamdir_payout_methods%ROWTYPE; v_payout_id uuid; v_now timestamptz; v_day date;
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount = 'NaN'::numeric OR p_amount = 'Infinity'::numeric OR p_amount <> round(p_amount, 2) THEN RAISE EXCEPTION 'payout_amount_invalid' USING ERRCODE = '22023'; END IF;
  SELECT account.status INTO v_account_status FROM public.gamdir_accounts account WHERE account.id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_account_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'payout_account_inactive' USING ERRCODE = '42501'; END IF;
  SELECT profile.tier_level, coalesce(profile.wallet_balance_usd, 0)::numeric INTO v_tier, v_balance FROM public.gamdir_profiles profile WHERE profile.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_profile_missing' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_tier, 0) < 1 THEN RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501'; END IF;
  SELECT method.* INTO v_method FROM public.gamdir_payout_methods method WHERE method.user_id = p_user_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_method_required' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(v_method.details) IS DISTINCT FROM 'object' OR v_method.details ->> 'alg' IS DISTINCT FROM 'A256GCM' OR v_method.details ->> 'v' IS DISTINCT FROM '1' OR coalesce(length(v_method.details ->> 'ciphertext'), 0) < 1 THEN RAISE EXCEPTION 'payout_method_envelope_invalid' USING ERRCODE = '22023'; END IF;
  -- Capture the day AFTER potentially waiting on account/profile/method locks.
  v_now := clock_timestamp();
  v_day := (v_now AT TIME ZONE 'Africa/Nairobi')::date;
  IF extract(isodow FROM (v_now AT TIME ZONE 'Africa/Nairobi')) <> 3 THEN RAISE EXCEPTION 'payout_wednesday_only' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_payouts p WHERE p.user_id = p_user_id AND p.request_origin = 'worker_request' AND (p.created_at AT TIME ZONE 'Africa/Nairobi')::date = v_day) THEN
    RAISE EXCEPTION 'payout_one_per_wednesday' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(sum(payout.amount_usd), 0)::numeric INTO v_reserved FROM public.gamdir_payouts payout WHERE payout.user_id = p_user_id AND payout.status IN ('pending', 'approved');
  IF p_amount > v_balance - v_reserved THEN RAISE EXCEPTION 'payout_insufficient_available_balance' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_payouts (user_id, amount_usd, status, payout_method_id, payout_method_type_snapshot, payout_method_details_snapshot, request_origin, created_at) VALUES (p_user_id, p_amount, 'pending', v_method.id, v_method.method_type, v_method.details, 'worker_request', v_now) RETURNING id INTO v_payout_id;
  INSERT INTO public.gamdir_payout_events (payout_id, user_id, actor_user_id, event_type, status_from, status_to, amount_usd, note, created_at) VALUES (v_payout_id, p_user_id, p_user_id, 'requested', NULL, 'pending', p_amount, 'Contributor requested withdrawal against available wallet balance on the scheduled withdrawal day.', v_now);
  RETURN v_payout_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.list_gamdir_admin_task_library_v3(
  p_admin_id uuid, p_query text DEFAULT NULL, p_category_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL, p_tier integer DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 25
) RETURNS TABLE(id uuid, title text, description text, instructions text, category_id uuid, category_name text,
  tier_requirement integer, pay_rate_usd numeric, is_sample boolean, status text, marketplace_visible boolean, task_kind text,
  archived_at timestamptz, created_at timestamptz, assigned_count bigint, active_count bigint, completed_count bigint, total_count bigint,
  work_type text, project_code text, pending_review_count bigint, media_url text, source_text text, label_set jsonb, requires_upload boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_query text := nullif(trim(coalesce(p_query, '')), ''); v_pattern text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000 OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN RAISE EXCEPTION 'admin_task_page_invalid' USING ERRCODE = '22023'; END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN RAISE EXCEPTION 'admin_task_query_invalid' USING ERRCODE = '22023'; END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('open', 'archived') THEN RAISE EXCEPTION 'admin_task_filter_invalid' USING ERRCODE = '22023'; END IF;
  IF p_tier IS NOT NULL AND p_tier NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'admin_task_filter_invalid' USING ERRCODE = '22023'; END IF;
  v_pattern := '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%';
  RETURN QUERY
  WITH filtered AS (
    SELECT t.id,t.title,t.description,t.instructions,t.category_id,c.name AS category_name,t.tier_requirement::integer AS tier_requirement,t.pay_rate_usd,t.is_sample,t.status,t.marketplace_visible,t.task_kind,t.archived_at,t.created_at,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id)::bigint AS assigned_count,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id AND a.status IN ('assigned','in_progress','submitted'))::bigint AS active_count,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id AND a.status='completed')::bigint AS completed_count,
      t.work_type,t.project_code,(SELECT count(*) FROM public.gamdir_task_submissions s WHERE s.task_id=t.id AND s.status='submitted')::bigint AS pending_review_count,
      t.media_url,t.source_text,t.label_set,t.requires_upload
    FROM public.gamdir_tasks t LEFT JOIN public.gamdir_categories c ON c.id=t.category_id
    WHERE (p_category_id IS NULL OR t.category_id=p_category_id)
      AND (p_status IS NULL OR t.status=p_status)
      AND (p_tier IS NULL OR t.tier_requirement=p_tier)
      AND (v_query IS NULL OR t.title ILIKE v_pattern ESCAPE '!' OR coalesce(t.description,'') ILIKE v_pattern ESCAPE '!' OR coalesce(t.instructions,'') ILIKE v_pattern ESCAPE '!')
  )
  -- total_count is column 18, BEFORE work_type; never SELECT f.*, count(...).
  SELECT f.id,f.title,f.description,f.instructions,f.category_id,f.category_name,f.tier_requirement,f.pay_rate_usd,f.is_sample,f.status,f.marketplace_visible,f.task_kind,f.archived_at,f.created_at,
    f.assigned_count,f.active_count,f.completed_count,count(*) OVER()::bigint AS total_count,
    f.work_type,f.project_code,f.pending_review_count,f.media_url,f.source_text,f.label_set,f.requires_upload
  FROM filtered f ORDER BY (f.status='open') DESC,f.created_at DESC,f.id LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_task_library_v3(uuid,text,uuid,text,integer,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_task_library_v3(uuid,text,uuid,text,integer,integer,integer) TO service_role;
-- Paid task tiers must be enforced in the database as well as the brief route.
-- Samples retain their historical tier exemption. Existing rejection/paid-work
-- triggers run first, so promotion cannot resurrect permanently rejected work.
CREATE OR REPLACE FUNCTION public.gamdir_worker_meets_task_tier(p_user_id uuid, p_task_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    JOIN public.gamdir_tasks t ON t.id = p_task_id
    WHERE p.id = p_user_id AND a.status = 'active' AND p.role IN ('worker', 'contributor')
      AND (t.is_sample OR coalesce(p.tier_level, 0) >= t.tier_requirement)
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_worker_meets_task_tier(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_worker_meets_task_tier(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_guard_task_assignment_tier()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status IN ('assigned', 'in_progress', 'submitted')
     AND NOT public.gamdir_worker_meets_task_tier(NEW.user_id, NEW.task_id) THEN
    RAISE EXCEPTION 'task_tier_required' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS gamdir_guard_task_assignment_tier ON public.gamdir_task_assignments;
CREATE TRIGGER gamdir_guard_task_assignment_tier BEFORE INSERT OR UPDATE ON public.gamdir_task_assignments
FOR EACH ROW EXECUTE FUNCTION public.gamdir_guard_task_assignment_tier();
REVOKE ALL ON FUNCTION public.gamdir_guard_task_assignment_tier() FROM PUBLIC, anon, authenticated;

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
  SELECT task.instructions, task.pay_rate_usd, task.tier_requirement::integer,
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
     AND public.gamdir_worker_meets_task_tier(p_user_id, task.id)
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
REVOKE ALL ON FUNCTION public.get_gamdir_worker_task_details(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_worker_task_details(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_gamdir_worker_task_board(p_user_id uuid)
RETURNS TABLE(
  assignment_id uuid,
  task_id uuid,
  title text,
  description text,
  instructions text,
  category_name text,
  assignment_status text,
  note text,
  due_at timestamptz,
  assigned_at timestamptz,
  is_sample boolean,
  pay_rate_usd numeric,
  work_type text,
  project_code text,
  submission_status text,
  submission_id uuid,
  submitted_at timestamptz,
  reviewer_note text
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
      task.pay_rate_usd,
      task.work_type,
      task.project_code,
      submission.status,
      submission.id,
      submission.submitted_at,
      submission.reviewer_note
    FROM public.gamdir_task_assignments AS assignment
    JOIN public.gamdir_tasks AS task ON task.id = assignment.task_id
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    LEFT JOIN public.gamdir_task_submissions AS submission ON submission.assignment_id = assignment.id
    WHERE assignment.user_id = p_user_id
      AND public.gamdir_worker_meets_task_tier(p_user_id, task.id)
    ORDER BY (assignment.status IN ('assigned', 'in_progress', 'submitted')) DESC,
             assignment.assigned_at DESC
    LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_worker_task_board(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_worker_task_board(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.worker_get_gamdir_task_workspace(p_user_id uuid, p_assignment_id uuid)
RETURNS TABLE(
  assignment_id uuid,
  task_id uuid,
  title text,
  description text,
  instructions text,
  category_name text,
  assignment_status text,
  assignment_note text,
  due_at timestamptz,
  assigned_at timestamptz,
  is_sample boolean,
  pay_rate_usd numeric,
  work_type text,
  project_code text,
  media_url text,
  source_text text,
  label_set jsonb,
  requires_upload boolean,
  submission_id uuid,
  submission_status text,
  submission_payload jsonb,
  submission_evidence jsonb,
  worker_notes text,
  reviewer_note text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  payout_amount_usd numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_user_id IS NULL OR p_assignment_id IS NULL THEN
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
      task.pay_rate_usd,
      task.work_type,
      task.project_code,
      task.media_url,
      task.source_text,
      task.label_set,
      task.requires_upload,
      submission.id,
      submission.status,
      submission.payload,
      submission.evidence,
      submission.worker_notes,
      submission.reviewer_note,
      submission.submitted_at,
      submission.reviewed_at,
      submission.payout_amount_usd
    FROM public.gamdir_task_assignments AS assignment
    JOIN public.gamdir_tasks AS task ON task.id = assignment.task_id
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    LEFT JOIN public.gamdir_task_submissions AS submission ON submission.assignment_id = assignment.id
    WHERE assignment.id = p_assignment_id
      AND assignment.user_id = p_user_id
      AND public.gamdir_worker_meets_task_tier(p_user_id, task.id)
    LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.worker_get_gamdir_task_workspace(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_get_gamdir_task_workspace(uuid,uuid) TO service_role;

COMMIT;
