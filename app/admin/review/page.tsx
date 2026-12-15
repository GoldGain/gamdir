import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy } from "@/lib/admin-messages";
import { WORK_TYPE_META, isWorkType } from "@/lib/task-work";
import AdminNotice from "../notice";
import { Badge, Card, Empty, PageHeader, Pager, TableHead, TableShell, fieldClass, formatDateTime, type Tone } from "@/components/admin/ui";
import { PAGE_SIZE, pageIndex, searchTerm } from "../data";

export const metadata: Metadata = { title: "Task review", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; status?: string; q?: string; page?: string };

type ReviewRow = {
  id: string;
  assignment_id: string;
  task_id: string;
  task_title: string;
  work_type: string | null;
  project_code: string | null;
  category_name: string | null;
  user_id: string;
  worker_email: string;
  worker_name: string | null;
  status: string;
  pay_rate_usd: number | string;
  is_sample: boolean;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_note: string | null;
  evidence_count: number;
  total_count: number;
};

const FILTERS = [
  { key: "submitted", label: "Awaiting review" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All submissions" },
];

const STATUS_TONE: Record<string, Tone> = { submitted: "amber", revision_requested: "amber", approved: "green", rejected: "red" };
const STATUS_LABEL: Record<string, string> = { submitted: "Awaiting review", revision_requested: "Correction requested", approved: "Approved", rejected: "Rejected permanently" };

export default async function TaskReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const status = FILTERS.some((filter) => filter.key === params.status) ? params.status! : "submitted";
  const query = searchTerm(params.q);
  const page = pageIndex(params.page);
  const db = adminDb();

  const [queueResult, pendingResult, approvedResult, rejectedResult, paidResult] = await Promise.all([
    db.rpc("admin_list_gamdir_task_review", {
      p_admin_id: userId,
      p_status: status === "all" ? null : status,
      p_query: query || null,
      p_offset: page * PAGE_SIZE,
      p_limit: PAGE_SIZE,
    }),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "approved"),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "rejected"),
    db.from("gamdir_task_submissions").select("payout_amount_usd").eq("status", "approved").limit(2000),
  ]);

  const rows = (queueResult.data ?? []) as ReviewRow[];
  const total = rows[0]?.total_count ? Number(rows[0].total_count) : 0;
  const paid = (paidResult.data ?? []).reduce((sum, row) => sum + Number(row.payout_amount_usd ?? 0), 0);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Work / Task review"
        title="Task review queue"
        description="Inspect every annotation before it is paid: the submitted bounding boxes, entity highlights, timeline segments, notes and attached files. Approving a ticket credits the worker's wallet instantly and closes the assignment."
        actions={<Link href="/admin/tasks" className="rounded-lg border border-white/12 px-4 py-2.5 text-xs font-medium text-slate-300 transition hover:border-white/30 hover:text-white">← Task library</Link>}
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The review operation was not completed."} />}
      {queueResult.error && <p role="alert" className="rounded-xl border border-rose-300/25 bg-rose-400/[.07] px-4 py-3 text-sm text-rose-100">The review queue could not be loaded. Refresh to try again.</p>}

      <section aria-label="Review summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Awaiting review</p><p className="mt-2 font-mono text-2xl text-amber-200">{pendingResult.error ? "—" : pendingResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Approved</p><p className="mt-2 font-mono text-2xl text-[#8bf1e2]">{approvedResult.error ? "—" : approvedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Rejected permanently</p><p className="mt-2 font-mono text-2xl text-rose-200">{rejectedResult.error ? "—" : rejectedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Approved payouts</p><p className="mt-2 font-mono text-2xl text-white">{paidResult.error ? "—" : formatUsd(paid)}</p></Card>
      </section>

      <section aria-label="Submission queue" className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Submission status">
          {FILTERS.map((filter) => {
            const active = status === filter.key;
            const search = new URLSearchParams();
            if (filter.key !== "submitted") search.set("status", filter.key);
            if (query) search.set("q", query);
            return (
              <Link key={filter.key} href={`/admin/review${search.toString() ? `?${search}` : ""}`} role="tab" aria-selected={active} className={`rounded-lg border px-3 py-2 text-[11px] font-medium transition ${active ? "border-[#2ee6c8]/45 bg-[#2ee6c8]/[.08] text-[#8bf1e2]" : "border-white/10 text-slate-400 hover:text-white"}`}>
                {filter.label}
              </Link>
            );
          })}
        </div>

        <form action="/admin/review" className="flex flex-wrap items-end gap-3">
          {status !== "submitted" && <input type="hidden" name="status" value={status} />}
          <label className="min-w-0 flex-1 text-xs text-slate-300 sm:max-w-md">
            Search submissions
            <input name="q" defaultValue={query} maxLength={120} placeholder="Worker email, name or ticket title…" className={fieldClass} />
          </label>
          <button className="rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-300 transition hover:text-white">Search</button>
          {query && <Link href={`/admin/review${status !== "submitted" ? `?status=${status}` : ""}`} className="pb-2.5 text-[11px] text-slate-500 hover:text-white">Clear</Link>}
        </form>

        {queueResult.error ? (
          <Empty title="The review queue could not be loaded">Refresh the page to try again.</Empty>
        ) : rows.length === 0 ? (
          <Empty title={status === "submitted" ? "No submissions are waiting for review" : "No submissions match this view"}>{status === "submitted" ? "Workers' submitted tickets appear here the moment they hit Submit work." : "Try another status tab or clear the search."}</Empty>
        ) : (
          <>
            <TableShell caption="Task submissions" minWidth={1120}>
              <TableHead columns={["Ticket", "Worker", "Work surface", "Submitted", "Rate", "Status", ""]} />
              <tbody>
                {rows.map((row) => {
                  const workType = isWorkType(row.work_type) ? row.work_type : "text";
                  const meta = WORK_TYPE_META[workType];
                  return (
                    <tr key={row.id} className="border-t border-white/[.06] align-top transition hover:bg-white/[.015]">
                      <td className="px-4 py-4">
                        <p className="max-w-80 text-sm font-medium text-white">{row.task_title}</p>
                        <p className="mt-1 font-mono text-[10px] text-slate-600">{row.project_code ?? "—"} · {row.category_name ?? "General"}</p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-xs text-slate-200">{row.worker_name || row.worker_email}</p>
                        {row.worker_name && <p className="mt-0.5 max-w-56 truncate text-[10px] text-slate-500" title={row.worker_email}>{row.worker_email}</p>}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium ${meta.tint}`}>{meta.short}</span>
                        <p className="mt-1 text-[10px] text-slate-500">{row.evidence_count} file{row.evidence_count === 1 ? "" : "s"} attached</p>
                      </td>
                      <td className="px-4 py-4 text-[11px] text-slate-400">{formatDateTime(row.submitted_at)}</td>
                      <td className="px-4 py-4 font-mono text-xs text-slate-200">{formatUsd(row.pay_rate_usd)}</td>
                      <td className="px-4 py-4"><Badge tone={STATUS_TONE[row.status] ?? "neutral"}>{STATUS_LABEL[row.status] ?? row.status}</Badge>{row.reviewed_at && <p className="mt-1 text-[10px] text-slate-600">{formatDateTime(row.reviewed_at)}</p>}</td>
                      <td className="px-4 py-4 text-right"><Link href={`/admin/review/${row.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2ee6c8] px-3 py-2 text-[11px] font-semibold text-[#06211d] transition hover:bg-[#7bf3e3]">{row.status === "submitted" ? "Review work" : "View"} <span aria-hidden="true">→</span></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/review" pageParam="page" page={page} total={total} pageSize={PAGE_SIZE} params={{ status: status === "submitted" ? undefined : status, q: query }} />
          </>
        )}
        <p className="text-[11px] leading-5 text-slate-600">Correction-requested submissions remain in All submissions until the same worker resubmits. Approving credits the task rate only after the quality checklist passes. Permanent rejection blocks that worker from retrying; technical release is separate and does not punish the worker.</p>
      </section>
    </div>
  );
}
