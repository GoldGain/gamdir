import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  nextQualificationStep,
  qualificationSteps,
  rejectionReason,
} from "@/lib/qualification-steps";
import { LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT, loginRateSubjects } from "@/lib/login-policy";
import { renderAccountBannedEmail, renderEmailForKind, renderReminderEmail, renderTaskAssignedEmail } from "@/lib/email";
import {
  assignmentEligibility,
  assignmentStatusLabel,
  deliveryCopy,
  dueDateToIso,
  formatDueDate,
} from "@/lib/task-assignment";
import { MAX_DOCUMENT_BYTES, validateDocumentFile } from "@/lib/upload-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("application tracker always renders five ordered steps and locks everything before the documents", () => {
  const steps = qualificationSteps({ document: null, attempt: null, qualified: false });
  assert.deepEqual(steps.map((step) => step.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(steps.map((step) => step.key), ["documents", "document-review", "assessment", "assessment-review", "access"]);
  assert.equal(steps[0].state, "action");
  assert.equal(steps[1].state, "locked");
  assert.equal(steps[2].state, "locked");
  assert.equal(steps[3].state, "locked");
  assert.equal(steps[4].state, "locked");
  assert.equal(nextQualificationStep(steps)?.key, "documents");
});

test("pending documents keep the assessment locked and the review step pending", () => {
  const steps = qualificationSteps({ document: { status: "pending", reviewerNote: null }, attempt: null, qualified: false });
  assert.equal(steps[0].label, "Submitted");
  assert.equal(steps[1].state, "pending");
  assert.equal(steps[2].state, "locked");
  assert.equal(steps[3].state, "locked");
  assert.equal(steps[4].state, "locked");
});

test("a rejected submission exposes the reviewer reason and asks for a re-upload", () => {
  const steps = qualificationSteps({ document: { status: "rejected", reviewerNote: "Certificate ID does not match the registry." }, attempt: null, qualified: false });
  assert.equal(steps[0].state, "action");
  assert.equal(steps[0].label, "Rejected");
  assert.equal(steps[0].cta, "Re-upload documents");
  assert.equal(steps[1].state, "action");
  assert.equal(steps[1].detail, "Certificate ID does not match the registry.");
  assert.equal(rejectionReason({ status: "rejected", reviewerNote: "Certificate ID does not match the registry." }), "Certificate ID does not match the registry.");
  assert.equal(rejectionReason({ status: "rejected", reviewerNote: "   " }), "No reason was recorded by the reviewer.");
  assert.equal(rejectionReason({ status: "approved", reviewerNote: "Fine" }), null);
  assert.equal(rejectionReason(null), null);
});

test("approved documents unlock the assessment, and a passing attempt waits for the admin review", () => {
  const ready = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: null, qualified: false });
  assert.equal(ready[1].state, "complete");
  assert.equal(ready[2].state, "action");
  assert.equal(ready[3].state, "locked");
  assert.equal(ready[4].state, "locked");

  const passing = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 9, passed: true, reviewStatus: "pending_admin_review" }, qualified: false });
  assert.equal(passing[2].state, "complete");
  assert.equal(passing[3].state, "pending");
  assert.equal(passing[4].state, "locked");

  const qualified = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 9, passed: true, reviewStatus: "approved" }, qualified: true });
  assert.equal(qualified[4].state, "unlocked");
  assert.equal(nextQualificationStep(qualified), null);
});

test("failed attempts and unavailable status keep later steps locked", () => {
  const failed = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 5, passed: false, reviewStatus: "rejected" }, qualified: false });
  assert.equal(failed[3].state, "locked");
  const unavailable = qualificationSteps({ document: null, attempt: null, qualified: false, unavailable: true });
  assert.ok(unavailable.every((step) => step.state === "locked" && step.label === "Unavailable"));
});

