import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getInterviewReviewQueue, INTERVIEW_REVIEW_PAGE_SIZE } from "@/lib/interview-review";
import { pageIndex } from "@/app/admin/data";
import AdminNotice from "@/app/admin/notice";
import { Badge, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime, secondaryButton } from "@/components/admin/ui";
import { InterviewDecisionForm } from "./decision-form";

export const metadata: Metadata = {
  title: "Interview Review",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};
export const dynamic = "force-dynamic";

type Search = { page?: string; error?: string; updated?: string };
const errorCopy: Record<string, string> = {
  invalid: "Choose Approve Manually or Reject. Leave the note blank for the standard reason, or enter 12–600 characters.",
  stale: "This attempt is no longer eligible for review. Refresh the queue; a newer attempt or final decision may exist.",
  review: "The decision could not be confirmed. Refresh to check its current state before trying again.",
};

export default async function InterviewReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const queue = await getInterviewReviewQueue(userId, page);

  return <div className="space-y-8">
    <PageHeader
      eyebrow="Operations / Onboarding"
      title="Interview Review"
      description="Review workers whose latest interview scored below 80/100 or is awaiting approval. Only eligible, unapproved workers appear, with one latest attempt per worker."
      actions={<Link href="/admin/interviews" className={secondaryButton}>Interview transcripts &amp; history</Link>}
    />
    {params.error && <AdminNotice error message={errorCopy[params.error] ?? "The interview decision failed."} />}
    {params.updated === "approved" && <AdminNotice error={false} message="Interview manually approved. Document upload is now unlocked; other qualification requirements still apply." />}
    {params.updated === "rejected" && <AdminNotice error={false} message="This interview attempt was rejected and cannot be approved later. The worker may retry if attempts remain." />}
    {queue.error && <ErrorBanner>The interview-review queue could not be loaded or its eligibility data could not be confirmed. Decisions are unavailable. Refresh before reviewing any worker.</ErrorBanner>}

    <section aria-labelledby="interview-queue-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="interview-queue-heading" className="text-lg font-semibold">Workers awaiting a decision</h2>
        <p className="text-xs text-slate-500">{queue.error ? "Queue unavailable" : `${queue.total} eligible worker${queue.total === 1 ? "" : "s"}`} · {INTERVIEW_REVIEW_PAGE_SIZE} per page</p>
      </div>
      <p className="text-xs leading-5 text-slate-400">Manual approval satisfies the interview requirement only. Reject is final for that attempt, not an account ban. Previously approved workers and final administrator rejections are excluded.</p>
      {queue.error ? <Empty title="Review decisions are disabled" action={<Link href="/admin/interview-review" className={secondaryButton}>Reload queue</Link>}>No worker eligibility has been assumed from unavailable data.</Empty>
        : !queue.rows.length ? <Empty title={page > 0 ? "No workers on this page" : "No interviews awaiting review"} action={page > 0 ? <Link href="/admin/interview-review" className={secondaryButton}>Back to first page</Link> : undefined}>Workers appear here after a completed eligible interview. Automatic approval starts at 80/100.</Empty>
          : <>
            <TableShell caption="Workers eligible for manual interview review" minWidth={1200}>
              <TableHead columns={["Name", "Email", "Interview Score", "Attempts Used", "Date", "Actions"]} />
              <tbody>{queue.rows.map((worker) => <tr key={worker.interview_id} className="border-t border-white/[.06] align-top">
                <td className="px-4 py-5">
                  <p className="text-sm font-medium text-white">{worker.name?.trim() || "Name not provided"}</p>
                  <div className="mt-2"><Badge tone={worker.status === "pending_review" ? "amber" : "red"}>{worker.status === "pending_review" ? "Pending approval" : "Below passing score"}</Badge></div>
                  <Link href={`/admin/interviews?page=${page}#interview-${worker.interview_id}`} className="mt-3 inline-block text-[11px] text-[#8bf1e2] underline underline-offset-4">View interview details</Link>
                </td>
                <td className="max-w-64 break-all px-4 py-5 text-xs text-slate-300">{worker.email || "Email unavailable"}</td>
                <td className="px-4 py-5">
                  <p className="font-mono text-lg text-white">{worker.overall_score === null ? "—" : worker.overall_score.toFixed(1)}<span className="text-xs text-slate-500"> / 100</span></p>
                  <p className="mt-1 text-[10px] text-slate-500">Passing score: 80</p>
                </td>
                <td className="px-4 py-5"><p className="font-mono text-sm text-white">{worker.attempts_used}</p><p className="mt-1 text-[10px] text-slate-500">Reviewing attempt {worker.attempt_number}</p></td>
                <td className="whitespace-nowrap px-4 py-5 font-mono text-[11px] text-slate-400">{formatDateTime(worker.completed_at)}</td>
                <td className="px-4 py-5"><InterviewDecisionForm interviewId={worker.interview_id} returnTo="/admin/interview-review" page={page} disabled={queue.error} /></td>
              </tr>)}</tbody>
            </TableShell>
            <Pager basePath="/admin/interview-review" pageParam="page" page={page} total={queue.total} pageSize={INTERVIEW_REVIEW_PAGE_SIZE} />
          </>}
    </section>
  </div>;
}
