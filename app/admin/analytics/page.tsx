import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import AdminSidebar from "../sidebar";

export const metadata: Metadata = { title: "Admin analytics", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";
const card = "rounded-2xl border border-white/[.08] bg-[#111d2b]";
const PAGE_SIZE = 1000;
type Metrics = { total_users: number; total_tasks_completed: number; pending_payouts: number; total_paid_out_usd: number | string };
function Stat({ label, value, detail }: { label: string; value: string; detail: string }) { return <article className={`${card} p-5`}><p className="text-xs text-slate-400">{label}</p><p className="mt-4 text-3xl font-semibold tracking-[-.04em] text-white">{value}</p><p className="mt-2 text-[11px] leading-5 text-slate-500">{detail}</p></article>; }
function CountRow({ label, value, detail }: { label: string; value: number | null; detail: string }) { return <div className="flex items-center justify-between gap-4 border-t border-white/[.06] py-4 first:border-t-0"><div><p className="text-sm text-slate-200">{label}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div><p className="text-xl font-semibold text-white">{value == null ? "—" : value}</p></div>; }
export default async function AdminAnalyticsPage() {
  const { userId, email } = await requireAdmin();
  const db = adminDb();
  const [metricsResult, usersResult, documentsResult, assessmentsResult, tasksResult, payoutsResult, paidEventsResult] = await Promise.all([
    db.rpc("get_gamdir_admin_metrics", { p_admin_id: userId }),
    db.from("gamdir_accounts").select("id", { count: "exact", head: true }).limit(1),
    db.from("gamdir_verifications").select("id", { count: "exact", head: true }).eq("status", "pending").limit(1),
    db.from("gamdir_assessment_attempts").select("id", { count: "exact", head: true }).in("review_status", ["pending_review", "pending_admin_review"]).limit(1),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "open").limit(1),
    db.from("gamdir_payouts").select("id", { count: "exact", head: true }).in("status", ["pending", "approved"]).limit(1),
    db.from("gamdir_payout_events").select("id", { count: "exact", head: true }).eq("event_type", "paid").limit(1),
  ]);
  const metrics = ((metricsResult.data ?? []) as Metrics[])[0] ?? null;
  const results = [usersResult, documentsResult, assessmentsResult, tasksResult, payoutsResult, paidEventsResult];
  const unavailable = results.some((result) => result.error) || Boolean(metricsResult.error);
  return <main className="min-h-screen bg-[#0a1421] text-white"><AdminSidebar email={email}/><div className="min-w-0 lg:ml-[242px]"><div className="mx-auto max-w-[1240px] px-5 pb-16 pt-8 sm:px-8 lg:px-10 lg:pt-10">
    <header><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-[#65dacc]">Gamdir / Operations</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Analytics</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">A read-only snapshot of recorded accounts, queues, catalog rows, and payout activity. No rates or trends are inferred when the database does not provide them.</p></header>
    {unavailable && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm leading-6 text-rose-100">Some counts are unavailable. A dash means the query failed or the source is not available; it does not mean zero.</p>}
    <section aria-label="Recorded metrics" className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat label="Total users" value={metrics ? String(metrics.total_users) : "—"} detail="Registered accounts from the admin metrics function"/><Stat label="Tasks completed" value={metrics ? String(metrics.total_tasks_completed) : "—"} detail="Approved or completed submissions"/><Stat label="Active payout requests" value={metrics ? String(metrics.pending_payouts) : "—"} detail="Pending or approved payout rows"/><Stat label="Total paid out" value={metrics ? formatUsd(metrics.total_paid_out_usd) : "—"} detail="Paid payout amounts recorded by the metrics function"/></section>
    <section className="mt-8 grid gap-4 lg:grid-cols-2"><article className={`${card} p-5`}><h2 className="text-sm font-semibold text-white">Queue workload</h2><p className="mt-2 text-xs leading-5 text-slate-500">Current rows requiring attention, using the same statuses as the overview.</p><div className="mt-4"><CountRow label="Verification reviews" value={documentsResult.error ? null : documentsResult.count ?? 0} detail="Documents with pending status"/><CountRow label="Assessment reviews" value={assessmentsResult.error ? null : assessmentsResult.count ?? 0} detail="Pending review or pending admin review"/><CountRow label="Payout requests" value={payoutsResult.error ? null : payoutsResult.count ?? 0} detail="Pending or approved"/></div></article><article className={`${card} p-5`}><h2 className="text-sm font-semibold text-white">Catalog and account footprint</h2><p className="mt-2 text-xs leading-5 text-slate-500">Counts are direct database rows, not projections or fabricated estimates.</p><div className="mt-4"><CountRow label="Registered accounts" value={usersResult.error ? null : usersResult.count ?? 0} detail="All account rows"/><CountRow label="Open tasks" value={tasksResult.error ? null : tasksResult.count ?? 0} detail="Tasks currently marked open"/><CountRow label="Paid payout events" value={paidEventsResult.error ? null : paidEventsResult.count ?? 0} detail="Existing payout event rows with paid type"/></div></article></section>
    <p className="mt-12 border-t border-white/[.07] pt-5 text-[10px] text-slate-600">Read-only analytics · Counts reflect recorded rows only · Admin {userId.slice(0, 8)}…</p>
  </div></div></main>;
}
