"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { gradeAssessment } from "@/lib/assessment-grade";
import { ASSESSMENT_VERSION } from "@/lib/assessment";

export async function submitAssessment(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const challengeId = String(formData.get("challenge_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) redirect("/dashboard/assessment?error=challenge");

  const db = adminDb();
  const [{ data: profile, error: profileError }, { data: challenge, error: challengeError }, documents, qualification, interview] = await Promise.all([
    db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_assessment_challenges").select("id,user_id,assessment_version,question_ids,status,expires_at").eq("id", challengeId).eq("user_id", userId).maybeSingle(),
    db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
    db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }),
  ]);
  if (profileError || challengeError || qualification.error || interview.error || !profile) redirect("/dashboard/assessment?error=save");
  if (qualification.data === true) redirect("/dashboard");
  if (interview.data !== true) redirect("/dashboard/interview");
  if (documents.error || !documents.data) redirect("/dashboard/verify?error=documents");
  if (!challenge || challenge.status !== "open" || Date.parse(challenge.expires_at) <= Date.now() || challenge.assessment_version !== ASSESSMENT_VERSION || !Array.isArray(challenge.question_ids)) {
    redirect("/dashboard/assessment?error=challenge");
  }

  let graded: ReturnType<typeof gradeAssessment>;
  try {
    graded = gradeAssessment(challenge.question_ids, formData);
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_assessment_response") redirect("/dashboard/assessment?error=answers");
    redirect("/dashboard/assessment?error=config");
  }

  const { data: submission, error } = await db.rpc("submit_gamdir_assessment_v2", {
    p_user_id: userId,
    p_challenge_id: challenge.id,
    p_score: graded.score,
    p_answers: graded.answers,
    p_question_ids: challenge.question_ids,
    p_version: challenge.assessment_version,
  });
  if (error) {
    if (error.message.includes("documents_not_approved")) redirect("/dashboard/verify?error=documents");
    if (error.message.includes("assessment_cooldown")) redirect("/dashboard/assessment?cooldown=1");
    if (error.message.includes("assessment_challenge_expired_or_invalid")) redirect("/dashboard/assessment?error=challenge");
    if (error.message.includes("assessment_challenge_expired")) redirect("/dashboard/assessment?error=expired");
    if (error.message.includes("assessment_challenge_invalid")) redirect("/dashboard/assessment?error=challenge");
    redirect("/dashboard/assessment?error=save");
  }

  const result = Array.isArray(submission) ? submission[0] : submission;
  if (!result || result.passed !== graded.passed || result.review_status !== (graded.passed ? "approved" : "not_required")) {
    redirect("/dashboard/assessment?error=save");
  }
  redirect(graded.passed ? "/dashboard?verified=1" : "/dashboard/assessment?result=failed");
}
