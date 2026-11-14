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

export async function reviewCertificate(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = String(formData.get("verification_id") ?? "").trim();
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("reviewer_note") ?? "").trim().slice(0, 600);
  const holderConfirmed = formData.get("holder_confirmed") === "on";
  if (!id || !["approved", "rejected"].includes(decision)) redirect("/admin?error=invalid");
  if (decision === "rejected" && note.length < 12) redirect("/admin?error=review_note");
  if (decision === "approved" && (note.length < 30 || !note.toLowerCase().startsWith("identity source:") || !holderConfirmed)) redirect("/admin?error=identity_source");

  const { error } = await adminDb().rpc("review_gamdir_certificate", {
    p_verification_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
    p_holder_confirmed: holderConfirmed,
  });
  if (error) {
    if (error.message.includes("verification_not_pending")) redirect("/admin?error=stale");
    if (error.message.includes("identity") || error.message.includes("attestation")) redirect("/admin?error=identity_source");
    redirect("/admin?error=review");
  }
  redirect("/admin?updated=certificate");
}

export async function reviewAssessmentAttempt(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = String(formData.get("attempt_id") ?? "").trim();
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("reviewer_note") ?? "").trim().slice(0, 600);
  if (!id || !["approved", "rejected"].includes(decision) || note.length < 12) redirect("/admin?error=assessment_note");

  const { error } = await adminDb().rpc("review_gamdir_assessment_attempt", {
    p_attempt_id: id,
    p_reviewer_id: reviewerId,
    p_decision: decision,
    p_note: note,
  });
  if (error) {
    if (error.message.includes("assessment_not_pending_review")) redirect("/admin?error=stale");
    if (error.message.includes("admin_required")) redirect("/dashboard");
    redirect("/admin?error=assessment_review");
  }
  redirect("/admin?updated=assessment");
}

export async function updatePayoutStatus(formData: FormData) {
  const reviewerId = await adminIdentity();
  const id = String(formData.get("payout_id") ?? "").trim();
  const nextStatus = String(formData.get("next_status") ?? "");
  const reference = String(formData.get("provider_reference") ?? "").trim().slice(0, 200);
  const note = String(formData.get("reviewer_note") ?? "").trim().slice(0, 600);
  if (!id || !["approved", "rejected", "paid"].includes(nextStatus)) redirect("/admin?error=invalid");

  const db = adminDb();
  const { data: payout, error: lookupError } = await db.from("gamdir_payouts").select("id,status").eq("id", id).maybeSingle();
  if (lookupError) redirect("/admin?error=save");
  if (!payout) redirect("/admin?error=stale");
  const allowed = (payout.status === "pending" && ["approved", "rejected"].includes(nextStatus)) || (payout.status === "approved" && nextStatus === "paid");
  if (!allowed) redirect("/admin?error=transition");
  if (nextStatus === "paid" && reference.length < 4) redirect("/admin?error=reference");

  const update: Record<string, string | null> = {
    status: nextStatus,
    reviewed_by: reviewerId,
    reviewed_at: new Date().toISOString(),
    reviewer_note: note || null,
  };
  if (nextStatus === "paid") {
    update.provider_reference = reference;
    update.paid_at = new Date().toISOString();
  }
  const { data: changed, error } = await db.from("gamdir_payouts").update(update).eq("id", id).eq("status", payout.status).select("id").maybeSingle();
  if (error || !changed) redirect("/admin?error=save");
  redirect("/admin?updated=payout");
}
