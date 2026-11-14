import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { reviewAssessmentAttempt, reviewCertificate, updatePayoutStatus } from "./actions";

export const metadata: Metadata = { title: "Admin review", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
const PAGE_SIZE = 50;

function pageIndex(value?: string) {
  const parsed = Number.parseInt(value ?? "0", 10);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 100_000)) : 0;
}

function Pager({ param, page, total, label }: { param: string; page: number; total: number; label: string }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return null;
  return <nav aria-label={`${label} pages`} className="mt-4 flex items-center justify-between border-t border-white/[.07] pt-4 text-xs text-slate-400"><Link aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin?${param}=${Math.max(0, page - 1)}`}>← Previous</Link><span>Page {page + 1} of {pages} · {total} total</span><Link aria-disabled={page + 1 >= pages} className={page + 1 >= pages ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin?${param}=${Math.min(pages - 1, page + 1)}`}>Next →</Link></nav>;
}

function AttemptSummary({ attempt, email }: { attempt: { id: string; score: number; passed: boolean; answers: unknown; submitted_at: string; review_status: string; reviewer_note: string | null; reviewed_by: string | null; reviewed_at: string | null; user_id: string }; email: string }) {
  return <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{email}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(attempt.submitted_at).toLocaleString()} · attempt {attempt.id.slice(0, 8)}</p></div><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1 text-[10px] uppercase tracking-[.12em] ${attempt.passed ? "bg-[#26d6c2]/10 text-[#8ee9dc]" : "bg-amber-300/10 text-amber-100"}`}>{attempt.score}/10 · {attempt.passed ? "passed" : "failed"}</span><span className="rounded-full border border-white/10 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-slate-400">{attempt.review_status.replaceAll("_", " ")}</span></div></div><details className="mt-4"><summary className="cursor-pointer text-xs text-[#7eb6ff]">Review submitted questions and answers</summary><pre className="mt-3 overflow-x-auto rounded-xl bg-[#0b1523] p-4 text-[11px] leading-5 text-slate-300">{JSON.stringify(attempt.answers, null, 2)}</pre></details>{attempt.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">Reviewer note: {attempt.reviewer_note}</p>}{attempt.reviewed_at && <p className="mt-3 text-[10px] text-slate-500">Reviewed {new Date(attempt.reviewed_at).toLocaleString()} by {attempt.reviewed_by ?? "authorized admin"}</p>}</article>;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string; pending_page?: string; assessment_page?: string; verification_page?: string; payout_page?: string }> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const pendingPage = pageIndex(params.pending_page);
  const assessmentPage = pageIndex(params.assessment_page);
  const verificationPage = pageIndex(params.verification_page);
  const payoutPage = pageIndex(params.payout_page);
  const db = adminDb();
  const [pendingResult, attemptHistoryResult, verificationResult, payoutResult] = await Promise.all([
    db.from("gamdir_assessment_attempts").select("id,user_id,score,passed,answers,question_ids,submitted_at,cooldown_until,review_status,reviewer_note,reviewed_by,reviewed_at", { count: "exact" }).eq("review_status", "pending_review").order("submitted_at", { ascending: true }).range(pendingPage * PAGE_SIZE, pendingPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_assessment_attempts").select("id,user_id,score,passed,answers,question_ids,submitted_at,cooldown_until,review_status,reviewer_note,reviewed_by,reviewed_at", { count: "exact" }).neq("review_status", "pending_review").order("submitted_at", { ascending: false }).range(assessmentPage * PAGE_SIZE, assessmentPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_verifications").select("id,user_id,certificate_id,issuer,holder_name,holder_attested,evidence_url,status,reviewer_note,submitted_at,reviewed_by,reviewed_at", { count: "exact" }).eq("status", "pending").order("submitted_at", { ascending: true }).range(verificationPage * PAGE_SIZE, verificationPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_payouts").select("id,user_id,amount_usd,status,provider_reference,created_at,paid_at,reviewer_note,reviewed_by,reviewed_at", { count: "exact" }).in("status", ["pending", "approved"]).order("created_at", { ascending: true }).range(payoutPage * PAGE_SIZE, payoutPage * PAGE_SIZE + PAGE_SIZE - 1),
  ]);
  const pendingAttempts = pendingResult.data ?? [];
  const history = attemptHistoryResult.data ?? [];
  const verifications = verificationResult.data ?? [];
  const payouts = payoutResult.data ?? [];
  const rows = [...pendingAttempts, ...history, ...verifications, ...payouts];
  const ids = [...new Set(rows.flatMap((row) => [row.user_id, "reviewed_by" in row ? row.reviewed_by : null]).filter((id): id is string => Boolean(id)))];
  const accountsResult = ids.length ? await db.from("gamdir_accounts").select("id,email").in("id", ids).limit(1000) : { data: [], error: null };
  const emails = new Map((accountsResult.data ?? []).map((account) => [account.id, account.email]));
  const loadError = pendingResult.error || attemptHistoryResult.error || verificationResult.error || payoutResult.error || accountsResult.error;
  const { error, updated } = params;
  const errorCopy: Record<string, string> = {
    identity_source: "Certificate approval requires an independent identity-source note and explicit holder-match confirmation. Leave cases pending if identity cannot be verified.",
    review_note: "A substantive certificate-rejection note is required.",
    assessment_note: "Add a review note of at least 12 characters and choose approve or reject.",
    assessment_review: "The assessment decision could not be completed. Refresh and check its current status.",
    review: "The certificate decision could not be completed. Check whether it is still pending.",
    stale: "This record is no longer awaiting review. Refresh the queue.",
    transition: "That payout-record status transition is not allowed.",
    reference: "A transfer reference is required to record an already-completed payment.",
    save: "The record could not be saved. Refresh and check the current status.",
    invalid: "The submitted operation was incomplete or invalid.",
  };

  return (
    <main className="min-h-screen bg-[#080e17] text-white">
      <header className="border-b border-white/[.07] bg-[#0a111c]"><div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8"><Link href="/dashboard" className="text-sm font-semibold">gamdir <span className="font-mono text-[9px] uppercase tracking-[.14em] text-[#26d6c2]">admin</span></Link><span className="text-xs text-slate-500">Restricted review console</span></div></header>
      <div className="mx-auto max-w-7xl px-5 py-9 sm:px-8">
        <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Operations / Admin</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Review and payout records</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">Only authorized admin profiles can access this page. Certificate approval requires an issuer check and independent holder identity evidence. Assessment passes remain locked until an admin records a decision and audit note. Payout rows must come from trusted finance reconciliation after verified work; no task/submission ledger or payout intake is active. This console cannot move funds—“Paid” records a transfer already completed.</p>
        {error && <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{errorCopy[error] ?? "The operation was not completed. Refresh the record and check its status."}</p>}
        {updated && <p className="mt-5 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">Record updated.</p>}
        {loadError && <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">One or more queues could not be loaded. Empty results below are not reliable until the database error is fixed.</p>}

        <section className="mt-10">
          <div className="flex items-end justify-between border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Qualification</p><h2 className="mt-1 text-xl font-semibold">Passing attempts awaiting approval</h2></div><span className="font-mono text-xs text-slate-500">{pendingResult.count ?? pendingAttempts.length} pending</span></div>
          {!pendingResult.error && !pendingAttempts.length ? <p className="py-6 text-sm text-slate-500">No passing assessment attempts are awaiting a decision.</p> : <div className="mt-4 space-y-3">{pendingAttempts.map((attempt) => <article key={attempt.id} className="rounded-2xl border border-[#26d6c2]/20 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{emails.get(attempt.user_id) ?? attempt.user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(attempt.submitted_at).toLocaleString()} · attempt {attempt.id.slice(0, 8)} · challenge {attempt.question_ids?.length ?? 0} questions</p></div><span className="rounded-full bg-[#26d6c2]/10 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-[#8ee9dc]">{attempt.score}/10 · pending admin</span></div><details className="mt-4"><summary className="cursor-pointer text-xs text-[#7eb6ff]">Review submitted questions and answers</summary><pre className="mt-3 overflow-x-auto rounded-xl bg-[#0b1523] p-4 text-[11px] leading-5 text-slate-300">{JSON.stringify(attempt.answers, null, 2)}</pre></details><form action={reviewAssessmentAttempt} className="mt-4 space-y-3 rounded-xl border border-white/10 bg-[#0b1523] p-4"><input type="hidden" name="attempt_id" value={attempt.id} /><label className="block text-[11px] text-slate-400">Decision note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Record the quality rationale for this decision." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#101b2b] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><div className="flex flex-wrap gap-2"><button name="decision" value="approved" className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Approve and unlock</button><button name="decision" value="rejected" className="rounded-full border border-rose-300/25 px-4 py-2 text-xs text-rose-100 hover:bg-rose-300/10">Reject attempt</button></div></form></article>)}</div>}
          <Pager param="pending_page" page={pendingPage} total={pendingResult.count ?? pendingAttempts.length} label="Pending assessments" />
        </section>

        <section className="mt-12">
          <div className="flex items-end justify-between border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-slate-400">Audit history</p><h2 className="mt-1 text-xl font-semibold">Previous assessment attempts</h2></div><span className="font-mono text-xs text-slate-500">{attemptHistoryResult.count ?? history.length} total</span></div>
          {!attemptHistoryResult.error && !history.length ? <p className="py-6 text-sm text-slate-500">No prior assessment decisions or failures are recorded.</p> : <div className="mt-4 space-y-3">{history.map((attempt) => <AttemptSummary key={attempt.id} attempt={attempt} email={emails.get(attempt.user_id) ?? attempt.user_id} />)}</div>}
          <Pager param="assessment_page" page={assessmentPage} total={attemptHistoryResult.count ?? history.length} label="Assessment history" />
        </section>

        <section className="mt-12">
          <div className="flex items-end justify-between border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">External credentials</p><h2 className="mt-1 text-xl font-semibold">Pending certificate review</h2></div><span className="font-mono text-xs text-slate-500">{verificationResult.count ?? verifications.length} pending</span></div>
          {!verificationResult.error && !verifications.length ? <p className="py-6 text-sm text-slate-500">No pending certificate submissions are recorded.</p> : <div className="mt-4 space-y-3">{verifications.map((item) => <article key={item.id} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{item.issuer || "Unknown issuer"} · {item.certificate_id}</p><p className="mt-1 text-xs text-slate-400">Credential holder: {item.holder_name || "Not supplied"} · ownership attestation: {item.holder_attested ? "recorded" : "missing"}</p><p className="mt-1 text-xs text-slate-500">Applicant: {emails.get(item.user_id) ?? item.user_id} · {new Date(item.submitted_at).toLocaleString()}</p>{item.evidence_url?.startsWith("https://") && <a href={item.evidence_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-block text-xs text-[#7eb6ff] underline">Open public issuer evidence ↗</a>}</div><span className="rounded-full border border-amber-200/20 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-amber-100">pending</span></div>{item.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">{item.reviewer_note}</p>}<div className="mt-4 grid gap-3 lg:grid-cols-2"><form action={reviewCertificate} className="space-y-3 rounded-xl border border-[#26d6c2]/15 bg-[#26d6c2]/[.03] p-4"><input type="hidden" name="verification_id" value={item.id} /><input type="hidden" name="decision" value="approved" /><label className="block text-[11px] text-slate-400">Independent identity source<textarea name="reviewer_note" minLength={30} maxLength={600} required placeholder="Start with “Identity source:” and explain the independent evidence." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><label className="flex items-start gap-2 text-[11px] leading-5 text-slate-300"><input type="checkbox" name="holder_confirmed" required className="mt-1 accent-[#26d6c2]" /><span>I independently verified the issuer and matched the holder to this applicant using evidence beyond the applicant-entered name.</span></label><button className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Approve and unlock</button></form><form action={reviewCertificate} className="space-y-3 rounded-xl border border-white/10 p-4"><input type="hidden" name="verification_id" value={item.id} /><input type="hidden" name="decision" value="rejected" /><label className="block text-[11px] text-slate-400">Rejection note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Explain why this credential could not be verified." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><button className="rounded-full border border-white/15 px-4 py-2 text-xs text-slate-300 hover:border-rose-300/40">Reject submission</button></form></div></article>)}</div>}
          <Pager param="verification_page" page={verificationPage} total={verificationResult.count ?? verifications.length} label="Pending certificates" />
        </section>

        <section className="mt-12">
          <div className="flex items-end justify-between border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-slate-400">Manual ledger</p><h2 className="mt-1 text-xl font-semibold">Actionable payout records</h2></div><span className="font-mono text-xs text-slate-500">{payoutResult.count ?? payouts.length} active</span></div>
          <p className="mt-3 max-w-3xl text-xs leading-5 text-slate-500">No payment processor is connected. This console cannot move funds. Only records supplied by a trusted finance process after verified completed work should be reviewed here. “Paid” requires the reference for a transfer already made.</p>
          {!payoutResult.error && !payouts.length ? <p className="py-6 text-sm text-slate-500">No pending or approved payout records require action. The live task/submission ledger is not active, so there are no Gamdir earnings to request or pay.</p> : <div className="mt-4 space-y-3">{payouts.map((payout) => <article key={payout.id} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">${Number(payout.amount_usd).toFixed(2)} · {emails.get(payout.user_id) ?? payout.user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(payout.created_at).toLocaleString()} · {payout.id.slice(0, 8)}</p></div><span className="rounded-full border border-white/10 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-slate-400">{payout.status}</span></div>{payout.provider_reference && <p className="mt-3 text-xs text-slate-500">External transfer reference: {payout.provider_reference}</p>}{payout.status === "pending" && <form action={updatePayoutStatus} className="mt-4 flex flex-wrap gap-2"><input type="hidden" name="payout_id" value={payout.id} /><button name="next_status" value="approved" className="rounded-full border border-[#26d6c2]/25 px-4 py-2 text-xs text-[#8ee9dc]">Approve payout record</button><button name="next_status" value="rejected" className="rounded-full border border-white/15 px-4 py-2 text-xs text-slate-300">Reject payout record</button></form>}{payout.status === "approved" && <form action={updatePayoutStatus} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input type="hidden" name="payout_id" value={payout.id} /><input name="provider_reference" minLength={4} maxLength={200} required placeholder="Reference for transfer already made" className="rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /><input name="reviewer_note" maxLength={600} placeholder="Optional note" className="rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /><button name="next_status" value="paid" className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Record completed transfer</button></form>}{payout.reviewed_at && <p className="mt-3 text-[10px] text-slate-500">Reviewed {new Date(payout.reviewed_at).toLocaleString()} by {emails.get(payout.reviewed_by ?? "") ?? "authorized admin"}</p>}</article>)}</div>}
          <Pager param="payout_page" page={payoutPage} total={payoutResult.count ?? payouts.length} label="Payout records" />
        </section>
        <p className="mt-10 font-mono text-[9px] text-slate-600">Signed in admin id: {userId.slice(0, 8)}…</p>
      </div>
    </main>
  );
}
