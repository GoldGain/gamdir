import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TaskCard } from "@/components/task-card";
import { taskCardView, type WorkerTaskRow } from "@/components/worker-catalog";
import { WorkerNavigation } from "@/components/worker-navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { VerificationModalProvider } from "@/components/verification-modal";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { currentUserId } from "@/lib/session";
import { WorkerRail } from "@/components/worker-workspace";
import { ProgressTracker } from "@/components/worker/progress-tracker";
import { RejectionBanner } from "@/components/worker/rejection-banner";
import { nextQualificationStep, qualificationSteps, rejectionReason } from "@/lib/qualification-steps";
import { getLatestInterview } from "@/lib/interview-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contributor dashboard", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

const CATALOG_PAGE_SIZE = 24;


/** Never leave the dashboard waiting forever on a degraded auxiliary query. */
async function withTimeout<T>(promise: PromiseLike<T>, fallback: T, timeoutMs = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), timeoutMs); }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ verified?: string; interview?: string; category?: string; q?: string; page?: string }> }) {
  const userId = await withTimeout(currentUserId(), "__session_timeout__");
  if (userId === "__session_timeout__") throw new Error("dashboard_session_unavailable");
  if (!userId) redirect("/login");
  const { verified: verifiedParam, interview: interviewParam, category, q, page: pageParam } = await searchParams;
  const query = (q ?? "").trim().slice(0, 100);
  const pageNumber = Number.parseInt(pageParam ?? "0", 10);
  const page = Number.isSafeInteger(pageNumber) && pageNumber >= 0 ? Math.min(pageNumber, 40000) : 0;
  const db = adminDb();
  const failed = (message: string) => ({ message, details: "", hint: "", code: "TIMEOUT", name: "PostgrestError", toJSON: () => ({ message }) });
  const [profileResult, categoriesResult, tasksResult, documentResult, openWorkResult, reviewWorkResult, rejectedWorkResult] = await Promise.all([
    withTimeout<any>(db.from("gamdir_profiles").select("email,tier_level,tier_promotion_notice,role,wallet_balance_usd").eq("id", userId).maybeSingle(), { data: null, error: failed("Profile lookup timed out") }),
    withTimeout<any>(db.from("gamdir_categories").select("id,name").order("name").limit(500), { data: [], error: failed("Category lookup timed out") }),
    withTimeout<any>(db.rpc("list_gamdir_public_tasks", { p_query: query || null, p_category: category || null, p_offset: page * CATALOG_PAGE_SIZE, p_limit: CATALOG_PAGE_SIZE }), { data: [], error: failed("Catalog lookup timed out") }),
    withTimeout<any>(db.from("gamdir_verifications").select("status").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(), { data: null, error: failed("Document lookup timed out") }),
    withTimeout<any>(db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }).eq("user_id", userId).in("status", ["assigned", "in_progress"]), { data: null, error: failed("Work lookup timed out"), count: null }),
    withTimeout<any>(db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "submitted"), { data: null, error: failed("Review lookup timed out"), count: null }),
    withTimeout<any>(db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "rejected"), { data: null, error: failed("Rejection lookup timed out"), count: null }),
  ]);
  if (profileResult.error || !profileResult.data) throw new Error("dashboard_profile_unavailable");
  const profile = profileResult.data;
  const tier = Number(profile.tier_level ?? 0);
  const qualification = await withTimeout<any>(getWorkerQualification(userId, tier), { qualified: false, writtenQualified: false, unavailable: true, document: null, attempt: null });
  const latestInterview = await withTimeout<any>(getLatestInterview(userId), { record: null, error: true });
  // The dashboard is always the stable landing page. Unqualified workers see the
  // onboarding prompt and locked task cards; only detail access is gated server-side.
  const document = documentResult.data;
  const steps = qualificationSteps({
    document: qualification.document,
    attempt: qualification.attempt,
    qualified: qualification.qualified,
    interview: latestInterview.record ? {
      status: latestInterview.record.status,
      score: latestInterview.record.overall_score,
      rejectionReason: latestInterview.record.rejection_reason,
    } : null,
    unavailable: qualification.unavailable,
  });
  const nextStep = nextQualificationStep(steps);
  const rejectedWorkCount = rejectedWorkResult.error ? 0 : rejectedWorkResult.count ?? 0;
  const rejectedReason = rejectionReason(qualification.document);
  const interviewPassed = latestInterview.record?.status === "approved";
  const allowDocumentSubmission = !documentResult.error && interviewPassed && document?.status !== "pending" && document?.status !== "approved";
  const rows = (tasksResult.data ?? []) as (WorkerTaskRow & { category_name: string | null; total_count: number | string })[];
  const totalCatalog = rows[0]?.total_count == null ? 0 : Number(rows[0].total_count);
  const allCategories = (categoriesResult.data ?? []) as { id: string; name: string }[];
  const catMap = new Map(allCategories.map((item) => [item.id, item.name]));
  const categories = allCategories;
  const live = rows;
  const taskLoadError = Boolean(tasksResult.error || categoriesResult.error);
  const categoryHref = (name?: string) => {
    const params = new URLSearchParams();
    if (name) params.set("category", name);
    if (query) params.set("q", query);
    return `/dashboard${params.size ? `?${params.toString()}` : ""}#marketplace`;
  };
  const card = (task: WorkerTaskRow) => <TaskCard key={task.id} {...taskCardView(task, catMap.get(task.category_id ?? "") ?? "General", qualification.qualified)} />;
  return <main id="main-content" className="min-h-screen bg-[#09111c] text-white">
    <WorkerNavigation active="dashboard" email={profile.email} isAdmin={profile.role === "admin"} />
    <VerificationModalProvider allowSubmission={allowDocumentSubmission}>
    <div className="mx-auto max-w-[1440px] px-5 pb-16 pt-8 sm:px-8 sm:pt-11 lg:px-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div><p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Contributor workspace <span className="mx-2 text-slate-600">/</span> Overview</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Your workspace, at a glance.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Explore public training briefs, track your qualification, and manage your payout preferences in one place.</p></div>
        <Link href="#marketplace" className="inline-flex items-center gap-4 rounded-lg bg-[#5be0cd] px-5 py-3 text-sm font-semibold text-[#09211e] transition hover:bg-[#91f1e2]">Explore training briefs <span aria-hidden="true">↗</span></Link>
      </div>
      {(verifiedParam || interviewParam === "approved") && qualification.qualified && <p role="status" className="mt-6 rounded-xl border border-[#5be0cd]/20 bg-[#5be0cd]/[.06] p-4 text-sm text-[#a4ece3]">Your voice interview and documents are approved. You can now open eligible briefs.</p>}
      {profile.tier_promotion_notice && <p role="status" className="mt-6 rounded-xl border border-[#5be0cd]/30 bg-[#5be0cd]/[.08] p-4 text-sm font-semibold text-[#c5f7f0]">{profile.tier_promotion_notice}</p>}
      <p className="mt-4 rounded-xl border border-white/[.08] bg-[#101c2a] px-4 py-3 text-xs leading-5 text-slate-400">Task reviews take up to 72 hours. Withdrawals are available on Wednesdays only, limited to one request per Wednesday, and processed within up to 72 hours.</p>


      {rejectedReason && <div className="mt-6"><RejectionBanner reason={rejectedReason} /></div>}
      {rejectedWorkCount > 0 && <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/40 bg-red-500/[.12] px-4 py-3.5 text-sm text-red-100">
        <p className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-red-500 text-xs font-bold text-white">!</span>Task Rejected - You cannot retry {rejectedWorkCount === 1 ? "this task" : "these tasks"}.</p>
        <Link href="/dashboard/tasks?view=rejected" className="shrink-0 rounded-lg border border-red-300/40 px-3 py-1.5 text-xs font-medium text-red-50 transition hover:bg-red-500/20">View rejected {rejectedWorkCount === 1 ? "task" : "tasks"} →</Link>
      </div>}
      {!rejectedReason && nextStep && !qualification.qualified && <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-white/[.08] bg-[#101c2a] px-4 py-3 text-xs leading-5 text-slate-400"><span className="font-mono text-[10px] uppercase tracking-[.14em] text-[#7edfcf]">Next step</span><span className="text-slate-200">{nextStep.title}.</span><span>{nextStep.detail}</span>{nextStep.cta && <Link href={nextStep.href} className="font-medium text-[#8de7d9] hover:text-white">{nextStep.cta} →</Link>}</p>}      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Open work tickets</p><p className="mt-3 text-3xl font-semibold tracking-tight">{openWorkResult.error ? "—" : openWorkResult.count ?? 0}</p><Link href="/dashboard/tasks" className="mt-2 inline-block text-[11px] font-medium text-[#86e7d8] hover:underline">Open work queue ↗</Link></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">In QA review</p><p className="mt-3 text-3xl font-semibold tracking-tight text-amber-200">{reviewWorkResult.error ? "—" : reviewWorkResult.count ?? 0}</p><p className="mt-2 text-[11px] text-slate-500">Submissions checked by the research team</p></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Qualification</p><p className={`mt-4 text-sm font-semibold ${qualification.qualified ? "text-[#8de7d9]" : "text-amber-200"}`}>{qualification.unavailable ? "Status unavailable" : qualification.qualified ? "Approved" : "Verification needed"}</p><p className="mt-3 text-[11px] text-slate-500">{qualification.qualified ? "Contributor access enabled" : "Required to open a brief"}</p></div>
        <div className="rounded-xl border border-[#5be0cd]/20 bg-[linear-gradient(135deg,rgba(91,224,205,.08),rgba(16,28,42,.6))] p-5"><p className="text-xs text-slate-400">Wallet balance</p><p className="mt-3 text-3xl font-semibold tracking-tight text-white">{formatUsd(profile.wallet_balance_usd ?? 0)}</p><Link href="/dashboard/payouts" className="mt-2 inline-block text-[11px] font-medium text-[#86e7d8] hover:underline">Payout settings ↗</Link></div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_280px]">
        <section className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5 sm:p-6" aria-label="Application progress">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#7edfcf]">Application tracker</p><h2 className="mt-2 text-lg font-semibold">Four steps to task access</h2><p className="mt-1 text-xs text-slate-500">Start with the AI voice interview. A score of 80/100 (80%) or higher unlocks document upload automatically. Lower scores stay pending administrator review; manual interview approval unlocks the same document step. Both documents must then be approved before tasks unlock.</p></div><Link href="/dashboard/activity" className="text-xs text-[#8de7d9] hover:text-white">View activity ↗</Link></div>
          <div className="mt-5"><ProgressTracker steps={steps} /></div>
        </section>
        <WorkerRail qualification={qualification} nextHref={qualification.qualified ? "#marketplace" : nextStep?.href ?? "/dashboard/verify"} nextLabel={qualification.qualified ? "Open marketplace" : nextStep?.cta ?? "Continue qualification"} />
      </div>
      {!qualification.qualified && <div className="mt-5 flex flex-col justify-between gap-4 rounded-xl border border-[#5be0cd]/15 bg-[#12302e]/35 p-5 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-white">{qualification.unavailable ? "Qualification status could not be confirmed" : nextStep?.title ?? "Continue onboarding"}</p><p className="mt-1 text-xs leading-5 text-slate-400">{qualification.unavailable ? "You can still browse. Brief details stay locked until your status can be confirmed." : nextStep?.detail ?? "Complete each step in order to unlock brief details."}</p></div><Link href={nextStep?.href ?? "/dashboard/verify"} className="shrink-0 text-sm font-medium text-[#8de7d9] hover:text-white">{nextStep?.cta ?? "View verification steps"} →</Link></div>}
      <section id="marketplace" className="scroll-mt-6 pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">AI research and model training</p><h2 className="mt-2 text-2xl font-semibold tracking-[-.03em]">Public training briefs</h2><p className="mt-2 text-sm text-slate-400">Only open, public briefs appear here. Search the full catalog or filter by category.</p></div><span className="rounded-md border border-white/10 px-3 py-2 text-xs text-slate-400">{taskLoadError ? "Catalog unavailable" : `${live.length} of ${totalCatalog} briefs shown`}</span></div>
        <div className="mt-6 rounded-xl border border-[#26d6c2]/20 bg-[#12302e]/35 px-5 py-4"><p className="text-sm font-semibold leading-6 text-white">Every brief is paid research work.</p><p className="mt-1 text-xs leading-5 text-slate-300">Review the scope, tool requirements and rate before opening a brief. Payment is released after research-team QA approval.</p></div>
        <div className="mt-6 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between"><div className="flex flex-wrap gap-2"><Link href={categoryHref()} className={`rounded-lg px-3.5 py-2 text-xs ${!category ? "bg-[#d7f7ef] font-semibold text-[#12241f]" : "border border-white/10 text-slate-400 hover:text-white"}`}>All categories</Link>{categories.map((item) => <Link key={item.id} href={categoryHref(item.name)} className={`rounded-lg px-3.5 py-2 text-xs ${category === item.name ? "bg-[#d7f7ef] font-semibold text-[#12241f]" : "border border-white/10 text-slate-400 hover:text-white"}`}>{item.name}</Link>)}</div><form action="/dashboard#marketplace" className="flex shrink-0 gap-2"><label className="sr-only" htmlFor="worker-task-search">Search briefs</label>{category && <input type="hidden" name="category" value={category} />}<input id="worker-task-search" name="q" defaultValue={query} maxLength={100} placeholder="Search briefs" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#101c2a] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#5be0cd] sm:w-52" /><button className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:text-white">Search</button></form></div>
        {taskLoadError ? <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-5 text-sm leading-6 text-rose-100">The catalog could not be loaded reliably. Please try again; a blank result does not confirm that no work exists.</p> : <>
          {live.length > 0 && <section className="mt-9"><div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.15em] text-[#7edfcf]">Public catalog</p><h3 className="mt-1 text-lg font-semibold">Paid Research Briefs</h3></div><p className="text-right text-[11px] text-slate-500">Rates shown before assignment</p></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{live.map(card)}</div></section>}
          {live.length === 0 && <div className="mt-9 rounded-xl border border-white/[.08] bg-[#101c2a] p-7 text-sm text-slate-400">No training briefs match these filters. <Link href="/dashboard#marketplace" className="text-[#8de7d9] hover:underline">Clear filters</Link></div>}
          {totalCatalog > CATALOG_PAGE_SIZE && <nav aria-label="Marketplace pagination" className="mt-7 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            {(() => { const params = new URLSearchParams(); if (query) params.set("q", query); if (category) params.set("category", category); if (page > 0) params.set("page", String(page - 1)); return <Link href={`/dashboard${params.size ? `?${params.toString()}` : ""}#marketplace`} aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-30" : "rounded-lg border border-white/10 px-3 py-2 hover:text-white"}>← Previous</Link>; })()}
            <span className="font-mono text-[11px]">Page {page + 1} of {Math.ceil(totalCatalog / CATALOG_PAGE_SIZE)} · {totalCatalog} briefs</span>
            {(() => { const params = new URLSearchParams(); if (query) params.set("q", query); if (category) params.set("category", category); params.set("page", String(page + 1)); return <Link href={`/dashboard?${params.toString()}#marketplace`} aria-disabled={(page + 1) * CATALOG_PAGE_SIZE >= totalCatalog} className={(page + 1) * CATALOG_PAGE_SIZE >= totalCatalog ? "pointer-events-none opacity-30" : "rounded-lg border border-white/10 px-3 py-2 hover:text-white"}>Next →</Link>; })()}
          </nav>}
        </>}
      </section>
      <p className="mt-10 text-center text-xs leading-5 text-slate-500">Task rates are shown on each brief before assignment. <Link href="/trust" className="text-[#8bbcff] underline underline-offset-4">Read contributor and task details</Link>.</p>
    </div>
    </VerificationModalProvider>
  </main>;
}
