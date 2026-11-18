import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkerNavigation } from "@/components/worker-navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const metadata: Metadata = { title: "My profile", robots: { index: false, follow: false } };

export default async function WorkerProfilePage() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { data: profile, error } = await adminDb().from("gamdir_profiles").select("email,tier_level,role").eq("id", userId).maybeSingle();
  if (error || !profile) redirect("/login?error=status");
  const qualification = await getWorkerQualification(userId, Number(profile.tier_level ?? 0));
  return <main className="min-h-screen bg-[#09111c] text-white">
    <WorkerNavigation active="profile" email={profile.email} isAdmin={profile.role === "admin"} />
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Account / My profile</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Your profile</h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Review your account and qualification status, and pick up where you left off.</p>
      <div className="mt-8 grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <section className="rounded-xl border border-white/[.08] bg-[#101c2a] p-6 sm:p-8"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#7edfcf]">Account details</p><h2 className="mt-2 text-xl font-semibold">Contributor information</h2><dl className="mt-6 divide-y divide-white/[.07] border-y border-white/[.07]"><div className="flex flex-wrap justify-between gap-2 py-4"><dt className="text-sm text-slate-400">Email address</dt><dd className="break-all text-sm text-slate-200">{profile.email || "Unavailable"}</dd></div><div className="flex flex-wrap justify-between gap-2 py-4"><dt className="text-sm text-slate-400">Workspace access</dt><dd className="text-sm text-slate-200">Contributor</dd></div></dl><p className="mt-5 text-xs leading-5 text-slate-500">Your account email is used for sign-in. Payout details are managed separately and are never shown on this page.</p></section>
        <section className="rounded-xl border border-[#5be0cd]/15 bg-[#102625] p-6 sm:p-8"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#7edfcf]">Qualification</p><h2 className="mt-2 text-xl font-semibold">{qualification.unavailable ? "Status unavailable" : qualification.qualified ? "Verification complete" : "Verification needed"}</h2><p className="mt-3 text-sm leading-6 text-slate-400">{qualification.unavailable ? "We could not confirm your current qualification. Brief details remain locked until your status can be checked." : qualification.qualified ? "Your documents and assessment have been approved. You can open eligible briefs in the marketplace." : "Browse the catalog now. To open a brief, complete document review and the assessment, then receive admin approval."}</p><div className="mt-6 flex flex-wrap gap-3">{!qualification.qualified && <Link href="/dashboard/verify" className="rounded-lg bg-[#5be0cd] px-4 py-3 text-sm font-semibold text-[#09211e] hover:bg-[#91f1e2]">View verification steps →</Link>}<Link href="/dashboard#marketplace" className="rounded-lg border border-white/10 px-4 py-3 text-sm text-slate-300 hover:text-white">Browse marketplace</Link></div></section>
      </div>
    </div>
  </main>;
}
