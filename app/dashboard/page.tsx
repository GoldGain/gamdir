import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TaskCard } from "@/components/task-card";
import { taskCardView, type WorkerTaskRow } from "@/components/worker-catalog";
import { WorkerNavigation } from "@/components/worker-navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { VerificationModalProvider } from "@/components/verification-modal";
import { adminDb } from "@/lib/db";
import { getReviewReadiness } from "@/lib/review-readiness";
import { currentUserId } from "@/lib/session";
import { WorkerRail } from "@/components/worker-workspace";
import { ProgressTracker } from "@/components/worker/progress-tracker";
import { RejectionBanner } from "@/components/worker/rejection-banner";
import { nextQualificationStep, qualificationSteps, rejectionReason } from "@/lib/qualification-steps";

export const metadata: Metadata = { title: "Contributor dashboard", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ verified?: string; category?: string; q?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { verified: verifiedParam, category, q } = await searchParams;
  const query = (q ?? "").trim().slice(0, 100);
  const db = adminDb();
  const [profileResult, categoriesResult, tasksResult, documentResult, attemptResult, readiness, approvedDocument, pendingDocuments, pendingAssessment] = await Promise.all([
    db.from("gamdir_profiles").select("email,tier_level,role").eq("id", userId).maybeSingle(),
    db.from("gamdir_categories").select("id,name").order("name").limit(500),
    db.from("gamdir_tasks").select("id,title,description,tier_requirement,category_id,status,is_sample").eq("status", "open").order("tier_requirement").order("title").limit(1000),
    db.from("gamdir_verifications").select("status").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    db.from("gamdir_assessment_attempts").select("review_status").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    getReviewReadiness(),
    db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    db.from("gamdir_verifications").select("id").eq("user_id", userId).eq("status", "pending").limit(1).maybeSingle(),
    db.from("gamdir_assessment_attempts").select("id").eq("user_id", userId).in("review_status", ["pending_review", "pending_admin_review"]).limit(1).maybeSingle(),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const profile = profileResult.data;
  const tier = Number(profile.tier_level ?? 0);
  const qualification = await getWorkerQualification(userId, tier);
  const document = documentResult.data;
  const steps = qualificationSteps({ document: qualification.document, attempt: qualification.attempt, qualified: qualification.qualified, unavailable: qualification.unavailable });
  const nextStep = nextQualificationStep(steps);
  const rejectedReason = rejectionReason(qualification.document);
  // Only the explicit not-approved exception permits a new submission; unexpected RPC errors fail closed.
  const documentsNotApproved = approvedDocument.error?.code === "P0001" && approvedDocument.error.message.includes("documents_not_approved");
  const assessmentPending = ["pending_review", "pending_admin_review"].includes(attemptResult.data?.review_status ?? "");
  const allowDocumentSubmission = !documentResult.error && !attemptResult.error && !pendingDocuments.error && !pendingAssessment.error && !readiness.error && readiness.ready && documentsNotApproved && document?.status !== "pending" && !assessmentPending && !pendingDocuments.data && !pendingAssessment.data;
  const rows = (tasksResult.data ?? []) as WorkerTaskRow[];
  const categories = categoriesResult.data ?? [];
  const catMap = new Map(categories.map((item) => [item.id, item.name]));
  const matches = rows.filter((task) => (!category || catMap.get(task.category_id ?? "") === category) && (!query || `${task.title} ${task.description ?? ""} ${catMap.get(task.category_id ?? "") ?? ""}`.toLowerCase().includes(query.toLowerCase())));
  const samples = matches.filter((task) => task.is_sample);
  const live = matches.filter((task) => !task.is_sample);
  const allSamples = rows.filter((task) => task.is_sample).length;
  const allLive = rows.length - allSamples;
  const taskLoadError = Boolean(tasksResult.error || categoriesResult.error);
  const categoryHref = (name?: string) => {
    const params = new URLSearchParams();
    if (name) params.set("category", name);
    if (query) params.set("q", query);
    return `/dashboard${params.size ? `?${params.toString()}` : ""}#marketplace`;
  };
  const card = (task: WorkerTaskRow) => <TaskCard key={task.id} {...taskCardView(task, catMap.get(task.category_id ?? "") ?? "General", qualification.qualified)} />;
  return <main className="min-h-screen bg-[#09111c] text-white">
    <WorkerNavigation active="dashboard" email={profile.email} isAdmin={profile.role === "admin"} />
    <VerificationModalProvider allowSubmission={allowDocumentSubmission}>
    <div className="mx-auto max-w-[1440px] px-5 pb-16 pt-8 sm:px-8 sm:pt-11 lg:px-10">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div><p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Contributor workspace <span className="mx-2 text-slate-600">/</span> Overview</p><h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Your workspace, at a glance.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Explore the marketplace, track your qualification, and manage your payout preferences in one place.</p></div>
        <Link href="#marketplace" className="inline-flex items-center gap-4 rounded-lg bg-[#5be0cd] px-5 py-3 text-sm font-semibold text-[#09211e] transition hover:bg-[#91f1e2]">Explore marketplace <span aria-hidden="true">↗</span></Link>
      </div>
      {verifiedParam && qualification.qualified && <p role="status" className="mt-6 rounded-xl border border-[#5be0cd]/20 bg-[#5be0cd]/[.06] p-4 text-sm text-[#a4ece3]">Your documents and assessment have been approved. You can now open eligible briefs.</p>}

      {rejectedReason && <div className="mt-6"><RejectionBanner reason={rejectedReason} /></div>}
      {!rejectedReason && nextStep && !qualification.qualified && <p className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-white/[.08] bg-[#101c2a] px-4 py-3 text-xs leading-5 text-slate-400"><span className="font-mono text-[10px] uppercase tracking-[.14em] text-[#7edfcf]">Next step</span><span className="text-slate-200">{nextStep.title}.</span><span>{nextStep.detail}</span>{nextStep.cta && <Link href={nextStep.href} className="font-medium text-[#8de7d9] hover:text-white">{nextStep.cta} →</Link>}</p>}      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Practice briefs</p><p className="mt-3 text-3xl font-semibold tracking-tight">{taskLoadError ? "—" : allSamples}</p><p className="mt-2 text-[11px] text-slate-500">Explore at your own pace</p></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Live listings</p><p className="mt-3 text-3xl font-semibold tracking-tight">{taskLoadError ? "—" : allLive}</p><p className="mt-2 text-[11px] text-slate-500">Open non-sample listings</p></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Qualification</p><p className={`mt-4 text-sm font-semibold ${qualification.qualified ? "text-[#8de7d9]" : "text-amber-200"}`}>{qualification.unavailable ? "Status unavailable" : qualification.qualified ? "Approved" : "Verification needed"}</p><p className="mt-3 text-[11px] text-slate-500">{qualification.qualified ? "Documents & assessment approved" : "Required to open a brief"}</p></div>
        <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5"><p className="text-xs text-slate-400">Payout settings</p><p className="mt-4 text-sm font-semibold text-slate-200">Your preferences</p><Link href="/dashboard/payouts" className="mt-3 inline-block text-[11px] font-medium text-[#86e7d8] hover:underline">Manage payout method ↗</Link></div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_280px]">
        <section className="rounded-xl border border-white/[.08] bg-[#101c2a] p-5 sm:p-6" aria-label="Application progress">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.17em] text-[#7edfcf]">Application tracker</p><h2 className="mt-2 text-lg font-semibold">Five steps to task access</h2><p className="mt-1 text-xs text-slate-500">Each step unlocks only after an administrator approves the one before it.</p></div><Link href="/dashboard/activity" className="text-xs text-[#8de7d9] hover:text-white">View activity ↗</Link></div>
          <div className="mt-5"><ProgressTracker steps={steps} /></div>
        </section>
        <WorkerRail qualification={qualification} nextHref={qualification.qualified ? "#marketplace" : "/dashboard/verify"} nextLabel={qualification.qualified ? "Open marketplace" : "Continue qualification"} />
      </div>
      {!qualification.qualified && <div className="mt-5 flex flex-col justify-between gap-4 rounded-xl border border-[#5be0cd]/15 bg-[#12302e]/35 p-5 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-white">{qualification.unavailable ? "Qualification status could not be confirmed" : "Ready to open a brief?"}</p><p className="mt-1 text-xs leading-5 text-slate-400">{qualification.unavailable ? "You can still browse. Brief details stay locked until your status can be confirmed." : "Browse freely now. Complete document review and the assessment to unlock brief details."}</p></div><Link href="/dashboard/verify" className="shrink-0 text-sm font-medium text-[#8de7d9] hover:text-white">View verification steps →</Link></div>}
      <section id="marketplace" className="scroll-mt-6 pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Discover work</p><h2 className="mt-2 text-2xl font-semibold tracking-[-.03em]">Task Marketplace</h2><p className="mt-2 text-sm text-slate-400">Find a brief by category or search the catalog.</p></div><span className="rounded-md border border-white/10 px-3 py-2 text-xs text-slate-400">{taskLoadError ? "Catalog unavailable" : `${matches.length} ${matches.length === 1 ? "brief" : "briefs"} shown`}</span></div>
        <div className="mt-6 rounded-xl border border-amber-200/15 bg-[#332b1d]/35 px-5 py-4"><p className="text-sm font-medium leading-6 text-amber-100">Preview: Practice Briefs (Unpaid). Live paid client tasks will appear here as they are onboarded.</p><p className="mt-1 text-xs leading-5 text-amber-100/65">Practice briefs are synthetic, not client assignments. A listing does not claim work, guarantee income, or initiate a payment.</p></div>
        <div className="mt-6 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between"><div className="flex flex-wrap gap-2"><Link href={categoryHref()} className={`rounded-lg px-3.5 py-2 text-xs ${!category ? "bg-[#d7f7ef] font-semibold text-[#12241f]" : "border border-white/10 text-slate-400 hover:text-white"}`}>All categories</Link>{categories.map((item) => <Link key={item.id} href={categoryHref(item.name)} className={`rounded-lg px-3.5 py-2 text-xs ${category === item.name ? "bg-[#d7f7ef] font-semibold text-[#12241f]" : "border border-white/10 text-slate-400 hover:text-white"}`}>{item.name}</Link>)}</div><form action="/dashboard#marketplace" className="flex shrink-0 gap-2"><label className="sr-only" htmlFor="worker-task-search">Search briefs</label>{category && <input type="hidden" name="category" value={category} />}<input id="worker-task-search" name="q" defaultValue={query} maxLength={100} placeholder="Search briefs" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#101c2a] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#5be0cd] sm:w-52" /><button className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:text-white">Search</button></form></div>
        {taskLoadError ? <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/[.06] p-5 text-sm leading-6 text-rose-100">The catalog could not be loaded reliably. Please try again; a blank result does not confirm that no work exists.</p> : <>
          {live.length > 0 && <section className="mt-9"><div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.15em] text-[#7edfcf]">Non-sample</p><h3 className="mt-1 text-lg font-semibold">Live listings</h3></div><p className="text-right text-[11px] text-slate-500">Confirm terms and country eligibility on each listing</p></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{live.map(card)}</div></section>}
          <section className="mt-9"><div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Explore the catalog</p><h3 className="mt-1 text-lg font-semibold">Practice briefs</h3></div><p className="text-right text-[11px] text-slate-500">Unpaid · synthetic content</p></div>{samples.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{samples.map(card)}</div> : <div className="rounded-xl border border-white/[.08] bg-[#101c2a] p-7 text-sm text-slate-400">No practice briefs match these filters. <Link href="/dashboard#marketplace" className="text-[#8de7d9] hover:underline">Clear filters</Link></div>}</section>
        </>}
      </section>
      <p className="mt-10 text-center text-xs leading-5 text-slate-500">Access, qualification and practice are free. <Link href="/trust" className="text-[#8bbcff] underline underline-offset-4">Read transparency notes</Link>.</p>
    </div>
    </VerificationModalProvider>
  </main>;
}
