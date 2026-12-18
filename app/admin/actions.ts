"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { decryptPayoutDetails } from "@/lib/payout-crypto";
import { dueDateToIso } from "@/lib/task-assignment";
import { isTaskControlId, taskControlInput } from "@/app/admin/tasks/task-control-policy";
import { renderAccountBannedEmail, renderDocumentApprovedEmail, renderDocumentRejectedEmail, renderEditableEmail, renderFraudCertificateBanEmail, renderTierPromotionEmail, sendGamdirEmail, type GamdirEmailDelivery, type GamdirEmailKind } from "@/lib/email";

const DOCS = "/admin/verification";
const USERS = "/admin/users";
const TASKS = "/admin/tasks";
const PAYOUTS = "/admin/payouts";
const REVIEW = "/admin/review";
const ASSESSMENTS = "/admin/assessments";

async function adminIdentity() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { data: profile, error } = await adminDb().from("gamdir_profiles").select("role").eq("id", userId).maybeSingle();
  if (error || profile?.role !== "admin") redirect("/dashboard");
  return userId;
}

export async function setAssessmentOverride(formData: FormData) {
  const adminId = await adminIdentity();
  const email = clean(formData, "email", 254).toLowerCase();
  const note = clean(formData, "note", 600);
  const enabled = clean(formData, "enabled", 1) === "1";
  if (!email || !email.includes("@") || note.length < 12) redirect(`${ASSESSMENTS}?error=override_note`);

  const { error } = await adminDb().rpc("admin_set_gamdir_assessment_override", {
    p_admin_id: adminId,
    p_email: email,
    p_enabled: enabled,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("worker_not_found")) redirect(`${ASSESSMENTS}?error=override_worker`);
    if (error.message.includes("worker_must_be_contributor")) redirect(`${ASSESSMENTS}?error=override_role`);
    if (error.message.includes("override_note_required")) redirect(`${ASSESSMENTS}?error=override_note`);
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect(`${ASSESSMENTS}?error=override_failed`);
  }
  redirect(`${ASSESSMENTS}?updated=${enabled ? "override_enabled" : "override_disabled"}`);
}

function clean(formData: FormData, key: string, max = 600) {
  return String(formData.get(key) ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}

/** Preserves newlines and tabs for authored instructions and source material. */
function multiline(formData: FormData, key: string, max = 12000) {
  return String(formData.get(key) ?? "").trim().replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, max);
}

function labelArray(formData: FormData) {
  try {
    const parsed = JSON.parse(String(formData.get("label_set") ?? "[]"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 60)).filter(Boolean).slice(0, 30);
  } catch {
    return [];
  }
}

function mailParam(delivery: GamdirEmailDelivery) {
  return `&mail=${delivery}`;
}

