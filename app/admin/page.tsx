import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatUsd } from "@/lib/currency";
import { decryptPayoutDetails } from "@/lib/payout-crypto";
import { adminDb } from "@/lib/db";
import { reviewAssessmentAttempt, reviewCertificate, setAccountStatus, updatePayoutStatus } from "./actions";

export const metadata: Metadata = { title: "Admin operations", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
const PAGE_SIZE = 50;

type Metrics = { total_users: number; total_tasks_completed: number; pending_payouts: number; total_paid_out_usd: number | string };
type AdminUser = { user_id: string; email: string; display_name: string | null; certificate_id: string | null; assessment_score: number | null; wallet_balance_usd: number | string; status: string; role: string | null; created_at: string; ban_reason: string | null };
type Payout = { id: string; user_id: string; amount_usd: number | string; status: string; provider_reference: string | null; created_at: string; paid_at: string | null; reviewer_note: string | null; reviewed_by: string | null; reviewed_at: string | null; payout_method_type_snapshot: string | null; payout_method_details_snapshot: unknown; request_origin: string };

function pageIndex(value?: string) {
  const parsed = Number.parseInt(value ?? "0", 10);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 100_000)) : 0;
}

function Pager({ param, page, total, label, anchor }: { param: string; page: number; total: number; label: string; anchor: string }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return null;
  return <nav aria-label={`${label} pages`} className="mt-4 flex items-center justify-between border-t border-white/[.07] pt-4 text-xs text-slate-400"><Link aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin?${param}=${Math.max(0, page - 1)}#${anchor}`}>← Previous</Link><span>Page {page + 1} of {pages} · {total} total</span><Link aria-disabled={page + 1 >= pages} className={page + 1 >= pages ? "pointer-events-none opacity-30" : "hover:text-white"} href={`/admin?${param}=${Math.min(pages - 1, page + 1)}#${anchor}`}>Next →</Link></nav>;
}

