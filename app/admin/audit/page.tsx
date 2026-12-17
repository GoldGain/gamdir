import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Admin audit log", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;
const card = "rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70";
type Search = { page?: string };
type AuditRecord = { id: string; kind: string; createdAt: string; actor: string | null; target: string | null; state: string; detail: string; note?: string | null };
function pageIndex(value?: string) { const parsed = Number.parseInt(value ?? "0", 10); return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 20_000)) : 0; }
function date(value: string) { return new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }); }
function Pager({ page, total }: { page: number; total: number }) { const pages = Math.ceil(total / PAGE_SIZE); if (pages <= 1) return null; return <nav aria-label="Audit log pages" className="mt-5 flex items-center justify-between gap-4 text-xs text-slate-400"><a aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin/audit?page=${Math.max(0, page - 1)}`}>← Previous</a><span>Page {page + 1} of {pages} · {total} total</span><a aria-disabled={page + 1 >= pages} className={page + 1 >= pages ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin/audit?page=${Math.min(pages - 1, page + 1)}`}>Next →</a></nav>; }
function Badge({ children }: { children: React.ReactNode }) { return <span className="inline-flex whitespace-nowrap rounded-full border border-white/10 bg-white/[.03] px-2.5 py-1 text-[10px] font-medium text-slate-300">{children}</span>; }
function Record({ item, emails }: { item: AuditRecord; emails: Map<string, string> }) { const actor = item.actor ? emails.get(item.actor) ?? item.actor : "System / unavailable"; const target = item.target ? emails.get(item.target) ?? item.target : "—"; return <article className="border-t border-white/[.06] px-5 py-5 first:border-t-0"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex flex-wrap items-center gap-2"><Badge>{item.kind}</Badge><span className="text-sm font-medium text-white">{item.state}</span></div><p className="mt-2 text-[11px] text-slate-500">{date(item.createdAt)} · record {item.id.slice(0, 8)}</p></div></div><dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2"><div><dt className="text-[10px] uppercase tracking-[.12em] text-slate-500">Actor</dt><dd className="mt-1 break-all text-slate-300">{actor}</dd></div><div><dt className="text-[10px] uppercase tracking-[.12em] text-slate-500">Target</dt><dd className="mt-1 break-all text-slate-300">{target}</dd></div></dl><p className="mt-3 text-xs leading-5 text-slate-400">{item.detail}</p>{item.note && <p className="mt-2 rounded-lg border border-white/[.06] bg-[#0a1421] px-3 py-2 text-xs leading-5 text-slate-500">Note: {item.note}</p>}</article>; }
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const page = pageIndex((await searchParams).page); const from = page * PAGE_SIZE; const to = from + PAGE_SIZE - 1; const db = adminDb();
  const [accountResult, assessmentResult, verificationResult, payoutResult, interviewResult] = await Promise.all([
    db.from("gamdir_account_status_events").select("id,target_user_id,actor_user_id,previous_status,new_status,note,created_at", { count: "exact" }).order("created_at", { ascending: false }).range(from, to),
    db.from("gamdir_assessment_reviews").select("id,attempt_id,reviewer_id,decision,note,created_at", { count: "exact" }).order("created_at", { ascending: false }).range(from, to),
    db.from("gamdir_verifications").select("id,user_id,reviewed_by,status,reviewer_note,reviewed_at", { count: "exact" }).not("reviewed_at", "is", null).order("reviewed_at", { ascending: false }).range(from, to),
    db.from("gamdir_payout_events").select("id,payout_id,user_id,actor_user_id,event_type,status_from,status_to,amount_usd,provider_reference,note,created_at", { count: "exact" }).order("created_at", { ascending: false }).range(from, to),
    db.from("gamdir_interview_review_events").select("id,interview_id,user_id,admin_id,previous_status,decision,score,note,created_at", { count: "exact" }).order("created_at", { ascending: false }).range(from, to),
  ]);
  const attemptIds = [...new Set<string>((assessmentResult.data ?? []).map((row) => row.attempt_id).filter((id): id is string => Boolean(id)))];
  const attemptsResult = attemptIds.length ? await db.from("gamdir_assessment_attempts").select("id,user_id").in("id", attemptIds).limit(1000) : { data: [], error: null };
  const attemptUsers = new Map((attemptsResult.data ?? []).map((row) => [row.id, row.user_id]));
  const ids = [...new Set<string>([
    ...(accountResult.data ?? []).flatMap((row) => [row.target_user_id, row.actor_user_id]),
    ...(assessmentResult.data ?? []).flatMap((row) => [row.reviewer_id, attemptUsers.get(row.attempt_id)]),
    ...(verificationResult.data ?? []).flatMap((row) => [row.user_id, row.reviewed_by]),
    ...(payoutResult.data ?? []).flatMap((row) => [row.user_id, row.actor_user_id]),
    ...(interviewResult.data ?? []).flatMap((row) => [row.user_id, row.admin_id]),
  ].filter((id): id is string => Boolean(id)))];
  const accountsResult = ids.length ? await db.from("gamdir_accounts").select("id,email").in("id", ids).limit(1000) : { data: [], error: null };
  const emails = new Map((accountsResult.data ?? []).map((row) => [row.id, row.email]));
  const records: AuditRecord[] = [
    ...(accountResult.data ?? []).map((row) => ({ id: row.id, kind: "Account status", createdAt: row.created_at, actor: row.actor_user_id, target: row.target_user_id, state: `${row.previous_status} → ${row.new_status}`, detail: "Account access status changed through the audited admin operation.", note: row.note })),
    ...(assessmentResult.data ?? []).map((row) => ({ id: row.id, kind: "Assessment review", createdAt: row.created_at, actor: row.reviewer_id, target: attemptUsers.get(row.attempt_id) ?? null, state: row.decision, detail: `Attempt ${row.attempt_id.slice(0, 8)} reviewed by an authorized administrator.`, note: row.note })),
    ...(verificationResult.data ?? []).map((row) => ({ id: row.id, kind: "Verification review", createdAt: row.reviewed_at as string, actor: row.reviewed_by, target: row.user_id, state: row.status, detail: "Document verification record reviewed by an authorized administrator.", note: row.reviewer_note })),
    ...(payoutResult.data ?? []).map((row) => ({ id: row.id, kind: "Payout event", createdAt: row.created_at, actor: row.actor_user_id, target: row.user_id, state: row.status_to, detail: `Payout ${row.payout_id.slice(0, 8)} · ${row.event_type} · amount ${row.amount_usd}.${row.provider_reference ? " Transfer reference recorded." : ""}`, note: row.note })),
    ...(interviewResult.data ?? []).map((row) => ({ id: row.id, kind: "Interview review", createdAt: row.created_at, actor: row.admin_id, target: row.user_id, state: `${row.previous_status} → ${row.decision}`, detail: `Interview ${row.interview_id.slice(0, 8)} · score ${row.score ?? "unavailable"}/100 · ${row.decision === "approved" ? "Manually approved; document upload unlocked through the normal interview gate." : "Attempt permanently rejected."} Admin ID: ${row.admin_id}.`, note: row.note })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const errors = [accountResult, assessmentResult, verificationResult, payoutResult, interviewResult, attemptsResult, accountsResult].filter((result) => result.error);
  const total = (accountResult.count ?? 0) + (assessmentResult.count ?? 0) + (verificationResult.count ?? 0) + (payoutResult.count ?? 0) + (interviewResult.count ?? 0);
  return <div className="space-y-8"><PageHeader eyebrow="Controls / Audit" title="Audit log" description="Read-only records for account status changes, assessment reviews, verification reviews, manual interview decisions, and payout events. Actor and target identifiers remain explicit without exposing payout destination details." />{errors.length > 0 && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm leading-6 text-rose-100">One or more audit sources could not be loaded. Visible records are partial; an empty list is not proof that no events exist.</p>}<section className={`${card} mt-8 overflow-hidden`} aria-label="Audit records">{records.length === 0 ? <p className="px-5 py-12 text-center text-sm text-slate-500">No audit records are available on this page.</p> : records.map((item) => <Record key={`${item.kind}-${item.id}`} item={item} emails={emails}/>)}</section><Pager page={page} total={total}/><p className="mt-12 border-t border-white/[.07] pt-5 text-[10px] text-slate-600">Read-only audit view · Admin {userId.slice(0, 8)}… · {total} source rows reported</p></div>;
}
