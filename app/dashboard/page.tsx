import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { TaskCard } from "@/components/task-card";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Contributor board", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  pay_rate_usd: number | string | null;
  tier_requirement: number;
  category_id: string | null;
  status: string;
  is_sample: boolean;
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ verified?: string; category?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { verified, category } = await searchParams;
  const db = adminDb();
  const [profileResult, categoriesResult, tasksResult] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,role,verification_method,verified_at").eq("id", userId).maybeSingle(),
    db.from("gamdir_categories").select("id,name").limit(50),
    db.from("gamdir_tasks").select("id,title,description,instructions,pay_rate_usd,tier_requirement,category_id,status,is_sample").eq("status", "open").order("tier_requirement").limit(100),
  ]);

  if (profileResult.error || !profileResult.data) redirect("/dashboard/verify?error=profile");
  const profile = profileResult.data;
  const tier = profile.tier_level ?? 0;
  if (tier < 1 && profile.role !== "admin") redirect("/dashboard/verify");

  const rows = (tasksResult.data ?? []) as TaskRow[];
  const categories = categoriesResult.data ?? [];
  const catMap = new Map(categories.map((item) => [item.id, item.name]));
  const allTasks = rows.filter((task) => !category || catMap.get(task.category_id ?? "") === category);
  const samples = allTasks.filter((task) => task.is_sample);
  const live = allTasks.filter((task) => !task.is_sample);
  const verificationLabel = profile.verification_method === "assessment" ? "Assessment approved" : profile.verification_method === "certificate" ? "Certificate verified" : "Admin access";
  const taskLoadError = Boolean(tasksResult.error || categoriesResult.error);

  return (
    <main className="min-h-screen bg-[#080e17] text-white">
      <header className="border-b border-white/[.07] bg-[#0a111c]"><div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8"><Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir<span className="ml-2 font-mono text-[9px] uppercase tracking-[.14em] text-[#26d6c2]">contributor</span></Link><div className="flex flex-wrap items-center justify-end gap-2 text-xs text-slate-400">{profile.email && <span className="hidden sm:inline">{profile.email}</span>}<span className="rounded-full border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] px-3 py-1 text-[10px] text-[#8ee9dc]">Tier {tier} · {verificationLabel}</span><Link href="/dashboard/payouts" className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-slate-300 hover:text-white">Payouts</Link>{profile.role === "admin" && <Link href="/admin" className="rounded-full border border-[#26d6c2]/25 px-3 py-1.5 text-[11px] text-[#8ee9dc] hover:bg-[#26d6c2]/10">Admin console</Link>}<form action={signOut}><button className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] hover:border-white/30 hover:text-white">Sign out</button></form></div></div></header>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
        {verified === "certificate" && profile.verification_method === "certificate" && <div className="mb-7 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] px-4 py-3 text-sm text-[#a4ece3]">Your credential and holder match were approved by an authorized administrator. Contributor access is active.</div>}
        {verified === "assessment" && profile.verification_method === "assessment" && <div className="mb-7 rounded-xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.06] px-4 py-3 text-sm text-[#a4ece3]">Your assessment was approved by an authorized administrator. Contributor access is active.</div>}
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">Contributor workspace</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">The work starts with clarity.</h1><p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">Your qualification is on file. Check the live-versus-sample status and each listing’s own terms before treating it as work.</p></div><div className="flex gap-2"><div className="rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3"><p className="font-mono text-lg text-white">{taskLoadError ? "—" : samples.length}</p><p className="mt-1 text-[9px] uppercase tracking-[.13em] text-slate-500">Sample briefs</p></div><div className="rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3"><p className="font-mono text-lg text-white">{taskLoadError ? "—" : live.length}</p><p className="mt-1 text-[9px] uppercase tracking-[.13em] text-slate-500">Live listings</p></div></div></div>

        {taskLoadError ? <div role="alert" className="mt-7 rounded-2xl border border-rose-300/20 bg-rose-300/[.06] p-5 text-sm leading-6 text-rose-100">The task catalog could not be loaded reliably. Counts below are withheld; do not treat a blank page as proof that no work exists.</div> : <div className="mt-7 rounded-2xl border border-amber-300/20 bg-amber-300/[.06] p-5 sm:flex sm:items-center sm:justify-between sm:gap-8"><div><p className="text-sm font-medium text-amber-100">Practice catalog — not verified client work</p><p className="mt-1.5 max-w-3xl text-xs leading-5 text-amber-100/65">{live.length === 0 ? "There are no verified non-sample client listings currently. " : `${live.length} non-sample listing${live.length === 1 ? "" : "s"} currently match this category. `}These briefs are practice material unless their client source and terms are independently verified. Example rates are not offers; no live submission workflow or payment processor is connected.</p><p className="mt-2 max-w-3xl text-[11px] leading-5 text-amber-100/55">Country eligibility is set per verified live listing. No country options are shown until the work locations are confirmed; do not infer eligibility from your profile or a sample.</p></div><span className="mt-3 inline-flex shrink-0 rounded-full border border-amber-200/15 px-3 py-1.5 text-[10px] uppercase tracking-[.12em] text-amber-100/75 sm:mt-0">No platform or referral fees</span></div>}

        <div className="mt-7 flex flex-wrap items-center gap-2"><Link href="/dashboard" className={`rounded-full px-3.5 py-2 text-[11px] ${!category ? "bg-white text-[#080e17]" : "border border-white/10 text-slate-400 hover:text-white"}`}>All briefs</Link>{categories.map((item) => <Link key={item.id} href={`/dashboard?category=${encodeURIComponent(item.name)}`} className={`rounded-full px-3.5 py-2 text-[11px] ${category === item.name ? "bg-white text-[#080e17]" : "border border-white/10 text-slate-400 hover:text-white"}`}>{item.name}</Link>)}</div>

        {!taskLoadError && live.length > 0 && <section className="mt-9"><div className="mb-4 flex items-end justify-between"><div><p className="text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Non-sample listings</p><h2 className="mt-1 text-lg font-semibold">Live listings</h2></div><p className="text-[10px] text-slate-500">Confirm country, terms, and status on each listing</p></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{live.map((task) => <TaskCard key={task.id} title={task.title} category={catMap.get(task.category_id ?? "") ?? "General"} description={task.description ?? ""} instructions={task.instructions ?? ""} pay={task.pay_rate_usd == null ? null : `$${Number(task.pay_rate_usd).toFixed(2)}`} tier={task.tier_requirement} locked={tier < task.tier_requirement} isSample={false} />)}</div></section>}

        <section className="mt-9"><div className="mb-4 flex items-end justify-between"><div><p className="text-[10px] uppercase tracking-[.16em] text-slate-500">Practice catalog</p><h2 className="mt-1 text-lg font-semibold">Sample briefs</h2></div><p className="text-[10px] text-slate-500">Synthetic content · no pay attached</p></div>{taskLoadError ? <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-8 text-sm text-slate-400">Sample briefs are unavailable until the catalog can be loaded.</div> : samples.length === 0 ? <div className="rounded-2xl border border-white/10 bg-[#101b2b] p-8 text-sm text-slate-400">No sample briefs match this category.</div> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{samples.map((task) => <TaskCard key={task.id} title={task.title} category={catMap.get(task.category_id ?? "") ?? "General"} description={task.description ?? ""} instructions={task.instructions ?? ""} pay={null} tier={task.tier_requirement} locked={tier < task.tier_requirement} isSample />)}</div>}</section>
        <p className="mt-9 text-center text-[11px] text-slate-500">Access, assessment, and sample brief viewing are free. No referral earnings or hidden charges. <Link href="/trust" className="text-[#91bdff] underline underline-offset-4">Read transparency notes</Link>.</p>
      </div>
    </main>
  );
}
