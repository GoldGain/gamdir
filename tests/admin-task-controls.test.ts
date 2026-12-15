import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isTaskControlId, taskControlInput, taskControlTimestamp } from "../app/admin/tasks/task-control-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = source("supabase/migrations/202612150001_admin_task_rejection_and_release.sql");
const revisionMigration = source("supabase/migrations/202612150003_task_revision_and_quality_gate.sql");
const historyPrivilegesMigration = source("supabase/migrations/202612150004_lock_submission_history_privileges.sql");
const actions = source("app/admin/actions.ts");
const controls = source("components/admin/task-review-controls.tsx");
const id = "007d6dd1-b551-423a-981a-52cb5f5afb97";
const stamp = "2026-12-15T11:30:00.123456+00:00";

function request(overrides: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ assignment_id: id, updated_at: stamp, reviewer_note: "Media failed after retries", confirmed: "1", ...overrides })) form.set(key, value);
  return taskControlInput(form, "assignment_id", "updated_at");
}

test("task controls validate UUIDs and preserve database microsecond versions", () => {
  assert.equal(isTaskControlId(id), true);
  for (const value of ["", "../../admin", "not-a-uuid", `${id}?next=/admin`]) assert.equal(isTaskControlId(value), false);
  assert.equal(taskControlTimestamp(stamp), true);
  assert.equal(taskControlTimestamp("2026-12-15T11:30:00Z"), true);
  for (const value of ["", "tomorrow", "2026-13-99T11:30:00Z", "2026-12-15", `${stamp}' OR true`]) assert.equal(taskControlTimestamp(value), false);
  assert.equal(request().timestamp, stamp);
  assert.equal(request().valid, true);
});

test("release and rejection require their own explicit server-checked confirmation", () => {
  for (const confirmed of ["", "on", "true", "0"]) assert.equal(request({ confirmed }).valid, false);
  assert.equal(request({ assignment_id: "../bad" }).valid, false);
  assert.equal(request({ updated_at: "invalid" }).valid, false);
  assert.equal(request({ reviewer_note: "short" }).validNote, false);
  assert.equal(request({ reviewer_note: "x".repeat(1200) }).validNote, true);
  assert.equal(request({ reviewer_note: "x".repeat(1201) }).validNote, false);
  assert.equal(request({ reviewer_note: " \u0000Media failed\r\nafter retries " }).note, "Media failed\nafter retries");
  assert.match(controls, /title="Confirm permanent rejection"/);
  assert.match(controls, /title="Confirm Delete \/ Release Task"/);
  assert.equal((controls.match(/name="confirmed" value="1" required/g) ?? []).length, 3);
  assert.match(controls, /What must be corrected\?/);
  assert.match(controls, /The worker may revise and resubmit/);
  assert.match(controls, /other workers are not blocked/);
  assert.match(controls, /Approved or paid work cannot be released/);
});

test("correction feedback reopens the same assignment without using permanent rejection or release", () => {
  const correction = actions.slice(actions.indexOf("export async function requestTaskCorrection"), actions.indexOf("export async function rejectTaskSubmissionPermanently"));
  assert.match(correction, /await adminIdentity\(\)/);
  assert.match(correction, /admin_request_gamdir_task_correction/);
  assert.match(correction, /p_expected_submitted_at: input.timestamp/);
  assert.match(correction, /input.note.length < 20/);
  assert.doesNotMatch(correction, /admin_reject_gamdir_task_submission_permanently|admin_release_gamdir_task_assignment/);
  assert.match(revisionMigration, /UPDATE public.gamdir_task_assignments SET status = 'in_progress'/);
  assert.match(revisionMigration, /event_type, actor_id, reviewer_note, submission_snapshot/);
  assert.match(revisionMigration, /OLD.status = 'revision_requested' AND NEW.status = 'submitted'/);
  assert.match(revisionMigration, /status IN \('submitted', 'revision_requested'\)/);
  const queue = source("app/admin/review/page.tsx");
  const detail = source("app/admin/review/[submissionId]/page.tsx");
  assert.match(queue, /revision_requested: "Correction requested"/);
  assert.match(queue, /Correction-requested submissions remain in All submissions/);
  assert.equal((detail.match(/name="qa_(?:completeness|grounding|labels|precision|task_criteria)" value="1" required/g) ?? []).length, 5);
});

