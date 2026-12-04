import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { WorkerNavigation } from "@/components/worker-navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { CopyButton } from "@/components/copy-button";

export const metadata: Metadata = { title: "Referrals", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
const money = (value: number | string | null | undefined) => `$${Number(value ?? 0).toFixed(2)}`;

export default async function ReferralsPage() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, codeResult] = await Promise.all([
    db.from("gamdir_profiles").select("email,role").eq("id", userId).maybeSingle(),
    db.rpc("get_or_create_gamdir_referral_code", { p_user_id: userId }),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const summaryResult = await db.rpc("get_gamdir_referral_dashboard", { p_user_id: userId });
  const summary = (summaryResult.data ?? [])[0] as { code: string; pending_count: number | string; rewarded_count: number | string; total_rewarded_usd: number | string } | undefined;
  const code = summary?.code ?? codeResult.data ?? null;
  const referralUrl = code ? `https://gamdir.com/signup?ref=${encodeURIComponent(code)}` : null;

  return <main className="min-h-screen bg-[#09111c] text-white">
    <WorkerNavigation active="referrals" email={profileResult.data.email} isAdmin={profileResult.data.role === "admin"} />
    <div className="mx-auto max-w-5xl px-5 py-9 sm:px-8 sm:py-12">
      <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Workspace / Referrals</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Invite people who meet the standard.</h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Share your personal link with a contributor. You receive a $5 reward only after the invited account confirms its email and completes the full qualification process. Signups alone never earn a reward.</p>
      <section className="mt-8 rounded-2xl border border-[#2ee6c8]/20 bg-[linear-gradient(135deg,rgba(46,230,200,.08),rgba(15,29,46,.85))] p-6 sm:p-8">
        <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#8ee9dc]">Your referral link</p>
        {referralUrl && code ? <><div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"><div><p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">Your code</p><div className="flex gap-2"><input readOnly value={code} aria-label="Referral code" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#081320] px-4 py-3 font-mono text-sm text-slate-200" /><CopyButton value={code} label="Copy code" /></div></div><div className="flex items-end"><a href={referralUrl} className="inline-flex w-full items-center justify-center rounded-xl bg-[#26d6c2] px-5 py-3 text-sm font-semibold text-[#071716] sm:w-auto">Open signup ↗</a></div></div><div className="mt-3 flex flex-col gap-2 sm:flex-row"><input readOnly value={referralUrl} aria-label="Referral link" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#081320] px-4 py-3 text-xs text-slate-300" /><CopyButton value={referralUrl} label="Copy link" /></div><p className="mt-3 text-xs text-slate-500">Share either the code or link. The referral remains optional for new registrants and never bypasses document review or assessment requirements.</p></> : <p className="mt-4 text-sm text-rose-100">Your referral link is temporarily unavailable. Refresh and try again.</p>}
      </section>
      <section className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/[.08] bg-[#101b2b] p-5"><p className="text-xs text-slate-500">Pending qualification</p><p className="mt-3 font-mono text-3xl">{summaryResult.error ? "—" : Number(summary?.pending_count ?? 0)}</p><p className="mt-2 text-[11px] text-slate-500">Invited accounts still completing the process</p></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101b2b] p-5"><p className="text-xs text-slate-500">Qualified referrals</p><p className="mt-3 font-mono text-3xl text-[#8ee9dc]">{summaryResult.error ? "—" : Number(summary?.rewarded_count ?? 0)}</p><p className="mt-2 text-[11px] text-slate-500">Rewards unlocked after qualification</p></div>
        <div className="rounded-xl border border-[#7eb6ff]/20 bg-[#7eb6ff]/[.05] p-5"><p className="text-xs text-slate-500">Referral rewards</p><p className="mt-3 font-mono text-3xl text-white">{summaryResult.error ? "—" : money(summary?.total_rewarded_usd)}</p><p className="mt-2 text-[11px] text-slate-500">Credited to your wallet</p></div>
      </section>
    </div>
  </main>;
}
