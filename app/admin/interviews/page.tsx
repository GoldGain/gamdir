import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { normalizeInterview } from "@/lib/interview-data";
import { getInterviewReviewQueue, INTERVIEW_REVIEW_PAGE_SIZE } from "@/lib/interview-review";
import { pageIndex } from "@/app/admin/data";
import AdminNotice from "@/app/admin/notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, fieldClass, formatDateTime, secondaryButton } from "@/components/admin/ui";
import { reviewVoiceInterview } from "./actions";

export const metadata: Metadata = { title: "Voice Interviews", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";

type Search = { error?: string; updated?: string; page?: string };

const errorCopy: Record<string, string> = {
  invalid: "Choose Approve or Reject. Leave the note blank for the standard reason, or enter 12–600 characters.",
  stale: "This attempt is no longer eligible for review. Refresh the queue before deciding.",
  review: "The interview decision could not be confirmed. Refresh to check its current state before trying again.",
};

const COLUMNS = "id,user_id,status,attempt_number,questions,answers,current_index,overall_score,recommendation,summary,auto_approved,final_question,final_transcript,final_answer,started_at,last_activity_at,completed_at,reviewed_at,rejection_reason,created_at";

function scoreTone(score: number | null) {
  if (score === null) return "neutral" as const;
  if (score >= 80) return "green" as const;
  return "red" as const;
}

export default async function VoiceInterviewsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const db = adminDb();

  const [queue, decided, approvedCount] = await Promise.all([
    getInterviewReviewQueue(userId, page, INTERVIEW_REVIEW_PAGE_SIZE, "", false),
    db.from("gamdir_voice_interviews").select(COLUMNS).in("status", ["approved", "rejected", "expired"]).order("reviewed_at", { ascending: false, nullsFirst: false }).limit(15),
    db.from("gamdir_voice_interviews").select("id", { count: "exact", head: true }).eq("status", "approved"),
  ]);
  const reviewableRows = queue.rows.filter((row) => row.can_review && row.interview_id);
  const pending = !queue.error && reviewableRows.length
    ? await db.from("gamdir_voice_interviews").select(COLUMNS).in("id", reviewableRows.map((row) => row.interview_id!)).limit(INTERVIEW_REVIEW_PAGE_SIZE)
    : { data: [], error: null };
  const details = new Map((pending.data ?? []).map((row) => [String(row.id), normalizeInterview(row as Record<string, unknown>)]));
  const queueRows = new Map(reviewableRows.map((row) => [row.interview_id!, row]));
  const pendingRecords = reviewableRows.flatMap((row) => {
    const interview = details.get(row.interview_id!);
    return interview ? [interview] : [];
  });
  const decidedRecords = (decided.data ?? []).map((row) => normalizeInterview(row as Record<string, unknown>));
  const userIds = [...new Set([...pendingRecords, ...decidedRecords].map((record) => record.user_id))];

  const [accounts, verifications] = userIds.length
    ? await Promise.all([
        db.from("gamdir_accounts").select("id,email").in("id", userIds).limit(100),
        db.from("gamdir_verifications").select("user_id,holder_name,submitted_at").in("user_id", userIds).order("submitted_at", { ascending: false }).limit(200),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  const emails = new Map((accounts.data ?? []).map((account) => [account.id, account.email]));
  const names = new Map<string, string>();
  for (const verification of verifications.data ?? []) {
    if (!names.has(verification.user_id) && verification.holder_name) names.set(verification.user_id, verification.holder_name);
  }
  for (const worker of queue.rows) {
    if (worker.name) names.set(worker.user_id, worker.name);
    if (worker.email) emails.set(worker.user_id, worker.email);
  }
  const displayName = (workerId: string) => names.get(workerId) ?? emails.get(workerId) ?? `User ${workerId.slice(0, 8)}`;
  const inconsistentDetails = reviewableRows.some((row) => {
    const interview = details.get(row.interview_id!);
    return !interview || interview.user_id !== row.user_id || interview.status !== row.status ||
      interview.attempt_number !== row.attempt_number || interview.overall_score !== row.overall_score;
  });
  const unavailable = Boolean(queue.error || pending.error || decided.error || approvedCount.error || accounts.error || verifications.error || inconsistentDetails);

  return <div className="space-y-8">
    <PageHeader
      eyebrow="Operations / Onboarding"
      title="Voice Interviews"
      description="Interviews scoring 80/100 or higher are approved automatically. Lower scores do not unlock onboarding. Administrators can review an eligible worker’s latest completed attempt, inspect its transcript and record a manual decision."
      actions={<Link href="/admin/interview-review" className={secondaryButton}>Open Interview Review queue</Link>}
    />

    {params.error && <AdminNotice error message={errorCopy[params.error] ?? "The interview decision failed."} />}
    {params.updated === "approved" && <AdminNotice error={false} message="Interview approved. Document upload is now unlocked; other qualification requirements still apply." />}
    {params.updated === "rejected" && <AdminNotice error={false} message="This interview attempt was rejected and cannot be approved later. The applicant may retry if attempts remain." />}
    {unavailable && <ErrorBanner>Some interview or eligibility data could not be loaded or changed while loading. All decisions are disabled. Refresh until the queue, transcript and scores load reliably.</ErrorBanner>}

    <section aria-label="Voice interview metrics" className="grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Eligible for manual review</p><p className="mt-2 font-mono text-2xl text-white">{queue.error ? "—" : queue.total}</p><p className="mt-2 text-[11px] text-slate-500">Latest completed reviewable attempt only; approved workers excluded</p></Card>
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Approved all-time</p><p className="mt-2 font-mono text-2xl text-white">{approvedCount.error ? "—" : approvedCount.count ?? 0}</p><p className="mt-2 text-[11px] text-slate-500">Interview approval unlocks document upload</p></Card>
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Automatic passing score</p><p className="mt-2 font-mono text-2xl text-white">80<span className="text-sm text-slate-500">/100</span></p><p className="mt-2 text-[11px] text-slate-500">Five scored spoken questions</p></Card>
    </section>

    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">Manual interview review</h2>
        <p className="text-[11px] text-slate-500">{INTERVIEW_REVIEW_PAGE_SIZE} per page · audio streams privately to admins only</p>
      </div>
      {!pendingRecords.length
        ? <div className="mt-4"><Empty title={unavailable ? "Review data is unavailable" : page > 0 ? "No interviews on this page" : "No interviews awaiting review"} action={page > 0 ? <Link href="/admin/interviews" className={secondaryButton}>Back to first page</Link> : undefined}>{unavailable ? "No decisions can be made until eligibility and interview details are confirmed." : "Only eligible workers with a completed, reviewable latest attempt appear here."}</Empty></div>
        : <div className="mt-4 space-y-5">{pendingRecords.map((interview) => {
            const answers = [...interview.answers].sort((a, b) => a.index - b.index);
            const worker = queueRows.get(interview.id);
            return <article key={interview.id} id={`interview-${interview.id}`} className="scroll-mt-24 overflow-hidden rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70">
              <div className="border-b border-white/[.06] bg-white/[.015] p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-base font-semibold text-white">{displayName(interview.user_id)}</h3>
                      <Badge tone={interview.status === "pending_review" ? "amber" : "red"}>{interview.status === "pending_review" ? "Pending approval" : "Below passing score"}</Badge>
                      <Badge tone="blue">Attempt {interview.attempt_number} · {worker?.attempts_used ?? "—"} used</Badge>
                    </div>
                    <p className="mt-2 break-all text-xs text-slate-400">{emails.get(interview.user_id) ?? interview.user_id}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-500">Completed {interview.completed_at ? formatDateTime(interview.completed_at) : formatDateTime(interview.last_activity_at)} · {answers.length}/5 answers · Interview {interview.id}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Interview score</p>
                      <p className="mt-1 font-mono text-3xl text-white">{interview.overall_score === null ? "—" : interview.overall_score.toFixed(1)}<span className="text-sm text-slate-500">/100</span></p>
                    </div>
                    <Badge tone={scoreTone(interview.overall_score)}>{interview.recommendation === "approve" ? "AI recommends approve" : interview.recommendation === "reject" ? "AI recommends reject" : "No AI recommendation"}</Badge>
                  </div>
                </div>
                {interview.summary && <p className="mt-4 rounded-xl border border-white/[.06] bg-[#081320]/60 p-3 text-xs leading-5 text-slate-300"><span className="font-medium text-slate-200">AI summary: </span>{interview.summary}</p>}
              </div>

              <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_300px]">
                <div className="space-y-3">
                  <h4 className="font-mono text-[10px] uppercase tracking-[.16em] text-slate-500">Full transcript &amp; per-answer evaluation</h4>
                  {answers.map((answer) => <div key={answer.index} className="rounded-xl border border-white/[.06] bg-[#081320]/50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-xs font-medium text-[#8bf1e2]">Question {answer.index + 1}</p>
                      <Badge tone={scoreTone(answer.score)}>{Math.round(answer.score)}/100</Badge>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-300">{answer.question}</p>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-white">{answer.transcript || "No speech was transcribed for this answer."}</p>
                    {answer.feedback && <p className="mt-2 text-[11px] leading-5 text-slate-400"><span className="text-slate-300">Evaluator: </span>{answer.feedback}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      {answer.audio_path
                        ? <audio controls preload="none" className="h-9 w-full max-w-md" src={`/api/admin/interviews/${interview.id}/audio/${answer.index}`}>Your browser cannot play this recording.</audio>
                        : <span className="text-[11px] text-slate-500">No recording stored for this answer.</span>}
                      {answer.duration_ms > 0 && <span className="font-mono text-[10px] text-slate-500">{Math.round(answer.duration_ms / 1000)}s</span>}
                      {answer.fallback && <Badge tone="neutral">Fallback evaluation</Badge>}
                    </div>
                  </div>)}
                  {interview.final_transcript && <div className="rounded-xl border border-[#7edfcf]/20 bg-[#2ee6c8]/[.04] p-4">
                    <p className="text-xs font-medium text-[#8bf1e2]">Final platform question</p>
                    <p className="mt-2 text-xs leading-5 text-slate-300">{interview.final_question ?? "Before we conclude, do you have one final question for me about the Gamdir platform?"}</p>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-white">{interview.final_transcript}</p>
                    {interview.final_answer && <p className="mt-2 text-[11px] leading-5 text-slate-400"><span className="text-slate-300">AI response: </span>{interview.final_answer}</p>}
                    <p className="mt-3 text-[11px] text-slate-500">Final-question audio follows the same 24-hour post-decision retention policy.</p>
                  </div>}
                </div>

                <aside className="space-y-3">
                  <Card className="border-white/[.08] bg-[#081320]/60 p-4">
                    <h4 className="text-sm font-semibold">Decision</h4>
                    <p className="mt-1 text-[11px] leading-5 text-slate-500">Approving will unlock documents, the next onboarding step. Rejection is final for this attempt: it cannot be approved later. The applicant may retry if attempts remain.</p>
                    <form action={reviewVoiceInterview} className="mt-4 space-y-3">
                      <input type="hidden" name="interview_id" value={interview.id} />
                      <input type="hidden" name="return_to" value="/admin/interviews" />
                      <input type="hidden" name="page" value={page} />
                      <fieldset disabled={unavailable} className="space-y-3 disabled:opacity-40">
                        <label className="block text-[11px] text-slate-400">Decision note (optional, 12–600 characters if entered)
                          <textarea name="reviewer_note" minLength={12} maxLength={600} placeholder="Add a reason, or leave blank to use the standard decision note." className={`${fieldClass} min-h-24 text-xs`} />
                        </label>
                        <p className="text-[10px] leading-4 text-slate-500">A blank note records administrator approval after review of the results, or rejection because this attempt did not meet the required standard.</p>
                        <button name="decision" value="approved" disabled={unavailable} className="w-full rounded-lg bg-[#2ee6c8] px-4 py-2.5 text-xs font-semibold text-[#06211d] transition hover:bg-[#7bf3e3] disabled:cursor-not-allowed">Approve Manually · unlock documents</button>
                        <button name="decision" value="rejected" disabled={unavailable} className="w-full rounded-lg border border-rose-300/25 bg-rose-400/[.08] px-4 py-2.5 text-xs font-medium text-rose-100 transition hover:border-rose-300/50 hover:bg-rose-400/[.14] disabled:cursor-not-allowed">Reject this attempt</button>
                      </fieldset>
                    </form>
                  </Card>
                  <p className="px-1 text-[10px] leading-4 text-slate-600">Recordings are private objects. Audio is streamed through an admin-only route and never exposed publicly.</p>
                </aside>
              </div>
            </article>;
          })}</div>}
      {!queue.error && <Pager basePath="/admin/interviews" pageParam="page" page={page} total={queue.total} pageSize={INTERVIEW_REVIEW_PAGE_SIZE} />}
    </section>

    <section>
      <h2 className="text-lg font-semibold">Recent decisions</h2>
      {!decidedRecords.length
        ? <div className="mt-4"><Empty title={decided.error ? "Decision history unavailable" : "No decisions yet"}>Approved and rejected interviews will be listed here for audit.</Empty></div>
        : <div className="mt-4 space-y-3">{decidedRecords.map((interview) => <div key={interview.id} className="rounded-xl border border-white/[.07] bg-[#0f1d2e]/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-medium text-white">{displayName(interview.user_id)}</p>
                <Badge tone={interview.status === "approved" ? "green" : interview.status === "rejected" ? "red" : "neutral"}>{interview.status === "approved" ? "Approved" : interview.status === "rejected" ? "Rejected" : "Expired"}</Badge>
                {interview.auto_approved && <Badge tone="blue">Auto-approved</Badge>}
                {interview.status === "rejected" && interview.rejection_reason?.startsWith("Your interview score was") && <Badge tone="red">Score-based rejection</Badge>}
                <span className="font-mono text-[10px] text-slate-500">{interview.overall_score === null ? "no score" : `${interview.overall_score.toFixed(1)}/100`} · attempt {interview.attempt_number}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-500">{interview.reviewed_at ? formatDateTime(interview.reviewed_at) : "Not reviewed"}</span>
            </div>
            {interview.rejection_reason && <p className="mt-2 text-[11px] leading-5 text-rose-100/90">Reason shared: {interview.rejection_reason}</p>}
          </div>)}</div>}
    </section>
  </div>;
}
