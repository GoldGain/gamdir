-- Run ONLY after 202612150001_admin_task_rejection_and_release.sql.
-- All tasks/assignments below are generated fixtures; no real assignments are reviewed.
-- Picks existing active admin and assignable worker actors (or test-session settings).
-- This script always ROLLBACKs, including fixture payments and wallet changes.
BEGIN;
CREATE FUNCTION pg_temp.task_control_expect_error(p_sql text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF position(p_expected in v_message) = 0 THEN
      RAISE EXCEPTION 'Expected error %, received %', p_expected, v_message;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected error %, but query succeeded: %', p_expected, p_sql;
END;
$$;
DO $$
DECLARE
  v_admin uuid;
  v_worker uuid;
  v_other uuid;
  v_task uuid := gen_random_uuid();
  v_recovery uuid := gen_random_uuid();
  v_paid_task uuid := gen_random_uuid();
  v_assignment uuid;
  v_other_assignment uuid;
  v_submission uuid;
  v_time timestamptz;
  v_before timestamptz;
  v_balance numeric;
  v_amount numeric;
  v_count integer;
  v_status text;
BEGIN
  SELECT p.id INTO v_admin FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
  WHERE p.role = 'admin' AND a.status = 'active'
    AND (nullif(current_setting('gamdir_test.admin_id', true), '') IS NULL OR p.id = current_setting('gamdir_test.admin_id', true)::uuid)
  ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_worker FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
  WHERE p.role IN ('worker', 'contributor') AND a.status = 'active' AND public.gamdir_worker_is_assignable(p.id)
    AND (nullif(current_setting('gamdir_test.worker_id', true), '') IS NULL OR p.id = current_setting('gamdir_test.worker_id', true)::uuid)
  ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_other FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
  WHERE p.id <> v_worker AND p.role IN ('worker', 'contributor') AND a.status = 'active' AND public.gamdir_worker_is_assignable(p.id)
    AND (nullif(current_setting('gamdir_test.other_worker_id', true), '') IS NULL OR p.id = current_setting('gamdir_test.other_worker_id', true)::uuid)
  ORDER BY p.id LIMIT 1;
  IF v_admin IS NULL OR v_worker IS NULL OR v_other IS NULL THEN
    RAISE EXCEPTION 'Regression requires one active admin and two active assignable test workers';
  END IF;
  IF has_function_privilege('anon', 'public.admin_release_gamdir_task_assignment(uuid,uuid,timestamp with time zone,text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.admin_reject_gamdir_task_submission_permanently(uuid,uuid,timestamp with time zone,text)', 'EXECUTE')
    OR has_table_privilege('authenticated', 'public.gamdir_task_control_events', 'SELECT')
    OR has_table_privilege('service_role', 'public.gamdir_task_permanent_rejections', 'DELETE') THEN
    RAISE EXCEPTION 'Task controls or history have unsafe privileges';
  END IF;

  INSERT INTO public.gamdir_tasks (id, title, instructions, status, is_sample, pay_rate_usd, tier_requirement, task_kind, work_type, source_text)
  VALUES
    (v_task, 'REGRESSION permanent rejection', 'Highlight the sample text for this isolated regression fixture.', 'open', false, 1, 1, 'standard', 'text', 'Fixture sample'),
    (v_recovery, 'REGRESSION technical release', 'Highlight the sample text for this isolated regression fixture.', 'open', false, 1, 1, 'standard', 'text', 'Fixture sample'),
    (v_paid_task, 'REGRESSION paid protection', 'Highlight the sample text for this isolated regression fixture.', 'open', false, 1, 1, 'standard', 'text', 'Fixture sample');

  v_assignment := public.admin_assign_gamdir_task(v_admin, v_task, v_worker, NULL, NULL);
  PERFORM public.worker_start_gamdir_assignment(v_worker, v_assignment);
  v_submission := public.worker_submit_gamdir_assignment(v_worker, v_assignment,
    '{"spans":[{"id":"fixture","start":0,"end":7,"label":"TEXT","text":"Fixture"}]}', 'Isolated regression work', '[]');
  SELECT submitted_at INTO v_time FROM public.gamdir_task_submissions WHERE id = v_submission;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_reject_gamdir_task_submission_permanently(%L,%L,%L,%L)', v_worker, v_submission, v_time, 'Quality regression reason'), 'admin_required');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_reject_gamdir_task_submission_permanently(%L,%L,%L,%L)', v_admin, v_submission, v_time - interval '1 second', 'Quality regression reason'), 'task_control_stale');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_reject_gamdir_task_submission_permanently(%L,%L,%L,%L)', v_admin, v_submission, v_time, 'short'), 'review_note_required');
  PERFORM public.admin_reject_gamdir_task_submission_permanently(v_admin, v_submission, v_time, 'Quality failure in regression fixture');
  SELECT status INTO v_status FROM public.gamdir_task_submissions WHERE id = v_submission;
  IF v_status <> 'rejected' THEN RAISE EXCEPTION 'Permanent rejection did not reject submission'; END IF;
  IF public.worker_start_gamdir_assignment(v_worker, v_assignment) <> 'cancelled' THEN RAISE EXCEPTION 'Rejected assignment restarted'; END IF;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.worker_submit_gamdir_assignment(%L,%L,%L::jsonb,NULL,%L::jsonb)', v_worker, v_assignment, '{"spans":[{"start":0,"end":1}]}', '[]'), 'assignment_not_submittable');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_assign_gamdir_task(%L,%L,%L,NULL,NULL)', v_admin, v_task, v_worker), 'task_rejected_permanent');
  SELECT updated_at INTO v_time FROM public.gamdir_task_assignments WHERE id = v_assignment;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_admin, v_assignment, v_time, 'Release cannot unban rejection'), 'assignment_not_releasable');
  PERFORM pg_temp.task_control_expect_error(format('UPDATE public.gamdir_task_assignments SET status = %L WHERE id = %L', 'assigned', v_assignment), 'task_rejected_permanent');
  PERFORM pg_temp.task_control_expect_error(format('UPDATE public.gamdir_task_submissions SET status = %L WHERE id = %L', 'submitted', v_submission), 'submission_terminal_or_paid');
  PERFORM pg_temp.task_control_expect_error(format('DELETE FROM public.gamdir_task_submissions WHERE id = %L', v_submission), 'submission_terminal_or_paid');
  PERFORM pg_temp.task_control_expect_error(format('DELETE FROM public.gamdir_task_permanent_rejections WHERE task_id = %L', v_task), 'task_control_history_immutable');
  v_other_assignment := public.admin_assign_gamdir_task(v_admin, v_task, v_other, NULL, NULL);
  IF v_other_assignment IS NULL OR NOT EXISTS (SELECT 1 FROM public.gamdir_tasks WHERE id = v_task AND status = 'open') THEN RAISE EXCEPTION 'Rejection blocked shared task'; END IF;

  -- No-submission technical errors are releasable too, and never add a rejection.
  v_assignment := public.admin_assign_gamdir_task(v_admin, v_recovery, v_worker, NULL, NULL);
  SELECT updated_at INTO v_time FROM public.gamdir_task_assignments WHERE id = v_assignment;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_worker, v_assignment, v_time, 'Non-admin cannot release assignment'), 'admin_required');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_admin, v_assignment, v_time, 'short'), 'release_note_required');
  PERFORM public.admin_release_gamdir_task_assignment(v_admin, v_assignment, v_time, 'Fixture media failed before submission');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_admin, v_assignment, v_time, 'Duplicate release must not succeed'), 'task_control_stale');
  PERFORM public.admin_assign_gamdir_task(v_admin, v_recovery, v_worker, NULL, 'Retry after technical recovery');
  PERFORM public.worker_start_gamdir_assignment(v_worker, v_assignment);
  v_submission := public.worker_submit_gamdir_assignment(v_worker, v_assignment,
    '{"spans":[{"id":"fixture","start":0,"end":7,"label":"TEXT","text":"Fixture"}]}', 'Original work retained in audit', '[]');
  SELECT updated_at INTO v_time FROM public.gamdir_task_assignments WHERE id = v_assignment;
  v_before := v_time;
  PERFORM public.admin_release_gamdir_task_assignment(v_admin, v_assignment, v_time, 'Fixture decoding failed after submission');
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_task_submissions WHERE id = v_submission AND status = 'released' AND worker_notes = 'Original work retained in audit') THEN RAISE EXCEPTION 'Release lost submission work'; END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_task_permanent_rejections WHERE task_id = v_recovery) THEN RAISE EXCEPTION 'Technical release punished worker'; END IF;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_review_gamdir_task_submission(%L,%L,%L,NULL)', v_admin, v_submission, 'approved'), 'submission_not_pending');
  PERFORM public.admin_assign_gamdir_task(v_admin, v_recovery, v_worker, NULL, 'Same worker retry is permitted');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_admin, v_assignment, v_before, 'Stale admin page cannot release retry'), 'task_control_stale');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_assign_gamdir_task(%L,%L,%L,NULL,NULL)', v_admin, v_recovery, v_worker), 'assignment_already_active');
  v_other_assignment := public.admin_assign_gamdir_task(v_admin, v_recovery, v_other, NULL, NULL);
  PERFORM public.worker_start_gamdir_assignment(v_worker, v_assignment);
  PERFORM public.worker_submit_gamdir_assignment(v_worker, v_assignment,
    '{"spans":[{"id":"retry","start":0,"end":7,"label":"TEXT","text":"Fixture"}]}', 'Retry work', '[]');
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_task_control_events WHERE assignment_id = v_assignment AND action = 'release' AND submission_before->>'worker_notes' = 'Original work retained in audit') THEN RAISE EXCEPTION 'Retry erased audit history'; END IF;
  PERFORM pg_temp.task_control_expect_error(format('DELETE FROM public.gamdir_task_control_events WHERE assignment_id = %L', v_assignment), 'task_control_history_immutable');

  -- Fixture payment is reverted by the ROLLBACK below, never an actual payout.
  SELECT coalesce(wallet_balance_usd, 0) INTO v_balance FROM public.gamdir_profiles WHERE id = v_worker;
  v_assignment := public.admin_assign_gamdir_task(v_admin, v_paid_task, v_worker, NULL, NULL);
  PERFORM public.worker_start_gamdir_assignment(v_worker, v_assignment);
  v_submission := public.worker_submit_gamdir_assignment(v_worker, v_assignment,
    '{"spans":[{"id":"paid","start":0,"end":7,"label":"TEXT","text":"Fixture"}]}', 'Paid regression fixture', '[]');
  v_amount := public.admin_review_gamdir_task_submission(v_admin, v_submission, 'approved', 'Fixture approval rolled back');
  IF v_amount <> 1 OR NOT EXISTS (SELECT 1 FROM public.gamdir_profiles WHERE id = v_worker AND wallet_balance_usd = v_balance + 1) THEN RAISE EXCEPTION 'Fixture payment was not atomic'; END IF;
  SELECT updated_at INTO v_time FROM public.gamdir_task_assignments WHERE id = v_assignment;
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_release_gamdir_task_assignment(%L,%L,%L,%L)', v_admin, v_assignment, v_time, 'Paid release must be protected'), 'assignment_paid_work_protected');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_assign_gamdir_task(%L,%L,%L,NULL,NULL)', v_admin, v_paid_task, v_worker), 'assignment_paid_work_protected');
  PERFORM pg_temp.task_control_expect_error(format('SELECT public.admin_review_gamdir_task_submission(%L,%L,%L,NULL)', v_admin, v_submission, 'approved'), 'submission_not_pending');
  PERFORM pg_temp.task_control_expect_error(format('DELETE FROM public.gamdir_task_submissions WHERE id = %L', v_submission), 'submission_terminal_or_paid');
  SELECT count(*) INTO v_count FROM public.gamdir_wallet_ledger WHERE submission_id = v_submission AND kind = 'task_payment';
  IF v_count <> 1 OR NOT EXISTS (SELECT 1 FROM public.gamdir_task_assignments WHERE id = v_assignment AND status = 'completed') THEN RAISE EXCEPTION 'Paid-work history changed'; END IF;
  RAISE NOTICE 'PASS: permanent rejection, technical recovery, same/different-worker assignment, paid protection, stale versions, audit preservation and admin authorization';
END;
$$;
ROLLBACK;