async function accountContact(userId: string) {
  const db = adminDb();
  const [account, name] = await Promise.all([
    db.from("gamdir_accounts").select("email,status").eq("id", userId).maybeSingle(),
    db.from("gamdir_verifications").select("holder_name").eq("user_id", userId).order("reviewed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return { email: account.data?.email as string | undefined, status: account.data?.status as string | undefined, displayName: (name.data?.holder_name as string | undefined) ?? null };
}

// This distinct RPC exists only in the strict qualification migration. Without
// it, the old certificate RPC would grant task access on document approval.
async function strictQualificationState(userId: string) {
  const { error } = await adminDb().rpc("require_gamdir_approved_documents", { p_user_id: userId });
  if (!error) return "approved" as const;
  if (error.code === "P0001" && error.message.includes("documents_not_approved")) return "not_approved" as const;
  return "unavailable" as const;
}

export async function reviewCertificate(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "verification_id", 80);
  const decision = clean(formData, "decision", 20);
  const note = clean(formData, "reviewer_note");
  if (!id || !["approved", "rejected"].includes(decision)) redirect(`${DOCS}?error=invalid#documents`);
  if (decision === "rejected" && note.length < 12) redirect(`${DOCS}?error=review_note#documents`);

  const { data: document, error: documentError } = await adminDb().from("gamdir_verifications")
    .select("user_id,certificate_file_path,resume_file_path").eq("id", id).maybeSingle();
  if (documentError || !document) redirect(`${DOCS}?error=qualification_schema#documents`);
  if (await strictQualificationState(document.user_id) === "unavailable") redirect(`${DOCS}?error=qualification_schema#documents`);
  if (decision === "approved" && (!document.certificate_file_path || !document.resume_file_path)) redirect(`${DOCS}?error=documents#documents`);

  const { error } = await adminDb().rpc("review_gamdir_certificate", {
    p_verification_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: decision === "approved" ? null : note,
  });
  if (error) {
    if (error.message.includes("verification_not_pending")) redirect(`${DOCS}?error=stale#documents`);
    if (error.message.includes("documents_required")) redirect(`${DOCS}?error=documents#documents`);
    if (error.message.includes("applicant_attestation") || error.message.includes("documents_required")) redirect(`${DOCS}?error=documents#documents`);
    redirect(`${DOCS}?error=review#documents`);
  }
  const contact = await accountContact(document.user_id);
  if (!contact.email) redirect(`${DOCS}?updated=certificate&mail=missing#documents`);
  const delivery = await sendGamdirEmail({
    to: contact.email,
    userId: document.user_id,
    kind: decision === "approved" ? "document_approved" : "document_rejected",
    relatedId: id,
    rendered: decision === "approved"
      ? renderDocumentApprovedEmail({ workerName: contact.displayName })
      : renderDocumentRejectedEmail({ reason: note }),
  });
  redirect(`${DOCS}?updated=certificate${mailParam(delivery)}#documents`);
}

export async function resendCertificateDecision(formData: FormData) {
  await adminIdentity();
  const id = clean(formData, "verification_id", 80);
  if (!id) redirect(`${DOCS}?error=invalid#documents`);

  const { data: verification, error } = await adminDb().from("gamdir_verifications")
    .select("id,user_id,status,reviewer_note")
    .eq("id", id)
    .in("status", ["approved", "rejected"])
    .maybeSingle();
  if (error || !verification) redirect(`${DOCS}?error=stale#documents`);

  const contact = await accountContact(verification.user_id);
  if (!contact.email) redirect(`${DOCS}?updated=certificate&mail=missing#documents`);
  const delivery = await sendGamdirEmail({
    to: contact.email,
    userId: verification.user_id,
    kind: verification.status === "approved" ? "document_approved" : "document_rejected",
    relatedId: verification.id,
    rendered: verification.status === "approved"
      ? renderDocumentApprovedEmail({ workerName: contact.displayName })
      : renderDocumentRejectedEmail({ reason: verification.reviewer_note ?? "Your submitted documents require correction." }),
  });
  redirect(`${DOCS}?updated=certificate${mailParam(delivery)}#documents`);
}

export async function setAccountStatus(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "user_id", 80);
  const nextStatus = clean(formData, "next_status", 20);
  const note = clean(formData, "reviewer_note");
  if (!id || !["active", "banned"].includes(nextStatus) || note.length < 12) redirect(`${USERS}?error=account_note#users`);

  const { error } = await adminDb().rpc("admin_set_gamdir_account_status", {
    p_admin_id: reviewerId,
    p_target_user_id: id,
    p_status: nextStatus,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("admin_account_protected") || error.message.includes("admin_cannot_change_own_status")) redirect(`${USERS}?error=protected#users`);
    if (error.message.includes("account_status_unchanged")) redirect(`${USERS}?error=stale#users`);
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect(`${USERS}?error=account_status#users`);
  }

  let mail = "";
  if (nextStatus === "banned") {
    const contact = await accountContact(id);
    if (contact.email) {
      const delivery = await sendGamdirEmail({
        to: contact.email,
        userId: id,
        kind: "account_banned",
        rendered: renderAccountBannedEmail(),
      });
      mail = mailParam(delivery);
    }
  }
  redirect(`${USERS}?updated=${nextStatus === "banned" ? "banned" : "unbanned"}${mail}#users`);
}

export async function promoteWorkerTier(formData: FormData) {
  const adminId = await adminIdentity();
  const userId = clean(formData, "user_id", 80);
  const targetTierText = String(formData.get("target_tier") ?? "").trim();
  const targetTier = Number(targetTierText);
  const note = clean(formData, "tier_note");
  if (!userId || !/^[1-3]$/.test(targetTierText) || note.length < 12) redirect(`${USERS}?error=tier_promotion#users`);
  const { error } = await adminDb().rpc("admin_promote_gamdir_worker", { p_admin_id: adminId, p_user_id: userId, p_target_tier: targetTier, p_note: note });
  if (error) {
    if (error.message.includes("tier_promotion_order")) redirect(`${USERS}?error=tier_order#users`);
    if (error.message.includes("worker_not_found")) redirect(`${USERS}?error=worker_not_found#users`);
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect(`${USERS}?error=tier_promotion#users`);
  }
  const contact = await accountContact(userId);
  const delivery = contact.email ? await sendGamdirEmail({ to: contact.email, userId, kind: "tier_promoted", rendered: renderTierPromotionEmail({ workerName: contact.displayName, tier: targetTier }) }) : "skipped";
  redirect(`${USERS}?updated=tier${mailParam(delivery as GamdirEmailDelivery)}#users`);
}

const EMAIL_CENTER_KINDS: Record<string, GamdirEmailKind> = {
  tier_2: "tier_promoted",
  tier_3: "tier_promoted",
  task_rejected: "task_rejected",
  withdrawal_approved: "withdrawal_approved",
  account_banned: "account_banned",
  custom: "custom_message",
};

export async function sendEmailCenterMessage(formData: FormData) {
  await adminIdentity();
  const userId = clean(formData, "user_id", 80);
  const template = clean(formData, "template", 40);
  const subject = clean(formData, "subject", 200);
  const body = String(formData.get("body") ?? "").trim().replace(/\u0000/g, "").slice(0, 20_000);
  const kind = EMAIL_CENTER_KINDS[template];
  if (!userId || !kind || !subject || !body) redirect(`/admin/email?error=invalid#composer`);

  const contact = await accountContact(userId);
  if (!contact.email) redirect(`/admin/email?error=recipient#composer`);
  const rendered = renderEditableEmail(subject, body);
  const delivery = await sendGamdirEmail({ to: contact.email, userId, kind, rendered });
  redirect(`/admin/email?updated=${delivery}#composer`);
}

export async function banAndNotifyInvalidCertificate(formData: FormData) {
  const reviewerId = await adminIdentity();
  const verificationId = clean(formData, "verification_id", 80);
  if (!verificationId) redirect(`${DOCS}?error=invalid#documents`);

  const db = adminDb();
  const { data: verification, error: verificationError } = await db.from("gamdir_verifications")
    .select("id,user_id,certificate_id,holder_name,certificate_verification_status,status")
    .eq("id", verificationId)
    .maybeSingle();
  if (verificationError || !verification) redirect(`${DOCS}?error=ban_stale#documents`);
  if (verification.status !== "pending" || verification.certificate_verification_status !== "invalid" || !verification.certificate_id || !verification.holder_name) {
    redirect(`${DOCS}?error=ban_not_invalid#documents`);
  }

  const [accountResult, profileResult, priorNoticeResult] = await Promise.all([
    db.from("gamdir_accounts").select("email,status").eq("id", verification.user_id).maybeSingle(),
    db.from("gamdir_profiles").select("role").eq("id", verification.user_id).maybeSingle(),
    db.from("gamdir_email_events").select("id").eq("user_id", verification.user_id).eq("related_id", verification.id).eq("kind", "account_banned").eq("status", "sent").limit(1).maybeSingle(),
  ]);
  if (accountResult.error || profileResult.error || priorNoticeResult.error || !accountResult.data?.email) redirect(`${DOCS}?error=ban_stale#documents`);
  if (verification.user_id === reviewerId || profileResult.data?.role === "admin") redirect(`${DOCS}?error=protected#documents`);
  if (accountResult.data.status !== "active") redirect(`${DOCS}?error=account_status#documents`);

  let delivery: GamdirEmailDelivery = "sent";
  if (!priorNoticeResult.data) {
    delivery = await sendGamdirEmail({
      to: accountResult.data.email,
      userId: verification.user_id,
      kind: "account_banned",
      relatedId: verification.id,
      rendered: renderFraudCertificateBanEmail({ holderName: verification.holder_name, certificateId: verification.certificate_id }),
    });
  }
  if (delivery !== "sent") redirect(`${DOCS}?error=${delivery === "skipped" ? "ban_email_skipped" : "ban_email_failed"}#documents`);

  const { error: banError } = await db.rpc("admin_set_gamdir_account_status", {
    p_admin_id: reviewerId,
    p_target_user_id: verification.user_id,
    p_status: "banned",
    p_note: "Fake Certificate ID submitted.",
  });
  if (banError) {
    if (banError.message.includes("admin_account_protected") || banError.message.includes("admin_cannot_change_own_status")) redirect(`${DOCS}?error=protected#documents`);
    if (banError.message.includes("account_status_unchanged")) redirect(`${DOCS}?error=stale#documents`);
    if (banError.message.includes("admin_required")) redirect("/dashboard");
    redirect(`${DOCS}?error=ban_after_email#documents`);
  }
  redirect(`${DOCS}?updated=ban_notified#documents`);
}

export async function sendReminder(formData: FormData) {
  await adminIdentity();
  const id = clean(formData, "user_id", 80);
  if (!id) redirect(`${USERS}?error=invalid#users`);

  const contact = await accountContact(id);
  if (!contact.email) redirect(`${USERS}?error=reminder#users`);
  if (contact.status !== "active") redirect(`${USERS}?error=reminder_inactive#users`);

  const { data: allowed, error } = await adminDb().rpc("gamdir_reminder_allowed", { p_user_id: id });
  if (error) redirect(`${USERS}?error=reminder#users`);
  if (allowed !== true) redirect(`${USERS}?error=reminder_wait#users`);

  const delivery = await sendGamdirEmail({
    to: contact.email,
    userId: id,
    kind: "task_reminder",
    data: { workerName: contact.displayName },
  });
  redirect(`${USERS}?updated=reminder${mailParam(delivery)}#users`);
}

export async function updatePayoutStatus(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "payout_id", 80);
  const nextStatus = clean(formData, "next_status", 20);
  const reference = clean(formData, "provider_reference", 200);
  const note = clean(formData, "reviewer_note");
  if (!id || !["approved", "rejected", "paid"].includes(nextStatus) || note.length < 12) redirect(`${PAYOUTS}?error=payout_note#payouts`);
  if (nextStatus === "paid" && reference.length < 4) redirect(`${PAYOUTS}?error=reference#payouts`);

  if (nextStatus !== "rejected") {
    const { data: payout, error } = await adminDb().from("gamdir_payouts")
      .select("request_origin,payout_method_type_snapshot,payout_method_details_snapshot").eq("id", id).maybeSingle();
    if (error || !payout) redirect(`${PAYOUTS}?error=stale#payouts`);
    if (payout.request_origin === "worker_request") {
      try {
        if (!["Wise", "Bank", "Airtm", "Binance Pay (USDT)"].includes(payout.payout_method_type_snapshot ?? "")) throw new Error("Missing payout method");
        decryptPayoutDetails(payout.payout_method_details_snapshot);
      } catch {
        redirect(`${PAYOUTS}?error=payout_details#payouts`);
      }
    }
  }

  const { error } = await adminDb().rpc("admin_review_gamdir_payout", {
    p_admin_id: reviewerId,
    p_payout_id: id,
    p_next_status: nextStatus,
    p_provider_reference: reference,
    p_note: note,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("payout_transition_invalid")) redirect(`${PAYOUTS}?error=transition#payouts`);
    if (message.includes("payout_reference_required")) redirect(`${PAYOUTS}?error=reference#payouts`);
    if (message.includes("payout_insufficient_wallet")) redirect(`${PAYOUTS}?error=wallet#payouts`);
    if (message.includes("admin_required")) redirect("/dashboard");
    if (message.includes("payout_not_found")) redirect(`${PAYOUTS}?error=stale#payouts`);
    redirect(`${PAYOUTS}?error=payout_save#payouts`);
  }
  redirect(`${PAYOUTS}?updated=payout#payouts`);
}

