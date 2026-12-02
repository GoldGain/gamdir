import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import AdminNotice from "@/app/admin/notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, fieldClass, formatDateTime } from "@/components/admin/ui";
import { reviewVoiceSession } from "./actions";

export const metadata: Metadata = { title: "Voice Conversation Review", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
type Search = { error?: string; updated?: string };
const errorCopy: Record<string,string> = { invalid: "Provide a review decision and an audit note of at least 12 characters.", expired: "The private recording has expired or was deleted; no credit was issued.", stale: "This recording is no longer pending review.", review: "The review could not be completed." };

export default async function VoiceReviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const db = adminDb();
  const [queue, health, alerts] = await Promise.all([
    db.from("gamdir_voice_sessions").select("id,host_user_id,guest_user_id,status,created_at,deadline_at,recording_delete_after,recording_deleted_at,host_connected_seconds,guest_connected_seconds")
      .eq("status", "pending_review").order("created_at", { ascending: true }).limit(50),
    db.rpc("gamdir_voice_cleanup_status", { p_admin_id: userId }),
    db.from("gamdir_voice_cleanup_alerts").select("id,alert_type,session_id,detail,created_at,resolved_at").is("resolved_at", null).order("created_at", { ascending: false }).limit(20),
  ]);
  const sessions = queue.data ?? [];
  const userIds = [...new Set(sessions.flatMap((session) => [session.host_user_id, session.guest_user_id]))];
  const accounts = userIds.length ? await db.from("gamdir_accounts").select("id,email").in("id", userIds).limit(100) : { data: [], error: null };
  const emails = new Map((accounts.data ?? []).map((account) => [account.id, account.email]));
  const status = health.data?.[0];
  return <div className="space-y-8">
    <PageHeader eyebrow="Work / Review" title="Voice Conversation Review" description="Listen to each private recording and approve both $0.25 pending credits together, or reject both. Credits are never paid before approval." />
    {params.error && <AdminNotice error message={errorCopy[params.error] ?? "The review action failed."} />}
    {params.updated && <AdminNotice error={false} message={params.updated === "approved" ? "Recording approved; both participant credits were applied exactly once." : "Recording rejected; neither participant was paid."} />}
    {(queue.error || health.error || alerts.error || accounts.error) && <ErrorBanner>Some review or cleanup information is unavailable. Do not make a decision until the recording, eligibility and ledger state load reliably.</ErrorBanner>}
    <section aria-label="Recording cleanup health" className="grid gap-3 sm:grid-cols-3">
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Cleaner status</p><p className={`mt-2 text-sm font-semibold ${status?.healthy ? "text-emerald-200" : "text-rose-200"}`}>{health.error ? "Unavailable" : status?.healthy ? "Healthy · new sessions allowed" : "Unhealthy · new sessions blocked"}</p><p className="mt-2 text-[11px] text-slate-500">Last success: {status?.last_success_at ? formatDateTime(status.last_success_at) : "No successful heartbeat"}</p></Card>
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Open alerts</p><p className="mt-2 font-mono text-2xl text-white">{status?.open_alerts ?? "—"}</p><p className="mt-2 text-[11px] text-slate-500">Room-end, Egress, and deletion failures</p></Card>
      <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Overdue recordings</p><p className="mt-2 font-mono text-2xl text-white">{status?.overdue_recordings ?? "—"}</p><p className="mt-2 text-[11px] text-slate-500">Cleanup target is one hour, best-effort only</p></Card>
    </section>
    {!status?.healthy && <p role="alert" className="rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-xs leading-5 text-rose-100">Cleanup health is not current. New voice sessions are blocked. Service outages may leave recordings past the one-hour target; retries and alerts continue when the worker is available.</p>}
    {(alerts.data?.length ?? 0) > 0 && <section><h2 className="text-sm font-semibold">Open cleanup alerts</h2><div className="mt-3 space-y-2">{alerts.data?.map((alert) => <div key={alert.id} className="rounded-lg border border-amber-200/15 bg-amber-200/[.04] p-3"><div className="flex flex-wrap justify-between gap-2"><Badge tone="amber">{alert.alert_type.replaceAll("_"," ")}</Badge><span className="font-mono text-[10px] text-slate-500">{formatDateTime(alert.created_at)}</span></div><p className="mt-2 break-words text-xs text-slate-300">{alert.detail}</p></div>)}</div></section>}
    <section>
      <h2 className="text-lg font-semibold">Pending recordings</h2>
      {!sessions.length ? <div className="mt-4"><Empty title="No recordings awaiting review">Completed eligible sessions will appear here until the one-hour best-effort retention deadline.</Empty></div> : <div className="mt-4 space-y-4">{sessions.map((session) => <article key={session.id} className="rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-3"><h3 className="font-semibold">10-minute conversation</h3><Badge tone="amber">Pending review</Badge></div><p className="mt-2 text-xs text-slate-300">Host: {emails.get(session.host_user_id) ?? session.host_user_id} · Friend: {emails.get(session.guest_user_id) ?? session.guest_user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">Session {session.id} · {formatDateTime(session.created_at)} · both connected {session.host_connected_seconds}s / {session.guest_connected_seconds}s</p></div><p className="text-right text-[10px] text-amber-200">Delete by {session.recording_delete_after ? formatDateTime(session.recording_delete_after) : "deadline unavailable"}</p></div>
        {session.recording_deleted_at ? <p className="mt-4 text-xs text-rose-200">Recording already deleted; this session cannot be paid.</p> : <audio controls preload="none" className="mt-4 w-full" src={`/api/voice/sessions/${session.id}/recording`}>Your browser cannot play this recording.</audio>}
        <form action={reviewVoiceSession} className="mt-4 space-y-3"><input type="hidden" name="session_id" value={session.id} /><label className="block text-xs text-slate-400">Decision note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Describe audio quality and the reason for approval or rejection." className={`${fieldClass} min-h-16`} /></label><div className="flex flex-wrap gap-2"><button name="decision" value="approved" disabled={Boolean(session.recording_deleted_at)} className="inline-flex items-center justify-center rounded-lg bg-teal-300 px-4 py-2.5 text-xs font-semibold text-[#04211d] disabled:cursor-not-allowed disabled:opacity-50">Approve · pay each $0.25</button><button name="decision" value="rejected" disabled={Boolean(session.recording_deleted_at)} className="inline-flex items-center justify-center rounded-lg border border-white/15 px-4 py-2.5 text-xs font-medium text-slate-300 disabled:cursor-not-allowed disabled:opacity-50">Reject · pay neither</button></div><p className="text-[10px] text-slate-500">Cleanup health blocks new sessions, but available recordings remain reviewable before their expiry. Each participant credit is transactionally applied once.</p></form>
      </article>)}</div>}
    </section>
  </div>;
}
