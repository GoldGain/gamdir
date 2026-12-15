-- Correction requests are reversible quality feedback, not permanent rejection.
-- Install after 202612150002_task_media_errors.sql.
BEGIN;

ALTER TABLE public.gamdir_task_submissions
  DROP CONSTRAINT gamdir_task_submissions_status_check;
ALTER TABLE public.gamdir_task_submissions
  ADD CONSTRAINT gamdir_task_submissions_status_check
  CHECK (status IN ('submitted', 'approved', 'rejected', 'released', 'revision_requested'));

-- Keep each reviewed version, feedback note and pre-resubmission payload forever.
CREATE TABLE public.gamdir_task_submission_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.gamdir_task_submissions(id) ON DELETE RESTRICT,
  assignment_id uuid NOT NULL REFERENCES public.gamdir_task_assignments(id) ON DELETE RESTRICT,
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('revision_requested', 'worker_resubmitted')),
  actor_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  reviewer_note text,
  submission_snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gamdir_task_submission_history_submission_idx
  ON public.gamdir_task_submission_history (submission_id, created_at, id);
ALTER TABLE public.gamdir_task_submission_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_task_submission_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.gamdir_task_submission_history TO service_role;
CREATE TRIGGER gamdir_task_submission_history_immutable
  BEFORE UPDATE OR DELETE ON public.gamdir_task_submission_history
  FOR EACH ROW EXECUTE FUNCTION public.gamdir_task_control_history_immutable();

