import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { decryptPayoutDetails } from "@/lib/payout-crypto";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, formatDateTime, fieldClass } from "@/components/admin/ui";
import { updatePayoutStatus } from "../actions";
import { PAGE_SIZE, pageIndex } from "../data";

export const metadata: Metadata = { title: "Payout requests", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; page?: string };

type Payout = {
  id: string;
  user_id: string;
  amount_usd: number | string;
  status: string;
  provider_reference: string | null;
  created_at: string;
  reviewer_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  payout_method_type_snapshot: string | null;
  payout_method_details_snapshot: string | null;
  request_origin: string | null;
};

type PayoutView = Payout & { details: Record<string, string> | null; detailsUnavailable: boolean; email: string | null };

const secondary = "inline-flex items-center justify-center rounded-lg border border-white/15 px-4 py-2.5 text-xs font-medium text-slate-300 transition hover:border-rose-300/40 hover:text-rose-100";
const primary = "inline-flex items-center justify-center rounded-lg bg-teal-300 px-4 py-2.5 text-xs font-semibold text-[#04211d] transition hover:bg-teal-200 disabled:cursor-not-allowed disabled:opacity-50";

function PayoutDestination({ method, details, unavailable }: { method: string | null; details: Record<string, string> | null; unavailable: boolean }) {
  if (unavailable) return <p className="mt-4 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-xs leading-5 text-amber-50">The destination is missing or its encrypted details could not be opened. Do not approve or send funds until the destination and encryption key are available.</p>;
  if (!method) return <p className="mt-4 rounded-xl border border-white/10 bg-white/[.02] p-4 text-xs leading-5 text-slate-400">Legacy record without a saved destination snapshot. Verify the destination through the trusted finance process before transfer.</p>;
  if (!details) return <p className="mt-4 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-xs leading-5 text-amber-50">Encrypted destination details could not be opened. Do not approve or send funds until the payout encryption key is restored.</p>;
  const fields: Record<string, string> = method === "Wise" ? { wise_email: "Wise email", full_name: "Account holder" } : method === "Bank" ? { bank_name: "Bank", account_number: "Account number", account_name: "Account holder", branch_swift: "Branch / SWIFT" } : method === "Binance Pay (USDT)" ? { binance_id_or_email: "Binance ID or email" } : { airtm_email: "Airtm email" };
  return <dl className="mt-4 grid gap-3 rounded-xl border border-white/[.07] bg-white/[.02] p-4 sm:grid-cols-2">{Object.entries(fields).map(([key, label]) => <div key={key} className="min-w-0"><dt className="font-mono text-[10px] uppercase tracking-[.12em] text-slate-500">{label}</dt><dd className="mt-1 break-all text-xs text-slate-200">{details[key] || "Not supplied"}</dd></div>)}</dl>;
}

