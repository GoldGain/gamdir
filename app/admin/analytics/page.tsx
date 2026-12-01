import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { Card, ErrorBanner, PageHeader, StatCard } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Analytics", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";

type Metrics = { total_users: number; total_tasks_completed: number; pending_payouts: number; total_paid_out_usd: number | string };

function CountRow({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return <div className="flex items-center justify-between gap-4 border-t border-white/[.06] py-4 first:border-t-0"><div><p className="text-sm text-slate-200">{label}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div><p className="font-mono text-xl font-semibold text-white">{value == null ? "—" : value}</p></div>;
}

export default async function AdminAnalyticsPage() {
  const { userId } = await requireAdmin();
  const db = adminDb();
  const [metricsResult, usersResult, documentsResult, assessmentsResult, tasksResult, payoutsResult, paidEventsResult, assignmentsResult] = await Promise.all([
    db.rpc("get_gamdir_admin_metrics", { p_admin_id: userId }),
    db.from("gamdir_accounts").select("id", { count: "exact", head: true }).limit(1),
    db.from("gamdir_verifications").select("id", { count: "exact", head: true }).eq("status", "pending").limit(1),
    db.from("gamdir_assessment_attempts").select("id", { count: "exact", head: true }).in("review_status", ["pending_review", "pending_admin_review"]).limit(1),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "open").limit(1),
    db.from("gamdir_payouts").select("id", { count: "exact", head: true }).in("status", ["pending", "approved"]).limit(1),
    db.from("gamdir_payout_events").select("id", { count: "exact", head: true }).eq("event_type", "paid").limit(1),
    db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }).in("status", ["assigned", "in_progress"]).limit(1),
  ]);
  const metrics = ((metricsResult.data ?? []) as Metrics[])[0] ?? null;
  const results = [usersResult, documentsResult, assessmentsResult, tasksResult, payoutsResult, paidEventsResult, assignmentsResult];
  const unavailable = results.some((result) => result.error) || Boolean(metricsResult.error);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Analytics"
        title="Analytics"
        description="A read-only snapshot of recorded accounts, queues, catalog rows, and payout activity. No rates or trends are inferred when the database does not provide them."
      />

      {unavailable && <ErrorBanner>Some counts are unavailable. A dash means the query failed or the source is not available; it does not mean zero.</ErrorBanner>}

      <section aria-label="Recorded metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total users" value={metrics ? String(metrics.total_users) : "—"} detail="Registered accounts from the admin metrics function" />
        <StatCard label="Tasks completed" value={metrics ? String(metrics.total_tasks_completed) : "—"} detail="Approved or completed submissions" />
        <StatCard label="Active payout requests" value={metrics ? String(metrics.pending_payouts) : "—"} detail="Pending or approved payout rows" />
        <StatCard label="Total paid out" value={metrics ? formatUsd(metrics.total_paid_out_usd) : "—"} detail="Paid payout amounts recorded by the metrics function" tone="green" />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-white">Queue workload</h2>
          <p className="mt-2 text-xs leading-5 text-slate-500">Current rows requiring attention, using the same statuses as the overview.</p>
          <div className="mt-4">
            <CountRow label="Verification reviews" value={documentsResult.error ? null : documentsResult.count ?? 0} detail="Documents with pending status" />
            <CountRow label="Assessment reviews" value={assessmentsResult.error ? null : assessmentsResult.count ?? 0} detail="Pending review or pending admin review" />
            <CountRow label="Active assignments" value={assignmentsResult.error ? null : assignmentsResult.count ?? 0} detail="Assigned or in progress" />
            <CountRow label="Payout requests" value={payoutsResult.error ? null : payoutsResult.count ?? 0} detail="Pending or approved" />
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-white">Catalog and account footprint</h2>
          <p className="mt-2 text-xs leading-5 text-slate-500">Counts are direct database rows, not projections or fabricated estimates.</p>
          <div className="mt-4">
            <CountRow label="Registered accounts" value={usersResult.error ? null : usersResult.count ?? 0} detail="All account rows" />
            <CountRow label="Open tasks" value={tasksResult.error ? null : tasksResult.count ?? 0} detail="Tasks currently marked open" />
            <CountRow label="Paid payout events" value={paidEventsResult.error ? null : paidEventsResult.count ?? 0} detail="Existing payout event rows with paid type" />
          </div>
        </Card>
      </section>

      <p className="border-t border-white/[.07] pt-5 font-mono text-[10px] text-slate-600">Read-only analytics · Counts reflect recorded rows only · Admin {userId.slice(0, 8)}…</p>
    </div>
  );
}