-- Do not let callers disguise a permanent rejection or alter a released/paid record.
-- Approval also requires a stored, explicit five-part QA attestation.
CREATE OR REPLACE FUNCTION public.gamdir_guard_task_submission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD.status IN ('approved', 'rejected') OR OLD.paid_at IS NOT NULL OR coalesce(OLD.payout_amount_usd, 0) > 0
       OR EXISTS (SELECT 1 FROM public.gamdir_wallet_ledger WHERE submission_id = OLD.id AND kind = 'task_payment') THEN
      IF TG_OP = 'DELETE' OR NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'submission_terminal_or_paid' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF NEW.assignment_id <> OLD.assignment_id OR NEW.task_id <> OLD.task_id OR NEW.user_id <> OLD.user_id THEN
      RAISE EXCEPTION 'submission_identity_immutable' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_task_assignments a
    WHERE a.id = NEW.assignment_id AND a.task_id = NEW.task_id AND a.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'submission_assignment_mismatch' USING ERRCODE = '22023';
  END IF;
  IF NEW.status = 'approved' AND (
       length(coalesce(NEW.reviewer_note, '')) < 106
       OR left(NEW.reviewer_note, 85) <> '[QA passed: completeness, source grounding, label fidelity, precision, task criteria]'
       OR substring(NEW.reviewer_note FROM 86 FOR 1) <> ' '
     ) THEN
    RAISE EXCEPTION 'review_quality_checklist_required' USING ERRCODE = '22023';
  END IF;
  IF NEW.status <> 'rejected' AND EXISTS (SELECT 1 FROM public.gamdir_task_permanent_rejections
    WHERE task_id = NEW.task_id AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'task_rejected_permanent' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'rejected' THEN
    INSERT INTO public.gamdir_task_permanent_rejections (task_id, user_id, submission_id, rejected_by, reason, rejected_at)
    VALUES (NEW.task_id, NEW.user_id, NEW.id, NEW.reviewed_by, coalesce(NEW.reviewer_note, 'Permanent rejection'), coalesce(NEW.reviewed_at, clock_timestamp()))
    ON CONFLICT (task_id, user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

-- A submitted task must contain annotations for the configured work surface and
-- use only the task's configured labels. Media uploads alone do not count as
-- video/audio training annotations. This deliberately checks structure, while
-- the Admin QA checklist remains responsible for semantic correctness.
CREATE OR REPLACE FUNCTION public.gamdir_validate_task_submission_quality()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_task public.gamdir_tasks%ROWTYPE;
  v_key text;
  v_annotation jsonb;
  v_label text;
  v_required_tool text;
  v_count integer;
BEGIN
  IF NEW.status <> 'submitted' THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.gamdir_tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF jsonb_typeof(v_task.label_set) IS DISTINCT FROM 'array' OR jsonb_array_length(v_task.label_set) = 0 THEN
    RAISE EXCEPTION 'task_label_set_required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(NEW.payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'submission_payload_invalid' USING ERRCODE = '22023';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['boxes', 'polygons', 'keypoints', 'lidarBoxes', 'spans', 'segments'] LOOP
    IF NEW.payload ? v_key AND jsonb_typeof(NEW.payload->v_key) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'submission_annotations_invalid' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF v_task.work_type = 'image' THEN
    v_required_tool := coalesce(v_task.annotation_tool, 'box');
    IF v_required_tool = 'polygon' THEN v_count := jsonb_array_length(coalesce(NEW.payload->'polygons', '[]'::jsonb));
    ELSIF v_required_tool = 'keypoint' THEN v_count := jsonb_array_length(coalesce(NEW.payload->'keypoints', '[]'::jsonb));
    ELSIF v_required_tool = 'lidar' THEN v_count := jsonb_array_length(coalesce(NEW.payload->'lidarBoxes', '[]'::jsonb));
    ELSE v_count := jsonb_array_length(coalesce(NEW.payload->'boxes', '[]'::jsonb));
    END IF;
    IF v_count = 0 THEN RAISE EXCEPTION 'submission_tool_annotations_required' USING ERRCODE = '22023'; END IF;
  ELSIF v_task.work_type IN ('text', 'response') THEN
    IF jsonb_array_length(coalesce(NEW.payload->'spans', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_spans_required' USING ERRCODE = '22023';
    END IF;
  ELSIF v_task.work_type IN ('audio', 'video') THEN
    IF jsonb_array_length(coalesce(NEW.payload->'segments', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_segments_required' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_task.requires_upload AND jsonb_array_length(coalesce(NEW.evidence, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'submission_upload_required' USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY ARRAY['boxes', 'polygons', 'keypoints', 'lidarBoxes', 'spans', 'segments'] LOOP
    FOR v_annotation IN SELECT value FROM jsonb_array_elements(coalesce(NEW.payload->v_key, '[]'::jsonb)) AS entries(value) LOOP
      IF jsonb_typeof(v_annotation) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'submission_annotation_invalid' USING ERRCODE = '22023';
      END IF;
      v_label := nullif(trim(v_annotation->>'label'), '');
      IF v_label IS NULL OR NOT (v_task.label_set @> jsonb_build_array(v_label)) THEN
        RAISE EXCEPTION 'submission_label_not_configured' USING ERRCODE = '22023';
      END IF;
      IF v_key IN ('boxes', 'keypoints', 'lidarBoxes') AND (
        jsonb_typeof(v_annotation->'x') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'y') IS DISTINCT FROM 'number'
      ) THEN
        RAISE EXCEPTION 'submission_annotation_coordinates_invalid' USING ERRCODE = '22023';
      END IF;
      IF v_key IN ('boxes', 'keypoints') AND (
        (v_annotation->>'x')::numeric < 0 OR (v_annotation->>'y')::numeric < 0
      ) THEN
        RAISE EXCEPTION 'submission_annotation_coordinates_invalid' USING ERRCODE = '22023';
      END IF;
      IF v_key = 'boxes' AND (
        jsonb_typeof(v_annotation->'width') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'height') IS DISTINCT FROM 'number'
        OR (v_annotation->>'width')::numeric < 2 OR (v_annotation->>'height')::numeric < 2
      ) THEN
        RAISE EXCEPTION 'submission_box_size_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'lidarBoxes' AND (
        jsonb_typeof(v_annotation->'z') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'width') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'depth') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'height') IS DISTINCT FROM 'number'
        OR (v_annotation->>'width')::numeric <= 0 OR (v_annotation->>'depth')::numeric <= 0
        OR (v_annotation->>'height')::numeric <= 0
      ) THEN
        RAISE EXCEPTION 'submission_lidar_box_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'polygons' AND (
        jsonb_typeof(v_annotation->'points') IS DISTINCT FROM 'array'
        OR jsonb_array_length(coalesce(v_annotation->'points', '[]'::jsonb)) < 3
      ) THEN
        RAISE EXCEPTION 'submission_polygon_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'spans' AND (
        jsonb_typeof(v_annotation->'start') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'end') IS DISTINCT FROM 'number'
        OR (v_annotation->>'start')::numeric < 0
        OR (v_annotation->>'end')::numeric <= (v_annotation->>'start')::numeric
        OR nullif(trim(v_annotation->>'text'), '') IS NULL
      ) THEN
        RAISE EXCEPTION 'submission_span_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'segments' AND (
        jsonb_typeof(v_annotation->'start') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'end') IS DISTINCT FROM 'number'
        OR (v_annotation->>'start')::numeric < 0
        OR (v_annotation->>'end')::numeric <= (v_annotation->>'start')::numeric
      ) THEN
        RAISE EXCEPTION 'submission_segment_invalid' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER gamdir_task_submission_quality_validate
  BEFORE INSERT OR UPDATE OF status, payload, evidence ON public.gamdir_task_submissions
  FOR EACH ROW EXECUTE FUNCTION public.gamdir_validate_task_submission_quality();
