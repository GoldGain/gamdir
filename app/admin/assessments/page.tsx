import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime } from "@/components/admin/ui";
import { PAGE_SIZE, emailsFor, pageIndex } from "../data";

export const metadata: Metadata = { title: "Assessment outcomes", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

export default async function AssessmentOutcomesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const db = adminDb();
  const results = await db.from("gamdir_assessment_attempts")
    .select("id,user_id,score,passed,review_status,cooldown_until,submitted_at", { count: "exact" })
    .order("submitted_at", { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  const attempts = results.data ?? [];
  const emails = await emailsFor(attempts.map((attempt) => attempt.user_id));

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Assessment outcomes"
        title="Automatic assessment results"
        description="Assessments are graded by the system. A verified score of 8/10 or higher is automatically approved; lower scores show Failed and receive a 24-hour retake cooldown. No assessment review decision is required from admins."
      />
      <Card className="border-[#2ee6c8]/20 p-5">
        <p className="text-sm font-semibold text-white">Document review stays separate.</p>
        <p className="mt-2 text-xs leading-5 text-slate-400">Applicants must still have their certificate and resume approved by an administrator before starting the assessment. A passing score updates Tier 1 access immediately after that document requirement is satisfied.</p>
      </Card>
      {results.error && <ErrorBanner>Assessment outcomes could not be loaded. Do not assume the list is empty.</ErrorBanner>}
      <section aria-label="Assessment outcomes">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold tracking-[-.02em] text-white">Recent attempts</h2><p className="mt-1 text-xs text-slate-500">Read-only results; no approve/reject actions are available.</p></div>
          <Badge>{results.error ? "Unavailable" : `${results.count ?? 0} attempts`}</Badge>
        </div>
        {results.error ? null : attempts.length === 0 ? (
          <Empty title="No assessment attempts yet">Passing scores will be approved automatically when submitted.</Empty>
        ) : (
          <>
            <TableShell caption="Assessment outcomes" minWidth={720}>
              <TableHead columns={["Applicant", "Score", "Outcome", "Submitted"]} />
              <tbody>
                {attempts.map((attempt) => {
                  const passed = attempt.passed === true && Number(attempt.score) >= 8 && attempt.review_status === "approved";
                  const activeCooldown = !passed && attempt.cooldown_until && Date.parse(attempt.cooldown_until) > Date.now();
                  return <tr key={attempt.id} className="border-t border-white/[.06] align-middle">
                    <td className="px-4 py-4"><p className="text-sm font-medium text-white">{emails.get(attempt.user_id) ?? attempt.user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{attempt.id.slice(0, 8)}</p></td>
                    <td className="px-4 py-4 font-mono text-lg text-white">{attempt.score}/10</td>
                    <td className="px-4 py-4"><Badge tone={passed ? "green" : attempt.passed ? "neutral" : "amber"}>{passed ? "Auto-approved" : activeCooldown ? "Failed · 24h cooldown" : attempt.passed ? attempt.review_status.replaceAll("_", " ") : "Failed"}</Badge></td>
                    <td className="px-4 py-4 text-[11px] text-slate-300">{formatDateTime(attempt.submitted_at)}</td>
                  </tr>;
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/assessments" pageParam="page" page={page} total={results.count ?? 0} pageSize={PAGE_SIZE} />
          </>
        )}
      </section>
    </div>
  );
}
