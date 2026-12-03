-- Gamdir task workspace overhaul: work types, submission review and atomic task payouts.
-- Additive only. Existing task, assignment and payout records are preserved.

-- ---------------------------------------------------------------------------
-- 1. Task work surface
-- ---------------------------------------------------------------------------
ALTER TABLE public.gamdir_tasks
  ADD COLUMN IF NOT EXISTS work_type text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS media_url text,
  ADD COLUMN IF NOT EXISTS source_text text,
  ADD COLUMN IF NOT EXISTS label_set jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS requires_upload boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS project_code text;

ALTER TABLE public.gamdir_tasks DROP CONSTRAINT IF EXISTS gamdir_tasks_work_type_check;
ALTER TABLE public.gamdir_tasks
  ADD CONSTRAINT gamdir_tasks_work_type_check
  CHECK (work_type IN ('image', 'text', 'audio', 'video', 'response'));

ALTER TABLE public.gamdir_tasks DROP CONSTRAINT IF EXISTS gamdir_tasks_label_set_check;
ALTER TABLE public.gamdir_tasks
  ADD CONSTRAINT gamdir_tasks_label_set_check
  CHECK (jsonb_typeof(label_set) = 'array');

ALTER TABLE public.gamdir_tasks DROP CONSTRAINT IF EXISTS gamdir_tasks_media_url_check;
ALTER TABLE public.gamdir_tasks
  ADD CONSTRAINT gamdir_tasks_media_url_check
  CHECK (media_url IS NULL OR (length(media_url) <= 2048 AND media_url ~ '^https://'));

UPDATE public.gamdir_tasks AS task
   SET work_type = CASE
         WHEN category.name = 'Image Annotation' THEN 'image'
         WHEN category.name = 'Audio & Voice Annotation' THEN 'audio'
         WHEN category.name IN ('Text Annotation & NLP', 'RLHF', 'Code Evaluation', 'Prompt Engineering') THEN 'text'
         ELSE task.work_type
       END
  FROM public.gamdir_categories AS category
 WHERE category.id = task.category_id
   AND task.work_type = 'text'
   AND task.project_code IS NULL;

UPDATE public.gamdir_tasks
   SET project_code = 'GD-' || upper(substr(replace(id::text, '-', ''), 1, 6))
 WHERE project_code IS NULL;

