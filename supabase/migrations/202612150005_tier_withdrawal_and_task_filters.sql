-- Gamdir operations follow-up: tier promotion, Binance Pay, withdrawal windows,
-- and complete admin task filtering. Additive only; no user data or submissions are deleted.
BEGIN;

ALTER TABLE public.gamdir_profiles
  ADD COLUMN IF NOT EXISTS tier_promotion_notice text;

CREATE TABLE IF NOT EXISTS public.gamdir_tier_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  changed_by uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  from_tier smallint NOT NULL CHECK (from_tier >= 0 AND from_tier <= 3),
  to_tier smallint NOT NULL CHECK (to_tier >= 1 AND to_tier <= 3 AND to_tier > from_tier),
  note text NOT NULL CHECK (length(trim(note)) >= 12),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gamdir_tier_events_user_created_idx ON public.gamdir_tier_events(user_id, created_at DESC);
ALTER TABLE public.gamdir_tier_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_tier_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.gamdir_tier_events TO service_role;

CREATE OR REPLACE FUNCTION public.admin_promote_gamdir_worker(
  p_admin_id uuid, p_user_id uuid, p_target_tier integer, p_note text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_role text; v_status text; v_current integer; v_note text := trim(coalesce(p_note, ''));
BEGIN
  SELECT p.role, a.status, coalesce(p.tier_level, 0) INTO v_role, v_status, v_current
    FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
   WHERE p.id = p_admin_id;
  IF v_role IS DISTINCT FROM 'admin' OR v_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_user_id IS NULL OR p_target_tier NOT BETWEEN 1 AND 3 OR length(v_note) < 12 OR length(v_note) > 600 THEN
    RAISE EXCEPTION 'tier_promotion_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(tier_level, 0) INTO v_current FROM public.gamdir_profiles WHERE id = p_user_id AND role IN ('worker', 'contributor') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_target_tier <= v_current OR p_target_tier <> v_current + 1 THEN RAISE EXCEPTION 'tier_promotion_order' USING ERRCODE = 'P0001'; END IF;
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

CREATE OR REPLACE FUNCTION public.gamdir_guard_worker_payout_window()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_day date;
BEGIN
  IF NEW.request_origin = 'worker_request' THEN
    v_day := (NEW.created_at AT TIME ZONE 'Africa/Nairobi')::date;
    IF extract(isodow FROM (NEW.created_at AT TIME ZONE 'Africa/Nairobi')) <> 3 THEN RAISE EXCEPTION 'payout_wednesday_only' USING ERRCODE = 'P0001'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':' || v_day::text, 0));
    IF EXISTS (SELECT 1 FROM public.gamdir_payouts p WHERE p.user_id = NEW.user_id AND p.request_origin = 'worker_request' AND (p.created_at AT TIME ZONE 'Africa/Nairobi')::date = v_day) THEN
      RAISE EXCEPTION 'payout_one_per_wednesday' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS gamdir_worker_payout_window ON public.gamdir_payouts;
CREATE TRIGGER gamdir_worker_payout_window BEFORE INSERT ON public.gamdir_payouts FOR EACH ROW EXECUTE FUNCTION public.gamdir_guard_worker_payout_window();
REVOKE ALL ON FUNCTION public.gamdir_guard_worker_payout_window() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_gamdir_admin_task_library_v3(
  p_admin_id uuid, p_query text DEFAULT NULL, p_category_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL, p_tier integer DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 25
) RETURNS TABLE(id uuid, title text, description text, instructions text, category_id uuid, category_name text,
  tier_requirement integer, pay_rate_usd numeric, is_sample boolean, status text, marketplace_visible boolean, task_kind text,
  archived_at timestamptz, created_at timestamptz, assigned_count bigint, active_count bigint, completed_count bigint, total_count bigint,
  work_type text, project_code text, pending_review_count bigint, media_url text, source_text text, label_set jsonb, requires_upload boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_query text := nullif(trim(coalesce(p_query, '')), '');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles WHERE id = p_admin_id AND role = 'admin') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('open', 'archived') THEN RAISE EXCEPTION 'admin_task_filter_invalid' USING ERRCODE = '22023'; END IF;
  IF p_tier IS NOT NULL AND p_tier NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'admin_task_filter_invalid' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH filtered AS (
    SELECT t.id,t.title,t.description,t.instructions,t.category_id,c.name AS category_name,t.tier_requirement,t.pay_rate_usd,t.is_sample,t.status,t.marketplace_visible,t.task_kind,t.archived_at,t.created_at,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id)::bigint,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id AND a.status IN ('assigned','in_progress','submitted'))::bigint,
      (SELECT count(*) FROM public.gamdir_task_assignments a WHERE a.task_id=t.id AND a.status='completed')::bigint,
      t.work_type,t.project_code,(SELECT count(*) FROM public.gamdir_task_submissions s WHERE s.task_id=t.id AND s.status='submitted')::bigint,
      t.media_url,t.source_text,t.label_set,t.requires_upload
    FROM public.gamdir_tasks t LEFT JOIN public.gamdir_categories c ON c.id=t.category_id
    WHERE (p_category_id IS NULL OR t.category_id=p_category_id)
      AND (p_status IS NULL OR t.status=p_status)
      AND (p_tier IS NULL OR t.tier_requirement=p_tier)
      AND (v_query IS NULL OR t.title ILIKE '%'||replace(replace(replace(v_query,'!','!!'),'%','!%'),'_','!_')||'%' ESCAPE '!' OR coalesce(t.description,'') ILIKE '%'||replace(replace(replace(v_query,'!','!!'),'%','!%'),'_','!_')||'%' ESCAPE '!')
  )
  SELECT f.*, count(*) OVER()::bigint FROM filtered f ORDER BY (f.status='open') DESC,f.created_at DESC,f.id LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_task_library_v3(uuid,text,uuid,text,integer,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_task_library_v3(uuid,text,uuid,text,integer,integer,integer) TO service_role;
COMMIT;