test("login throttling allows 50 attempts per 15 minutes per IP and limits email lockouts to 60 seconds", () => {
  const subjects = loginRateSubjects("203.0.113.7", "worker@example.com");
  assert.equal(LOGIN_IP_LIMIT, 50);
  assert.equal(LOGIN_EMAIL_LIMIT, 8);
  assert.deepEqual(subjects[0], { kind: "ip", value: "203.0.113.7", limit: 50, windowSeconds: 900, blockSeconds: 60 });
  assert.deepEqual(subjects[1], { kind: "email", value: "worker@example.com", limit: 8, windowSeconds: 60, blockSeconds: 60 });
  const login = source("app/login/actions.ts");
  assert.match(login, /enforceAuthRateLimit\("login", loginRateSubjects\(ip, email\)\)/);
  assert.match(login, /clearSuccessfulLoginRateLimits\(ip, email\)/);
  assert.doesNotMatch(login, /limit: 60/);
});

test("login cooldown migration permits one recovery attempt per 60-second cooldown and clears only hashed login buckets", () => {
  const sql = source("supabase/migrations/202612010006_login_lockout_cooldown.sql");
  assert.match(sql, /least\(p_block_seconds, 60\)/);
  assert.match(sql, /p_action = 'login' AND p_limit = 20 THEN 50/);
  assert.match(sql, /p_action = 'login' AND p_limit = 8 THEN 60/);
  const windowReset = sql.indexOf("ELSIF v_window_started_at <= v_now - make_interval(secs => v_window_seconds) THEN");
  const recoveryAttempt = sql.indexOf("ELSIF p_action = 'login' AND v_blocked_until IS NOT NULL THEN");
  assert.ok(windowReset >= 0 && recoveryAttempt > windowReset, "a fully expired 15-minute window resets its old threshold");
  assert.match(sql, /SET window_started_at = v_now, attempts = 1, blocked_until = NULL/);
  assert.match(sql, /ELSIF v_blocked_until IS NOT NULL AND v_blocked_until > v_now THEN\s+RETURN QUERY SELECT false/);
  assert.match(sql, /ELSIF p_action = 'login' AND v_blocked_until IS NOT NULL THEN[\s\S]*?RETURN QUERY SELECT true, 0;/);
  assert.match(sql, /clear_gamdir_login_rate_limits/);
  assert.match(sql, /bucket\.action = 'login' AND bucket\.subject_hash = ANY\(p_subject_hashes\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.clear_gamdir_login_rate_limits\(text\[\]\) TO service_role/);
});

test("transactional email copy matches the required wording and sender", () => {
  assert.equal(renderTaskAssignedEmail({ workerName: "Ada", taskTitle: "Boundary audit" }).text.includes("New Task Assigned. Log in to review the instructions."), true);
  assert.equal(renderReminderEmail({ workerName: null }).subject, "Action Required: You have pending tasks on Gamdir");
  assert.match(renderReminderEmail({ workerName: null }).text, /Action Required: You have pending tasks on Gamdir\./);
  assert.equal(renderAccountBannedEmail().subject, "Account Suspended");
  assert.match(renderAccountBannedEmail().text, /^Account Suspended\. Your Gamdir account has been suspended due to a violation of our platform terms\./);
  assert.equal(renderEmailForKind("task_assigned", { workerName: "Ada", taskTitle: "OCR QA" }).subject, "New Task Assigned");
  assert.match(renderTaskAssignedEmail({ workerName: "<script>", taskTitle: "<img src=x>" }).html, /&lt;script&gt;/);
  assert.match(source("lib/email.ts"), /const FROM = "Gamdir <noreply@gamdir\.com>"/);
});

test("task assignment helpers mirror the server rules", () => {
  const base = { taskStatus: "open", workerStatus: "active", workerRole: "worker", workerQualified: true };
  assert.equal(assignmentEligibility(base).ok, true);
  assert.match(assignmentEligibility({ ...base, taskStatus: "archived" }).reason ?? "", /open tasks/);
  assert.match(assignmentEligibility({ ...base, workerStatus: "banned" }).reason ?? "", /banned/);
  assert.match(assignmentEligibility({ ...base, workerRole: "admin" }).reason ?? "", /Administrator/);
  assert.match(assignmentEligibility({ ...base, workerQualified: false }).reason ?? "", /document and assessment/);
  assert.equal(dueDateToIso("2026-12-15"), "2026-12-15T23:59:59.000Z");
  assert.equal(dueDateToIso("15/12/2026"), null);
  assert.equal(dueDateToIso(""), null);
  assert.equal(formatDueDate(null), "No due date");
  assert.equal(assignmentStatusLabel("in_progress"), "In progress");
  assert.match(deliveryCopy("skipped") ?? "", /Resend/);
});

test("upload pre-flight accepts PDF/JPG certificates and PDF resumes within 2 MB", () => {
  assert.equal(MAX_DOCUMENT_BYTES, 2 * 1024 * 1024);
  assert.equal(validateDocumentFile({ name: "cert.pdf", size: 1024, type: "application/pdf" }, "certificate").ok, true);
  assert.equal(validateDocumentFile({ name: "cert.jpg", size: 1024, type: "image/jpeg" }, "certificate").ok, true);
  assert.equal(validateDocumentFile({ name: "resume.pdf", size: 1024, type: "application/pdf" }, "resume").ok, true);
  assert.equal(validateDocumentFile({ name: "resume.jpg", size: 1024, type: "image/jpeg" }, "resume").ok, false);
  const tooBig = validateDocumentFile({ name: "cert.pdf", size: MAX_DOCUMENT_BYTES + 1, type: "application/pdf" }, "certificate");
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.ok ? "" : tooBig.error, /maximum size is 2 MB/);
  assert.equal(validateDocumentFile(null, "certificate").ok, false);
});