export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const db = adminDb();
  const [payoutResult, pendingResult, approvedResult, paidResult] = await Promise.all([
    db.from("gamdir_payouts").select("id,user_id,amount_usd,status,provider_reference,created_at,reviewer_note,reviewed_by,reviewed_at,payout_method_type_snapshot,payout_method_details_snapshot,request_origin", { count: "exact" }).in("status", ["pending", "approved"]).order("created_at", { ascending: true }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_payouts").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("gamdir_payouts").select("id", { count: "exact", head: true }).eq("status", "approved"),
    db.from("gamdir_payouts").select("id,user_id,amount_usd,status,provider_reference,created_at,paid_at,reviewer_note,payout_method_type_snapshot", { count: "exact" }).eq("status", "paid").order("paid_at", { ascending: false }).limit(25),
  ]);
  const payouts = (payoutResult.data ?? []) as Payout[];
  const ids = [...new Set(payouts.map((payout) => payout.user_id))];
  const accountsResult = ids.length ? await db.from("gamdir_accounts").select("id,email").in("id", ids).limit(1000) : { data: [], error: null };
  const emails = new Map((accountsResult.data ?? []).map((account) => [account.id, account.email]));
  const paidRows = (paidResult.data ?? []) as Array<{ id: string; user_id: string; amount_usd: number | string; provider_reference: string | null; paid_at: string | null; reviewer_note: string | null; payout_method_type_snapshot: string | null }>;
  const paidIds = [...new Set(paidRows.map((payout) => payout.user_id).filter((id) => !emails.has(id)))];
  if (paidIds.length) {
    const paidAccounts = await db.from("gamdir_accounts").select("id,email").in("id", paidIds).limit(1000);
    for (const account of paidAccounts.data ?? []) emails.set(account.id, account.email);
  }
  const views: PayoutView[] = payouts.map((payout) => {
    const base = { ...payout, email: emails.get(payout.user_id) ?? null };
    if (!payout.payout_method_details_snapshot) return { ...base, details: null, detailsUnavailable: Boolean(payout.payout_method_type_snapshot) || payout.request_origin === "worker_request" };
    try { return { ...base, details: decryptPayoutDetails(payout.payout_method_details_snapshot), detailsUnavailable: false }; }
    catch { return { ...base, details: null, detailsUnavailable: true }; }
  });
  const notice = params.updated ? adminUpdatedCopy[params.updated] ?? "Record updated." : null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Finance / Payouts"
        title="Payout requests"
        description="Transfers happen outside Gamdir. Only mark a request paid after the transfer completes; this records the reference and debits the wallet."
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The payout decision was not completed."} />}
      {notice && <AdminNotice key={`updated-${params.updated}`} error={false} message={notice} />}
      {(payoutResult.error || accountsResult.error) && <ErrorBanner>Payout requests could not be loaded completely. Do not approve or send funds from this page until it reloads cleanly.</ErrorBanner>}

      <section aria-label="Payout summary" className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Pending</p><p className="mt-2 font-mono text-2xl text-white">{pendingResult.error ? "—" : pendingResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Approved, awaiting transfer</p><p className="mt-2 font-mono text-2xl text-white">{approvedResult.error ? "—" : approvedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Active requests</p><p className="mt-2 font-mono text-2xl text-white">{payoutResult.error ? "—" : payoutResult.count ?? 0}</p></Card>
      </section>

      <section className="rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-4"><div><p className="font-mono text-[10px] uppercase tracking-[.14em] text-[#26d6c2]">Settlement ledger</p><h2 className="mt-2 text-xl font-semibold">Recent paid withdrawals</h2></div><span className="text-[10px] text-slate-500">Latest 25 completed transfers</span></div>
        {paidResult.error ? <p className="py-6 text-sm text-slate-500">Paid history could not be loaded.</p> : (paidResult.data ?? []).length === 0 ? <p className="py-6 text-sm text-slate-500">No paid withdrawals recorded yet.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[780px] text-left text-xs"><thead className="text-[10px] uppercase tracking-[.12em] text-slate-500"><tr><th className="px-3 py-3 font-medium">Contributor</th><th className="px-3 py-3 font-medium">Amount</th><th className="px-3 py-3 font-medium">Method</th><th className="px-3 py-3 font-medium">Reference</th><th className="px-3 py-3 font-medium">Paid</th><th className="px-3 py-3 font-medium">Audit note</th></tr></thead><tbody className="divide-y divide-white/[.06]">{(paidResult.data ?? []).map((paid) => <tr key={paid.id} className="text-slate-300"><td className="px-3 py-4">{emails.get(paid.user_id) ?? paid.user_id}</td><td className="px-3 py-4 font-mono text-white">{formatUsd(paid.amount_usd)}</td><td className="px-3 py-4">{paid.payout_method_type_snapshot || "—"}</td><td className="max-w-44 break-all px-3 py-4">{paid.provider_reference || "—"}</td><td className="whitespace-nowrap px-3 py-4">{paid.paid_at ? formatDateTime(paid.paid_at) : "—"}</td><td className="max-w-64 px-3 py-4 text-slate-400">{paid.reviewer_note || "—"}</td></tr>)}</tbody></table></div>}
      </section>

      <section id="payouts" className="scroll-mt-24">
        {payoutResult.error ? (
          <Empty title="Payout requests could not be loaded">Refresh before processing any transfer.</Empty>
        ) : views.length === 0 ? (
          <Empty title="No pending or approved payout requests">New contributor requests appear here for destination verification.</Empty>
        ) : (
          <div className="space-y-4">
            {views.map((payout) => (
              <article key={payout.id} className="rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-mono text-xl font-semibold tracking-tight text-white">{formatUsd(payout.amount_usd)}</p>
                      <Badge tone={payout.status === "pending" ? "amber" : "green"}>{payout.status}</Badge>
                    </div>
                    <p className="mt-2 text-xs text-slate-300">{payout.email ?? payout.user_id} · {payout.payout_method_type_snapshot === "Bank" ? "Bank account" : payout.payout_method_type_snapshot || "Legacy record"}</p>
                    <p className="mt-1.5 font-mono text-[10px] text-slate-500">{formatDateTime(payout.created_at)} · request {payout.id.slice(0, 8)} · {payout.request_origin === "worker_request" ? "Contributor request" : "Legacy record"}</p>
                  </div>
                </div>
                <PayoutDestination method={payout.payout_method_type_snapshot} details={payout.details} unavailable={payout.detailsUnavailable} />
                {payout.provider_reference && <p className="mt-3 text-xs text-slate-500">Transfer reference: {payout.provider_reference}</p>}
                {payout.reviewer_note && <p className="mt-3 text-xs leading-5 text-slate-400">Latest audit note: {payout.reviewer_note}</p>}

                {payout.status === "pending" && (
                  <form action={updatePayoutStatus} className="mt-4 space-y-3">
                    <input type="hidden" name="payout_id" value={payout.id} />
                    <label className="block text-xs text-slate-400">Decision note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Record the destination and balance review rationale." className={`${fieldClass} min-h-16`} /></label>
                    <div className="flex flex-wrap gap-2">
                      <button name="next_status" value="approved" disabled={payout.detailsUnavailable} className={primary}>Approve for manual transfer</button>
                      <button name="next_status" value="rejected" className={secondary}>Reject request</button>
                    </div>
                  </form>
                )}

                {payout.status === "approved" && (
                  <form action={updatePayoutStatus} className="mt-4 grid gap-3 sm:grid-cols-2">
                    <input type="hidden" name="payout_id" value={payout.id} />
                    <label className="text-xs text-slate-400">Reference for transfer already made<input name="provider_reference" minLength={4} maxLength={200} required placeholder="Wise / bank / Airtm / Binance reference" className={fieldClass} /></label>
                    <label className="text-xs text-slate-400">Audit note<textarea name="reviewer_note" minLength={12} maxLength={600} required placeholder="Confirm date, amount and reconciliation." className={`${fieldClass} min-h-16`} /></label>
                    <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                      <button name="next_status" value="paid" disabled={payout.detailsUnavailable} className={primary}>Mark as paid · debit wallet</button>
                      <span className="text-[10px] text-slate-500">Use only after the external transfer completes.</span>
                    </div>
                  </form>
                )}
                {payout.reviewed_at && <p className="mt-3 font-mono text-[10px] text-slate-500">Reviewed {formatDateTime(payout.reviewed_at)} · Admin {userId.slice(0, 8)}</p>}
              </article>
            ))}
          </div>
        )}
        <Pager basePath="/admin/payouts" pageParam="page" page={page} total={payoutResult.count ?? 0} pageSize={PAGE_SIZE} />
      </section>
    </div>
  );
}
