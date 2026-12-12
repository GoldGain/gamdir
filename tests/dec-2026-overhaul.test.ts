import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  nextQualificationStep,
  qualificationSteps,
  rejectionReason,
} from "@/lib/qualification-steps";
import { LOGIN_EMAIL_LIMIT, LOGIN_IP_LIMIT, loginRateSubjects } from "@/lib/login-policy";
import { renderAccountBannedEmail, renderDocumentApprovedEmail, renderDocumentRejectedEmail, renderEmailForKind, renderFraudCertificateBanEmail, renderReminderEmail, renderTaskAssignedEmail } from "@/lib/email";
import {
  assignmentEligibility,
  assignmentStatusLabel,
  deliveryCopy,
  dueDateToIso,
  formatDueDate,
} from "@/lib/task-assignment";
import { MAX_DOCUMENT_BYTES, validateDocumentFile } from "@/lib/upload-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("application tracker renders six ordered steps and starts with the AI voice interview", () => {
  const steps = qualificationSteps({ document: null, attempt: null, qualified: false });
  assert.deepEqual(steps.map((step) => step.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(steps.map((step) => step.key), ["interview", "interview-review", "documents", "document-review", "assessment", "access"]);
  assert.equal(steps[0].state, "action");
  assert.equal(steps[0].cta, "Start interview");
  assert.equal(steps[1].state, "locked");
  assert.equal(steps[2].state, "locked");
  assert.equal(steps[3].state, "locked");
  assert.equal(steps[4].state, "locked");
  assert.equal(steps[5].state, "locked");
  assert.equal(nextQualificationStep(steps)?.key, "interview");
});

test("a submitted interview waits for admin review and keeps documents locked", () => {
  const steps = qualificationSteps({ document: null, attempt: null, qualified: false, interview: { status: "pending_review", score: 82 } });
  assert.equal(steps[0].state, "complete");
  assert.equal(steps[0].label, "Submitted");
  assert.equal(steps[1].state, "pending");
  assert.equal(steps[1].label, "In review · 82/100");
  assert.equal(steps[2].state, "locked");
  assert.equal(steps[3].state, "locked");
  assert.equal(steps[4].state, "locked");
  assert.equal(steps[5].state, "locked");
  assert.equal(nextQualificationStep(steps)?.key, "interview-review");
});

test("approved interview unlocks document upload and a pending submission keeps the assessment locked", () => {
  const ready = qualificationSteps({ document: null, attempt: null, qualified: false, interview: { status: "approved", score: 84 } });
  assert.equal(ready[0].state, "complete");
  assert.equal(ready[1].state, "complete");
  assert.equal(ready[2].state, "action");
  assert.equal(ready[2].cta, "Upload documents");
  assert.equal(ready[3].state, "locked");
  assert.equal(ready[4].state, "locked");
  assert.equal(nextQualificationStep(ready)?.key, "documents");

  const pending = qualificationSteps({ document: { status: "pending", reviewerNote: null }, attempt: null, qualified: false, interview: { status: "approved", score: 84 } });
  assert.equal(pending[2].state, "complete");
  assert.equal(pending[2].label, "Submitted");
  assert.equal(pending[3].state, "pending");
  assert.equal(pending[4].state, "locked");
  assert.equal(pending[5].state, "locked");
});

test("a rejected interview or document submission exposes the reviewer reason and asks for a retake", () => {
  const interview = qualificationSteps({ document: null, attempt: null, qualified: false, interview: { status: "rejected", rejectionReason: "Audio was unintelligible." } });
  assert.equal(interview[0].state, "action");
  assert.equal(interview[0].label, "Retake");
  assert.equal(interview[1].state, "action");
  assert.equal(interview[1].detail, "Audio was unintelligible.");
  assert.equal(interview[2].state, "locked");

  const steps = qualificationSteps({ document: { status: "rejected", reviewerNote: "Certificate ID does not match the registry." }, attempt: null, qualified: false, interview: { status: "approved" } });
  assert.equal(steps[2].state, "action");
  assert.equal(steps[2].label, "Rejected");
  assert.equal(steps[2].cta, "Re-upload documents");
  assert.equal(steps[3].state, "action");
  assert.equal(steps[3].detail, "Certificate ID does not match the registry.");
  assert.equal(rejectionReason({ status: "rejected", reviewerNote: "Certificate ID does not match the registry." }), "Certificate ID does not match the registry.");
  assert.equal(rejectionReason({ status: "rejected", reviewerNote: "   " }), "No reason was recorded by the reviewer.");
  assert.equal(rejectionReason({ status: "approved", reviewerNote: "Fine" }), null);
  assert.equal(rejectionReason(null), null);
});

test("approved interview and documents unlock the assessment, and only a qualified account unlocks tasks", () => {
  const ready = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: null, qualified: false, interview: { status: "approved" } });
  assert.equal(ready[2].state, "complete");
  assert.equal(ready[3].state, "complete");
  assert.equal(ready[4].state, "action");
  assert.equal(ready[4].cta, "Start assessment");
  assert.equal(ready[5].state, "locked");
  assert.equal(nextQualificationStep(ready)?.key, "assessment");

  const written = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 8, passed: true, reviewStatus: "approved" }, qualified: false, writtenApproved: true, interview: { status: "approved" } });
  assert.equal(written[4].state, "complete");
  assert.equal(written[5].state, "locked");
  assert.equal(written[5].detail, "Finalising your task access.");

  const passing = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 8, passed: true, reviewStatus: "approved" }, qualified: true, interview: { status: "approved" } });
  assert.equal(passing[4].state, "complete");
  assert.equal(passing[5].state, "unlocked");
  assert.equal(nextQualificationStep(passing), null);
});

