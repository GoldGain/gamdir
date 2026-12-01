import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { ASSESSMENT_VERSION } from "@/lib/assessment";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime } from "@/components/admin/ui";
import { AssessmentReviewDialog } from "@/components/admin/assessment-review-dialog";
import { PAGE_SIZE, emailsFor, pageIndex, waitingFor } from "../data";

export const metadata: Metadata = { title: "Assessment review", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; page?: string; history?: string };

export default async function AssessmentReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const historyPage = pageIndex(params.history);
  const db = adminDb();
  const [pendingResult, historyResult] = await Promise.all([
    db.from("gamdir_assessment_attempts")
      .select("id,user_id,score,passed,answers,question_ids,assessment_version,submitted_at,review_status", { count: "exact" })
      .in("review_status", ["pending_review", "pending_admin_review"])
      .order("submitted_at", { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_assessment_attempts")
      .select("id,user_id,score,review_status,reviewer_note,reviewed_by,reviewed_at,submitted_at", { count: "exact" })
      .not("review_status", "in", "(pending_review,pending_admin_review)")
      .order("submitted_at", { ascending: false })
      .range(historyPage * PAGE_SIZE, historyPage * PAGE_SIZE + PAGE_SIZE - 1),
  ]);

  const pending = pendingResult.data ?? [];
  const history = historyResult.data ?? [];
  const emails = await emailsFor([...pending.map((row) => row.user_id), ...history.flatMap((row) => [row.user_id, row.reviewed_by])]);
  const oldest = pending[0]?.submitted_at ?? null;
  void userId;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Assessment review"
        title="Assessment decisions"
        description="Workers who scored 8/10 or higher. Approving here unlocks task access; rejecting starts the 24-hour retake cooldown."
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The assessment decision was not completed."} />}
      {params.updated && <AdminNotice key={`updated-${params.updated}`} error={false} message={adminUpdatedCopy[params.updated] ?? "Record updated."} />}
      {pendingResult.error && <ErrorBanner>The assessment queue could not be loaded. Do not assume the queue is empty.</ErrorBanner>}

      <section aria-label="Queue summary" className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Awaiting decision</p><p className="mt-2 font-mono text-2xl text-white">{pendingResult.count ?? "—"}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Oldest waiting</p><p className="mt-2 font-mono text-2xl text-white">{oldest ? waitingFor(oldest) : "—"}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Decided attempts</p><p className="mt-2 font-mono text-2xl text-white">{historyResult.error ? "—" : historyResult.count ?? 0}</p></Card>
      </section>

      <section id="pending" className="scroll-mt-24">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-[-.02em] text-white">Passed, pending approval</h2>
            <p className="mt-1 text-xs text-slate-500">Open the answers before deciding. A pass alone never unlocks tasks.</p>
          </div>
          <Badge tone={pending.length ? "amber" : "green"}>{pendingResult.count ?? 0} pending</Badge>
        </div>

        {pendingResult.error ? (
          <Empty title="Assessment reviews could not be loaded">Refresh before making any decision.</Empty>
        ) : pending.length === 0 ? (
          <Empty title="No assessments awaiting review">A passing 8/10 attempt appears here as soon as it is submitted.</Empty>
        ) : (
          <>
            <TableShell caption="Assessment attempts awaiting administrator approval" minWidth={880}>
              <TableHead columns={["Applicant", "Score", "Submitted", "Attempt", "Decision"]} />
              <tbody>
                {pending.map((attempt) => {
                  const legacy = attempt.assessment_version !== ASSESSMENT_VERSION;
                  return (
                    <tr key={attempt.id} className="border-t border-white/[.06] align-middle">
                      <td className="px-4 py-4">
                        <p className="text-sm font-medium text-white">{emails.get(attempt.user_id) ?? attempt.user_id}</p>
                        <p className="mt-1 text-[10px] text-slate-500">{attempt.review_status.replaceAll("_", " ")}</p>
                      </td>
                      <td className="px-4 py-4">
                        <span className="font-mono text-xl text-white">{attempt.score}</span><span className="font-mono text-xs text-slate-500">/10</span>
                        <Badge tone={attempt.passed ? "green" : "red"}>{attempt.passed ? "Pass" : "Fail"}</Badge>
                      </td>
                      <td className="px-4 py-4 text-[11px] text-slate-300">{formatDateTime(attempt.submitted_at)}<p className="mt-1 text-[10px] text-slate-500">Waiting {waitingFor(attempt.submitted_at)}</p></td>
                      <td className="px-4 py-4">
                        <p className="font-mono text-[11px] text-slate-400">{attempt.id.slice(0, 8)}</p>
                        {legacy && <p className="mt-1 max-w-52 text-[10px] leading-4 text-amber-200/80">Legacy attempt — reject it so the worker follows the current document-linked process.</p>}
                      </td>
                      <td className="px-4 py-4"><AssessmentReviewDialog attemptId={attempt.id} applicant={emails.get(attempt.user_id) ?? "Applicant"} score={attempt.score} answers={attempt.answers} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/assessments" pageParam="page" page={page} total={pendingResult.count ?? 0} pageSize={PAGE_SIZE} />
          </>
        )}
      </section>

      <section aria-label="Assessment history">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-[-.02em] text-white">Decision history</h2>
            <p className="mt-1 text-xs text-slate-500">Every recorded attempt with its reviewer note.</p>
          </div>
          <Badge>{historyResult.error ? "Unavailable" : `${historyResult.count ?? 0} attempts`}</Badge>
        </div>
        {historyResult.error ? (
          <p className="text-xs text-rose-200">Assessment history could not be loaded.</p>
        ) : history.length === 0 ? (
          <p className="text-xs text-slate-500">No decided attempts yet.</p>
        ) : (
          <>
            <div className="overflow-hidden rounded-2xl border border-white/[.07] bg-[#0f1d2e]">
              <ul className="divide-y divide-white/[.06]">
                {history.map((attempt) => (
                  <li key={attempt.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs text-slate-200">{emails.get(attempt.user_id) ?? attempt.user_id} · <span className="font-mono">{attempt.score}/10</span></p>
                      {attempt.reviewer_note && <p className="mt-1 max-w-3xl text-[11px] leading-5 text-slate-500">{attempt.reviewer_note}</p>}
                      <p className="mt-1 text-[10px] text-slate-600">Submitted {formatDateTime(attempt.submitted_at)}{attempt.reviewed_at ? ` · reviewed ${formatDateTime(attempt.reviewed_at)} by ${emails.get(attempt.reviewed_by ?? "") ?? "an administrator"}` : ""}</p>
                    </div>
                    <Badge tone={attempt.review_status === "approved" ? "green" : attempt.review_status === "rejected" ? "red" : "neutral"}>{attempt.review_status.replaceAll("_", " ")}</Badge>
                  </li>
                ))}
              </ul>
            </div>
            <Pager basePath="/admin/assessments" pageParam="history" page={historyPage} total={historyResult.count ?? 0} pageSize={PAGE_SIZE} />
          </>
        )}
      </section>
    </div>
  );
}
