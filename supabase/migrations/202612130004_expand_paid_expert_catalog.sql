-- Expand the active paid catalog with 120 additional expert tasks.
WITH families (family, prefix, work_type, annotation_tool, difficulty, pay_rate_usd, labels, media_url, category_name, brief) AS (
  VALUES
    ('Medical & Satellite Segmentation', 'SEGX', 'image', 'polygon', 5, 35.00, 'organ,lesion,road,building,water', 'https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/warehouse-shelves.jpg', 'Image Annotation', 'Trace every target region at native resolution, preserve instance boundaries, audit holes and leakage at high zoom, and document only evidence-supported ambiguity.'),
    ('3D LiDAR Annotation', 'LIDX', 'image', 'lidar', 4, 20.00, 'vehicle,pedestrian,cyclist,point_cloud', 'https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/street-delivery.jpg', 'Image Annotation', 'Inspect the full point cloud from multiple viewpoints, fit tight cuboids to every visible object, preserve identity through occlusion, and validate orientation before submission.'),
    ('Video Action Tracking', 'VATX', 'video', 'video_scrub', 4, 10.00, 'person,action,start,end,occlusion', 'https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/checkout-clip.mp4', 'Image Annotation', 'Review the full clip, create continuous identity tracks, mark action boundaries frame by frame, and resolve occlusions without inventing unseen motion.'),
    ('Expert Logic & Code', 'LOGX', 'text', 'text', 5, 12.00, 'correctness,edge_case,complexity,security', NULL, 'Code Evaluation', 'Reason from the supplied code and acceptance criteria, test normal and adversarial cases, identify the decisive invariant, and give a concise evidence-backed verdict.')
), generated AS (
  SELECT f.*, generate_series(1,30) AS n FROM families f
)
INSERT INTO public.gamdir_tasks (
  project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd,
  is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload,
  annotation_tool, device_requirement, difficulty, asset_metadata
)
SELECT
  prefix || '-' || lpad(n::text, 3, '0'), work_type,
  family || ' — expert case ' || lpad(n::text, 3, '0'),
  'Paid enterprise research assignment. Complete the evidence-based workflow and submit only verified annotations.',
  '1. Read the complete brief and inspect the source at native resolution.\n2. Apply every configured label consistently and do not infer unsupported content.\n3. Audit boundaries, omissions, overlap and ambiguous cases before submission.\n4. Record a concise reviewer note explaining material decisions.\n5. Submit only after the final quality-control pass.\n\n' || brief,
  (SELECT c.id FROM public.gamdir_categories c WHERE c.name = category_name LIMIT 1),
  difficulty, pay_rate_usd, false, 'open', true, 'standard', media_url,
  CASE WHEN work_type = 'text' THEN 'TASK ' || prefix || '-' || lpad(n::text, 3, '0') || E'\n\nSOURCE: Review this deterministic code case using only the supplied facts.\nQUESTION: Identify correctness, boundary, complexity and security risks, then justify the smallest safe correction.' ELSE NULL END,
  to_jsonb(string_to_array(labels, ',')), false, annotation_tool, 'desktop', difficulty,
  jsonb_build_object('family', family, 'labels', string_to_array(labels, ','), 'annotation_tool', annotation_tool, 'device_requirement', 'desktop', 'source_kind', CASE WHEN work_type = 'text' THEN 'source_text' ELSE 'public_media_url' END)
FROM generated
ON CONFLICT (project_code) DO NOTHING;

-- Active paid-task policy: legacy rows are no longer allowed to represent unpaid work.
UPDATE public.gamdir_tasks SET is_sample = false WHERE is_sample IS DISTINCT FROM false;
