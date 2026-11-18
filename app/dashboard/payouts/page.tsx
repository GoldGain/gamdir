import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PayoutMethodForm } from "@/components/payout-method-form";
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
  const [profileResult, methodResult, payoutsResult, summaryResult] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,role,wallet_balance_usd").eq("id", userId).maybeSingle(),
    db.from("gamdir_payout_methods").select("method_type,updated_at").eq("user_id", userId).maybeSingle(),
    db.from("gamdir_payouts").select("id,amount_usd,status,created_at,paid_at,provider_reference,reviewer_note").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.rpc("get_gamdir_payout_summary", { p_user_id: userId }),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/dashboard/verify?error=profile");
  const profile = profileResult.data;
  const payouts = payoutsResult.data ?? [];
  const summary = ((summaryResult.data ?? []) as { wallet_balance_usd: number | string; reserved_usd: number | string; available_usd: number | string }[])[0] ?? null;
  const balance = summary ? Number(summary.wallet_balance_usd) : null;
  const reserved = summary ? Number(summary.reserved_usd) : null;
  const available = summary ? Number(summary.available_usd) : null;

  const messages: Record<string, string> = {
    configuration: "Protected payout settings are not available until the server encryption key is configured. Nothing was saved.",
    invalid_method: "Check the selected payout method and complete its required fields.",
    save_method: "The payout method could not be saved. Refresh and try again.",
    amount: "Enter a positive amount with no more than two decimal places.",
    qualification: "An approved assessment or verified certificate is required before you can request a withdrawal.",
    method_required: "Save a payout method before requesting a withdrawal.",
    balance: "The requested amount exceeds your available wallet balance after pending requests.",
    pending: "A withdrawal is already awaiting review. Wait for a decision before submitting another request.",
    request: "The withdrawal request could not be created. Refresh and check your balance and request status.",
  };

  return (
    <main className="min-h-screen bg-[#080e17] text-white">
      <header className="border-b border-white/[.07] bg-[#0a111c]"><div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8"><Link href="/dashboard" className="text-sm font-semibold tracking-[-.03em]">gamdir <span className="font-mono text-[9px] uppercase tracking-[.14em] text-[#26d6c2]">contributor</span></Link><nav aria-label="Account navigation" className="flex items-center gap-3 text-xs">{profile.email && <span className="hidden text-slate-500 sm:inline">{profile.email}</span>}{profile.role === "admin" && <Link href="/admin" className="rounded-full border border-[#26d6c2]/25 px-3 py-2 text-[#8ee9dc]">Admin console</Link>}<Link href="/dashboard" className="rounded-full border border-white/10 px-3 py-2 text-slate-300 hover:text-white">Back to board</Link></nav></div></header>
      <div className="mx-auto max-w-6xl px-5 py-9 sm:px-8 sm:py-12">
        <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Account / Withdrawal settings</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Payout preferences</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-400">Save a destination for a future manual withdrawal. Gamdir does not automatically transfer money. A payout can only be requested against verified earnings already present in your wallet; qualification, a saved method, or a task listing does not promise work or income.</p>

        {params.error && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{messages[params.error] ?? "The request could not be completed. Refresh and try again."}</p>}
        {params.saved === "method" && <p role="status" className="mt-6 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">Payout method saved. Sensitive details are encrypted at rest.</p>}
        {params.updated === "requested" && <p role="status" className="mt-6 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] p-4 text-sm text-[#a4ece3]">Withdrawal request submitted for admin review. The selected destination is locked to this request.</p>}
        {methodResult.error || payoutsResult.error || summaryResult.error ? <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">Some payout information could not be loaded reliably. Balances are withheld and withdrawal requests are disabled until the current status can be confirmed.</p> : null}

        <section aria-label="Wallet availability" className="mt-8 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Wallet balance</p><p className="mt-2 font-mono text-2xl">{money(balance)}</p></div>
          <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Reserved in requests</p><p className="mt-2 font-mono text-2xl">{money(reserved)}</p></div>
          <div className="rounded-2xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.05] p-5"><p className="text-[10px] uppercase tracking-[.15em] text-[#8ee9dc]">Available to request</p><p className="mt-2 font-mono text-2xl text-[#c5f7f0]">{money(available)}</p></div>
        </section>

        <div className="mt-8 grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
          <section className="rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.17em] text-[#26d6c2]">Withdrawal destination</p><h2 className="mt-2 text-xl font-semibold">Manage payout method</h2></div>{methodResult.data?.method_type && <span className="rounded-full border border-[#26d6c2]/20 px-3 py-1 text-[10px] text-[#8ee9dc]">Saved · {methodLabel(methodResult.data.method_type)}</span>}</div>
            <p className="mt-3 text-xs leading-5 text-slate-400">Only your current method type and save time are shown here. The destination is encrypted and is not echoed back into the page. A submitted withdrawal uses a fixed snapshot of the saved details.</p>
            <div className="mt-6"><PayoutMethodForm /></div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
            <p className="font-mono text-[10px] uppercase tracking-[.17em] text-[#7eb6ff]">Manual withdrawal</p><h2 className="mt-2 text-xl font-semibold">Request a payout</h2>
            <p className="mt-3 text-xs leading-5 text-slate-400">Pending and approved requests reserve balance. The wallet is debited only when an authorized admin records a transfer that has already been sent and enters its reference.</p>
            {Number(profile.tier_level ?? 0) < 1 ? <div className="mt-6 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-sm leading-6 text-amber-50">A verified certificate or approved assessment is required before withdrawal. <Link href="/dashboard/verify" className="ml-1 text-[#91bdff] underline">Review qualification options</Link>.</div> : !methodResult.data ? <p className="mt-6 rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4 text-sm text-amber-50">Save a payout method before requesting a withdrawal.</p> : available === null ? <p className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-4 text-sm leading-6 text-rose-100">Balance unavailable. Withdrawal requests are disabled until the server can confirm your wallet and reserved amount.</p> : available <= 0 ? <p className="mt-6 rounded-xl border border-white/10 bg-[#0b1523] p-4 text-sm leading-6 text-slate-400">There is no available wallet balance to withdraw right now. No income is promised; the current platform has no task-submission or earnings pipeline.</p> : <form action={requestPayout} className="mt-6 space-y-4"><label className="block text-xs text-slate-300">Amount in USD<input name="amount_usd" type="number" min="0.01" max={available.toFixed(2)} step="0.01" inputMode="decimal" required className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 font-mono text-sm text-white outline-none focus:border-[#26d6c2]" /></label><p className="text-[11px] leading-5 text-slate-500">Maximum available: {money(available)}. A pending request reduces the amount available for later requests.</p><button type="submit" className="rounded-full bg-[#26d6c2] px-5 py-3 text-sm font-semibold text-[#07120f] transition hover:bg-[#64e7d6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#26d6c2]">Submit withdrawal request</button></form>}
          </section>
        </div>

        <section className="mt-8 rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8"><div className="flex items-end justify-between gap-3 border-b border-white/10 pb-4"><div><p className="font-mono text-[10px] uppercase tracking-[.17em] text-slate-500">Account ledger</p><h2 className="mt-2 text-xl font-semibold">Recent withdrawal requests</h2></div><span className="text-[10px] text-slate-500">Most recent 20</span></div>{!payoutsResult.error && payouts.length === 0 ? <p className="py-7 text-sm text-slate-500">No withdrawal requests are recorded for this account.</p> : <div className="mt-4 divide-y divide-white/[.06]">{payouts.map((payout) => <article key={payout.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="font-mono text-sm">{money(payout.amount_usd)} <span className="ml-2 text-[10px] uppercase tracking-[.12em] text-slate-400">{payout.status}</span></p><p className="mt-1 text-[10px] text-slate-500">Requested {new Date(payout.created_at).toLocaleString()}{payout.paid_at ? ` · paid ${new Date(payout.paid_at).toLocaleString()}` : ""}</p>{payout.provider_reference && <p className="mt-1 text-[10px] text-slate-500">Transfer reference: {payout.provider_reference}</p>}</div><span className="font-mono text-[9px] text-slate-600">{payout.id.slice(0, 8)}</span></article>)}</div>}</section>
        <p className="mt-7 text-center text-[11px] text-slate-600">Withdrawal review is manual. Gamdir does not charge a withdrawal or platform fee and does not send funds automatically.</p>
      </div>
    </main>
  );
}
