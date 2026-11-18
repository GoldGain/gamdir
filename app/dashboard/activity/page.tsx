import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { WorkerWorkspace, WorkerRail, StatusPill, formatDate } from "@/components/worker-workspace";

export const metadata: Metadata = { title: "Activity", robots: { index: false, follow: false } };
export default async function ActivityPage() {
  const userId = await currentUserId(); if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, docsResult, attemptsResult, payoutsResult, payoutEventsResult, qualification] = await Promise.all([
    db.from("gamdir_profiles").select("email,role,tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_verifications").select("id,status,submitted_at,reviewed_at").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(10),
    db.from("gamdir_assessment_attempts").select("id,score,passed,review_status,submitted_at,reviewed_at").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(10),
    db.from("gamdir_payouts").select("id,amount_usd,status,created_at,paid_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(10),
    db.from("gamdir_payout_events").select("id,event_type,status_to,amount_usd,created_at,payout_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(10),
    (async () => { try { const r = await db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }); return { qualified: !r.error && r.data === true, unavailable: Boolean(r.error) }; } catch { return { qualified: false, unavailable: true }; } })(),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const profile = profileResult.data;
  type Event = { id: string; date: string; title: string; detail: string; tone: "good" | "warn" | "neutral" };
  const events: Event[] = [];
  for (const row of docsResult.data ?? []) events.push({ id: `doc-${row.id}`, date: row.reviewed_at ?? row.submitted_at, title: `Documents ${row.status ?? "recorded"}`, detail: row.status === "approved" ? "Document review approved." : row.status === "rejected" ? "Document review was not approved." : "Certificate and resume are awaiting review.", tone: row.status === "approved" ? "good" : row.status === "rejected" ? "warn" : "neutral" });
  for (const row of attemptsResult.data ?? []) events.push({ id: `attempt-${row.id}`, date: row.reviewed_at ?? row.submitted_at, title: `Assessment ${row.review_status ?? "recorded"}`, detail: `${row.score ?? "—"}/10${row.passed ? " · passing score" : ""}${row.review_status === "pending_admin_review" ? " · awaiting administrator review" : ""}`, tone: row.review_status === "approved" ? "good" : row.review_status === "rejected" || row.passed === false ? "warn" : "neutral" });
  for (const row of payoutEventsResult.data ?? []) events.push({ id: `payout-event-${row.id}`, date: row.created_at, title: `Payout ${row.event_type}`, detail: `$${Number(row.amount_usd).toFixed(2)} · status ${row.status_to}`, tone: row.status_to === "paid" ? "good" : row.status_to === "rejected" ? "warn" : "neutral" });
  if (!payoutEventsResult.data?.length) for (const row of payoutsResult.data ?? []) events.push({ id: `payout-${row.id}`, date: row.paid_at ?? row.created_at, title: `Payout ${row.status}`, detail: `$${Number(row.amount_usd).toFixed(2)}`, tone: row.status === "paid" ? "good" : row.status === "rejected" ? "warn" : "neutral" });
  events.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return <WorkerWorkspace active="activity" email={profile.email} isAdmin={profile.role === "admin"} eyebrow="Activity" title="A clear record of your progress." description="Review qualification and payout events recorded for this account. This timeline does not represent task work, client activity, reviews, or earnings that are not present in Gamdir records."><div className="mt-8 grid gap-5 lg:grid-cols-[1fr_280px]"><section className="rounded-2xl border border-white/[.08] bg-[#101c2a] p-6 sm:p-8"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#7edfcf]">Recorded events</p><h2 className="mt-2 text-xl font-semibold">Recent activity</h2></div><StatusPill tone={qualification.unavailable ? "warn" : qualification.qualified ? "good" : "neutral"}>{qualification.unavailable ? "Status unavailable" : qualification.qualified ? "Qualified" : "In progress"}</StatusPill></div>{events.length ? <ol className="mt-7 space-y-1">{events.slice(0, 20).map((event) => <li key={event.id} className="flex gap-4 border-l border-white/10 pb-6 pl-5 last:pb-0"><span aria-hidden="true" className={`-ml-[25px] mt-1 h-2.5 w-2.5 rounded-full ring-4 ring-[#101c2a] ${event.tone === "good" ? "bg-[#5be0cd]" : event.tone === "warn" ? "bg-amber-300" : "bg-slate-500"}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-medium text-white">{event.title}</p><time className="text-[11px] text-slate-500">{formatDate(event.date)}</time></div><p className="mt-1 text-xs leading-5 text-slate-400">{event.detail}</p></div></li>)}</ol> : <p className="mt-8 rounded-xl border border-white/10 bg-[#0b1523] p-5 text-sm leading-6 text-slate-400">No qualification or payout events are recorded for this account yet.</p>}</section><WorkerRail qualification={qualification} nextHref={qualification.qualified ? "/dashboard#marketplace" : "/dashboard/verify"} nextLabel={qualification.qualified ? "Open marketplace" : "Continue qualification"} /></div></WorkerWorkspace>;
}
