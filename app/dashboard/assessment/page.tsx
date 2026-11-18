import type { Metadata } from "next";
import { randomInt } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { ASSESSMENT_VERSION } from "@/lib/assessment";
import { getAssessmentQuestions, selectAssessmentQuestionIds } from "@/lib/assessment-selection";
import { AssessmentClient } from "@/components/assessment-client";
import { getReviewReadiness } from "@/lib/review-readiness";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Qualification assessment",
  description: "Private contributor qualification assessment.",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default async function AssessmentPage({ searchParams }: { searchParams: Promise<{ result?: string; cooldown?: string; error?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, attemptResult, reviewReadiness, documents, qualification] = await Promise.all([
    db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_assessment_attempts").select("cooldown_until,score,passed,review_status,question_ids,submitted_at").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(1).maybeSingle(),
    getReviewReadiness(),
    db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
  ]);
  const { data: profile, error: profileError } = profileResult;
  const { data: latest, error: attemptError } = attemptResult;
  if (!qualification.error && qualification.data === true) redirect("/dashboard");
  const documentsApproved = !documents.error && !!documents.data;
  const params = await searchParams;
  const now = Date.now();
  const activeCooldown = latest?.cooldown_until && Date.parse(latest.cooldown_until) > now ? latest.cooldown_until : null;
  const pendingReview = ["pending_review", "pending_admin_review"].includes(latest?.review_status ?? "");
  const resultIsCurrentFailure = params.result === "failed" && !!latest && !latest.passed;
  const resultIsCurrentPending = params.result === "pending_review" && pendingReview;

  let challenge: { id: string; question_ids: string[]; expires_at: string; assessment_version: string } | null = null;
  let startError = false;
  if (!profileError && !attemptError && !qualification.error && documentsApproved && reviewReadiness.ready && !activeCooldown && !pendingReview && !!profile) {
    try {
      const priorIds = Array.isArray(latest?.question_ids) ? latest.question_ids : [];
      const issued = await db.rpc("start_gamdir_assessment", {
        p_user_id: userId,
        p_question_ids: selectAssessmentQuestionIds(priorIds),
        p_version: ASSESSMENT_VERSION,
      });
      if (issued.error) startError = true;
      else {
        const row = Array.isArray(issued.data) ? issued.data[0] : issued.data;
        if (row?.challenge_id && Array.isArray(row.question_ids) && row.expires_at) {
          challenge = { id: row.challenge_id, question_ids: row.question_ids, expires_at: row.expires_at, assessment_version: ASSESSMENT_VERSION };
        } else startError = true;
      }
    } catch {
      startError = true;
    }
  }

  const questions = challenge ? getAssessmentQuestions(challenge.question_ids).map((question) => {
    const options = [...(question.options ?? [])];
    for (let index = options.length - 1; index > 0; index -= 1) {
      const swap = randomInt(index + 1);
      [options[index], options[swap]] = [options[swap], options[index]];
    }
    return { ...question, options };
  }) : [];
  const failedCooldownEnded = Boolean(latest?.cooldown_until && Date.parse(latest.cooldown_until) <= now && !latest.passed);
  const routeError = params.error;

  return (
    <main className="min-h-screen bg-[#080e17] px-5 py-10 text-white sm:py-14">
      <div className="mx-auto max-w-4xl">
        <Link href="/dashboard/verify" className="text-xs text-slate-400 transition hover:text-white">← Back to verification choices</Link>
        <header className="mb-8 mt-8">
          <p className="text-[11px] uppercase tracking-[.2em] text-[#7eb6ff]">Technical qualification · randomized 10-task challenge</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Precision is the standard.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Each challenge selects ten multiple-choice synthetic annotation scenarios. Passing requires 8/10 correct, then an authorized administrator must approve the attempt. A failed attempt locks retakes for 24 hours.</p>
        </header>
        {routeError === "challenge" && <p role="alert" className="mb-5 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">This challenge is no longer valid. Refresh the page to receive the current eligible challenge.</p>}
        {routeError === "expired" && <p role="alert" className="mb-5 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">That challenge expired before submission. Refresh to receive a new randomized question set.</p>}
        {routeError === "answers" && <p role="alert" className="mb-5 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">Choose exactly one valid answer for each question.</p>}
        {routeError === "config" && <p role="alert" className="mb-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">The assessment is temporarily unavailable while its private grading configuration is checked. No attempt was recorded.</p>}
        {routeError === "save" && <p role="alert" className="mb-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">The attempt could not be saved. No score or verification was granted; please retry.</p>}
        {failedCooldownEnded && params.cooldown === "1" && <p className="mb-5 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/10 p-4 text-sm text-[#9af0e3]">Your 24-hour lockout has ended. A new randomized challenge is ready.</p>}
        {(profileError || attemptError || reviewReadiness.error || qualification.error || startError || !profile) ? (
          <p role="alert" className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5 text-sm leading-6 text-rose-100">Your qualification status could not be verified, so the assessment is temporarily unavailable. Refresh or contact an administrator; no attempt will be accepted until status is confirmed.</p>
        ) : !documentsApproved ? (
          <section role="status" className="rounded-2xl border border-amber-200/20 bg-amber-200/[.06] p-5 text-sm text-amber-50"><h2 className="font-semibold">Documents must be approved first.</h2><p className="mt-2">Submit your certificate and resume for administrator review before starting an assessment.</p><Link href="/dashboard/verify" className="mt-4 inline-block underline">Return to verification</Link></section>
        ) : pendingReview && !reviewReadiness.ready ? (
          <section role="status" className="rounded-2xl border border-amber-200/20 bg-amber-200/[.06] p-5 text-sm leading-6 text-amber-50 sm:p-7"><h2 className="font-semibold">Your passing attempt is still pending.</h2><p className="mt-2 text-amber-50/75">No active Gamdir administrator can review it yet. Your result remains safely queued; no access is granted until an authorized admin decides. The owner must designate an administrator before reviews can proceed.</p></section>
        ) : !reviewReadiness.ready ? (
          <section role="status" className="rounded-2xl border border-amber-200/20 bg-amber-200/[.06] p-5 text-sm leading-6 text-amber-50 sm:p-7"><h2 className="font-semibold">Qualification review is not yet staffed.</h2><p className="mt-2 text-amber-50/75">No active Gamdir admin can approve a passing result right now, so new assessment attempts are disabled. No challenge has been started and no answer will be accepted until the owner designates an administrator.</p></section>
        ) : (
          <AssessmentClient
            challengeId={challenge?.id ?? ""}
            expiresAt={challenge?.expires_at ?? new Date(now).toISOString()}
            questions={questions}
            cooldownUntil={activeCooldown}
            pendingReview={pendingReview}
            result={pendingReview && resultIsCurrentPending ? "pending_review" : resultIsCurrentFailure ? "failed" : undefined}
            previousScore={pendingReview || resultIsCurrentFailure ? latest?.score ?? null : null}
          />
        )}
        <p className="mt-10 text-center text-[11px] text-slate-500">All assessment material is synthetic—not client work, a professional certification, or medical advice.</p>
      </div>
    </main>
  );
}