test("documents never unlock the assessment before interview approval", () => {
  const legacy = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: null, qualified: false, interview: { status: "pending_review" } });
  assert.equal(legacy[2].state, "locked");
  assert.equal(legacy[4].state, "locked");
  assert.equal(legacy[5].state, "locked");
});

test("failed attempts remain below qualification and show the Failed result without assessment review", () => {
  const failed = qualificationSteps({ document: { status: "approved", reviewerNote: null }, attempt: { score: 7, passed: false, reviewStatus: "not_required" }, qualified: false, interview: { status: "approved" } });
  assert.equal(failed[4].state, "action");
  assert.equal(failed[5].state, "locked");
  assert.match(source("components/assessment-client.tsx"), /<h2[^>]*>Failed<\/h2>/);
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
  const fraudWarning = renderFraudCertificateBanEmail({ holderName: "DAVID MAMBO MUTHUI", certificateId: "CERT-US-V510-5822-KE" });
  assert.equal(fraudWarning.subject, "URGENT: Account Suspended - Fraudulent Certificate Detected");
  assert.equal(fraudWarning.text, `Dear DAVID MAMBO MUTHUI,

We are writing to inform you that your Gamdir account has been permanently suspended.

During our verification process, we checked your submitted Certificate ID (CERT-US-V510-5822-KE) against the official registry. It returned as INVALID.

Gamdir has a zero-tolerance policy for fraud. Submitting forged or fake credentials is a serious violation of our terms. You are permanently banned from the Gamdir platform.

Gamdir is an independent, elite AI network that only employs qualified, verified professionals. If you wish to work with us in the future, you must obtain a legitimate, publicly verifiable certificate from a recognized institution. We accept credentials from providers such as:

AI Annotation Specific: Certalyx, DeeLab Academy, Annotation Academy, Softechub Academy, Trainingcred.

Cloud & Tech Giants: AWS Training, Microsoft Learn, Google Cloud Skills, IBM Skills, NVIDIA, Oracle.

General Tech & Data: Coursera, DataCamp, SAS, CompTIA, edX, Udacity.

Universities & Professional: Stanford Online, MIT, Harvard, PMI.

We hope you choose to pursue legitimate qualifications and apply again in the future.

Sincerely,
The Gamdir Operations Team`);
  assert.equal(renderEmailForKind("task_assigned", { workerName: "Ada", taskTitle: "OCR QA" }).subject, "New Task Assigned");
  assert.match(renderTaskAssignedEmail({ workerName: "<script>", taskTitle: "<img src=x>" }).html, /&lt;script&gt;/);
  assert.match(renderFraudCertificateBanEmail({ holderName: "<script>", certificateId: "<id>" }).html, /&lt;script&gt;/);
  assert.match(source("lib/email.ts"), /const FROM = "Gamdir <noreply@gamdir\.com>"/);
});

test("fraud ban action sends only for a pending invalid certificate and sends before the audited ban", () => {
  const actions = source("app/admin/actions.ts");
  const actionStart = actions.indexOf("export async function banAndNotifyInvalidCertificate");
  const actionEnd = actions.indexOf("export async function sendReminder", actionStart);
  const action = actions.slice(actionStart, actionEnd);
  const sendAt = action.indexOf("await sendGamdirEmail(");
  const banAt = action.indexOf("await db.rpc(");
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  assert.ok(sendAt >= 0 && banAt > sendAt, "the warning is sent before the account status RPC");
  assert.match(action, /verification\.status !== "pending"/);
  assert.match(action, /verification\.certificate_verification_status !== "invalid"/);
  assert.match(action, /accountResult\.data\.status !== "active"/);
  assert.match(action, /p_status: "banned"/);
  assert.match(action, /p_note: "Fake Certificate ID submitted\."/);
  const queue = source("app/admin/verification/page.tsx");
  assert.match(queue, /item\.certificate_verification_status === "invalid" && item\.certificate_id/);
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


test("document review notifications preserve the exact rejection reason and safe approval greeting", () => {
  const reason = "Identity Mismatch & Fraud Warning: <certificate> does not match.";
  const rejected = renderDocumentRejectedEmail({ reason });
  assert.equal(rejected.subject, "Action Required: Update on your Gamdir Application");
  assert.ok(rejected.text.includes(`Reason: ${reason} You can log in to your dashboard`));
  assert.match(rejected.html, /&lt;certificate&gt;/);

  const approved = renderDocumentApprovedEmail({ workerName: "Ada <Worker>" });
  assert.equal(approved.subject, "Congratulations! Your Gamdir Documents are Approved.");
  assert.ok(approved.text.includes("Hi Ada <Worker>, your documents have been successfully verified."));
  assert.match(approved.html, /Ada &lt;Worker&gt;/);

  const action = source("app/admin/actions.ts");
  const review = action.slice(action.indexOf("export async function reviewCertificate"), action.indexOf("export async function setAccountStatus"));
  assert.ok(review.indexOf("await adminDb().rpc(\"review_gamdir_certificate\"") < review.indexOf("await sendGamdirEmail("));
  assert.match(review, /relatedId: id/);
  assert.match(source("supabase/migrations/202612050001_document_review_notifications.sql"), /document_rejected/);
});
