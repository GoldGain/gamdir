"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";

const UUID = /^[0-9a-f-]{36}$/i;

export async function reviewVoiceInterview(formData: FormData) {
  const { userId } = await requireAdmin();
  const interviewId = String(formData.get("interview_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const reason = String(formData.get("reviewer_note") ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 600);

  if (!UUID.test(interviewId) || !["approved", "rejected"].includes(decision) || reason.length < 12) {
    redirect("/admin/interviews?error=invalid");
  }

  const { error } = await adminDb().rpc("gamdir_interview_review", {
    p_interview_id: interviewId,
    p_admin_id: userId,
    p_decision: decision,
    p_reason: reason,
  });

  if (error) {
    const key = error.message.includes("interview_review_not_pending") || error.message.includes("interview_not_found")
      ? "stale"
      : error.message.includes("interview_reason_required")
        ? "invalid"
        : "review";
    console.error("interview_review_failed", error.message.slice(0, 300));
    redirect(`/admin/interviews?error=${key}`);
  }

  redirect(`/admin/interviews?updated=${decision}`);
}