function AttemptSummary({ attempt, email }: { attempt: { id: string; score: number; passed: boolean; answers: unknown; submitted_at: string; review_status: string; reviewer_note: string | null; reviewed_by: string | null; reviewed_at: string | null; user_id: string }; email: string }) {
  return <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{email}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(attempt.submitted_at).toLocaleString()} · attempt {attempt.id.slice(0, 8)}</p></div><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1 text-[10px] uppercase tracking-[.12em] ${attempt.passed ? "bg-[#26d6c2]/10 text-[#8ee9dc]" : "bg-amber-300/10 text-amber-100"}`}>{attempt.score}/10 · {attempt.passed ? "passed" : "failed"}</span><span className="rounded-full border border-white/10 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-slate-400">{attempt.review_status.replaceAll("_", " ")}</span></div></div><details className="mt-4"><summary className="cursor-pointer text-xs text-[#7eb6ff]">Review submitted questions and answers</summary><pre className="mt-3 overflow-x-auto rounded-xl bg-[#0b1523] p-4 text-[11px] leading-5 text-slate-300">{JSON.stringify(attempt.answers, null, 2)}</pre></details>{attempt.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">Reviewer note: {attempt.reviewer_note}</p>}{attempt.reviewed_at && <p className="mt-3 text-[10px] text-slate-500">Reviewed {new Date(attempt.reviewed_at).toLocaleString()} by {attempt.reviewed_by ?? "authorized admin"}</p>}</article>;
}

function PayoutDestination({ method, details, unavailable }: { method: string | null; details: Record<string, string> | null; unavailable: boolean }) {
  if (!method) return <p className="mt-4 rounded-xl border border-white/10 bg-[#0b1523] p-4 text-xs leading-5 text-slate-400">This is a legacy finance record without a saved destination snapshot. Verify the destination through the trusted finance process before transfer.</p>;
  if (unavailable || !details) return <p className="mt-4 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-xs leading-5 text-amber-50">Encrypted destination details could not be opened. Do not approve or send funds until the payout encryption key is restored.</p>;
  const fields: Record<string, string> = method === "Wise"
    ? { wise_email: "Wise email", full_name: "Account holder" }
    : method === "Bank"
      ? { bank_name: "Bank", account_number: "Account number", account_name: "Account holder", branch_swift: "Branch / SWIFT" }
      : { airtm_email: "Airtm email" };
  return <dl className="mt-4 grid gap-3 rounded-xl border border-white/10 bg-[#0b1523] p-4 sm:grid-cols-2">{Object.entries(fields).map(([key, label]) => <div key={key} className="min-w-0"><dt className="text-[10px] uppercase tracking-[.12em] text-slate-500">{label}</dt><dd className="mt-1 break-all text-xs text-slate-200">{details[key] || "Not supplied"}</dd></div>)}</dl>;
}

function UserRow({ user }: { user: AdminUser }) {
  const isAdmin = user.role === "admin";
  const nextStatus = user.status === "banned" ? "active" : "banned";
  return <tr className="border-t border-white/[.07] align-top">
    <td className="min-w-40 px-4 py-4"><p className="text-sm text-white">{user.display_name || <span className="text-slate-500">Not provided</span>}</p><p className="mt-1 text-[10px] text-slate-500">Joined {new Date(user.created_at).toLocaleDateString()}{isAdmin ? " · Admin" : ""}</p></td>
    <td className="min-w-52 break-all px-4 py-4 text-xs text-slate-300">{user.email}</td>
    <td className="min-w-36 px-4 py-4 font-mono text-[10px] text-slate-400">{user.certificate_id || "—"}</td>
    <td className="px-4 py-4 text-sm text-slate-300">{user.assessment_score == null ? "—" : `${user.assessment_score}/10`}</td>
    <td className="whitespace-nowrap px-4 py-4 font-mono text-sm text-slate-200">{formatUsd(user.wallet_balance_usd)}</td>
    <td className="min-w-32 px-4 py-4"><span className={`inline-flex rounded-full px-3 py-1 text-[10px] uppercase tracking-[.12em] ${user.status === "banned" ? "bg-rose-300/10 text-rose-100" : "bg-[#26d6c2]/10 text-[#8ee9dc]"}`}>{user.status}</span>{user.ban_reason && <p className="mt-2 max-w-48 text-[10px] leading-4 text-slate-500">Reason: {user.ban_reason}</p>}</td>
    <td className="min-w-64 px-4 py-4">{isAdmin ? <span className="text-[11px] text-slate-500">Protected administrator account</span> : <form action={setAccountStatus} className="space-y-2"><input type="hidden" name="user_id" value={user.user_id} /><label className="sr-only" htmlFor={`status-note-${user.user_id}`}>{user.status === "banned" ? "Reason for reinstating" : "Reason for ban"} for {user.email}</label><textarea id={`status-note-${user.user_id}`} name="reviewer_note" minLength={12} maxLength={600} required rows={2} placeholder={user.status === "banned" ? "Reason for reinstatement" : "Document the reason for this action"} className="w-full rounded-lg border border-white/10 bg-[#0b1523] px-3 py-2 text-[10px] text-white outline-none focus:border-[#4f8cff]" /><button name="next_status" value={nextStatus} className={`rounded-full px-3.5 py-2 text-[10px] font-semibold ${nextStatus === "banned" ? "border border-rose-300/25 text-rose-100 hover:bg-rose-300/10" : "bg-[#26d6c2] text-[#07120f] hover:bg-[#64e7d6]"}`}>{nextStatus === "banned" ? "Ban user" : "Reinstate account"}</button></form>}</td>
  </tr>;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string; users_page?: string; pending_page?: string; assessment_page?: string; verification_page?: string; payout_page?: string }> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const usersPage = pageIndex(params.users_page);
  const pendingPage = pageIndex(params.pending_page);
  const assessmentPage = pageIndex(params.assessment_page);
  const verificationPage = pageIndex(params.verification_page);
  const payoutPage = pageIndex(params.payout_page);
  const db = adminDb();
  const [metricsResult, usersResult, pendingResult, attemptHistoryResult, verificationResult, payoutResult] = await Promise.all([
    db.rpc("get_gamdir_admin_metrics", { p_admin_id: userId }),
    db.rpc("get_gamdir_admin_users", { p_admin_id: userId, p_offset: usersPage * PAGE_SIZE, p_limit: PAGE_SIZE }),
    db.from("gamdir_assessment_attempts").select("id,user_id,score,passed,answers,question_ids,submitted_at,cooldown_until,review_status,reviewer_note,reviewed_by,reviewed_at", { count: "exact" }).eq("review_status", "pending_review").order("submitted_at", { ascending: true }).range(pendingPage * PAGE_SIZE, pendingPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_assessment_attempts").select("id,user_id,score,passed,answers,question_ids,submitted_at,cooldown_until,review_status,reviewer_note,reviewed_by,reviewed_at", { count: "exact" }).neq("review_status", "pending_review").order("submitted_at", { ascending: false }).range(assessmentPage * PAGE_SIZE, assessmentPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_verifications").select("id,user_id,certificate_id,issuer,holder_name,holder_attested,evidence_url,status,reviewer_note,submitted_at,reviewed_by,reviewed_at", { count: "exact" }).eq("status", "pending").order("submitted_at", { ascending: true }).range(verificationPage * PAGE_SIZE, verificationPage * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_payouts").select("id,user_id,amount_usd,status,provider_reference,created_at,paid_at,reviewer_note,reviewed_by,reviewed_at,payout_method_type_snapshot,payout_method_details_snapshot,request_origin", { count: "exact" }).in("status", ["pending", "approved"]).order("created_at", { ascending: true }).range(payoutPage * PAGE_SIZE, payoutPage * PAGE_SIZE + PAGE_SIZE - 1),
  ]);
  const metrics = ((metricsResult.data ?? []) as Metrics[])[0] ?? null;
  const adminUsers = (usersResult.data ?? []) as AdminUser[];
  const pendingAttempts = pendingResult.data ?? [];
  const history = attemptHistoryResult.data ?? [];
  const verifications = verificationResult.data ?? [];
  const payouts = (payoutResult.data ?? []) as Payout[];
  const ids = [...new Set<string>([
    ...pendingAttempts.flatMap((row) => [row.user_id, row.reviewed_by]),
    ...history.flatMap((row) => [row.user_id, row.reviewed_by]),
    ...verifications.flatMap((row) => [row.user_id, row.reviewed_by]),
    ...payouts.flatMap((row) => [row.user_id, row.reviewed_by]),
  ].filter((id): id is string => Boolean(id)))];
  const accountsResult = ids.length ? await db.from("gamdir_accounts").select("id,email").in("id", ids).limit(1000) : { data: [], error: null };
  const emails = new Map((accountsResult.data ?? []).map((account) => [account.id, account.email]));
  const payoutViews = payouts.map((payout) => {
    if (!payout.payout_method_details_snapshot) return { ...payout, details: null as Record<string, string> | null, detailsUnavailable: false };
    try {
      return { ...payout, details: decryptPayoutDetails(payout.payout_method_details_snapshot), detailsUnavailable: false };
    } catch {
      return { ...payout, details: null as Record<string, string> | null, detailsUnavailable: true };
    }
  });
  const loadError = metricsResult.error || usersResult.error || pendingResult.error || attemptHistoryResult.error || verificationResult.error || payoutResult.error || accountsResult.error;
  const errorCopy: Record<string, string> = {
    identity_source: "Certificate approval requires an independent identity-source note and explicit holder-match confirmation. Leave cases pending if identity cannot be verified.",
    review_note: "A substantive certificate-rejection note is required.",
    assessment_note: "Add a review note of at least 12 characters and choose approve or reject.",
    assessment_review: "The assessment decision could not be completed. Refresh and check its current status.",
    review: "The certificate decision could not be completed. Check whether it is still pending.",
    stale: "This record or account status changed since the page loaded. Refresh before taking another action.",
    transition: "That payout status transition is not allowed.",
    reference: "A reference for the already-completed transfer is required before marking a payout paid.",
    wallet: "The account does not have enough wallet balance for this payout to be recorded as paid.",
    payout_note: "Add an audit note of at least 12 characters for this payout decision.",
    payout_save: "The payout decision could not be recorded. Refresh and check its current status.",
    account_note: "Add an account-status reason of at least 12 characters.",
    account_status: "The account status was not changed. Refresh the user row and try again.",
    protected: "Administrator accounts and your own account cannot be banned here.",
    invalid: "The submitted operation was incomplete or invalid.",
  };
  const updatedCopy: Record<string, string> = { banned: "Account banned and active sessions revoked.", unbanned: "Account reinstated. The user must sign in again.", payout: "Payout status and wallet ledger updated.", certificate: "Certificate decision recorded.", assessment: "Assessment decision recorded." };
  const totalUsers = metrics ? Number(metrics.total_users) : (adminUsers.length ? adminUsers.length : 0);

  return (
    <main className="min-h-screen bg-[#080e17] text-white">
      <header className="border-b border-white/[.07] bg-[#0a111c]"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8"><Link href="/dashboard" className="text-sm font-semibold">gamdir <span className="ml-2 font-mono text-[9px] uppercase tracking-[.14em] text-[#26d6c2]">admin</span></Link><div className="flex items-center gap-3"><span className="hidden text-xs text-slate-500 sm:inline">Restricted operations console</span><Link href="/dashboard" className="rounded-full border border-white/10 px-3 py-2 text-[11px] text-slate-300 hover:text-white">Contributor board</Link></div></div></header>
      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-11">
        <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Operations / Admin</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Control room</h1>
        <p className="mt-3 max-w-4xl text-sm leading-6 text-slate-400">Manage contributor accounts, qualification reviews, and manual payout requests. Transfers happen outside Gamdir; “Mark as paid” records a transfer already completed and atomically debits the wallet. Current sample briefs are not client work and do not create earnings.</p>
        <nav aria-label="Admin console sections" className="mt-6 flex flex-wrap gap-2 border-b border-white/10 pb-5">{[["overview", "Overview"], ["users", "Users"], ["assessments", "Assessment review"], ["certificates", "Certificate review"], ["payouts", "Payout requests"]].map(([id, label]) => <a key={id} href={`#${id}`} className="rounded-full border border-white/10 px-3.5 py-2 text-[11px] text-slate-300 hover:border-[#26d6c2]/30 hover:text-[#a4ece3]">{label}</a>)}</nav>
        {params.error && <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{errorCopy[params.error] ?? "The operation was not completed. Refresh and check the current record."}</p>}
        {params.updated && <p role="status" className="mt-5 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">{updatedCopy[params.updated] ?? "Record updated."}</p>}
        {loadError && <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">Some admin data could not be loaded reliably. Treat missing values as unavailable, not as zero or proof that no records exist.</p>}

        <section id="overview" aria-labelledby="overview-heading" className="mt-8 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Live database metrics</p><h2 id="overview-heading" className="mt-1 text-xl font-semibold">Operations overview</h2></div><p className="text-[10px] text-slate-500">Counts reflect recorded rows only</p></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[["Total users", metrics ? String(metrics.total_users) : "Unavailable", "Registered Gamdir accounts"], ["Tasks completed", metrics ? String(metrics.total_tasks_completed) : "Unavailable", "Approved/completed submissions"], ["Pending payouts", metrics ? String(metrics.pending_payouts) : "Unavailable", "Pending or approved requests"], ["Total paid out", metrics ? formatUsd(metrics.total_paid_out_usd) : "Unavailable", "Recorded paid ledger total"]].map(([label, value, description]) => <article key={label} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><p className="text-[10px] uppercase tracking-[.14em] text-slate-500">{label}</p><p className="mt-3 font-mono text-2xl text-white">{value}</p><p className="mt-2 text-[10px] text-slate-500">{description}</p></article>)}
          </div>
        </section>

        <section id="users" aria-labelledby="users-heading" className="mt-12 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Account controls</p><h2 id="users-heading" className="mt-1 text-xl font-semibold">User management</h2></div><span className="font-mono text-xs text-slate-500">{metrics ? `${metrics.total_users} accounts` : "Count unavailable"}</span></div>
          <p className="mt-3 max-w-4xl text-xs leading-5 text-slate-500">Banning immediately invalidates existing sessions and prevents future login, assessment, task-board, and payout actions. Every status change is recorded with an admin, timestamp, and reason. An approved certificate holder name is shown only when one exists; no name is inferred from email or payout details.</p>
          {usersResult.error ? <p className="py-7 text-sm text-rose-100">The user list could not be loaded. Retry after the admin user RPC is available.</p> : adminUsers.length === 0 ? <p className="py-7 text-sm text-slate-500">No accounts are recorded.</p> : <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10"><table className="w-full min-w-[1040px] border-collapse text-left"><caption className="sr-only">Registered Gamdir accounts, qualification, wallet and ban controls</caption><thead className="bg-[#101b2b] text-[10px] uppercase tracking-[.12em] text-slate-500"><tr><th scope="col" className="px-4 py-3">Name</th><th scope="col" className="px-4 py-3">Email</th><th scope="col" className="px-4 py-3">Certificate ID</th><th scope="col" className="px-4 py-3">Assessment</th><th scope="col" className="px-4 py-3">Wallet</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Action · reason required</th></tr></thead><tbody>{adminUsers.map((user) => <UserRow key={user.user_id} user={user} />)}</tbody></table></div>}
          <Pager param="users_page" page={usersPage} total={totalUsers} label="User management" anchor="users" />
        </section>

        <section id="assessments" aria-labelledby="assessment-heading" className="mt-12 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Qualification</p><h2 id="assessment-heading" className="mt-1 text-xl font-semibold">Passing assessments awaiting approval</h2></div><span className="font-mono text-xs text-slate-500">{pendingResult.count ?? pendingAttempts.length} pending</span></div>
          {!pendingResult.error && !pendingAttempts.length ? <p className="py-6 text-sm text-slate-500">No passing assessment attempts are awaiting a decision.</p> : <div className="mt-4 space-y-3">{pendingAttempts.map((attempt) => <article key={attempt.id} className="rounded-2xl border border-[#26d6c2]/20 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{emails.get(attempt.user_id) ?? attempt.user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(attempt.submitted_at).toLocaleString()} · attempt {attempt.id.slice(0, 8)} · {attempt.question_ids?.length ?? 0} questions</p></div><span className="rounded-full bg-[#26d6c2]/10 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-[#8ee9dc]">{attempt.score}/10 · pending admin</span></div><details className="mt-4"><summary className="cursor-pointer text-xs text-[#7eb6ff]">Review submitted questions and answers</summary><pre className="mt-3 overflow-x-auto rounded-xl bg-[#0b1523] p-4 text-[11px] leading-5 text-slate-300">{JSON.stringify(attempt.answers, null, 2)}</pre></details><form action={reviewAssessmentAttempt} className="mt-4 space-y-3 rounded-xl border border-white/10 bg-[#0b1523] p-4"><input type="hidden" name="attempt_id" value={attempt.id} /><label className="block text-[11px] text-slate-400">Decision note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Record the quality rationale for this decision." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#101b2b] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><div className="flex flex-wrap gap-2"><button name="decision" value="approved" className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Approve and unlock</button><button name="decision" value="rejected" className="rounded-full border border-rose-300/25 px-4 py-2 text-xs text-rose-100 hover:bg-rose-300/10">Reject attempt</button></div></form></article>)}</div>}
          <Pager param="pending_page" page={pendingPage} total={pendingResult.count ?? pendingAttempts.length} label="Pending assessments" anchor="assessments" />
        </section>

        <section className="mt-12 scroll-mt-6" aria-labelledby="assessment-history-heading">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-slate-400">Audit history</p><h2 id="assessment-history-heading" className="mt-1 text-xl font-semibold">Previous assessment attempts</h2></div><span className="font-mono text-xs text-slate-500">{attemptHistoryResult.count ?? history.length} total</span></div>
          {!attemptHistoryResult.error && !history.length ? <p className="py-6 text-sm text-slate-500">No prior assessment decisions or failures are recorded.</p> : <div className="mt-4 space-y-3">{history.map((attempt) => <AttemptSummary key={attempt.id} attempt={attempt} email={emails.get(attempt.user_id) ?? attempt.user_id} />)}</div>}
          <Pager param="assessment_page" page={assessmentPage} total={attemptHistoryResult.count ?? history.length} label="Assessment history" anchor="assessments" />
        </section>

        <section id="certificates" aria-labelledby="certificate-heading" className="mt-12 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">External credentials</p><h2 id="certificate-heading" className="mt-1 text-xl font-semibold">Pending certificate review</h2></div><span className="font-mono text-xs text-slate-500">{verificationResult.count ?? verifications.length} pending</span></div>
          {!verificationResult.error && !verifications.length ? <p className="py-6 text-sm text-slate-500">No pending certificate submissions are recorded.</p> : <div className="mt-4 space-y-3">{verifications.map((item) => <article key={item.id} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{item.issuer || "Unknown issuer"} · {item.certificate_id}</p><p className="mt-1 text-xs text-slate-400">Credential holder: {item.holder_name || "Not supplied"} · ownership attestation: {item.holder_attested ? "recorded" : "missing"}</p><p className="mt-1 text-xs text-slate-500">Applicant: {emails.get(item.user_id) ?? item.user_id} · {new Date(item.submitted_at).toLocaleString()}</p>{item.evidence_url?.startsWith("https://") && <a href={item.evidence_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-block text-xs text-[#7eb6ff] underline">Open public issuer evidence ↗</a>}</div><span className="rounded-full border border-amber-200/20 px-3 py-1 text-[10px] uppercase tracking-[.12em] text-amber-100">pending</span></div>{item.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">{item.reviewer_note}</p>}<div className="mt-4 grid gap-3 lg:grid-cols-2"><form action={reviewCertificate} className="space-y-3 rounded-xl border border-[#26d6c2]/15 bg-[#26d6c2]/[.03] p-4"><input type="hidden" name="verification_id" value={item.id} /><input type="hidden" name="decision" value="approved" /><label className="block text-[11px] text-slate-400">Independent identity source<textarea name="reviewer_note" minLength={30} maxLength={600} required placeholder="Start with ‘Identity source:’ and explain the independent evidence." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><label className="flex items-start gap-2 text-[11px] leading-5 text-slate-300"><input type="checkbox" name="holder_confirmed" required className="mt-1 accent-[#26d6c2]" /><span>I independently verified the issuer and matched the holder to this applicant using evidence beyond the applicant-entered name.</span></label><button className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Approve and unlock</button></form><form action={reviewCertificate} className="space-y-3 rounded-xl border border-white/10 p-4"><input type="hidden" name="verification_id" value={item.id} /><input type="hidden" name="decision" value="rejected" /><label className="block text-[11px] text-slate-400">Rejection note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Explain why this credential could not be verified." className="mt-2 min-h-20 w-full rounded-xl border border-white/10 bg-[#0b1523] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><button className="rounded-full border border-white/15 px-4 py-2 text-xs text-slate-300 hover:border-rose-300/40">Reject submission</button></form></div></article>)}</div>}
          <Pager param="verification_page" page={verificationPage} total={verificationResult.count ?? verifications.length} label="Pending certificates" anchor="certificates" />
        </section>

        <section id="payouts" aria-labelledby="payout-heading" className="mt-12 scroll-mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Manual finance operations</p><h2 id="payout-heading" className="mt-1 text-xl font-semibold">Payout requests</h2></div><span className="font-mono text-xs text-slate-500">{payoutResult.count ?? payouts.length} active</span></div>
          <p className="mt-3 max-w-4xl text-xs leading-5 text-slate-500">Confirm wallet balance, request amount, and the request-time destination snapshot before approval. Approved means ready for an external transfer. Only after you have actually transferred funds should you mark a request paid and provide the transfer reference; that action debits the wallet and records an immutable audit event.</p>
          {!payoutResult.error && !payoutViews.length ? <p className="py-6 text-sm text-slate-500">No pending or approved withdrawal requests are recorded. Worker requests remain unavailable without positive wallet balance and an approved contributor qualification.</p> : <div className="mt-4 space-y-3">{payoutViews.map((payout) => <article key={payout.id} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-lg font-semibold">{formatUsd(payout.amount_usd)} <span className="ml-2 rounded-full border border-white/10 px-3 py-1 align-middle text-[10px] uppercase tracking-[.12em] text-slate-400">{payout.status}</span></p><p className="mt-2 text-xs text-slate-400">{emails.get(payout.user_id) ?? payout.user_id} · {payout.payout_method_type_snapshot ? (payout.payout_method_type_snapshot === "Bank" ? "Bank account" : payout.payout_method_type_snapshot) : "legacy finance record"}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{new Date(payout.created_at).toLocaleString()} · request {payout.id.slice(0, 8)}</p></div><span className="rounded-full bg-[#0b1523] px-3 py-1 text-[10px] text-slate-500">{payout.request_origin === "worker_request" ? "Contributor request" : "Legacy record"}</span></div>
            <PayoutDestination method={payout.payout_method_type_snapshot} details={payout.details} unavailable={payout.detailsUnavailable} />
            {payout.provider_reference && <p className="mt-3 text-xs text-slate-500">Transfer reference: {payout.provider_reference}</p>}{payout.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">Latest audit note: {payout.reviewer_note}</p>}
            {payout.status === "pending" && <form action={updatePayoutStatus} className="mt-4 space-y-3 rounded-xl border border-white/10 bg-[#0b1523] p-4"><input type="hidden" name="payout_id" value={payout.id} /><label className="block text-[11px] text-slate-400">Decision note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Record the destination and balance review rationale." className="mt-2 min-h-16 w-full rounded-xl border border-white/10 bg-[#101b2b] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><div className="flex flex-wrap gap-2"><button name="next_status" value="approved" className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Approve for manual transfer</button><button name="next_status" value="rejected" className="rounded-full border border-rose-300/25 px-4 py-2 text-xs text-rose-100 hover:bg-rose-300/10">Reject request</button></div></form>}
            {payout.status === "approved" && <form action={updatePayoutStatus} className="mt-4 grid gap-3 rounded-xl border border-[#26d6c2]/15 bg-[#0b1523] p-4 lg:grid-cols-[1fr_1fr]"><input type="hidden" name="payout_id" value={payout.id} /><label className="text-[11px] text-slate-400">Reference for transfer already made<input name="provider_reference" minLength={4} maxLength={200} required placeholder="Wise / bank / Airtm transfer reference" className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><label className="text-[11px] text-slate-400">Audit note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Confirm date, amount, and transfer reconciliation." className="mt-2 min-h-16 w-full rounded-xl border border-white/10 bg-[#101b2b] px-3 py-2 text-xs text-white outline-none focus:border-[#4f8cff]" /></label><div className="flex flex-wrap items-center gap-3 lg:col-span-2"><button name="next_status" value="paid" className="rounded-full bg-[#26d6c2] px-4 py-2 text-xs font-semibold text-[#07120f]">Mark as paid · debit wallet</button><span className="text-[10px] leading-4 text-slate-500">Use only after the external transfer has completed.</span></div></form>}
            {payout.reviewed_at && <p className="mt-3 text-[10px] text-slate-500">Reviewed {new Date(payout.reviewed_at).toLocaleString()} by {emails.get(payout.reviewed_by ?? "") ?? "authorized admin"}</p>}
          </article>)}</div>}
          <Pager param="payout_page" page={payoutPage} total={payoutResult.count ?? payouts.length} label="Payout requests" anchor="payouts" />
        </section>
        <p className="mt-10 font-mono text-[9px] text-slate-600">Signed in admin id: {userId.slice(0, 8)}… · all administrative actions are server-side audited</p>
      </div>
    </main>
  );
}
