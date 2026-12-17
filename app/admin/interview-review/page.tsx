import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getInterviewReviewQueue, INTERVIEW_REVIEW_PAGE_SIZE } from "@/lib/interview-review";
import { pageIndex, searchTerm } from "@/app/admin/data";
import AdminNotice from "@/app/admin/notice";
import { Badge, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime, secondaryButton } from "@/components/admin/ui";
import { InterviewDecisionForm } from "./decision-form";

export const metadata: Metadata = {
  title: "Interview Review",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};
export const dynamic = "force-dynamic";

type Search = { page?: string; q?: string; error?: string; updated?: string };
const errorCopy: Record<string, string> = {
  invalid: "Choose Approve Manually or Reject. Leave the note blank for the standard reason, or enter 12–600 characters.",
  stale: "This attempt is no longer eligible for review. Refresh the queue; a newer attempt or final decision may exist.",
  review: "The decision could not be confirmed. Refresh to check its current state before trying again.",
};

export default async function InterviewReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const query = searchTerm(params.q);
  const queue = await getInterviewReviewQueue(userId, page, INTERVIEW_REVIEW_PAGE_SIZE, query);

  return <div className="space-y-8">
    <PageHeader
      eyebrow="Operations / Onboarding"
      title="Interview Review"
      description="Find every active worker who has not passed the AI voice interview, including new accounts with no attempt. Search by name or email; approved workers are excluded."
      actions={<Link href="/admin/interviews" className={secondaryButton}>Interview transcripts &amp; history</Link>}
    />
    {params.error && <AdminNotice error message={errorCopy[params.error] ?? "The interview decision failed."} />}
    {params.updated === "approved" && <AdminNotice error={false} message="Interview manually approved. Document upload is now unlocked; other qualification requirements still apply." />}
    {params.updated === "rejected" && <AdminNotice error={false} message="This interview attempt was rejected and cannot be approved later. The worker may retry if attempts remain." />}
    {queue.error && <ErrorBanner>The interview-review queue could not be loaded or its eligibility data could not be confirmed. Decisions are unavailable. Refresh before reviewing any worker.</ErrorBanner>}

    <section aria-labelledby="interview-queue-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="interview-queue-heading" className="text-lg font-semibold">Workers who have not passed</h2>
        <p className="text-xs text-slate-500">{queue.error ? "Queue unavailable" : `${queue.total} eligible worker${queue.total === 1 ? "" : "s"}`} · {INTERVIEW_REVIEW_PAGE_SIZE} per page</p>
      </div>
      <p className="text-xs leading-5 text-slate-400">Manual approval satisfies the interview requirement only. Reject is final for that attempt, not an account ban. An interview must be completed before an administrator can record a decision.</p>
      <form action="/admin/interview-review" method="get" role="search" className="flex flex-col gap-3 rounded-xl border border-white/[.08] bg-[#0b1523] p-4 sm:flex-row">
        <label htmlFor="interview-review-search" className="sr-only">Search unpassed workers by name or email</label>
        <input id="interview-review-search" name="q" type="search" maxLength={120} defaultValue={query} placeholder="Search by worker name or email" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#060d16] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-[#5be0cd] focus:outline-none" />
        <button type="submit" className={secondaryButton}>Search</button>
        {query && <Link href="/admin/interview-review" className={`${secondaryButton} text-center`}>Clear</Link>}
      </form>
      {queue.error ? <Empty title="Review decisions are disabled" action={<Link href="/admin/interview-review" className={secondaryButton}>Reload queue</Link>}>No worker eligibility has been assumed from unavailable data.</Empty>
        : !queue.rows.length ? <Empty title={page > 0 ? "No workers on this page" : query ? "No matching workers" : "No workers awaiting an interview pass"} action={page > 0 ? <Link href={query ? `/admin/interview-review?q=${encodeURIComponent(query)}` : "/admin/interview-review"} className={secondaryButton}>Back to first page</Link> : undefined}>New accounts, pending review, and below-80 attempts appear here until they pass. Automatic approval starts at 80/100.</Empty>
          : <>
            <TableShell caption="Active workers who have not passed the AI voice interview" minWidth={1200}>
              <TableHead columns={["Name", "Email", "Interview Score", "Attempts Used", "Date", "Actions"]} />
              <tbody>{queue.rows.map((worker) => <tr key={worker.user_id} className="border-t border-white/[.06] align-top">
                <td className="px-4 py-5">
                  <p className="text-sm font-medium text-white">{worker.name?.trim() || "Name not provided"}</p>
                  <div className="mt-2"><Badge tone={worker.status === "pending_review" ? "amber" : worker.status === "not_started" ? "neutral" : "red"}>{worker.status === "not_started" ? "Interview not attempted" : worker.status === "pending_review" ? "Pending approval" : worker.status === "in_progress" ? "Interview in progress" : worker.status === "expired" ? "Interview expired" : worker.can_review ? "Below passing score" : "Attempt rejected"}</Badge></div>
                  {worker.interview_id && <Link href={`/admin/interviews?page=${page}#interview-${worker.interview_id}`} className="mt-3 inline-block text-[11px] text-[#8bf1e2] underline underline-offset-4">View interview details</Link>}
                </td>
                <td className="max-w-64 break-all px-4 py-5 text-xs text-slate-300">{worker.email || "Email unavailable"}</td>
                <td className="px-4 py-5">
                  <p className="font-mono text-lg text-white">{worker.overall_score === null ? "—" : worker.overall_score.toFixed(1)}<span className="text-xs text-slate-500">{worker.interview_id ? " / 100" : ""}</span></p>
                  <p className="mt-1 text-[10px] text-slate-500">{worker.interview_id ? "Passing score: 80" : "Not attempted"}</p>
                </td>
                <td className="px-4 py-5"><p className="font-mono text-sm text-white">{worker.attempts_used}</p><p className="mt-1 text-[10px] text-slate-500">{worker.attempt_number ? `Latest attempt ${worker.attempt_number}` : "No attempts yet"}</p></td>
                <td className="whitespace-nowrap px-4 py-5 font-mono text-[11px] text-slate-400"><p>{formatDateTime(worker.queue_date)}</p><p className="mt-1 text-[10px] text-slate-600">{worker.interview_id ? "Interview date" : "Account created"}</p></td>
                <td className="px-4 py-5">{worker.can_review && worker.interview_id
                  ? <InterviewDecisionForm interviewId={worker.interview_id} returnTo="/admin/interview-review" page={page} disabled={queue.error} />
                  : <p className="max-w-48 text-xs leading-5 text-slate-500">{worker.status === "not_started" ? "Interview actions become available after an attempt is completed." : worker.status === "in_progress" ? "Review actions become available after the interview is submitted." : worker.status === "expired" ? "The worker may start a new attempt if attempts remain." : "No decision is available for this attempt."}</p>}
                </td>
              </tr>)}</tbody>
            </TableShell>
            <Pager basePath="/admin/interview-review" pageParam="page" page={page} total={queue.total} pageSize={INTERVIEW_REVIEW_PAGE_SIZE} params={{ q: query }} />
          </>}
    </section>
  </div>;
}
