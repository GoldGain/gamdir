-- Apply AFTER all migrations through 202612140003. No shared tasks are deleted.
-- Requires gamdir_worker_is_assignable, task submissions, assignments and wallet ledger.
-- Deploy this migration before the new Admin controls; old RPCs remain compatible.
BEGIN;

-- Independent of assignment/submission lifetime: release cannot erase a rejection.
CREATE TABLE public.gamdir_task_permanent_rejections (
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  submission_id uuid NOT NULL,
  rejected_by uuid,
  reason text NOT NULL,
  rejected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (task_id, user_id)
);
CREATE TABLE public.gamdir_task_control_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  submission_id uuid,
  admin_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('reject_permanently', 'release', 'assign', 'reassign')),
  reason text,
  assignment_before jsonb,
  submission_before jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX gamdir_task_control_events_assignment_idx
  ON public.gamdir_task_control_events (assignment_id, created_at DESC);
ALTER TABLE public.gamdir_task_permanent_rejections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_task_control_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_task_permanent_rejections, public.gamdir_task_control_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.gamdir_task_permanent_rejections, public.gamdir_task_control_events TO service_role;

INSERT INTO public.gamdir_task_permanent_rejections (task_id, user_id, submission_id, rejected_by, reason, rejected_at)
SELECT task_id, user_id, id, reviewed_by, coalesce(reviewer_note, 'Legacy permanent rejection'), coalesce(reviewed_at, submitted_at)
FROM public.gamdir_task_submissions WHERE status = 'rejected'
ON CONFLICT (task_id, user_id) DO NOTHING;

-- Released is a technical recovery outcome, NEVER a rejection. Preserve evidence.
ALTER TABLE public.gamdir_task_submissions DROP CONSTRAINT gamdir_task_submissions_status_check;
ALTER TABLE public.gamdir_task_submissions ADD CONSTRAINT gamdir_task_submissions_status_check
  CHECK (status IN ('submitted', 'approved', 'rejected', 'released'));

CREATE FUNCTION public.gamdir_task_control_history_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'task_control_history_immutable' USING ERRCODE = 'P0001';
END;
$$;
CREATE TRIGGER gamdir_task_rejections_immutable BEFORE UPDATE OR DELETE ON public.gamdir_task_permanent_rejections
FOR EACH ROW EXECUTE FUNCTION public.gamdir_task_control_history_immutable();
CREATE TRIGGER gamdir_task_control_events_immutable BEFORE UPDATE OR DELETE ON public.gamdir_task_control_events
FOR EACH ROW EXECUTE FUNCTION public.gamdir_task_control_history_immutable();

-- Enforce terminal rejection and paid-work safety even for older service RPCs.
CREATE FUNCTION public.gamdir_guard_task_submission()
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
CREATE TRIGGER gamdir_guard_task_submission BEFORE INSERT OR UPDATE OR DELETE ON public.gamdir_task_submissions
FOR EACH ROW EXECUTE FUNCTION public.gamdir_guard_task_submission();

CREATE FUNCTION public.gamdir_guard_task_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.task_id <> OLD.task_id OR NEW.user_id <> OLD.user_id) THEN
    RAISE EXCEPTION 'assignment_identity_immutable' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IN ('assigned', 'in_progress', 'submitted') THEN
    IF EXISTS (SELECT 1 FROM public.gamdir_task_permanent_rejections WHERE task_id = NEW.task_id AND user_id = NEW.user_id) THEN
      RAISE EXCEPTION 'task_rejected_permanent' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.gamdir_task_submissions WHERE assignment_id = NEW.id
      AND (status = 'approved' OR paid_at IS NOT NULL OR coalesce(payout_amount_usd, 0) > 0)) THEN
      RAISE EXCEPTION 'assignment_paid_work_protected' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER gamdir_guard_task_assignment BEFORE INSERT OR UPDATE ON public.gamdir_task_assignments
FOR EACH ROW EXECUTE FUNCTION public.gamdir_guard_task_assignment();

