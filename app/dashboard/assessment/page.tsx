import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { ASSESSMENT_QUESTIONS } from "@/lib/assessment";
import { AssessmentClient } from "@/components/assessment-client";

export const metadata = { title: "Qualification assessment — Gamdir" };

export default async function AssessmentPage({ searchParams }: { searchParams: Promise<{ result?: string; cooldown?: string; error?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [{ data: profile, error: profileError }, { data: latest, error: attemptError }] = await Promise.all([
    db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_assessment_attempts").select("cooldown_until,score,passed").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!profileError && (profile?.tier_level ?? 0) > 0) redirect("/dashboard");
  const { result, cooldown, error } = await searchParams;
  const now = Date.now();
  const activeCooldown = latest?.cooldown_until && Date.parse(latest.cooldown_until) > now ? latest.cooldown_until : null;
  const resultIsCurrentFailure = result === "failed" && !!latest && !latest.passed;
  const cooldownEnded = cooldown === "1" && !!latest?.cooldown_until && Date.parse(latest.cooldown_until) <= now && !latest.passed;

  return (
    <main className="min-h-screen bg-[#080e17] px-5 py-10 text-white sm:py-14">
      <div className="mx-auto max-w-4xl">
        <Link href="/dashboard/verify" className="text-xs text-slate-400 transition hover:text-white">← Back to verification choices</Link>
        <header className="mt-8 mb-8">
          <p className="text-[11px] uppercase tracking-[.2em] text-[#7eb6ff]">Technical qualification · 10 tasks</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Precision is the standard.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Complete every task carefully. Passing requires 9/10 correct. A failed attempt locks the assessment for 24 hours; there are no immediate retakes.</p>
        </header>
        {error && <p className="mb-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">The attempt could not be saved. No score or verification was granted; please retry.</p>}
        {cooldownEnded && <p className="mb-5 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/10 p-4 text-sm text-[#9af0e3]">Your 24-hour lockout has ended. You may begin a new attempt.</p>}
        {(profileError || attemptError) ? <p role="alert" className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5 text-sm leading-6 text-rose-100">Your qualification status could not be checked, so the assessment is temporarily unavailable. Refresh or contact an administrator; no attempt will be accepted until the status can be verified.</p> : <AssessmentClient questions={ASSESSMENT_QUESTIONS} cooldownUntil={activeCooldown} result={resultIsCurrentFailure ? "failed" : undefined} previousScore={resultIsCurrentFailure ? latest.score : null} />}
        <p className="mt-10 text-center text-[11px] text-slate-500">All data here is synthetic assessment material—not client work or medical advice.</p>
      </div>
    </main>
  );
}
