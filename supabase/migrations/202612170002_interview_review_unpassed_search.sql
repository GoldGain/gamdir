-- Include every active worker who has not passed the voice interview, including
-- accounts with no interview attempt, and support bounded name/email search.
-- Keep the original RPC intact for the legacy transcript page; the v2 function
-- is used by current queue consumers and remains service-role-only.
BEGIN;

CREATE OR REPLACE FUNCTION public.gamdir_interview_review_queue_v2(
  p_admin_id uuid,
  p_limit integer,
  p_offset integer,
  p_search text,
  p_include_unreviewable boolean
)
RETURNS TABLE(
  interview_id uuid,
  user_id uuid,
  email text,
  name text,
  overall_score numeric,
  attempts_used bigint,
  attempt_number integer,
  completed_at timestamptz,
  queue_date timestamptz,
  status text,
  can_review boolean,
  total_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_search text := left(regexp_replace(coalesce(p_search, ''), '[[:cntrl:]]', '', 'g'), 120);
  v_pattern text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles p
    JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_include_unreviewable IS NULL THEN
    RAISE EXCEPTION 'interview_review_page_invalid' USING ERRCODE = '22023';
  END IF;

  v_pattern := '%' || replace(replace(replace(v_search, '!', '!!'), '%', '!%'), '_', '!_') || '%';
  RETURN QUERY
    WITH latest AS (
      SELECT DISTINCT ON (i.user_id)
        i.id, i.user_id, i.status, i.overall_score, i.attempt_number, i.completed_at,
        i.reviewed_by, i.answers, i.created_at
      FROM public.gamdir_voice_interviews i
      ORDER BY i.user_id, i.created_at DESC, i.id DESC
    ), workers AS (
      SELECT a.id AS worker_id, a.email, p.role, a.status AS account_status, a.created_at AS account_created_at,
        latest.id AS latest_id, latest.status AS latest_status, latest.overall_score,
        latest.attempt_number, latest.completed_at, latest.reviewed_by, latest.answers, latest.created_at AS attempt_created_at,
        (SELECT NULLIF(trim(v.holder_name), '')
           FROM public.gamdir_verifications v
          WHERE v.user_id = a.id AND NULLIF(trim(v.holder_name), '') IS NOT NULL
          ORDER BY v.submitted_at DESC, v.id DESC LIMIT 1) AS worker_name,
        (SELECT count(*) FROM public.gamdir_voice_interviews all_attempts WHERE all_attempts.user_id = a.id) AS attempts_used
      FROM public.gamdir_accounts a
      JOIN public.gamdir_profiles p ON p.id = a.id
      LEFT JOIN latest ON latest.user_id = a.id
      WHERE a.status = 'active' AND p.role = 'worker'
        AND latest.status IS DISTINCT FROM 'approved'
        AND NOT public.gamdir_voice_interview_is_approved(a.id)
    ), eligible AS (
      SELECT w.*,
        (w.latest_id IS NOT NULL AND w.reviewed_by IS NULL AND w.completed_at IS NOT NULL
          AND jsonb_array_length(coalesce(w.answers, '[]'::jsonb)) = 5
          AND (w.latest_status = 'pending_review'
            OR (w.latest_status = 'rejected' AND w.overall_score IS NOT NULL AND w.overall_score < 80))) AS decisionable
      FROM workers w
      WHERE v_search = ''
        OR coalesce(w.email, '') ILIKE v_pattern ESCAPE '!'
        OR coalesce(w.worker_name, '') ILIKE v_pattern ESCAPE '!'
    )
    SELECT e.latest_id, e.worker_id, e.email, e.worker_name, e.overall_score,
      e.attempts_used::bigint, e.attempt_number, e.completed_at,
      coalesce(e.completed_at, e.attempt_created_at, e.account_created_at),
      coalesce(e.latest_status, 'not_started'), e.decisionable, count(*) OVER ()
    FROM eligible e
    WHERE p_include_unreviewable OR e.decisionable
    ORDER BY coalesce(e.completed_at, e.attempt_created_at, e.account_created_at), e.worker_id
    LIMIT p_limit OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.gamdir_interview_review_queue_v2(uuid, integer, integer, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_review_queue_v2(uuid, integer, integer, text, boolean) TO service_role;

COMMIT;