ALTER TABLE public.gamdir_tasks ALTER COLUMN project_code SET DEFAULT ('GD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)));
CREATE UNIQUE INDEX IF NOT EXISTS gamdir_tasks_project_code_key ON public.gamdir_tasks (project_code);

-- ---------------------------------------------------------------------------
-- 2. Submission ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gamdir_task_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.gamdir_task_assignments(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  worker_notes text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  pay_rate_usd numeric(12, 2) NOT NULL DEFAULT 0,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  reviewer_note text,
  paid_at timestamptz,
  payout_amount_usd numeric(12, 2)
);

CREATE INDEX IF NOT EXISTS gamdir_task_submissions_status_idx
  ON public.gamdir_task_submissions (status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_task_submissions_user_idx
  ON public.gamdir_task_submissions (user_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS public.gamdir_wallet_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  amount_usd numeric(12, 2) NOT NULL CHECK (amount_usd <> 0),
  kind text NOT NULL CHECK (kind IN ('task_payment', 'adjustment', 'payout')),
  submission_id uuid REFERENCES public.gamdir_task_submissions(id) ON DELETE SET NULL,
  payout_id uuid REFERENCES public.gamdir_payouts(id) ON DELETE SET NULL,
  note text,
  created_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS gamdir_wallet_ledger_user_idx
  ON public.gamdir_wallet_ledger (user_id, created_at DESC);

ALTER TABLE public.gamdir_task_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_wallet_ledger ENABLE ROW LEVEL SECURITY;
-- No client policies: all reads and writes go through the server-only service role.

-- ---------------------------------------------------------------------------
-- 3. Worker read models
-- ---------------------------------------------------------------------------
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
    ORDER BY (assignment.status IN ('assigned', 'in_progress', 'submitted')) DESC,
             assignment.assigned_at DESC
    LIMIT 200;
END;
$$;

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
    LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.worker_start_gamdir_assignment(p_user_id uuid, p_assignment_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_user_id IS NULL OR p_assignment_id IS NULL THEN
    RAISE EXCEPTION 'assignment_invalid_request' USING ERRCODE = '22023';
  END IF;

  SELECT assignment.status INTO v_status
    FROM public.gamdir_task_assignments AS assignment
   WHERE assignment.id = p_assignment_id AND assignment.user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status IN ('submitted', 'completed', 'cancelled') THEN
    RETURN v_status;
  END IF;

  UPDATE public.gamdir_task_assignments AS assignment
     SET status = 'in_progress', updated_at = clock_timestamp()
   WHERE assignment.id = p_assignment_id;
  RETURN 'in_progress';
END;
$$;

CREATE OR REPLACE FUNCTION public.worker_submit_gamdir_assignment(
  p_user_id uuid,
  p_assignment_id uuid,
  p_payload jsonb,
  p_worker_notes text,
  p_evidence jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_task public.gamdir_tasks%ROWTYPE;
  v_notes text := nullif(trim(coalesce(p_worker_notes, '')), '');
  v_evidence jsonb := coalesce(p_evidence, '[]'::jsonb);
  v_submission_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_user_id IS NULL OR p_assignment_id IS NULL THEN
    RAISE EXCEPTION 'assignment_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR p_payload = '{}'::jsonb THEN
    RAISE EXCEPTION 'submission_payload_required' USING ERRCODE = '22023';
  END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 4000 THEN
    RAISE EXCEPTION 'submission_notes_invalid' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_evidence) IS DISTINCT FROM 'array' OR jsonb_array_length(v_evidence) > 12 THEN
    RAISE EXCEPTION 'submission_evidence_invalid' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_assignment
    FROM public.gamdir_task_assignments AS assignment
   WHERE assignment.id = p_assignment_id AND assignment.user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assignment_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_assignment.status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'assignment_not_submittable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_task FROM public.gamdir_tasks AS task WHERE task.id = v_assignment.task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_task.work_type = 'image' AND jsonb_array_length(coalesce(p_payload->'boxes', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'submission_boxes_required' USING ERRCODE = '22023';
  END IF;
  IF v_task.work_type IN ('text', 'response') AND jsonb_array_length(coalesce(p_payload->'spans', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'submission_spans_required' USING ERRCODE = '22023';
  END IF;
  IF v_task.work_type IN ('audio', 'video') AND jsonb_array_length(coalesce(p_payload->'segments', '[]'::jsonb)) = 0
     AND jsonb_array_length(v_evidence) = 0 THEN
    RAISE EXCEPTION 'submission_segments_required' USING ERRCODE = '22023';
  END IF;
  IF v_task.requires_upload AND jsonb_array_length(v_evidence) = 0 THEN
    RAISE EXCEPTION 'submission_upload_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.gamdir_task_submissions (
    assignment_id, task_id, user_id, status, payload, worker_notes, evidence,
    pay_rate_usd, submitted_at
  ) VALUES (
    p_assignment_id, v_task.id, p_user_id, 'submitted', p_payload, v_notes, v_evidence,
    CASE WHEN v_task.is_sample THEN 0 ELSE round(v_task.pay_rate_usd, 2) END, v_now
  )
  ON CONFLICT (assignment_id) DO UPDATE
    SET status = 'submitted',
        payload = EXCLUDED.payload,
        worker_notes = EXCLUDED.worker_notes,
        evidence = EXCLUDED.evidence,
        pay_rate_usd = EXCLUDED.pay_rate_usd,
        submitted_at = v_now,
        reviewed_at = NULL,
        reviewed_by = NULL,
        reviewer_note = NULL,
        paid_at = NULL,
        payout_amount_usd = NULL
  RETURNING id INTO v_submission_id;

  UPDATE public.gamdir_task_assignments AS assignment
     SET status = 'submitted', updated_at = v_now
   WHERE assignment.id = p_assignment_id;

  RETURN v_submission_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Administrator read models
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_gamdir_task_review(
  p_admin_id uuid,
  p_status text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 25
)
RETURNS TABLE(
  id uuid,
  assignment_id uuid,
  task_id uuid,
  task_title text,
  work_type text,
  project_code text,
  category_name text,
  user_id uuid,
  worker_email text,
  worker_name text,
  status text,
  pay_rate_usd numeric,
  is_sample boolean,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_note text,
  evidence_count integer,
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
  IF p_status IS NOT NULL AND p_status NOT IN ('submitted', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'review_status_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'review_page_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN
    RAISE EXCEPTION 'review_query_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      submission.id,
      submission.assignment_id,
      submission.task_id,
      task.title AS task_title,
      task.work_type,
      task.project_code,
      category.name AS category_name,
      submission.user_id,
      account.email AS worker_email,
      verification.holder_name AS worker_name,
      submission.status,
      submission.pay_rate_usd,
      task.is_sample,
      submission.submitted_at,
      submission.reviewed_at,
      submission.reviewer_note,
      jsonb_array_length(coalesce(submission.evidence, '[]'::jsonb))::integer AS evidence_count
    FROM public.gamdir_task_submissions AS submission
    JOIN public.gamdir_tasks AS task ON task.id = submission.task_id
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    JOIN public.gamdir_accounts AS account ON account.id = submission.user_id
    LEFT JOIN LATERAL (
      SELECT holder_name FROM public.gamdir_verifications AS candidate
       WHERE candidate.user_id = submission.user_id AND candidate.status = 'approved'
       ORDER BY candidate.reviewed_at DESC NULLS LAST, candidate.submitted_at DESC
       LIMIT 1
    ) AS verification ON true
    WHERE (p_status IS NULL OR submission.status = p_status)
      AND (v_query IS NULL
        OR task.title ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
        OR account.email ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!'
        OR coalesce(verification.holder_name, '') ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!')
  )
  SELECT filtered.*, count(*) OVER () AS total_count
    FROM filtered
   ORDER BY (filtered.status = 'submitted') DESC, filtered.submitted_at DESC, filtered.id
   LIMIT p_limit OFFSET p_offset;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_gamdir_task_submission(p_admin_id uuid, p_submission_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL THEN
    RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT jsonb_build_object(
    'submission', to_jsonb(submission),
    'task', jsonb_build_object(
      'id', task.id,
      'title', task.title,
      'description', task.description,
      'instructions', task.instructions,
      'work_type', task.work_type,
      'media_url', task.media_url,
      'source_text', task.source_text,
      'label_set', task.label_set,
      'is_sample', task.is_sample,
      'pay_rate_usd', task.pay_rate_usd,
      'project_code', task.project_code,
      'requires_upload', task.requires_upload,
      'category_name', category.name
    ),
    'worker', jsonb_build_object(
      'id', account.id,
      'email', account.email,
      'name', verification.holder_name
    ),
    'assignment', jsonb_build_object(
      'id', assignment.id,
      'status', assignment.status,
      'note', assignment.note,
      'due_at', assignment.due_at,
      'assigned_at', assignment.assigned_at
    ),
    'wallet', jsonb_build_object(
      'balance_usd', coalesce(profile.wallet_balance_usd, 0)
    )
  )
  INTO v_result
  FROM public.gamdir_task_submissions AS submission
  JOIN public.gamdir_tasks AS task ON task.id = submission.task_id
  LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
  JOIN public.gamdir_accounts AS account ON account.id = submission.user_id
  LEFT JOIN public.gamdir_profiles AS profile ON profile.id = submission.user_id
  JOIN public.gamdir_task_assignments AS assignment ON assignment.id = submission.assignment_id
  LEFT JOIN LATERAL (
    SELECT holder_name FROM public.gamdir_verifications AS candidate
     WHERE candidate.user_id = submission.user_id AND candidate.status = 'approved'
     ORDER BY candidate.reviewed_at DESC NULLS LAST, candidate.submitted_at DESC
     LIMIT 1
  ) AS verification ON true
  WHERE submission.id = p_submission_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Approval and payout
-- ---------------------------------------------------------------------------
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

    UPDATE public.gamdir_task_assignments AS assignment
       SET status = 'in_progress', updated_at = v_now
     WHERE assignment.id = v_submission.assignment_id;
  END IF;

  RETURN v_amount;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Task creation and bulk import
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_gamdir_task_v2(
  p_admin_id uuid,
  p_title text,
  p_description text,
  p_instructions text,
  p_category_id uuid,
  p_tier_requirement integer,
  p_pay_rate_usd numeric,
  p_is_sample boolean,
  p_work_type text DEFAULT 'text',
  p_media_url text DEFAULT NULL,
  p_source_text text DEFAULT NULL,
  p_label_set jsonb DEFAULT '[]'::jsonb,
  p_requires_upload boolean DEFAULT false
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
  v_media_url text := nullif(trim(coalesce(p_media_url, '')), '');
  v_source_text text := nullif(trim(coalesce(p_source_text, '')), '');
  v_labels jsonb := coalesce(p_label_set, '[]'::jsonb);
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
  IF length(v_instructions) < 10 OR length(v_instructions) > 12000 THEN
    RAISE EXCEPTION 'task_instructions_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_tier_requirement IS NULL OR p_tier_requirement < 1 OR p_tier_requirement > 5 THEN
    RAISE EXCEPTION 'task_tier_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_pay_rate_usd IS NULL OR p_pay_rate_usd < 0 OR p_pay_rate_usd > 100000 THEN
    RAISE EXCEPTION 'task_rate_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.gamdir_categories WHERE id = p_category_id) THEN
    RAISE EXCEPTION 'task_category_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IS NULL OR p_work_type NOT IN ('image', 'text', 'audio', 'video', 'response') THEN
    RAISE EXCEPTION 'task_work_type_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_media_url IS NOT NULL AND (length(v_media_url) > 2048 OR v_media_url !~ '^https://') THEN
    RAISE EXCEPTION 'task_media_url_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_source_text IS NOT NULL AND length(v_source_text) > 20000 THEN
    RAISE EXCEPTION 'task_source_text_invalid' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_labels) IS DISTINCT FROM 'array' OR jsonb_array_length(v_labels) > 30 THEN
    RAISE EXCEPTION 'task_labels_invalid' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_labels) AS label WHERE length(label) > 60) THEN
    RAISE EXCEPTION 'task_labels_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IN ('image', 'audio', 'video') AND v_media_url IS NULL THEN
    RAISE EXCEPTION 'task_media_required' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IN ('text', 'response') AND v_source_text IS NULL THEN
    RAISE EXCEPTION 'task_source_text_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.gamdir_tasks (
    title, description, instructions, category_id, tier_requirement,
    pay_rate_usd, is_sample, status, created_by, created_at, updated_at,
    work_type, media_url, source_text, label_set, requires_upload
  ) VALUES (
    v_title, v_description, v_instructions, p_category_id, p_tier_requirement,
    round(p_pay_rate_usd, 2), coalesce(p_is_sample, true), 'open', p_admin_id,
    clock_timestamp(), clock_timestamp(),
    p_work_type, v_media_url, v_source_text, v_labels, coalesce(p_requires_upload, false)
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_gamdir_task_v2(
  p_admin_id uuid,
  p_task_id uuid,
  p_title text,
  p_description text,
  p_instructions text,
  p_category_id uuid,
  p_tier_requirement integer,
  p_pay_rate_usd numeric,
  p_is_sample boolean,
  p_work_type text,
  p_media_url text,
  p_source_text text,
  p_label_set jsonb,
  p_requires_upload boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_media_url text := nullif(trim(coalesce(p_media_url, '')), '');
  v_source_text text := nullif(trim(coalesce(p_source_text, '')), '');
  v_labels jsonb := coalesce(p_label_set, '[]'::jsonb);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_title, ''))) < 4 OR length(trim(coalesce(p_title, ''))) > 160
     OR length(trim(coalesce(p_instructions, ''))) < 10 OR length(trim(coalesce(p_instructions, ''))) > 12000 THEN
    RAISE EXCEPTION 'task_details_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IS NULL OR p_work_type NOT IN ('image', 'text', 'audio', 'video', 'response')
     OR p_tier_requirement IS NULL OR p_tier_requirement < 1 OR p_tier_requirement > 5
     OR p_pay_rate_usd IS NULL OR p_pay_rate_usd < 0 OR p_pay_rate_usd > 100000 THEN
    RAISE EXCEPTION 'task_details_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_media_url IS NOT NULL AND (length(v_media_url) > 2048 OR v_media_url !~ '^https://') THEN
    RAISE EXCEPTION 'task_media_url_invalid' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_labels) IS DISTINCT FROM 'array' OR jsonb_array_length(v_labels) > 30 THEN
    RAISE EXCEPTION 'task_labels_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IN ('image', 'audio', 'video') AND v_media_url IS NULL THEN
    RAISE EXCEPTION 'task_media_required' USING ERRCODE = '22023';
  END IF;
  IF p_work_type IN ('text', 'response') AND v_source_text IS NULL THEN
    RAISE EXCEPTION 'task_source_text_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.gamdir_tasks AS task
     SET title = trim(p_title),
         description = nullif(trim(coalesce(p_description, '')), ''),
         instructions = trim(p_instructions),
         category_id = p_category_id,
         tier_requirement = p_tier_requirement,
         pay_rate_usd = round(p_pay_rate_usd, 2),
         is_sample = coalesce(p_is_sample, task.is_sample),
         work_type = p_work_type,
         media_url = v_media_url,
         source_text = v_source_text,
         label_set = v_labels,
         requires_upload = coalesce(p_requires_upload, false),
         updated_at = clock_timestamp()
   WHERE task.id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_import_gamdir_tasks(p_admin_id uuid, p_tasks jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_index integer := 0;
  v_count integer := 0;
  v_work_type text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_tasks IS NULL OR jsonb_typeof(p_tasks) IS DISTINCT FROM 'array' OR jsonb_array_length(p_tasks) > 200 THEN
    RAISE EXCEPTION 'task_import_invalid' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_tasks) LOOP
    v_index := v_index + 1;
    v_work_type := coalesce(nullif(v_item->>'work_type', ''), 'text');
    BEGIN
      PERFORM public.admin_create_gamdir_task_v2(
        p_admin_id,
        v_item->>'title',
        v_item->>'description',
        v_item->>'instructions',
        nullif(v_item->>'category_id', '')::uuid,
        coalesce((v_item->>'tier_requirement')::integer, 1),
        coalesce((v_item->>'pay_rate_usd')::numeric, 0),
        coalesce((v_item->>'is_sample')::boolean, true),
        v_work_type,
        v_item->>'media_url',
        v_item->>'source_text',
        coalesce(v_item->'label_set', '[]'::jsonb),
        coalesce((v_item->>'requires_upload')::boolean, false)
      );
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'task_import_row_invalid:%:%', v_index, SQLERRM USING ERRCODE = '22023';
    END;
  END LOOP;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_gamdir_admin_task_library_v2(
  p_admin_id uuid,
  p_query text DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 25
)
RETURNS TABLE(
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
  marketplace_visible boolean,
  task_kind text,
  archived_at timestamptz,
  created_at timestamptz,
  assigned_count bigint,
  active_count bigint,
  completed_count bigint,
  total_count bigint,
  work_type text,
  project_code text,
  pending_review_count bigint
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
    SELECT task.id, task.title, task.description, task.instructions, task.category_id,
      category.name AS category_name, task.tier_requirement, task.pay_rate_usd,
      task.is_sample, task.status, task.marketplace_visible, task.task_kind,
      task.archived_at, task.created_at, task.work_type, task.project_code,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id)::bigint AS assigned_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id
          AND assignment.status IN ('assigned', 'in_progress', 'submitted'))::bigint AS active_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment
        WHERE assignment.task_id = task.id AND assignment.status = 'completed')::bigint AS completed_count,
      (SELECT count(*) FROM public.gamdir_task_submissions AS submission
        WHERE submission.task_id = task.id AND submission.status = 'submitted')::bigint AS pending_review_count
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

-- ---------------------------------------------------------------------------
-- 7. Storage for task assets and worker evidence
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('gamdir-task-assets', 'gamdir-task-assets', true, 52428800, NULL),
  ('gamdir-task-submissions', 'gamdir-task-submissions', false, 104857600, NULL)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit;

-- ---------------------------------------------------------------------------
-- 8. Privileges: service role only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_gamdir_worker_task_board(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.worker_get_gamdir_task_workspace(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.worker_start_gamdir_assignment(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.worker_submit_gamdir_assignment(uuid, uuid, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_list_gamdir_task_review(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_get_gamdir_task_submission(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_gamdir_task_v2(uuid, text, text, text, uuid, integer, numeric, boolean, text, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_gamdir_task_v2(uuid, uuid, text, text, text, uuid, integer, numeric, boolean, text, text, text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_import_gamdir_tasks(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_task_library_v2(uuid, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_gamdir_worker_task_board(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.worker_get_gamdir_task_workspace(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.worker_start_gamdir_assignment(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.worker_submit_gamdir_assignment(uuid, uuid, jsonb, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_gamdir_task_review(uuid, text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_gamdir_task_submission(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_gamdir_task_v2(uuid, text, text, text, uuid, integer, numeric, boolean, text, text, text, jsonb, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_gamdir_task_v2(uuid, uuid, text, text, text, uuid, integer, numeric, boolean, text, text, text, jsonb, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_import_gamdir_tasks(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_task_library_v2(uuid, text, uuid, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Follow-up: authoring fields on the admin library + column-order fix
-- ---------------------------------------------------------------------------
ALTER TABLE public.gamdir_tasks ADD COLUMN IF NOT EXISTS media_url text;
ALTER TABLE public.gamdir_tasks ADD COLUMN IF NOT EXISTS source_text text;
ALTER TABLE public.gamdir_tasks ADD COLUMN IF NOT EXISTS label_set jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.gamdir_tasks ADD COLUMN IF NOT EXISTS requires_upload boolean NOT NULL DEFAULT false;

DROP FUNCTION IF EXISTS public.list_gamdir_admin_task_library_v2(uuid, text, uuid, integer, integer);
CREATE FUNCTION public.list_gamdir_admin_task_library_v2(p_admin_id uuid, p_query text DEFAULT NULL, p_category_id uuid DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 25)
RETURNS TABLE(id uuid, title text, description text, instructions text, category_id uuid, category_name text, tier_requirement integer, pay_rate_usd numeric, is_sample boolean, status text, marketplace_visible boolean, task_kind text, archived_at timestamptz, created_at timestamptz, assigned_count bigint, active_count bigint, completed_count bigint, total_count bigint, work_type text, project_code text, pending_review_count bigint, media_url text, source_text text, label_set jsonb, requires_upload boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE v_query text := nullif(trim(coalesce(p_query, '')), '');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles AS profile WHERE profile.id = p_admin_id AND profile.role = 'admin') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000 OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN RAISE EXCEPTION 'admin_task_page_invalid' USING ERRCODE = '22023'; END IF;
  IF v_query IS NOT NULL AND length(v_query) > 120 THEN RAISE EXCEPTION 'admin_task_query_invalid' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH filtered AS (
    SELECT task.id, task.title, task.description, task.instructions, task.category_id, category.name AS category_name, task.tier_requirement, task.pay_rate_usd, task.is_sample, task.status, task.marketplace_visible, task.task_kind, task.archived_at, task.created_at,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment WHERE assignment.task_id = task.id)::bigint AS assigned_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment WHERE assignment.task_id = task.id AND assignment.status IN ('assigned', 'in_progress', 'submitted'))::bigint AS active_count,
      (SELECT count(*) FROM public.gamdir_task_assignments AS assignment WHERE assignment.task_id = task.id AND assignment.status = 'completed')::bigint AS completed_count,
      task.work_type, task.project_code,
      (SELECT count(*) FROM public.gamdir_task_submissions AS submission WHERE submission.task_id = task.id AND submission.status = 'submitted')::bigint AS pending_review_count,
      task.media_url, task.source_text, task.label_set, task.requires_upload
    FROM public.gamdir_tasks AS task
    LEFT JOIN public.gamdir_categories AS category ON category.id = task.category_id
    WHERE (p_category_id IS NULL OR task.category_id = p_category_id)
      AND (v_query IS NULL OR task.title ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!' OR task.description ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!' OR task.instructions ILIKE '%' || replace(replace(replace(v_query, '!', '!!'), '%', '!%'), '_', '!_') || '%' ESCAPE '!')
  )
  SELECT filtered.id, filtered.title, filtered.description, filtered.instructions, filtered.category_id, filtered.category_name, filtered.tier_requirement, filtered.pay_rate_usd, filtered.is_sample, filtered.status, filtered.marketplace_visible, filtered.task_kind, filtered.archived_at, filtered.created_at,
    filtered.assigned_count, filtered.active_count, filtered.completed_count, count(*) OVER () AS total_count, filtered.work_type, filtered.project_code, filtered.pending_review_count, filtered.media_url, filtered.source_text, filtered.label_set, filtered.requires_upload
  FROM filtered
   ORDER BY (filtered.status = 'open') DESC, filtered.created_at DESC, filtered.id
   LIMIT p_limit OFFSET p_offset;
END;
$function$;
REVOKE ALL ON FUNCTION public.list_gamdir_admin_task_library_v2(uuid, text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_gamdir_admin_task_library_v2(uuid, text, uuid, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Audited admin assessment override for demo and exceptional operations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gamdir_qualification_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  set_by uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('enabled', 'disabled')),
  note text NOT NULL CHECK (length(trim(note)) >= 12 AND length(note) <= 600),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gamdir_qualification_overrides_user_idx ON public.gamdir_qualification_overrides (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_qualification_overrides_active_idx ON public.gamdir_qualification_overrides (user_id) WHERE action = 'enabled';
ALTER TABLE public.gamdir_qualification_overrides ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_set_gamdir_assessment_override(p_admin_id uuid, p_email text, p_enabled boolean, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE v_user_id uuid; v_note text := trim(coalesce(p_note, ''));
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles WHERE id = p_admin_id AND role = 'admin') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF length(v_note) < 12 OR length(v_note) > 600 THEN RAISE EXCEPTION 'override_note_required' USING ERRCODE = '22023'; END IF;
  SELECT id INTO v_user_id FROM public.gamdir_accounts WHERE lower(email) = lower(trim(coalesce(p_email, ''))) AND status = 'active' LIMIT 1;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles WHERE id = v_user_id AND role = 'worker') THEN RAISE EXCEPTION 'worker_must_be_contributor' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.gamdir_qualification_overrides (user_id, set_by, action, note) VALUES (v_user_id, p_admin_id, CASE WHEN p_enabled THEN 'enabled' ELSE 'disabled' END, v_note);
  RETURN v_user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.gamdir_qualification_is_complete(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_qualification_overrides o
    JOIN public.gamdir_accounts account ON account.id = o.user_id AND account.status = 'active'
    JOIN public.gamdir_profiles profile ON profile.id = o.user_id AND profile.role = 'worker'
    WHERE o.user_id = p_user_id AND o.action = 'enabled'
      AND o.id = (SELECT latest.id FROM public.gamdir_qualification_overrides latest WHERE latest.user_id = p_user_id ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1)
  ) OR EXISTS (
    SELECT 1 FROM public.gamdir_verifications v
    JOIN public.gamdir_assessment_challenges c ON c.verification_id = v.id AND c.user_id = v.user_id AND c.assessment_version = '2026-11-v3'
    JOIN public.gamdir_assessment_attempts a ON a.challenge_id = c.id AND a.user_id = v.user_id
    WHERE v.id = (SELECT id FROM public.gamdir_verifications WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
      AND v.status = 'approved' AND v.reviewed_by IS NOT NULL AND v.reviewed_at IS NOT NULL AND c.created_at >= v.reviewed_at
      AND v.certificate_file_path IS NOT NULL AND v.resume_file_path IS NOT NULL
      AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.certificate_file_path)
      AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.resume_file_path)
      AND a.assessment_version = '2026-11-v3' AND a.passed IS TRUE AND a.score >= 8 AND a.review_status = 'approved' AND a.reviewed_at IS NOT NULL
      AND a.id = (SELECT id FROM public.gamdir_assessment_attempts WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
      AND a.submitted_at >= v.reviewed_at
  );
$function$;
REVOKE ALL ON FUNCTION public.admin_set_gamdir_assessment_override(uuid, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_gamdir_assessment_override(uuid, text, boolean, text) TO service_role;
REVOKE ALL ON FUNCTION public.gamdir_qualification_is_complete(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gamdir_qualification_is_complete(uuid) TO service_role;


-- ---------------------------------------------------------------------------
-- 9. Admin wallet controls, Wednesday withdrawals, and qualified referrals
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gamdir_referral_codes (
  user_id uuid PRIMARY KEY REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.gamdir_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL REFERENCES public.gamdir_referral_codes(code) ON DELETE RESTRICT,
  referrer_user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL UNIQUE REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rewarded', 'rejected')),
  reward_amount_usd numeric(12,2) NOT NULL DEFAULT 5.00 CHECK (reward_amount_usd = 5.00),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gamdir_referrals_referrer_idx ON public.gamdir_referrals (referrer_user_id, created_at DESC);
ALTER TABLE public.gamdir_referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_referral_codes, public.gamdir_referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_referral_codes, public.gamdir_referrals TO service_role;

CREATE OR REPLACE FUNCTION public.admin_set_gamdir_wallet_balance(
  p_admin_id uuid,
  p_user_id uuid,
  p_target_balance numeric,
  p_note text
)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE
  v_role text;
  v_current numeric;
  v_reserved numeric;
  v_delta numeric;
  v_note text := trim(coalesce(p_note, ''));
BEGIN
  SELECT role INTO v_role FROM public.gamdir_profiles WHERE id = p_admin_id;
  IF v_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_user_id IS NULL OR p_target_balance IS NULL OR p_target_balance < 0 OR p_target_balance <> round(p_target_balance, 2) OR p_target_balance > 1000000 OR length(v_note) < 12 THEN
    RAISE EXCEPTION 'wallet_adjustment_invalid' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(wallet_balance_usd, 0)::numeric INTO v_current FROM public.gamdir_profiles WHERE id = p_user_id AND role = 'worker' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT coalesce(sum(amount_usd), 0)::numeric INTO v_reserved FROM public.gamdir_payouts WHERE user_id = p_user_id AND status IN ('pending', 'approved');
  IF p_target_balance < v_reserved THEN RAISE EXCEPTION 'wallet_below_reserved' USING ERRCODE = 'P0001'; END IF;
  v_delta := round(p_target_balance - v_current, 2);
  IF v_delta = 0 THEN RETURN p_target_balance; END IF;
  UPDATE public.gamdir_profiles SET wallet_balance_usd = p_target_balance WHERE id = p_user_id;
  INSERT INTO public.gamdir_wallet_ledger (user_id, amount_usd, kind, note, created_by)
    VALUES (p_user_id, v_delta, 'adjustment', v_note, p_admin_id);
  RETURN p_target_balance;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_set_gamdir_wallet_balance(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_gamdir_wallet_balance(uuid, uuid, numeric, text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_or_create_gamdir_referral_code(p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE v_code text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_accounts a JOIN public.gamdir_profiles p ON p.id = a.id WHERE a.id = p_user_id AND a.status = 'active' AND p.role = 'worker') THEN RAISE EXCEPTION 'referral_account_invalid' USING ERRCODE = '42501'; END IF;
  SELECT code INTO v_code FROM public.gamdir_referral_codes WHERE user_id = p_user_id;
  IF v_code IS NULL THEN
    v_code := 'GDREF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    INSERT INTO public.gamdir_referral_codes (user_id, code) VALUES (p_user_id, v_code) ON CONFLICT (user_id) DO NOTHING;
    SELECT code INTO v_code FROM public.gamdir_referral_codes WHERE user_id = p_user_id;
  END IF;
  RETURN v_code;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_or_create_gamdir_referral_code(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_gamdir_referral_code(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.record_gamdir_referral_signup(p_code text, p_referred_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE v_referrer uuid;
BEGIN
  SELECT user_id INTO v_referrer FROM public.gamdir_referral_codes WHERE code = upper(trim(coalesce(p_code, '')));
  IF v_referrer IS NULL OR v_referrer = p_referred_user_id THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_referrals WHERE referred_user_id = p_referred_user_id) THEN RETURN NULL; END IF;
  INSERT INTO public.gamdir_referrals (code, referrer_user_id, referred_user_id) VALUES (upper(trim(p_code)), v_referrer, p_referred_user_id) ON CONFLICT (referred_user_id) DO NOTHING;
  RETURN p_referred_user_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_gamdir_referral_signup(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_gamdir_referral_signup(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_gamdir_referral(p_referred_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE v_referral public.gamdir_referrals%ROWTYPE; v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT public.gamdir_qualification_is_complete(p_referred_user_id) THEN RETURN false; END IF;
  SELECT * INTO v_referral FROM public.gamdir_referrals WHERE referred_user_id = p_referred_user_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_accounts a JOIN public.gamdir_profiles p ON p.id = a.id WHERE a.id = p_referred_user_id AND a.status = 'active' AND a.email_verified_at IS NOT NULL AND p.role = 'worker') THEN RETURN false; END IF;
  UPDATE public.gamdir_referrals SET status = 'rewarded', qualified_at = v_now, rewarded_at = v_now WHERE id = v_referral.id;
  UPDATE public.gamdir_profiles SET wallet_balance_usd = coalesce(wallet_balance_usd, 0) + v_referral.reward_amount_usd WHERE id = v_referral.referrer_user_id;
  INSERT INTO public.gamdir_wallet_ledger (user_id, amount_usd, kind, note) VALUES (v_referral.referrer_user_id, v_referral.reward_amount_usd, 'adjustment', 'Qualified-worker referral reward.');
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.settle_gamdir_referral(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_gamdir_referral(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_gamdir_referral_dashboard(p_user_id uuid)
RETURNS TABLE(code text, pending_count bigint, rewarded_count bigint, total_rewarded_usd numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
  SELECT c.code,
    (SELECT count(*) FROM public.gamdir_referrals r WHERE r.referrer_user_id = p_user_id AND r.status = 'pending'),
    (SELECT count(*) FROM public.gamdir_referrals r WHERE r.referrer_user_id = p_user_id AND r.status = 'rewarded'),
    (SELECT coalesce(sum(r.reward_amount_usd), 0)::numeric FROM public.gamdir_referrals r WHERE r.referrer_user_id = p_user_id AND r.status = 'rewarded')
  FROM public.gamdir_referral_codes c WHERE c.user_id = p_user_id LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.get_gamdir_referral_dashboard(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_referral_dashboard(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.create_gamdir_payout_request(p_user_id uuid, p_amount numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE v_account_status text; v_tier integer; v_balance numeric; v_reserved numeric; v_method public.gamdir_payout_methods%ROWTYPE; v_payout_id uuid; v_now timestamptz := clock_timestamp();
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN RAISE EXCEPTION 'payout_amount_invalid' USING ERRCODE = '22023'; END IF;
  IF extract(isodow FROM timezone('Africa/Nairobi', v_now)) <> 3 THEN RAISE EXCEPTION 'payout_wednesday_only' USING ERRCODE = 'P0001'; END IF;
  SELECT account.status INTO v_account_status FROM public.gamdir_accounts account WHERE account.id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_account_status <> 'active' THEN RAISE EXCEPTION 'payout_account_inactive' USING ERRCODE = '42501'; END IF;
  SELECT profile.tier_level, coalesce(profile.wallet_balance_usd, 0)::numeric INTO v_tier, v_balance FROM public.gamdir_profiles profile WHERE profile.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_profile_missing' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_tier, 0) < 1 THEN RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501'; END IF;
  SELECT method.* INTO v_method FROM public.gamdir_payout_methods method WHERE method.user_id = p_user_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_method_required' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(v_method.details) IS DISTINCT FROM 'object' OR v_method.details ->> 'alg' IS DISTINCT FROM 'A256GCM' OR v_method.details ->> 'v' IS DISTINCT FROM '1' OR coalesce(length(v_method.details ->> 'ciphertext'), 0) < 1 THEN RAISE EXCEPTION 'payout_method_envelope_invalid' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(sum(payout.amount_usd), 0)::numeric INTO v_reserved FROM public.gamdir_payouts payout WHERE payout.user_id = p_user_id AND payout.status IN ('pending', 'approved');
  IF p_amount > v_balance - v_reserved THEN RAISE EXCEPTION 'payout_insufficient_available_balance' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_payouts (user_id, amount_usd, status, payout_method_id, payout_method_type_snapshot, payout_method_details_snapshot, request_origin, created_at) VALUES (p_user_id, p_amount, 'pending', v_method.id, v_method.method_type, v_method.details, 'worker_request', v_now) RETURNING id INTO v_payout_id;
  INSERT INTO public.gamdir_payout_events (payout_id, user_id, actor_user_id, event_type, status_from, status_to, amount_usd, note, created_at) VALUES (v_payout_id, p_user_id, p_user_id, 'requested', NULL, 'pending', p_amount, 'Contributor requested withdrawal against available wallet balance on the scheduled withdrawal day.', v_now);
  RETURN v_payout_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) TO service_role;
