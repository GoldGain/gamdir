"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { ASSESSMENT_VERSION } from "@/lib/assessment";
import { gradeAssessment } from "@/lib/assessment-grade";

export async function submitAssessment(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const { data: profile, error: profileError } = await db
    .from("gamdir_profiles")
    .select("tier_level")
    .eq("id", userId)
    .maybeSingle();
  if (profileError) redirect("/dashboard/assessment?error=save");
  if ((profile?.tier_level ?? 0) > 0) redirect("/dashboard");

  const graded = gradeAssessment(formData);
  const { error } = await db.rpc("submit_gamdir_assessment", {
    p_user_id: userId,
    p_score: graded.score,
    p_answers: graded.answers,
    p_version: ASSESSMENT_VERSION,
  });

  if (error) {
    if (error.message.includes("assessment_cooldown")) redirect("/dashboard/assessment?cooldown=1");
    redirect("/dashboard/assessment?error=save");
  }
  if (graded.passed) redirect("/dashboard?verified=assessment");
  redirect("/dashboard/assessment?result=failed");
}