test("Admin rejection and technical release use distinct authenticated atomic RPCs with no deletion fallback", () => {
  const reject = actions.slice(actions.indexOf("export async function rejectTaskSubmissionPermanently"), actions.indexOf("export async function releaseTaskAssignment"));
  const release = actions.slice(actions.indexOf("export async function releaseTaskAssignment"), actions.indexOf("export async function setTaskArchived"));
  assert.match(reject, /await adminIdentity\(\)/);
  assert.match(reject, /admin_reject_gamdir_task_submission_permanently/);
  assert.match(reject, /p_expected_submitted_at: input.timestamp/);
  assert.match(release, /await adminIdentity\(\)/);
  assert.match(release, /admin_release_gamdir_task_assignment/);
  assert.match(release, /p_expected_updated_at: input.timestamp/);
  assert.doesNotMatch(release, /\.delete\(|decision: "rejected"|admin_review_gamdir_task_submission/);
  assert.match(release, /isTaskControlId\(submissionId\)/);
  assert.match(release, /task_control_unavailable/);
  assert.match(source("app/admin/tasks/[taskId]/page.tsx"), /await requireAdmin\(\)/);
  assert.match(source("app/admin/tasks/page.tsx"), /gamdir_task_media_errors/);
});

test("DB permanent rejection survives release and historical records are protected", () => {
  assert.match(migration, /PRIMARY KEY \(task_id, user_id\)/);
  assert.match(migration, /FROM public.gamdir_task_submissions WHERE status = 'rejected'/);
  assert.match(migration, /gamdir_task_rejections_immutable BEFORE UPDATE OR DELETE/);
  assert.match(migration, /gamdir_task_control_events_immutable BEFORE UPDATE OR DELETE/);
  assert.match(migration, /gamdir_guard_task_submission BEFORE INSERT OR UPDATE OR DELETE/);
  assert.match(migration, /gamdir_guard_task_assignment BEFORE INSERT OR UPDATE/);
  assert.match(revisionMigration, /gamdir_task_submission_history_immutable/);
  assert.match(revisionMigration, /admin_request_gamdir_task_correction/);
  assert.match(revisionMigration, /review_quality_checklist_required/);
  assert.match(revisionMigration, /submission_segments_required/);
  assert.match(revisionMigration, /submission_label_not_configured/);
  assert.match(migration, /submission_terminal_or_paid/);
  assert.match(migration, /submission_assignment_mismatch/);
  const release = migration.slice(migration.indexOf("CREATE FUNCTION public.admin_release_gamdir_task_assignment"), migration.indexOf("CREATE OR REPLACE FUNCTION public.admin_assign_gamdir_task"));
  assert.match(release, /SET status = 'released'/);
  assert.match(release, /SET status = 'cancelled'/);
  assert.match(release, /submission_before/);
  assert.doesNotMatch(release, /SET status = 'rejected'|DELETE FROM|UPDATE public.gamdir_tasks\b|UPDATE public.gamdir_profiles/);
});

test("DB controls lock assignment then submission, protect paid work and reject stale versions", () => {
  const review = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.admin_review_gamdir_task_submission"), migration.indexOf("CREATE FUNCTION public.admin_reject_gamdir_task_submission_permanently"));
  assert.ok(review.indexOf("WHERE id = v_assignment_id FOR UPDATE") < review.indexOf("WHERE id = p_submission_id FOR UPDATE"));
  assert.match(migration, /v_assignment.updated_at IS DISTINCT FROM p_expected_updated_at/);
  assert.match(migration, /v_submitted_at IS DISTINCT FROM p_expected_submitted_at/);
  assert.match(migration, /Recheck AFTER row lock/);
  assert.match(migration, /assignment_already_active/);
  assert.match(migration, /kind = 'task_payment'/);
  assert.match(migration, /voice_task_private_assignment_forbidden/);
  assert.match(migration, /gamdir_worker_is_assignable/);
  assert.match(migration, /FROM PUBLIC, anon, authenticated;\nGRANT EXECUTE/);
  assert.match(migration, /p.role = 'admin' AND a.status = 'active'/);
  assert.match(migration, /GRANT SELECT ON public.gamdir_task_permanent_rejections/);
  assert.match(revisionMigration, /left\(NEW.reviewer_note, 85\)/);
  assert.match(revisionMigration, /jsonb_array_length\(coalesce\(NEW.payload->'segments'/);
  assert.match(revisionMigration, /submission_box_size_invalid/);
  assert.match(historyPrivilegesMigration, /REVOKE ALL ON public\.gamdir_task_submission_history FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(historyPrivilegesMigration, /GRANT SELECT, INSERT ON public\.gamdir_task_submission_history TO service_role/);
});

// The app has no PostgreSQL test dependency. Set this to an isolated PGlite module
// (npm install --prefix /tmp/gamdir-admin-sql-tests @electric-sql/pglite) to run
// the actual migration and rollback-only regression without production access.
const pgliteModule = process.env.GAMDIR_PGLITE_MODULE;
test("real PostgreSQL migration and rollback regression preserve all invariants", { skip: !pgliteModule }, async () => {
  const { PGlite } = await import(pgliteModule!);
    const db = new PGlite();
    try {
      await db.exec(source("tests/fixtures/admin-task-controls-schema.sql"));
      await db.exec(migration);
      const oldMigration = source("supabase/migrations/202612030001_task_workspace_review_payout.sql");
    for (const name of ["worker_start_gamdir_assignment", "worker_submit_gamdir_assignment"]) {
      const start = oldMigration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`);
      const end = oldMigration.indexOf("\n$$;", start) + 4;
      assert.ok(start >= 0 && end > start);
      await db.exec(oldMigration.slice(start, end));
    }
    await db.exec(revisionMigration);
    await db.exec(historyPrivilegesMigration);
    await db.exec(source("tests/admin-task-controls.regression.sql"));
    const historyGrants = await db.query("SELECT privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'gamdir_task_submission_history' AND grantee = 'service_role' ORDER BY privilege_type");
    assert.deepEqual(historyGrants.rows, [{ privilege_type: "INSERT" }, { privilege_type: "SELECT" }]);
    const result = await db.query("SELECT (SELECT count(*) FROM public.gamdir_tasks)::int AS tasks, (SELECT count(*) FROM public.gamdir_wallet_ledger)::int AS payments, (SELECT count(*) FROM public.gamdir_task_control_events)::int AS events, (SELECT sum(wallet_balance_usd) FROM public.gamdir_profiles)::int AS wallet");
    assert.deepEqual(result.rows, [{ tasks: 0, payments: 0, events: 0, wallet: 0 }]);
  } finally {
    await db.close();
  }
});
