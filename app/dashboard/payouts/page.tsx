import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PayoutMethodForm } from "@/components/payout-method-form";
import { WorkerNavigation } from "@/components/worker-navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { requestPayout } from "./actions";

export const metadata: Metadata = { title: "Withdrawal settings", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
const money = (amount: number | string | null | undefined) => amount == null ? "—" : `$${Number(amount).toFixed(2)}`;
const methodLabel = (method: string) => method === "Bank" ? "Bank account" : method;

export default async function PayoutSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; updated?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const params = await searchParams;
  const db = adminDb();
  const [profileResult, methodResult, payoutsResult, summaryResult, qualification] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,role").eq("id", userId).maybeSingle(),
    db.from("gamdir_payout_methods").select("method_type,updated_at").eq("user_id", userId).maybeSingle(),
    db.from("gamdir_payouts").select("id,amount_usd,status,created_at,paid_at,provider_reference").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.rpc("get_gamdir_payout_summary", { p_user_id: userId }),
    (async () => {
      try {
        const { data, error } = await db.rpc("gamdir_qualification_is_complete", { p_user_id: userId });
        return { complete: !error && data === true, unavailable: Boolean(error) || typeof data !== "boolean" };
      } catch {
        return { complete: false, unavailable: true };
      }
    })(),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const profile = profileResult.data;
  const payouts = payoutsResult.data ?? [];
  const loadError = Boolean(methodResult.error || payoutsResult.error || summaryResult.error);
  const summary = loadError ? null : ((summaryResult.data ?? []) as { wallet_balance_usd: number | string; reserved_usd: number | string; available_usd: number | string }[])[0] ?? null;
  const balance = summary ? Number(summary.wallet_balance_usd) : null;
  const reserved = summary ? Number(summary.reserved_usd) : null;
  const available = summary ? Number(summary.available_usd) : null;

  const messages: Record<string, string> = {
    configuration: "Protected payout settings are not available until the server encryption key is configured. Nothing was saved.",
    invalid_method: "Check the selected payout method and complete its required fields.",
    save_method: "The payout method could not be saved. Refresh and try again.",
    amount: "Enter a positive amount with no more than two decimal places.",
    qualification: "An approved voice interview, approved documents, and a tier 1 contributor account are required before you can request a withdrawal.",
    method_required: "Save a payout method before requesting a withdrawal.",
    balance: "The requested amount exceeds your available wallet balance after pending requests.",
    wednesday: "Withdrawals can only be requested on Wednesdays. Your balance remains available until the next withdrawal window.",
    one_per_wednesday: "Only one withdrawal request is allowed per Wednesday. Your balance remains available until the next withdrawal window.",
    pending: "A withdrawal is already awaiting review. Wait for a decision before submitting another request.",
    request: "The withdrawal request could not be created. Refresh and check your balance and request status.",
  };

  return (
    <main className="min-h-screen bg-[#09111c] text-white">
      <WorkerNavigation active="payouts" email={profile.email} isAdmin={profile.role === "admin"} />
      <div className="mx-auto max-w-6xl px-5 py-9 sm:px-8 sm:py-12">
        <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Account / Withdrawal settings</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Payout preferences</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">Save a destination for a future manual withdrawal. Requests are accepted only on Wednesdays, one request per Wednesday per worker, and are processed within up to 72 hours. Task reviews also take up to 72 hours. Gamdir does not automatically transfer money; a payout is shown as paid only after an administrator records the completed transfer.</p>

        {params.error && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{messages[params.error] ?? "The request could not be completed. Refresh and try again."}</p>}
        {params.saved === "method" && <p role="status" className="mt-6 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">Payout method saved. Sensitive details are encrypted at rest.</p>}
        {params.updated === "requested" && <p role="status" className="mt-6 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">Withdrawal request submitted for admin review. The selected destination is locked to this request.</p>}
        {loadError ? <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">Some payout information could not be loaded reliably. Balances are withheld and withdrawal requests are disabled until the current status can be confirmed.</p> : null}

        <section aria-label="Wallet availability" className="mt-8 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Wallet balance</p><p className="mt-2 font-mono text-2xl">{money(balance)}</p></div>
          <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Reserved in requests</p><p className="mt-2 font-mono text-2xl">{money(reserved)}</p></div>
          <div className="rounded-2xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.05] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-[#8ee9dc]">Available to request</p><p className="mt-2 font-mono text-2xl text-[#c5f7f0]">{money(available)}</p></div>
        </section>

        <div className="mt-8 grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
          <section className="rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Withdrawal destination</p><h2 className="mt-2 text-xl font-semibold">Manage payout method</h2></div>{methodResult.data?.method_type && <span className="rounded-full border border-[#26d6c2]/20 px-3 py-1 text-[10px] text-[#8ee9dc]">Saved · {methodLabel(methodResult.data.method_type)}</span>}</div>
            <p className="mt-3 text-xs leading-5 text-slate-400">Only your current method type is shown here. The destination is encrypted and is not echoed back into the page. A submitted withdrawal uses a fixed snapshot of the saved details.</p>
            <div className="mt-6"><PayoutMethodForm savedMethod={methodResult.data?.method_type} /></div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
            <p className="font-mono text-[10px] uppercase tracking-[.17em] text-[#7eb6ff]">Manual withdrawal</p><h2 className="mt-2 text-xl font-semibold">Request a payout</h2>
            <p className="mt-3 text-xs leading-5 text-slate-400">Pending and approved requests reserve balance. The wallet is debited only when an authorized admin records a transfer that has already been sent and enters its reference.</p>
            {qualification.unavailable ? <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm leading-6 text-rose-100">Qualification status is unavailable. Withdrawal requests are disabled until it can be confirmed; you can still manage your payout method and view your balance and history when available.</p> : loadError || available === null ? <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm leading-6 text-rose-100">Balance unavailable. Withdrawal requests are disabled until the server can confirm your wallet and reserved amount.</p> : !(Number(profile.tier_level ?? 0) >= 1 && qualification.complete) ? <div className="mt-6 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-sm leading-6 text-amber-50">An approved voice interview and approved documents, plus a tier 1 contributor account, are required before withdrawal. You can still save a payout method and view your balance and history. <Link href="/dashboard/verify" className="ml-1 text-[#91bdff] underline">Review verification steps</Link>.</div> : !methodResult.data ? <p className="mt-6 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-sm text-amber-50">Save a payout method before requesting a withdrawal.</p> : available <= 0 ? <p className="mt-6 rounded-xl border border-white/10 bg-[#0b1523] p-4 text-sm leading-6 text-slate-400">There is no available wallet balance to withdraw right now. No income is promised; the current platform has no task-submission or earnings pipeline.</p> : <form action={requestPayout} className="mt-6 space-y-4"><label className="block text-xs text-slate-300">Amount in USD<input name="amount_usd" type="number" min="0.01" max={available.toFixed(2)} step="0.01" inputMode="decimal" required className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 font-mono text-sm text-white outline-none focus:border-[#26d6c2]" /></label><p className="text-[11px] leading-5 text-slate-500">Maximum available: {money(available)}. A pending request reduces the amount available for later requests.</p><button type="submit" className="rounded-full bg-[#26d6c2] px-5 py-3 text-sm font-semibold text-[#07120f] transition hover:bg-[#64e7d6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#26d6c2]">Submit withdrawal request</button></form>}
          </section>
        </div>

        <section className="mt-8 rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8"><div className="flex items-end justify-between gap-3 border-b border-white/10 pb-4"><div><p className="font-mono text-[10px] uppercase tracking-[.17em] text-slate-500">Account ledger</p><h2 className="mt-2 text-xl font-semibold">Recent withdrawal requests</h2></div><span className="text-[10px] text-slate-500">Most recent 20</span></div>{payoutsResult.error ? <p className="py-7 text-sm text-slate-500">Withdrawal history is unavailable.</p> : payouts.length === 0 ? <p className="py-7 text-sm text-slate-500">No withdrawal requests are recorded for this account.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="text-[10px] uppercase tracking-[.12em] text-slate-500"><tr><th className="px-3 py-3 font-medium">Requested</th><th className="px-3 py-3 font-medium">Amount</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 font-medium">Paid</th><th className="px-3 py-3 font-medium">Reference</th></tr></thead><tbody className="divide-y divide-white/[.06]">{payouts.map((payout) => <tr key={payout.id} className="text-slate-300"><td className="px-3 py-4">{new Date(payout.created_at).toLocaleString()}</td><td className="px-3 py-4 font-mono text-white">{money(payout.amount_usd)}</td><td className="px-3 py-4 capitalize">{payout.status}</td><td className="px-3 py-4">{payout.paid_at ? new Date(payout.paid_at).toLocaleString() : "—"}</td><td className="max-w-52 break-all px-3 py-4">{payout.provider_reference || "—"}</td></tr>)}</tbody></table></div>}</section>
        <p className="mt-7 text-center text-[11px] text-slate-600">Withdrawal review is manual. Gamdir does not charge a withdrawal or platform fee and does not send funds automatically.</p>
      </div>
    </main>
  );
}
