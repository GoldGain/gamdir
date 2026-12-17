"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { INTERVIEW_REVIEW_UUID } from "@/lib/interview-review";

const defaultReasons = {
  approved: "Manually approved after administrator review of the interview results.",
  rejected: "Rejected after administrator review: this interview attempt does not meet the required standard.",
};

export async function reviewVoiceInterview(formData: FormData) {
  const { userId } = await requireAdmin();
  const interviewId = String(formData.get("interview_id") ?? "").trim();
  const decision = String(formData.get("decision") ?? "");
  // Never accept an arbitrary redirect destination from a submitted form.
  const returnPath = formData.get("return_to") === "/admin/interview-review" ? "/admin/interview-review" : "/admin/interviews";
  const rawPage = String(formData.get("page") ?? "0");
  const page = /^\d{1,5}$/.test(rawPage) ? Math.min(Number(rawPage), 20_000) : 0;
  const destination = (key: "error" | "updated", value: string) => `${returnPath}?${new URLSearchParams({ [key]: value, ...(page ? { page: String(page) } : {}) })}`;
  const note = String(formData.get("reviewer_note") ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();

  if (!INTERVIEW_REVIEW_UUID.test(interviewId) || (decision !== "approved" && decision !== "rejected") ||
      (note.length > 0 && note.length < 12) || note.length > 600) {
    redirect(destination("error", "invalid"));
  }
  const reason = note || defaultReasons[decision];

  // The transaction rechecks administrator role, latest attempt, worker eligibility,
  // and final decisions. Never directly update the interview or worker profile here.
  let reviewError: { message: string } | null;
  try {
    const { error } = await adminDb().rpc("gamdir_interview_review", {
      p_interview_id: interviewId,
      p_admin_id: userId,
      p_decision: decision,
      p_reason: reason,
    });
    reviewError = error;
  } catch {
    reviewError = { message: "interview_review_unavailable" };
  }

  if (reviewError) {
    const key = /not_pending|not_found|not_latest|already_approved|already_reviewed|final|not_eligible|ineligible|not_reviewable/.test(reviewError.message)
      ? "stale"
      : /reason_required|invalid_decision|decision_invalid/.test(reviewError.message) ? "invalid" : "review";
    console.error("interview_review_failed", reviewError.message.slice(0, 300));
    redirect(destination("error", key));
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/interview");
  revalidatePath("/dashboard/verify");
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/interview-review");
  revalidatePath("/admin/interviews");
  revalidatePath("/admin/users");
  revalidatePath("/admin/verification");
  revalidatePath("/admin/audit");
  redirect(destination("updated", decision));
}
