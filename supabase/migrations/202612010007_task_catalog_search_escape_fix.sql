-- Correct literal-percent escaping in the public catalog category search.
-- The base migration remains unchanged for auditability; this replaces the same
-- function with the intended LIKE escape sequence and preserves service-role-only access.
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