test("the new migration keeps every privileged function pinned, private and parameterized", () => {
  const sql = source("supabase/migrations/202612010001_admin_console_and_task_assignment.sql");
  const definers = [...sql.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(([^)]*)\)([\s\S]*?)\$\$;/g)];
  assert.ok(definers.length >= 9);
  for (const match of definers) {
    assert.match(match[3], /SECURITY DEFINER/, `${match[1]} must be SECURITY DEFINER`);
    assert.match(match[3], /SET search_path = pg_catalog, public, pg_temp/, `${match[1]} must pin search_path`);
    assert.ok(sql.includes(`REVOKE ALL ON FUNCTION ${match[1]}(`), `${match[1]} must revoke public execute`);
    assert.ok(sql.includes(`TO service_role;`), `${match[1]} must be granted to service_role`);
  }
  assert.ok(sql.includes("ALTER TABLE public.gamdir_task_assignments ENABLE ROW LEVEL SECURITY;"));
  assert.ok(sql.includes("ALTER TABLE public.gamdir_email_events ENABLE ROW LEVEL SECURITY;"));
  assert.match(sql, /p_admin_id uuid/);
  assert.match(sql, /admin_required/);
  // No string-built SQL: no dynamic EXECUTE/FORMAT and no interpolated identifiers.
  assert.doesNotMatch(sql, /EXECUTE\s+format/i);
  assert.doesNotMatch(sql, /EXECUTE\s+'/i);
});

test("application queries use the Supabase builder or bound RPC arguments only", () => {
  const files = [
    "app/admin/actions.ts",
    "app/admin/data.ts",
    "app/admin/page.tsx",
    "app/admin/users/page.tsx",
    "app/admin/tasks/page.tsx",
    "app/admin/payouts/page.tsx",
    "app/admin/verification/page.tsx",
    "app/admin/assessments/page.tsx",
    "app/dashboard/tasks/page.tsx",
    "app/login/actions.ts",
  ];
  for (const file of files) {
    const text = source(file);
    assert.doesNotMatch(text, /\.query\(/, `${file} must not run raw SQL`);
    assert.doesNotMatch(text, /\$\{.*\}(?:'|")\s*(?:\)|;)/, `${file} must not interpolate values into SQL`);
    assert.doesNotMatch(text, /select\(`[^`]*\$\{/, `${file} must not interpolate column lists`);
  }
});