export async function setWalletBalance(formData: FormData) {
  const adminId = await adminIdentity();
  const userId = clean(formData, "user_id", 80);
  const balanceText = clean(formData, "target_balance", 20);
  const note = clean(formData, "wallet_note");
  if (!userId || !/^\d{1,7}(?:\.\d{1,2})?$/.test(balanceText) || note.length < 12) redirect(`${USERS}?error=wallet_adjustment#users`);
  const { error } = await adminDb().rpc("admin_set_gamdir_wallet_balance", {
    p_admin_id: adminId,
    p_user_id: userId,
    p_target_balance: balanceText,
    p_note: note,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("wallet_below_reserved")) redirect(`${USERS}?error=wallet_reserved#users`);
    if (message.includes("worker_not_found")) redirect(`${USERS}?error=wallet_worker#users`);
    if (message.includes("admin_required")) redirect("/dashboard");
    redirect(`${USERS}?error=wallet_adjustment#users`);
  }
  redirect(`${USERS}?updated=wallet_balance#users`);
}

export async function createTask(formData: FormData) {
  const adminId = await adminIdentity();
  const title = clean(formData, "title", 160);
  const description = clean(formData, "description", 2000);
  const instructions = multiline(formData, "instructions", 12000);
  const categoryId = clean(formData, "category_id", 80);
  const tier = Number.parseInt(clean(formData, "tier_requirement", 4), 10);
  const rate = Number.parseFloat(clean(formData, "pay_rate_usd", 20));
  const isSample = false;
  const workType = clean(formData, "work_type", 20);
  const mediaUrl = clean(formData, "media_url", 2048);
  const sourceText = multiline(formData, "source_text", 20000);
  const requiresUpload = formData.get("requires_upload") === "on";

  if (title.length < 4 || instructions.length < 10 || !Number.isFinite(tier) || !Number.isFinite(rate) || !["image", "text", "audio", "video", "response"].includes(workType)) {
    redirect(`${TASKS}?error=task_create#tasks`);
  }

  const { error } = await adminDb().rpc("admin_create_gamdir_task_v2", {
    p_admin_id: adminId,
    p_title: title,
    p_description: description || null,
    p_instructions: instructions,
    p_category_id: categoryId || null,
    p_tier_requirement: tier,
    p_pay_rate_usd: rate,
    p_is_sample: isSample,
    p_work_type: workType,
    p_media_url: mediaUrl || null,
    p_source_text: sourceText || null,
    p_label_set: labelArray(formData),
    p_requires_upload: requiresUpload,
  });
  if (error) {
    if (error.message.includes("task_media_required")) redirect(`${TASKS}?error=task_media#tasks`);
    if (error.message.includes("task_source_text_required")) redirect(`${TASKS}?error=task_source#tasks`);
    redirect(`${TASKS}?error=task_create#tasks`);
  }
  redirect(`${TASKS}?updated=created#tasks`);
}

