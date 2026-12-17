import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { InterviewStudio } from "@/components/interview/interview-studio";
import { WorkerNavigation } from "@/components/worker-navigation";
import { adminDb } from "@/lib/db";
import { getInterviewAttemptUsage, getLatestInterview } from "@/lib/interview-data";
import { interviewInfrastructureReady, issueInterviewToken } from "@/lib/interview-livekit";
import {
  INTERVIEW_MAX_ANSWER_SECONDS,
  INTERVIEW_MAX_ATTEMPTS,
  INTERVIEW_MIN_ANSWER_SECONDS,
  INTERVIEW_QUESTION_COUNT,
  interviewAttemptsLocked,
  interviewAttemptsRemaining,
  interviewIsStale,
  scoreBand,
  statusCopy,
  type InterviewAnswer,
  type InterviewQuestion,
} from "@/lib/interview-policy";
import { transcriptionConfigured } from "@/lib/interview-transcribe";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "AI voice interview", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

const journey = [
  { label: "AI voice interview", href: "/dashboard/interview" },
  { label: "Certificate & Resume", href: "/dashboard/verify" },
  { label: "Admin document review", href: "/dashboard/verify" },
  { label: "Task access", href: "/dashboard/tasks" },
];

async function withTimeout<T>(promise: PromiseLike<T>, fallback: T, timeoutMs = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), timeoutMs); }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function Journey({ active }: { active: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label="Onboarding progress">
      {journey.map((step, index) => {
        const state = index < active ? "done" : index === active ? "current" : "todo";
        return (
          <li key={step.label} className="flex items-center gap-1">
            <span className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-[10px] font-medium ${state === "done" ? "border-[#2ee6c8]/25 bg-[#2ee6c8]/[.06] text-[#8de7d9]" : state === "current" ? "border-[#8dfff0]/40 bg-[#2ee6c8]/10 text-white shadow-[0_0_20px_rgba(46,230,200,.15)]" : "border-white/[.07] text-slate-600"}`}>
              <span className={`grid h-4 w-4 place-items-center rounded-full font-mono text-[8px] ${state === "done" ? "bg-[#2ee6c8] text-[#04211d]" : state === "current" ? "bg-[#8dfff0] text-[#04211d]" : "border border-white/10 text-slate-500"}`}>{state === "done" ? "✓" : index + 1}</span>
              {step.label}
            </span>
            {index < journey.length - 1 && <span aria-hidden="true" className={`h-px w-3 sm:w-5 ${index < active ? "bg-[#2ee6c8]/40" : "bg-white/10"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function StatusPanel({ status, overallScore, recommendation, summary, rejectionReason, attemptNumber, submittedAt, answers, attemptsRemaining, locked }: {
  status: "pending_review" | "rejected" | "expired";
  overallScore: number | null;
  recommendation: string | null;
  summary: string | null;
  rejectionReason: string | null;
  attemptNumber: number;
  submittedAt: string | null;
  answers: { index: number; question: string; transcript: string; score: number; feedback: string }[];
  attemptsRemaining: number;
  locked: boolean;
}) {
  const copy = statusCopy(status, rejectionReason);
  const band = scoreBand(overallScore);
  const tone = status === "pending_review" ? "border-amber-200/20 bg-amber-200/[.04]" : status === "rejected" ? "border-rose-300/25 bg-rose-400/[.05]" : "border-white/10 bg-white/[.02]";
  return (
    <section className={`relative overflow-hidden rounded-[30px] border p-6 sm:p-9 ${tone}`}>
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-[#2ee6c8]/10 blur-[100px]" />
      <div className="relative grid gap-8 lg:grid-cols-[1fr_260px] lg:items-start">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[.2em] text-[#7edfcf]">Attempt {attemptNumber} · {status.replaceAll("_", " ")}</p>
          <h2 className="mt-3 text-2xl font-semibold tracking-[-.03em] sm:text-3xl">{copy.title}</h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300">{copy.detail}</p>
          {status === "rejected" && rejectionReason && <p className="mt-4 rounded-xl border border-rose-300/20 bg-rose-400/[.06] p-4 text-sm leading-6 text-rose-100"><span className="font-mono text-[9px] uppercase tracking-[.16em] text-rose-200/80">Result</span><br />{rejectionReason}</p>}
          {summary && <p className="mt-4 rounded-xl border border-white/[.07] bg-[#0a1520]/70 p-4 text-xs leading-6 text-slate-400">{summary}</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            {status === "pending_review" ? (
              <>
                <Link href="/dashboard/interview" className="rounded-full bg-[#2ee6c8] px-5 py-2.5 text-xs font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Refresh review status</Link>
                <Link href="/dashboard/activity" className="rounded-full border border-white/12 px-5 py-2.5 text-xs text-slate-300 transition hover:text-white">View activity</Link>
              </>
            ) : status === "rejected" ? (
              locked ? (
                <span className="rounded-full border border-rose-300/30 bg-rose-400/[.07] px-5 py-2.5 text-xs font-medium text-rose-100">All {INTERVIEW_MAX_ATTEMPTS} attempts used — interview locked</span>
              ) : (
                <span className="rounded-full border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.06] px-5 py-2.5 text-xs font-medium text-[#8de7d9]">New account attempt available below · {attemptsRemaining} of {INTERVIEW_MAX_ATTEMPTS} attempts left</span>
              )
            ) : (
              <Link href="/dashboard/interview" className="rounded-full bg-[#2ee6c8] px-5 py-2.5 text-xs font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Prepare a new interview</Link>
            )}
          </div>
          {submittedAt && <p className="mt-4 font-mono text-[10px] text-slate-600">Submitted {new Date(submittedAt).toLocaleString()}</p>}
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#08131f]/80 p-5 text-center">
          <p className="font-mono text-[9px] uppercase tracking-[.18em] text-slate-500">Overall score</p>
          <div className="relative mx-auto mt-4 grid h-32 w-32 place-items-center">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="6" />
              <circle cx="60" cy="60" r="52" fill="none" stroke="#2ee6c8" strokeWidth="6" strokeLinecap="round" strokeDasharray={2 * Math.PI * 52} strokeDashoffset={2 * Math.PI * 52 * (1 - Math.min(100, Math.max(0, overallScore ?? 0)) / 100)} />
            </svg>
            <div><p className="font-mono text-3xl font-semibold text-white">{overallScore ?? "—"}</p><p className="text-[9px] text-slate-500">out of 100</p></div>
          </div>
          <p className={`mt-3 text-xs font-medium ${band.tone === "green" ? "text-[#8de7d9]" : band.tone === "amber" ? "text-amber-200" : band.tone === "red" ? "text-rose-200" : "text-slate-400"}`}>{band.label}</p>
          {recommendation && <p className="mt-2 text-[10px] capitalize text-slate-500">AI recommendation · {recommendation}</p>}
        </div>
      </div>

      {answers.length > 0 && (
        <details className="group relative mt-8 rounded-2xl border border-white/[.07] bg-[#08131f]/70">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm text-slate-200">
            <span>Your answers · {answers.length} of {INTERVIEW_QUESTION_COUNT}</span>
            <span aria-hidden="true" className="text-xs text-slate-500 transition group-open:rotate-180">▾</span>
          </summary>
          <ol className="divide-y divide-white/[.06] border-t border-white/[.06]">
            {answers.map((answer) => (
              <li key={answer.index} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="max-w-2xl text-xs font-medium text-white">{answer.index + 1}. {answer.question}</p>
                  <span className="rounded-full border border-white/10 px-2 py-0.5 font-mono text-[10px] text-slate-400">{Math.round(answer.score)}/100</span>
                </div>
                <p className="mt-2 text-xs leading-6 text-slate-400">{answer.transcript}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

export default async function InterviewPage() {
  const userId = await withTimeout(currentUserId(), "__session_timeout__");
  if (userId === "__session_timeout__") throw new Error("dashboard_session_unavailable");
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, interview, completion, latest, usage] = await Promise.all([
    withTimeout<any>(db.from("gamdir_profiles").select("email,role,tier_level,voice_interview_exempt").eq("id", userId).maybeSingle(), { data: null, error: { message: "Profile lookup timed out" } }),
    withTimeout<any>(db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }), { data: false, error: { message: "Interview status lookup timed out" } }),
    withTimeout<any>(db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }), { data: false, error: { message: "Qualification lookup timed out" } }),
    withTimeout<any>(getLatestInterview(userId), { record: null, error: true }),
    withTimeout<any>(getInterviewAttemptUsage(userId), { used: 0, failed: 0, error: true }),
  ]);
  const profile = profileResult.data;
  if (profileResult.error || !profile) redirect("/login?error=status");

  const qualified = completion.data === true;
  const exempt = profile.voice_interview_exempt === true;
  if (qualified || exempt) redirect("/dashboard?interview=approved");
  // Strict order: the interview is Step 1; once approved, the user moves to document upload.
  if (interview.data === true) redirect("/dashboard/verify");
  if (interview.error || completion.error || latest.error) {
    return <main className="min-h-screen bg-[#060d16] text-white"><WorkerNavigation active="qualification" email={profile.email} isAdmin={profile.role === "admin"} /><div className="mx-auto max-w-4xl px-5 py-16"><p role="alert" className="rounded-2xl border border-rose-300/20 bg-rose-400/[.06] p-6 text-sm leading-7 text-rose-100">Your interview status could not be confirmed. No interview can start until it loads reliably. Refresh, or contact support if this continues.</p></div></main>;
  }

  const record = latest.record;
  const attemptsRemaining = interviewAttemptsRemaining(usage.used);
  let resume: { interviewId: string; attemptNumber: number; token: string; url: string; questions: InterviewQuestion[]; answers: InterviewAnswer[]; currentIndex: number } | null = null;
  let activeStatus = record?.status ?? null;
  if (record?.status === "in_progress" && interviewIsStale(record)) {
    await db.rpc("gamdir_interview_expire", { p_interview_id: record.id, p_user_id: userId });
    activeStatus = "expired";
  }
  if (record?.status === "in_progress" && !interviewIsStale(record) && interviewInfrastructureReady()) {
    try {
      const credentials = await issueInterviewToken(record.room_name, userId);
      resume = {
        interviewId: record.id,
        attemptNumber: record.attempt_number,
        token: credentials.token,
        url: credentials.url,
        questions: record.questions,
        answers: record.answers,
        currentIndex: record.current_index,
      };
    } catch {
      resume = null;
    }
  }

  // A tenth attempt that is already open may still be finished; only a
  // completed set of ten attempts (or ten failures) locks the interview.
  const attemptsLocked = activeStatus !== "in_progress" && activeStatus !== "pending_review" && (usage.failed >= INTERVIEW_MAX_ATTEMPTS || interviewAttemptsLocked(usage.used));
  const serviceReady = interviewInfrastructureReady() && transcriptionConfigured();
  const activeStep = 0; // Pending interview review does not unlock the document step.
  const headerTone = activeStatus === "pending_review" ? "Awaiting review" : activeStatus === "rejected" ? (attemptsLocked ? "Interview locked" : "Attempt rejected") : activeStatus === "expired" ? "Expired" : resume ? "In progress" : "Interview required";

  return (
    <main id="main-content" className="min-h-screen bg-[#060d16] text-white">
      <WorkerNavigation active="qualification" email={profile.email} isAdmin={profile.role === "admin"} />
      <div className="mx-auto max-w-6xl px-5 pb-20 pt-8 sm:px-8 sm:pt-11">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <Link href="/dashboard" className="text-xs text-slate-500 transition hover:text-white">← Contributor workspace</Link>
            <p className="mt-6 flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-[#7edfcf]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2ee6c8]" /> Onboarding · Step 1 of 4 · {attemptsRemaining} of {INTERVIEW_MAX_ATTEMPTS} attempts left</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-.045em] sm:text-[40px]">Your AI voice interview</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">This is the first step of onboarding. Complete a short spoken interview and our AI interviewer scores how you communicate and reason about quality. A score of 80/100 (80%) or higher passes automatically and unlocks document upload. Lower scores stay pending administrator review, with documents locked until approval. A manual interview pass unlocks the same document step; both documents still need approval before tasks open. Your account allows up to {INTERVIEW_MAX_ATTEMPTS} attempts in total.</p>
          </div>
          <div className="flex flex-col items-end gap-3">
            <span className={`rounded-full border px-3.5 py-2 text-[11px] font-medium ${activeStatus === "pending_review" ? "border-amber-300/30 bg-amber-300/[.07] text-amber-100" : activeStatus === "rejected" ? "border-rose-300/30 bg-rose-400/[.07] text-rose-100" : "border-[#2ee6c8]/30 bg-[#2ee6c8]/[.06] text-[#9dfff2]"}`}>{headerTone}</span>
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-600">{INTERVIEW_QUESTION_COUNT} questions · ~5 minutes</p>
          </div>
        </div>

        <div className="mt-7"><Journey active={activeStep} /></div>

        {!serviceReady && <p role="status" className="mt-6 rounded-2xl border border-amber-200/20 bg-amber-200/[.05] px-5 py-4 text-sm leading-6 text-amber-50">The interview service is temporarily unavailable in this environment. Nothing has been lost.</p>}

        <div className="mt-6 space-y-5">
          {(activeStatus === "pending_review" || activeStatus === "rejected" || activeStatus === "expired") && record && (
            <StatusPanel
              status={activeStatus}
              overallScore={record.overall_score}
              recommendation={record.recommendation}
              summary={record.summary}
              rejectionReason={record.rejection_reason}
              attemptNumber={record.attempt_number}
              submittedAt={record.completed_at}
              answers={record.answers}
              attemptsRemaining={attemptsRemaining}
              locked={attemptsLocked}
            />
          )}

          {activeStatus !== "pending_review" && serviceReady && !attemptsLocked && (
            <InterviewStudio
              resume={resume}
              totalQuestions={INTERVIEW_QUESTION_COUNT}
              maxSeconds={INTERVIEW_MAX_ANSWER_SECONDS}
              minSeconds={INTERVIEW_MIN_ANSWER_SECONDS}
              attemptsRemaining={attemptsRemaining}
            />
          )}

          {attemptsLocked && (
            <section className="rounded-[30px] border border-rose-300/25 bg-rose-400/[.05] p-6 sm:p-9">
              <p className="font-mono text-[9px] uppercase tracking-[.2em] text-rose-200/80">Interview locked</p>
              <h2 className="mt-3 text-2xl font-semibold tracking-[-.03em]">You have used all {INTERVIEW_MAX_ATTEMPTS} interview attempts.</h2>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300">The voice interview is now permanently locked for this account and cannot be retried. If you believe this is a mistake, contact support at support@gamdir.com.</p>
              <Link href="/dashboard" className="mt-6 inline-block rounded-full border border-white/15 px-5 py-2.5 text-xs font-medium text-white transition hover:border-white/30">Back to dashboard</Link>
            </section>
          )}

          {activeStatus === "pending_review" && (
            <div className="rounded-2xl border border-white/[.07] bg-[#0a1520] p-5 text-xs leading-6 text-slate-500">
              You do not need to keep this page open. Scores below 80/100 (80%) remain pending administrator review. An administrator reviews the transcript, per-question scores and available audio, then approves or rejects the attempt with a reason. Manual approval unlocks the same document upload step as an automatic pass, not the marketplace. Task access stays locked until both documents are approved.
            </div>
          )}
        </div>

        <p className="mt-8 text-center text-[10px] leading-5 text-slate-600">Voice interviews are processed by our AI interviewer and scored automatically. Recordings are private, confidential and retained for 24 hours after your result.</p>
      </div>
    </main>
  );
}
