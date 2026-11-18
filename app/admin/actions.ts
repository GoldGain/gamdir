"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { decryptPayoutDetails } from "@/lib/payout-crypto";

async function adminIdentity() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { data: profile, error } = await adminDb().from("gamdir_profiles").select("role").eq("id", userId).maybeSingle();
  if (error || profile?.role !== "admin") redirect("/dashboard");
  return userId;
}

function clean(formData: FormData, key: string, max = 600) {
  return String(formData.get(key) ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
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
  const holderConfirmed = formData.get("holder_confirmed") === "on";
  if (!id || !["approved", "rejected"].includes(decision)) redirect("/admin?error=invalid#certificates");
  if (decision === "rejected" && note.length < 12) redirect("/admin?error=review_note#certificates");
  if (decision === "approved" && (note.length < 30 || !note.toLowerCase().startsWith("identity source:") || !holderConfirmed)) redirect("/admin?error=identity_source#certificates");

  const { data: document, error: documentError } = await adminDb().from("gamdir_verifications")
    .select("user_id,certificate_file_path,resume_file_path").eq("id", id).maybeSingle();
  if (documentError || !document) redirect("/admin?error=qualification_schema#certificates");
  if (await strictQualificationState(document.user_id) === "unavailable") redirect("/admin?error=qualification_schema#certificates");
  if (decision === "approved" && (!document.certificate_file_path || !document.resume_file_path)) redirect("/admin?error=documents#certificates");

  const { error } = await adminDb().rpc("review_gamdir_certificate", {
    p_verification_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
    p_holder_confirmed: holderConfirmed,
  });
  if (error) {
    if (error.message.includes("verification_not_pending")) redirect("/admin?error=stale#certificates");
    if (error.message.includes("documents_required")) redirect("/admin?error=documents#certificates");
    if (error.message.includes("identity") || error.message.includes("attestation")) redirect("/admin?error=identity_source#certificates");
    redirect("/admin?error=review#certificates");
  }
  redirect("/admin?updated=certificate#certificates");
}

export async function reviewAssessmentAttempt(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "attempt_id", 80);
  const decision = clean(formData, "decision", 20);
  const note = clean(formData, "reviewer_note");
  if (!id || !["approved", "rejected"].includes(decision) || note.length < 12) redirect("/admin?error=assessment_note#assessments");

  const { data: attempt, error: attemptError } = await adminDb().from("gamdir_assessment_attempts").select("user_id").eq("id", id).maybeSingle();
  if (attemptError || !attempt) redirect("/admin?error=stale#assessments");
  const qualification = await strictQualificationState(attempt.user_id);
  if (qualification === "unavailable") redirect("/admin?error=qualification_schema#assessments");
  if (decision === "approved" && qualification !== "approved") redirect("/admin?error=documents#assessments");

  const { error } = await adminDb().rpc("review_gamdir_assessment_attempt", {
    p_attempt_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("assessment_not_pending_review")) redirect("/admin?error=stale#assessments");
    if (error.message.includes("documents_not_approved")) redirect("/admin?error=documents#assessments");
    if (error.message.includes("assessment_document_mismatch")) redirect("/admin?error=assessment_mismatch#assessments");
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect("/admin?error=assessment_review#assessments");
  }
  redirect("/admin?updated=assessment#assessments");
}

export async function setAccountStatus(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "user_id", 80);
  const nextStatus = clean(formData, "next_status", 20);
  const note = clean(formData, "reviewer_note");
  if (!id || !["active", "banned"].includes(nextStatus) || note.length < 12) redirect("/admin?error=account_note#users");

  const { error } = await adminDb().rpc("admin_set_gamdir_account_status", {
    p_admin_id: reviewerId,
    p_target_user_id: id,
    p_status: nextStatus,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("admin_account_protected") || error.message.includes("admin_cannot_change_own_status")) redirect("/admin?error=protected#users");
    if (error.message.includes("account_status_unchanged")) redirect("/admin?error=stale#users");
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect("/admin?error=account_status#users");
  }
  redirect(`/admin?updated=${nextStatus === "banned" ? "banned" : "unbanned"}#users`);
}

export async function updatePayoutStatus(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "payout_id", 80);
  const nextStatus = clean(formData, "next_status", 20);
  const reference = clean(formData, "provider_reference", 200);
  const note = clean(formData, "reviewer_note");
  if (!id || !["approved", "rejected", "paid"].includes(nextStatus) || note.length < 12) redirect("/admin?error=payout_note#payouts");
  if (nextStatus === "paid" && reference.length < 4) redirect("/admin?error=reference#payouts");

  if (nextStatus !== "rejected") {
    const { data: payout, error } = await adminDb().from("gamdir_payouts")
      .select("request_origin,payout_method_type_snapshot,payout_method_details_snapshot").eq("id", id).maybeSingle();
    if (error || !payout) redirect("/admin?error=stale#payouts");
    if (payout.request_origin === "worker_request") {
      try {
        if (!["Wise", "Bank", "Airtm"].includes(payout.payout_method_type_snapshot ?? "")) throw new Error("Missing payout method");
        decryptPayoutDetails(payout.payout_method_details_snapshot);
      } catch {
        redirect("/admin?error=payout_details#payouts");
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
    if (message.includes("payout_transition_invalid")) redirect("/admin?error=transition#payouts");
    if (message.includes("payout_reference_required")) redirect("/admin?error=reference#payouts");
    if (message.includes("payout_insufficient_wallet")) redirect("/admin?error=wallet#payouts");
    if (message.includes("admin_required")) redirect("/dashboard");
    if (message.includes("payout_not_found")) redirect("/admin?error=stale#payouts");
    redirect("/admin?error=payout_save#payouts");
  }
  redirect("/admin?updated=payout#payouts");
}