export async function updateTask(formData: FormData) {
  const adminId = await adminIdentity();
  const taskId = clean(formData, "task_id", 80);
  const title = clean(formData, "title", 160);
  const description = clean(formData, "description", 2000);
  const instructions = multiline(formData, "instructions", 12000);
  const categoryId = clean(formData, "category_id", 80);
  const tier = Number.parseInt(clean(formData, "tier_requirement", 4), 10);
  const rate = Number.parseFloat(clean(formData, "pay_rate_usd", 20));
  const isSample = false;
  const workType = clean(formData, "work_type", 20);
  const mediaUrl = clean(formData, "media_url", 2048);
  const sourceText = multiline(formData, "source_text", 20000);
  const requiresUpload = formData.get("requires_upload") === "on";
  if (!taskId || title.length < 4 || instructions.length < 10 || !Number.isFinite(tier) || !Number.isFinite(rate) || !["image", "text", "audio", "video", "response"].includes(workType)) {
    redirect(`${TASKS}?error=task_update#tasks`);
  }

  const { error } = await adminDb().rpc("admin_update_gamdir_task_v2", {
    p_admin_id: adminId,
    p_task_id: taskId,
    p_title: title,
    p_description: description || null,
    p_instructions: instructions,
    p_category_id: categoryId || null,
    p_tier_requirement: tier,
    p_pay_rate_usd: rate,
    p_is_sample: isSample,
    p_work_type: workType,
    p_media_url: mediaUrl || null,
    p_source_text: sourceText || null,
    p_label_set: labelArray(formData),
    p_requires_upload: requiresUpload,
  });
  if (error) redirect(`${TASKS}?error=task_update#tasks`);
  redirect(`${TASKS}?updated=task_updated#tasks`);
}