CREATE OR REPLACE FUNCTION public.admin_review_gamdir_task_submission(
  p_admin_id uuid, p_submission_id uuid, p_decision text, p_note text
) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_submission public.gamdir_task_submissions%ROWTYPE;
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_task public.gamdir_tasks%ROWTYPE;
  v_assignment_id uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_amount numeric := 0;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_submission_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'review_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF length(v_note) > 1200 OR (p_decision = 'rejected' AND (v_note IS NULL OR length(v_note) < 12)) THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;
  SELECT assignment_id INTO v_assignment_id FROM public.gamdir_task_submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002'; END IF;
  -- Consistent lock order with worker submit, release and reassignment.
  SELECT * INTO v_assignment FROM public.gamdir_task_assignments WHERE id = v_assignment_id FOR UPDATE;
  SELECT * INTO v_submission FROM public.gamdir_task_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_submission.status <> 'submitted' OR v_assignment.status <> 'submitted' THEN
    RAISE EXCEPTION 'submission_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_submission.paid_at IS NOT NULL OR coalesce(v_submission.payout_amount_usd, 0) > 0
    OR EXISTS (SELECT 1 FROM public.gamdir_wallet_ledger WHERE submission_id = v_submission.id AND kind = 'task_payment') THEN
    RAISE EXCEPTION 'assignment_paid_work_protected' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_task FROM public.gamdir_tasks WHERE id = v_submission.task_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_decision = 'approved' THEN
    v_amount := CASE WHEN v_task.is_sample THEN 0 ELSE round(v_submission.pay_rate_usd, 2) END;
    -- Mark approved before ledger insert so the paid-work trigger does not block this transition.
    UPDATE public.gamdir_task_submissions SET status = 'approved', reviewed_at = v_now, reviewed_by = p_admin_id,
      reviewer_note = v_note, paid_at = CASE WHEN v_amount > 0 THEN v_now ELSE NULL END, payout_amount_usd = v_amount
    WHERE id = p_submission_id;
    IF v_amount > 0 THEN
      UPDATE public.gamdir_profiles SET wallet_balance_usd = coalesce(wallet_balance_usd, 0) + v_amount WHERE id = v_submission.user_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'worker_profile_missing' USING ERRCODE = 'P0002'; END IF;
      INSERT INTO public.gamdir_wallet_ledger (user_id, amount_usd, kind, submission_id, note, created_by, created_at)
      VALUES (v_submission.user_id, v_amount, 'task_payment', v_submission.id, 'Task approved: ' || v_task.title, p_admin_id, v_now);
    END IF;
    UPDATE public.gamdir_task_assignments SET status = 'completed', completed_at = v_now, updated_at = v_now WHERE id = v_assignment_id;
  ELSE
    INSERT INTO public.gamdir_task_control_events (task_id, user_id, assignment_id, submission_id, admin_id, action, reason, assignment_before, submission_before)
    VALUES (v_submission.task_id, v_submission.user_id, v_assignment_id, v_submission.id, p_admin_id, 'reject_permanently', v_note, to_jsonb(v_assignment), to_jsonb(v_submission));
    UPDATE public.gamdir_task_submissions SET status = 'rejected', reviewed_at = v_now, reviewed_by = p_admin_id,
      reviewer_note = v_note, paid_at = NULL, payout_amount_usd = 0 WHERE id = p_submission_id;
    UPDATE public.gamdir_task_assignments SET status = 'cancelled', updated_at = v_now WHERE id = v_assignment_id;
  END IF;
  RETURN v_amount;
END;
$$;

CREATE FUNCTION public.admin_reject_gamdir_task_submission_permanently(
  p_admin_id uuid, p_submission_id uuid, p_expected_submitted_at timestamptz, p_note text
) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_assignment_id uuid; v_submitted_at timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  SELECT assignment_id INTO v_assignment_id FROM public.gamdir_task_submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM 1 FROM public.gamdir_task_assignments WHERE id = v_assignment_id FOR UPDATE;
  SELECT submitted_at INTO v_submitted_at FROM public.gamdir_task_submissions WHERE id = p_submission_id FOR UPDATE;
  IF p_expected_submitted_at IS NULL OR v_submitted_at IS DISTINCT FROM p_expected_submitted_at THEN
    RAISE EXCEPTION 'task_control_stale' USING ERRCODE = 'P0001';
  END IF;
  RETURN public.admin_review_gamdir_task_submission(p_admin_id, p_submission_id, 'rejected', p_note);
END;
$$;