REVOKE ALL ON FUNCTION public.gamdir_validate_task_submission_quality() FROM PUBLIC, anon, authenticated;

-- Preserve the worker RPC contract while selecting the required annotation array
-- from the task's configured tool (rather than assuming all image work is boxes).
CREATE OR REPLACE FUNCTION public.worker_submit_gamdir_assignment(
  p_user_id uuid, p_assignment_id uuid, p_payload jsonb, p_worker_notes text, p_evidence jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_task public.gamdir_tasks%ROWTYPE;
  v_notes text := nullif(trim(coalesce(p_worker_notes, '')), '');
  v_evidence jsonb := coalesce(p_evidence, '[]'::jsonb);
  v_submission_id uuid;
  v_required_tool text;
  v_required_count integer;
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

  SELECT * INTO v_assignment FROM public.gamdir_task_assignments
  WHERE id = p_assignment_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'assignment_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_assignment.status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'assignment_not_submittable' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_task FROM public.gamdir_tasks WHERE id = v_assignment.task_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;

  IF v_task.work_type = 'image' THEN
    v_required_tool := coalesce(v_task.annotation_tool, 'box');
    IF v_required_tool = 'polygon' THEN v_required_count := jsonb_array_length(coalesce(p_payload->'polygons', '[]'::jsonb));
    ELSIF v_required_tool = 'keypoint' THEN v_required_count := jsonb_array_length(coalesce(p_payload->'keypoints', '[]'::jsonb));
    ELSIF v_required_tool = 'lidar' THEN v_required_count := jsonb_array_length(coalesce(p_payload->'lidarBoxes', '[]'::jsonb));
    ELSE v_required_count := jsonb_array_length(coalesce(p_payload->'boxes', '[]'::jsonb));
    END IF;
    IF v_required_count = 0 THEN RAISE EXCEPTION 'submission_tool_annotations_required' USING ERRCODE = '22023'; END IF;
  ELSIF v_task.work_type IN ('text', 'response') THEN
    IF jsonb_array_length(coalesce(p_payload->'spans', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_spans_required' USING ERRCODE = '22023';
    END IF;
  ELSIF v_task.work_type IN ('audio', 'video') THEN
    IF jsonb_array_length(coalesce(p_payload->'segments', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_segments_required' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_task.requires_upload AND jsonb_array_length(v_evidence) = 0 THEN
    RAISE EXCEPTION 'submission_upload_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.gamdir_task_submissions (
    assignment_id, task_id, user_id, status, payload, worker_notes, evidence, pay_rate_usd, submitted_at
  ) VALUES (
    p_assignment_id, v_task.id, p_user_id, 'submitted', p_payload, v_notes, v_evidence,
    CASE WHEN v_task.is_sample THEN 0 ELSE round(v_task.pay_rate_usd, 2) END, v_now
  )
  ON CONFLICT (assignment_id) DO UPDATE SET
    status = 'submitted', payload = EXCLUDED.payload, worker_notes = EXCLUDED.worker_notes,
    evidence = EXCLUDED.evidence, pay_rate_usd = EXCLUDED.pay_rate_usd, submitted_at = v_now,
    reviewed_at = NULL, reviewed_by = NULL, reviewer_note = NULL, paid_at = NULL, payout_amount_usd = NULL
  RETURNING id INTO v_submission_id;

  UPDATE public.gamdir_task_assignments SET status = 'submitted', updated_at = v_now WHERE id = p_assignment_id;
  RETURN v_submission_id;
END;
$$;
REVOKE ALL ON FUNCTION public.worker_submit_gamdir_assignment(uuid, uuid, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_submit_gamdir_assignment(uuid, uuid, jsonb, text, jsonb) TO service_role;

-- Save the previous revision_requested payload before the existing worker submit
-- RPC's ON CONFLICT update replaces it with corrected work.
CREATE OR REPLACE FUNCTION public.gamdir_snapshot_worker_resubmission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.status = 'revision_requested' AND NEW.status = 'submitted' THEN
    INSERT INTO public.gamdir_task_submission_history (
      submission_id, assignment_id, task_id, user_id, event_type, actor_id, reviewer_note, submission_snapshot
    ) VALUES (
      OLD.id, OLD.assignment_id, OLD.task_id, OLD.user_id, 'worker_resubmitted', OLD.user_id,
      OLD.reviewer_note, to_jsonb(OLD)
    );
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER gamdir_task_submission_revision_snapshot
  BEFORE UPDATE OF status ON public.gamdir_task_submissions
  FOR EACH ROW EXECUTE FUNCTION public.gamdir_snapshot_worker_resubmission();
REVOKE ALL ON FUNCTION public.gamdir_snapshot_worker_resubmission() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.admin_request_gamdir_task_correction(
  p_admin_id uuid, p_submission_id uuid, p_expected_submitted_at timestamptz, p_note text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_submission public.gamdir_task_submissions%ROWTYPE;
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_assignment_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL OR p_expected_submitted_at IS NULL THEN
    RAISE EXCEPTION 'revision_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF length(v_note) < 20 OR length(v_note) > 1200 THEN
    RAISE EXCEPTION 'revision_note_required' USING ERRCODE = '22023';
  END IF;
  SELECT assignment_id INTO v_assignment_id FROM public.gamdir_task_submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_assignment FROM public.gamdir_task_assignments WHERE id = v_assignment_id FOR UPDATE;
  SELECT * INTO v_submission FROM public.gamdir_task_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_submission.submitted_at IS DISTINCT FROM p_expected_submitted_at THEN
    RAISE EXCEPTION 'task_control_stale' USING ERRCODE = 'P0001';
  END IF;
  IF v_submission.status <> 'submitted' OR v_assignment.status <> 'submitted' THEN
    RAISE EXCEPTION 'submission_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_submission.paid_at IS NOT NULL OR coalesce(v_submission.payout_amount_usd, 0) > 0
    OR EXISTS (SELECT 1 FROM public.gamdir_wallet_ledger WHERE submission_id = v_submission.id AND kind = 'task_payment') THEN
    RAISE EXCEPTION 'assignment_paid_work_protected' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.gamdir_task_submission_history (
    submission_id, assignment_id, task_id, user_id, event_type, actor_id, reviewer_note, submission_snapshot
  ) VALUES (
    v_submission.id, v_submission.assignment_id, v_submission.task_id, v_submission.user_id,
    'revision_requested', p_admin_id, v_note, to_jsonb(v_submission)
  );
  UPDATE public.gamdir_task_submissions SET status = 'revision_requested', reviewed_at = v_now,
    reviewed_by = p_admin_id, reviewer_note = v_note, paid_at = NULL, payout_amount_usd = 0
  WHERE id = p_submission_id;
  UPDATE public.gamdir_task_assignments SET status = 'in_progress', completed_at = NULL, updated_at = v_now
  WHERE id = v_assignment_id;
END;
$$;

-- Technical release is still separate. Releasing a correction-pending assignment
-- records it as released; the immutable history above retains the correction.
CREATE OR REPLACE FUNCTION public.admin_release_gamdir_task_assignment(
  p_admin_id uuid, p_assignment_id uuid, p_expected_updated_at timestamptz, p_note text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_submission public.gamdir_task_submissions%ROWTYPE;
  v_note text := trim(coalesce(p_note, ''));
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_assignment_id IS NULL OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'release_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF length(v_note) < 12 OR length(v_note) > 1200 THEN
    RAISE EXCEPTION 'release_note_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_assignment FROM public.gamdir_task_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'assignment_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_assignment.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'task_control_stale' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_submission FROM public.gamdir_task_submissions WHERE assignment_id = p_assignment_id FOR UPDATE;
  IF v_assignment.status = 'completed' OR v_submission.status = 'approved' OR v_submission.paid_at IS NOT NULL
    OR coalesce(v_submission.payout_amount_usd, 0) > 0
    OR EXISTS (SELECT 1 FROM public.gamdir_wallet_ledger WHERE submission_id = v_submission.id AND kind = 'task_payment') THEN
    RAISE EXCEPTION 'assignment_paid_work_protected' USING ERRCODE = 'P0001';
  END IF;
  IF v_assignment.status NOT IN ('assigned', 'in_progress', 'submitted') THEN
    RAISE EXCEPTION 'assignment_not_releasable' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.gamdir_task_control_events (task_id, user_id, assignment_id, submission_id, admin_id, action, reason, assignment_before, submission_before)
  VALUES (v_assignment.task_id, v_assignment.user_id, v_assignment.id, v_submission.id, p_admin_id, 'release', v_note,
    to_jsonb(v_assignment), CASE WHEN v_submission.id IS NOT NULL THEN to_jsonb(v_submission) ELSE NULL END);
  IF v_submission.id IS NOT NULL AND v_submission.status IN ('submitted', 'revision_requested') THEN
    UPDATE public.gamdir_task_submissions SET status = 'released' WHERE id = v_submission.id;
  END IF;
  UPDATE public.gamdir_task_assignments SET status = 'cancelled', updated_at = v_now WHERE id = p_assignment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.gamdir_guard_task_submission() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gamdir_task_control_history_immutable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_request_gamdir_task_correction(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_release_gamdir_task_assignment(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_request_gamdir_task_correction(uuid, uuid, timestamptz, text), public.admin_release_gamdir_task_assignment(uuid, uuid, timestamptz, text) TO service_role;
COMMIT;