export async function importTasks(formData: FormData) {
  const adminId = await adminIdentity();
  const raw = String(formData.get("payload") ?? "");
  let tasks: unknown;
  try {
    tasks = JSON.parse(raw);
  } catch {
    redirect(`${TASKS}?error=task_import#tasks`);
  }
  if (!Array.isArray(tasks) || tasks.length === 0 || tasks.length > 200) redirect(`${TASKS}?error=task_import#tasks`);
  tasks = tasks.map((task) => task && typeof task === "object" ? { ...(task as Record<string, unknown>), is_sample: false } : task);

  const { data, error } = await adminDb().rpc("admin_import_gamdir_tasks", { p_admin_id: adminId, p_tasks: tasks });
  if (error) {
    console.error("Task import failed", error.message);
    redirect(`${TASKS}?error=task_import#tasks`);
  }
  redirect(`${TASKS}?updated=imported&count=${Number(data ?? 0)}#tasks`);
}

export async function reviewTaskSubmission(formData: FormData) {
  const reviewerId = await adminIdentity();
  const submissionId = clean(formData, "submission_id", 80);
  const decision = clean(formData, "decision", 20);
  const note = multiline(formData, "reviewer_note", 1100);
  const safeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(submissionId);
  // Permanent rejection has its own action, confirmation and stale-page token.
  if (!safeId || decision !== "approved") redirect(`${REVIEW}?error=review_invalid`);
  const qualityChecks = ["qa_completeness", "qa_grounding", "qa_labels", "qa_precision", "qa_task_criteria"];
  if (qualityChecks.some((key) => formData.get(key) !== "1")) redirect(`${REVIEW}/${submissionId}?error=review_quality`);
  if (note.length < 20) redirect(`${REVIEW}/${submissionId}?error=task_review_note`);
  const auditNote = `[QA passed: completeness, source grounding, label fidelity, precision, task criteria] ${note}`;
  if (auditNote.length > 1200) redirect(`${REVIEW}/${submissionId}?error=task_review_note`);

  const { data, error } = await adminDb().rpc("admin_review_gamdir_task_submission", {
    p_admin_id: reviewerId,
    p_submission_id: submissionId,
    p_decision: decision,
    p_note: auditNote,
  });
  if (error) {
    if (error.message.includes("submission_not_pending")) redirect(`${REVIEW}/${submissionId}?error=review_stale`);
    if (error.message.includes("review_note_required") || error.message.includes("review_quality_checklist_required")) redirect(`${REVIEW}/${submissionId}?error=review_quality`);
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect(`${REVIEW}/${submissionId}?error=review_failed`);
  }
  const amount = Number(data ?? 0);
  redirect(`${REVIEW}/${submissionId}?updated=${decision}&amount=${amount.toFixed(2)}`);
}