CREATE FUNCTION public.admin_release_gamdir_task_assignment(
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
  -- Releasing an already rejected assignment cannot lift the durable block.
  IF v_assignment.status NOT IN ('assigned', 'in_progress', 'submitted') THEN
    RAISE EXCEPTION 'assignment_not_releasable' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.gamdir_task_control_events (task_id, user_id, assignment_id, submission_id, admin_id, action, reason, assignment_before, submission_before)
  VALUES (v_assignment.task_id, v_assignment.user_id, v_assignment.id, v_submission.id, p_admin_id, 'release', v_note,
    to_jsonb(v_assignment), CASE WHEN v_submission.id IS NOT NULL THEN to_jsonb(v_submission) ELSE NULL END);
  IF v_submission.id IS NOT NULL AND v_submission.status = 'submitted' THEN
    UPDATE public.gamdir_task_submissions SET status = 'released' WHERE id = v_submission.id;
  END IF;
  UPDATE public.gamdir_task_assignments SET status = 'cancelled', updated_at = v_now WHERE id = p_assignment_id;
  -- No task mutation, wallet mutation, ledger deletion, or permanent rejection.
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_gamdir_task(
  p_admin_id uuid, p_task_id uuid, p_user_id uuid, p_due_at timestamptz, p_note text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_task public.gamdir_tasks%ROWTYPE;
  v_assignment public.gamdir_task_assignments%ROWTYPE;
  v_submission public.gamdir_task_submissions%ROWTYPE;
  v_role text; v_status text; v_id uuid; v_created boolean;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
    WHERE p.id = p_admin_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_user_id IS NULL THEN RAISE EXCEPTION 'assignment_invalid_request' USING ERRCODE = '22023'; END IF;
  IF length(v_note) > 600 THEN RAISE EXCEPTION 'assignment_note_invalid' USING ERRCODE = '22023'; END IF;
  IF p_due_at IS NOT NULL AND p_due_at < v_now - interval '1 day' THEN RAISE EXCEPTION 'assignment_due_date_invalid' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_task FROM public.gamdir_tasks WHERE id = p_task_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_task.status <> 'open' THEN RAISE EXCEPTION 'task_not_open' USING ERRCODE = 'P0001'; END IF;
  IF v_task.task_kind = 'voice_conversation' THEN RAISE EXCEPTION 'voice_task_private_assignment_forbidden' USING ERRCODE = 'P0001'; END IF;
  SELECT a.status, p.role INTO v_status, v_role FROM public.gamdir_accounts a JOIN public.gamdir_profiles p ON p.id = a.id WHERE a.id = p_user_id FOR SHARE OF a;
  IF NOT FOUND THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_status <> 'active' THEN RAISE EXCEPTION 'worker_inactive' USING ERRCODE = '42501'; END IF;
  IF v_role = 'admin' THEN RAISE EXCEPTION 'worker_must_be_contributor' USING ERRCODE = '42501'; END IF;
  IF v_role NOT IN ('worker', 'contributor') THEN RAISE EXCEPTION 'worker_not_found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.gamdir_worker_is_assignable(p_user_id) THEN RAISE EXCEPTION 'worker_not_qualified' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_task_assignments (task_id, user_id, assigned_by, status, note, due_at, assigned_at, updated_at)
  VALUES (p_task_id, p_user_id, p_admin_id, 'assigned', v_note, p_due_at, v_now, v_now)
  ON CONFLICT (task_id, user_id) DO NOTHING RETURNING id INTO v_id;
  v_created := FOUND;
  SELECT * INTO v_assignment FROM public.gamdir_task_assignments WHERE task_id = p_task_id AND user_id = p_user_id FOR UPDATE;
  v_id := v_assignment.id;
  -- Recheck AFTER row lock: rejection/release/review cannot race this transition.
  IF EXISTS (SELECT 1 FROM public.gamdir_task_permanent_rejections WHERE task_id = p_task_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'task_rejected_permanent' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_submission FROM public.gamdir_task_submissions WHERE assignment_id = v_id FOR UPDATE;
  IF v_assignment.status = 'completed' OR v_submission.status = 'approved' OR v_submission.paid_at IS NOT NULL
    OR coalesce(v_submission.payout_amount_usd, 0) > 0
    OR EXISTS (SELECT 1 FROM public.gamdir_wallet_ledger WHERE submission_id = v_submission.id AND kind = 'task_payment') THEN
    RAISE EXCEPTION 'assignment_paid_work_protected' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_created AND v_assignment.status <> 'cancelled' THEN
    RAISE EXCEPTION 'assignment_already_active' USING ERRCODE = 'P0001';
  END IF;
  IF v_submission.status = 'rejected' THEN RAISE EXCEPTION 'task_rejected_permanent' USING ERRCODE = 'P0001'; END IF;
  IF v_submission.status = 'submitted' THEN RAISE EXCEPTION 'assignment_already_active' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_task_control_events (task_id, user_id, assignment_id, submission_id, admin_id, action, reason, assignment_before, submission_before)
  VALUES (p_task_id, p_user_id, v_id, v_submission.id, p_admin_id, CASE WHEN v_created THEN 'assign' ELSE 'reassign' END, v_note,
    CASE WHEN v_created THEN NULL ELSE to_jsonb(v_assignment) END, CASE WHEN v_submission.id IS NOT NULL THEN to_jsonb(v_submission) ELSE NULL END);
  IF NOT v_created THEN
    UPDATE public.gamdir_task_assignments SET assigned_by = p_admin_id, status = 'assigned', note = v_note,
      due_at = p_due_at, assigned_at = v_now, updated_at = v_now, completed_at = NULL WHERE id = v_id;
  END IF;
  RETURN v_id;
END;
$$;

-- Existing list RPC's signature and return shape are preserved; allow released filter.
-- Its All submissions view already includes released records without changes.
REVOKE ALL ON FUNCTION public.gamdir_task_control_history_immutable(), public.gamdir_guard_task_submission(), public.gamdir_guard_task_assignment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text), public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text), public.admin_reject_gamdir_task_submission_permanently(uuid, uuid, timestamptz, text), public.admin_release_gamdir_task_assignment(uuid, uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_gamdir_task_submission(uuid, uuid, text, text), public.admin_assign_gamdir_task(uuid, uuid, uuid, timestamptz, text), public.admin_reject_gamdir_task_submission_permanently(uuid, uuid, timestamptz, text), public.admin_release_gamdir_task_assignment(uuid, uuid, timestamptz, text) TO service_role;
COMMIT;
