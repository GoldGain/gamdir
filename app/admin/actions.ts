"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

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

export async function reviewCertificate(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = clean(formData, "verification_id", 80);
  const decision = clean(formData, "decision", 20);
  const note = clean(formData, "reviewer_note");
  const holderConfirmed = formData.get("holder_confirmed") === "on";
  if (!id || !["approved", "rejected"].includes(decision)) redirect("/admin?error=invalid#certificates");
  if (decision === "rejected" && note.length < 12) redirect("/admin?error=review_note#certificates");
  if (decision === "approved" && (note.length < 30 || !note.toLowerCase().startsWith("identity source:") || !holderConfirmed)) redirect("/admin?error=identity_source#certificates");

  const { error } = await adminDb().rpc("review_gamdir_certificate", {
    p_verification_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
    p_holder_confirmed: holderConfirmed,
  });
  if (error) {
    if (error.message.includes("verification_not_pending")) redirect("/admin?error=stale#certificates");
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

  const { error } = await adminDb().rpc("review_gamdir_assessment_attempt", {
    p_attempt_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("assessment_not_pending_review")) redirect("/admin?error=stale#assessments");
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