export async function requestTaskCorrection(formData: FormData) {
  const adminId = await adminIdentity();
  const input = taskControlInput(formData, "submission_id", "submitted_at");
  if (!input.valid) redirect(`${REVIEW}?error=task_control_confirmation`);
  const returnTo = `${REVIEW}/${input.id}`;
  if (!input.validNote || input.note.length < 20) redirect(`${returnTo}?error=task_review_note`);
  const { error } = await adminDb().rpc("admin_request_gamdir_task_correction", {
    p_admin_id: adminId,
    p_submission_id: input.id,
    p_expected_submitted_at: input.timestamp,
    p_note: input.note,
  });
  if (error) {
    if (error.message.includes("admin_required")) redirect("/dashboard");
    if (error.message.includes("task_control_stale") || error.message.includes("submission_not_pending") || error.message.includes("submission_not_found")) redirect(`${returnTo}?error=review_stale`);
    if (error.message.includes("revision_note_required")) redirect(`${returnTo}?error=task_review_note`);
    if (error.message.includes("assignment_paid_work_protected")) redirect(`${returnTo}?error=task_release_paid`);
    redirect(`${returnTo}?error=task_control_unavailable`);
  }
  redirect(`${returnTo}?updated=revision_requested`);
}

export async function rejectTaskSubmissionPermanently(formData: FormData) {
  const adminId = await adminIdentity();
  const input = taskControlInput(formData, "submission_id", "submitted_at");
  if (!input.valid) redirect(`${REVIEW}?error=task_control_confirmation`);
  const returnTo = `${REVIEW}/${input.id}`;
  if (!input.validNote) redirect(`${returnTo}?error=review_note`);
  const { error } = await adminDb().rpc("admin_reject_gamdir_task_submission_permanently", {
    p_admin_id: adminId,
    p_submission_id: input.id,
    p_expected_submitted_at: input.timestamp,
    p_note: input.note,
  });
  if (error) {
    if (error.message.includes("admin_required")) redirect("/dashboard");
    if (error.message.includes("task_control_stale") || error.message.includes("submission_not_pending") || error.message.includes("submission_not_found")) redirect(`${returnTo}?error=review_stale`);
    if (error.message.includes("review_note_required")) redirect(`${returnTo}?error=review_note`);
    if (error.message.includes("paid_work_protected")) redirect(`${returnTo}?error=task_release_paid`);
    redirect(`${returnTo}?error=task_control_unavailable`);
  }
  redirect(`${returnTo}?updated=rejected`);
}

