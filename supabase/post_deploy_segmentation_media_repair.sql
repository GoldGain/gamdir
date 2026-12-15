-- POST-DEPLOY ONLY: both same-origin images must return HTTP 200 first.
-- Preserve every task that has submission evidence, including SEGX-026.
-- No assignments, submissions, permanent decisions or payments are modified.
UPDATE public.gamdir_tasks t
SET media_url = CASE WHEN t.project_code LIKE 'SEGX-%' THEN 'https://gamdir.com/task-media/nasa-new-york-landsat.jpg' ELSE 'https://gamdir.com/task-media/normal-thorax-axial-ct.jpg' END,
    asset_metadata = coalesce(t.asset_metadata, '{}'::jsonb) || jsonb_build_object(
      'media_audit_date', '2026-12-15',
      'previous_media_url', t.media_url,
      'source', CASE WHEN t.project_code LIKE 'SEGX-%' THEN 'NASA/Goddard Space Flight Center' ELSE 'Mikael Häggström / Wikimedia Commons (CC0)' END,
      'source_kind', 'same_origin_media'),
    updated_at = clock_timestamp()
WHERE t.work_type = 'image' AND t.annotation_tool = 'polygon'
  AND t.media_url = 'https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/warehouse-shelves.jpg'
  AND NOT EXISTS (SELECT 1 FROM public.gamdir_task_submissions s WHERE s.task_id = t.id LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM public.gamdir_task_assignments a WHERE a.task_id = t.id AND a.status IN ('assigned', 'in_progress', 'submitted', 'completed') LIMIT 1)
RETURNING t.project_code, t.media_url;