export async function releaseTaskAssignment(formData: FormData) {
  const adminId = await adminIdentity();
  const input = taskControlInput(formData, "assignment_id", "updated_at");
  const taskId = String(formData.get("task_id") ?? "").trim();
  const submissionId = String(formData.get("return_submission_id") ?? "").trim();
  const returnTo = isTaskControlId(submissionId) ? `${REVIEW}/${submissionId}` : isTaskControlId(taskId) ? `${TASKS}/${taskId}` : TASKS;
  if (!input.valid) redirect(`${returnTo}?error=task_control_confirmation`);
  if (!input.validNote) redirect(`${returnTo}?error=task_release_note`);
  const { error } = await adminDb().rpc("admin_release_gamdir_task_assignment", {
    p_admin_id: adminId,
    p_assignment_id: input.id,
    p_expected_updated_at: input.timestamp,
    p_note: input.note,
  });
  if (error) {
    if (error.message.includes("admin_required")) redirect("/dashboard");
    if (error.message.includes("paid_work_protected")) redirect(`${returnTo}?error=task_release_paid`);
    if (error.message.includes("task_control_stale") || error.message.includes("assignment_not_releasable") || error.message.includes("assignment_not_found")) redirect(`${returnTo}?error=task_release_stale`);
    if (error.message.includes("release_note_required")) redirect(`${returnTo}?error=task_release_note`);
    redirect(`${returnTo}?error=task_control_unavailable`);
  }
  redirect(`${returnTo}?updated=task_released`);
}

export async function setTaskArchived(formData: FormData) {
  const adminId = await adminIdentity();
  const id = clean(formData, "task_id", 80);
  const archived = clean(formData, "archived", 4) === "1";
  if (!id) redirect(`${TASKS}?error=task_archive#tasks`);
  const { error } = await adminDb().rpc("admin_set_gamdir_task_archived", {
    p_admin_id: adminId,
    p_task_id: id,
    p_archived: archived,
  });
  if (error) redirect(`${TASKS}?error=task_archive#tasks`);
  redirect(`${TASKS}?updated=${archived ? "archived" : "restored"}#tasks`);
}

export async function setTaskMarketplaceVisibility(formData: FormData) {
  const adminId = await adminIdentity();
  const id = clean(formData, "task_id", 80);
  const visible = clean(formData, "marketplace_visible", 1) === "1";
  if (!id) redirect(`${TASKS}?error=task_visibility#tasks`);
  const { error } = await adminDb().rpc("admin_set_gamdir_task_marketplace_visibility", {
    p_admin_id: adminId,
    p_task_id: id,
    p_marketplace_visible: visible,
  });
  if (error) {
    if (error.message.includes("voice_task_must_be_public")) redirect(`${TASKS}?error=voice_visibility#tasks`);
    redirect(`${TASKS}?error=task_visibility#tasks`);
  }
  redirect(`${TASKS}?updated=${visible ? "visible" : "hidden"}#tasks`);
}

export async function assignTask(formData: FormData) {
  const adminId = await adminIdentity();
  const taskId = clean(formData, "task_id", 80);
  const userId = clean(formData, "user_id", 80);
  const dueDate = clean(formData, "due_date", 10);
  const note = clean(formData, "note", 600);
  if (!isTaskControlId(taskId) || !isTaskControlId(userId)) redirect(`${TASKS}?error=assignment_invalid#tasks`);

  const dueAt = dueDateToIso(dueDate);
  if (dueDate && !dueAt) redirect(`${TASKS}?error=assignment_due_date#tasks`);

  const { data: task } = await adminDb().from("gamdir_tasks").select("title,status").eq("id", taskId).maybeSingle();
  const { data: assignmentId, error } = await adminDb().rpc("admin_assign_gamdir_task", {
    p_admin_id: adminId,
    p_task_id: taskId,
    p_user_id: userId,
    p_due_at: dueAt,
    p_note: note || null,
  });
  if (error) {
    if (error.message.includes("task_tier_required")) redirect(`${TASKS}?error=assignment_tier#tasks`);
    if (error.message.includes("assignment_due_date_invalid")) redirect(`${TASKS}?error=assignment_due_date#tasks`);
    if (error.message.includes("worker_not_found")) redirect(`${TASKS}?error=assignment_worker_missing#tasks`);
    if (error.message.includes("task_not_found")) redirect(`${TASKS}?error=assignment_task_missing#tasks`);
    if (error.message.includes("worker_not_qualified")) redirect(`${TASKS}?error=assignment_qualified#tasks`);
    if (error.message.includes("worker_inactive")) redirect(`${TASKS}?error=assignment_inactive#tasks`);
    if (error.message.includes("worker_must_be_contributor")) redirect(`${TASKS}?error=assignment_admin#tasks`);
    if (error.message.includes("task_rejected_permanent")) redirect(`${TASKS}?error=assignment_rejected#tasks`);
    if (error.message.includes("task_not_open")) redirect(`${TASKS}?error=assignment_closed#tasks`);
    if (error.message.includes("voice_task_private_assignment_forbidden")) redirect(`${TASKS}?error=voice_assignment#tasks`);
    if (error.message.includes("assignment_already_active")) redirect(`${TASKS}?error=assignment_active#tasks`);
    if (error.message.includes("paid_work_protected")) redirect(`${TASKS}?error=task_release_paid#tasks`);
    if (error.message.includes("admin_required")) redirect("/dashboard");
    // Keep provider details, credentials and worker notes out of logs and URLs.
    console.error("Gamdir task assignment RPC failed", { code: error.code, taskId });
    redirect(`${TASKS}?error=assignment#tasks`);
  }

  let mail = "";
  const contact = await accountContact(userId);
  if (contact.email) {
    const delivery = await sendGamdirEmail({
      to: contact.email,
      userId,
      kind: "task_assigned",
      relatedId: assignmentId,
      data: { workerName: contact.displayName, taskTitle: task?.title ?? "Assigned task", dueDate: dueAt ? new Date(dueAt).toLocaleDateString("en-US", { dateStyle: "medium" }) : null },
    });
    mail = mailParam(delivery);
  }
  redirect(`${TASKS}?updated=assigned${mail}#tasks`);
}

// ---------------------------------------------------------------------------
// Network access control: IP and country bans
// ---------------------------------------------------------------------------
const SETTINGS = "/admin/settings";
const IP_PATTERN = /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f:.]{2,45})$/i;

function ipIsValid(value: string) {
  if (!IP_PATTERN.test(value)) return false;
  if (value.includes(":")) return /^[0-9a-f:]+$/i.test(value) && value.length <= 45;
  return value.split(".").every((octet) => {
    const number = Number(octet);
    return /^\d{1,3}$/.test(octet) && number >= 0 && number <= 255;
  });
}

function expiryToIso(value: string) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) return undefined;
  return parsed.toISOString();
}

export async function blockIpAddress(formData: FormData) {
  const adminId = await adminIdentity();
  const ip = clean(formData, "ip_address", 45).toLowerCase();
  const reason = clean(formData, "reason", 600) || "This network is not permitted to access Gamdir.";
  const bannedUntil = expiryToIso(clean(formData, "banned_until", 40));
  const returnTo = clean(formData, "return_to", 40) === "users" ? USERS : SETTINGS;
  if (!ipIsValid(ip) || reason.length < 4 || bannedUntil === undefined) redirect(`${returnTo}?error=ip_invalid`);

  const { error } = await adminDb().from("ip_bans").upsert({
    ip_address: ip,
    reason,
    banned_until: bannedUntil,
    is_active: true,
    created_by: adminId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "ip_address" });
  if (error) redirect(`${returnTo}?error=access_ban_failed`);
  redirect(`${returnTo}?updated=ip_blocked`);
}

export async function unblockIpAddress(formData: FormData) {
  await adminIdentity();
  const ip = clean(formData, "ip_address", 45).toLowerCase();
  const returnTo = clean(formData, "return_to", 40) === "users" ? USERS : SETTINGS;
  if (!ipIsValid(ip)) redirect(`${returnTo}?error=ip_invalid`);
  const { error } = await adminDb().from("ip_bans").update({ is_active: false, updated_at: new Date().toISOString() }).eq("ip_address", ip);
  if (error) redirect(`${returnTo}?error=access_ban_failed`);
  redirect(`${returnTo}?updated=ip_unblocked`);
}

export async function blockCountry(formData: FormData) {
  const adminId = await adminIdentity();
  const code = clean(formData, "country_code", 2).toUpperCase();
  const reason = clean(formData, "reason", 600) || "Service is not available in this country.";
  if (!/^[A-Z]{2}$/.test(code) || reason.length < 4) redirect(`${SETTINGS}?error=country_invalid`);

  const { error } = await adminDb().from("country_bans").upsert({
    country_code: code,
    reason,
    is_active: true,
    created_by: adminId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "country_code" });
  if (error) redirect(`${SETTINGS}?error=access_ban_failed`);
  redirect(`${SETTINGS}?updated=country_blocked`);
}

export async function unblockCountry(formData: FormData) {
  await adminIdentity();
  const code = clean(formData, "country_code", 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) redirect(`${SETTINGS}?error=country_invalid`);
  const { error } = await adminDb().from("country_bans").update({ is_active: false, updated_at: new Date().toISOString() }).eq("country_code", code);
  if (error) redirect(`${SETTINGS}?error=access_ban_failed`);
  redirect(`${SETTINGS}?updated=country_unblocked`);
}
