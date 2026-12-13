import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { formatUsd } from "@/lib/currency";
import { WorkerNavigation } from "@/components/worker-navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { TaskTicket, type BoardTicket } from "@/components/worker/task-ticket";
import { ticketStatus } from "@/lib/task-work";

export const metadata: Metadata = { title: "My work queue", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";

type View = "all" | "active" | "review" | "approved" | "rejected";

const VIEWS: { key: View; label: string }[] = [
  { key: "all", label: "All tickets" },
  { key: "active", label: "To do" },
  { key: "review", label: "In review" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

export default async function MyTasksPage({ searchParams }: { searchParams: Promise<{ view?: string; submitted?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const params = await searchParams;
  const view: View = (VIEWS.some((item) => item.key === params.view) ? params.view : "all") as View;
  const db = adminDb();
  const [profileResult, boardResult] = await Promise.all([
    db.from("gamdir_profiles").select("email,role,tier_level,wallet_balance_usd").eq("id", userId).maybeSingle(),
    db.rpc("get_gamdir_worker_task_board", { p_user_id: userId }),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const profile = profileResult.data;
  const qualification = await getWorkerQualification(userId, Number(profile.tier_level ?? 0));
  if (!qualification.qualified && !qualification.manualOverride && profile.role !== "admin") {
    const [interview, documents, written] = await Promise.all([
      db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }),
      db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
      db.rpc("gamdir_written_assessment_is_approved", { p_user_id: userId }),
    ]);
    if (interview.error || interview.data !== true) redirect("/dashboard/interview");
    if (documents.error || !documents.data) redirect("/dashboard/verify");
    if (written.error || written.data !== true) redirect("/dashboard/assessment");
    redirect("/dashboard");
  }
  const tickets = (boardResult.data ?? []) as BoardTicket[];

  const decorated = tickets.map((ticket) => ({ ticket, status: ticketStatus(ticket.assignment_status, ticket.submission_status) }));
  const active = decorated.filter((item) => ["pending", "in_progress", "revision"].includes(item.status));
  const review = decorated.filter((item) => item.status === "submitted");
  const approved = decorated.filter((item) => item.status === "approved");
  const rejected = decorated.filter((item) => item.status === "rejected");
  const cancelled = decorated.filter((item) => item.status === "cancelled");
  const shown = view === "active" ? active : view === "review" ? review : view === "approved" ? approved : view === "rejected" ? rejected : [...active, ...review, ...approved, ...rejected, ...cancelled];
  const earned = approved.reduce((sum, item) => sum + (item.ticket.is_sample ? 0 : Number(item.ticket.pay_rate_usd)), 0);
  const wallet = Number(profile.wallet_balance_usd ?? 0);
  const counts: Record<View, number> = { all: tickets.length, active: active.length, review: review.length, approved: approved.length, rejected: rejected.length };

  return (
    <main id="main-content" className="min-h-screen bg-[#09111c] text-white">
      <WorkerNavigation active="tasks" email={profile.email} isAdmin={profile.role === "admin"} />
      <div className="mx-auto max-w-[1240px] px-5 pb-20 pt-8 sm:px-8 sm:pt-10 lg:px-10">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-[#5fd9c9]">Contributor workspace <span className="mx-2 text-slate-600">/</span> Work queue</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-.045em] sm:text-[40px]">My work queue</h1>
            <p className="mt-3 text-sm leading-6 text-slate-400">Every ticket is a private assignment from the Gamdir research team. Open a ticket to work in the annotation studio, submit your output, and track QA and payment in one place.</p>
          </div>
          <Link href="/dashboard#marketplace" className="inline-flex items-center gap-2 rounded-lg border border-white/12 px-4 py-2.5 text-xs font-medium text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white">Browse marketplace <span aria-hidden="true">↗</span></Link>
        </header>

        {params.submitted && (
          <p role="status" className="mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.07] px-4 py-3 text-sm text-[#b9f7ec]">
            <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-[#2ee6c8] text-[11px] font-bold text-[#06211d]">✓</span>
            Work submitted. Your ticket is now in the QA review queue; payment is released when an administrator approves it.
          </p>
        )}

        {boardResult.error && <p role="alert" className="mt-6 rounded-xl border border-rose-300/25 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100">Your work queue could not be loaded. A blank board does not mean you have no assignments; refresh before starting work.</p>}

        <section aria-label="Work summary" className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-white/[.08] bg-[#0e1b2a] p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Open tickets</p>
            <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-white">{active.length}</p>
            <p className="mt-2 text-[11px] text-slate-500">{rejected.length > 0 ? `${rejected.length} permanently rejected` : "No rejected tasks"}</p>
          </div>
          <div className="rounded-xl border border-white/[.08] bg-[#0e1b2a] p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">In QA review</p>
            <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-amber-200">{review.length}</p>
            <p className="mt-2 text-[11px] text-slate-500">Checked by the research team</p>
          </div>
          <div className="rounded-xl border border-white/[.08] bg-[#0e1b2a] p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Approved work</p>
            <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-[#8bf1e2]">{approved.length}</p>
            <p className="mt-2 text-[11px] text-slate-500">{earned > 0 ? `${formatUsd(earned)} earned from approved tickets` : "Quality-approved submissions"}</p>
          </div>
          <div className="rounded-xl border border-[#2ee6c8]/20 bg-[linear-gradient(135deg,rgba(46,230,200,.09),rgba(14,27,42,.6))] p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#8bf1e2]">Wallet balance</p>
            <p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-white">{formatUsd(wallet)}</p>
            <Link href="/dashboard/payouts" className="mt-2 inline-block text-[11px] font-medium text-[#8bf1e2] hover:underline">Withdrawal settings ↗</Link>
          </div>
        </section>

        <section aria-label="Workflow" className="mt-5 grid gap-px overflow-hidden rounded-xl border border-white/[.07] bg-white/[.06] sm:grid-cols-4">
          {[
            ["01", "Open the ticket", "Read the brief and start the clock."],
            ["02", "Complete the work", "Use the built-in annotation studio."],
            ["03", "QA review", "The research team checks quality."],
            ["04", "Get paid", "Approval credits your wallet instantly."],
          ].map(([step, title, detail]) => (
            <div key={step} className="bg-[#0b1724] px-4 py-4">
              <p className="font-mono text-[10px] text-[#5fd9c9]">{step}</p>
              <p className="mt-1.5 text-xs font-semibold text-white">{title}</p>
              <p className="mt-1 text-[11px] leading-5 text-slate-500">{detail}</p>
            </div>
          ))}
        </section>

        <div className="mt-9 flex flex-wrap items-center justify-between gap-4 border-b border-white/[.07]">
          <nav aria-label="Filter tickets" className="flex flex-wrap gap-1">
            {VIEWS.map((item) => (
              <Link
                key={item.key}
                href={item.key === "all" ? "/dashboard/tasks" : `/dashboard/tasks?view=${item.key}`}
                aria-current={view === item.key ? "page" : undefined}
                className={`relative px-3.5 py-3 text-xs transition ${view === item.key ? "font-semibold text-white" : "text-slate-400 hover:text-white"}`}
              >
                {item.label}
                <span className="ml-1.5 font-mono text-[10px] text-slate-500">{counts[item.key]}</span>
                {view === item.key && <span aria-hidden="true" className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[#2ee6c8]" />}
              </Link>
            ))}
          </nav>
          <p className="pb-2.5 text-[11px] text-slate-500">Private to your account</p>
        </div>

        {rejected.length > 0 && view !== "rejected" && (
          <p role="status" className="mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-red-400/35 bg-red-500/[.10] px-4 py-3 text-sm font-medium text-red-100">
            <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-red-500 text-[11px] font-bold text-white">!</span>
            {rejected.length} task{rejected.length === 1 ? " was" : "s were"} rejected permanently. Task Rejected - You cannot retry {rejected.length === 1 ? "this task" : "these tasks"}.
          </p>
        )}

        <section aria-label="Tickets" className="mt-6">
          {boardResult.error ? null : shown.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-white/[.015] px-6 py-16 text-center">
              <span aria-hidden="true" className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-white/10 text-slate-500">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M8 3v3m8-3v3M8 11h8M8 15h5" /></svg>
              </span>
              <p className="mt-4 text-sm font-medium text-white">{view === "all" ? "No work tickets yet" : `No ${VIEWS.find((item) => item.key === view)?.label.toLowerCase()} tickets`}</p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-slate-500">{view === "rejected" ? "Rejected tasks are permanent: they cannot be retried, revised or reassigned to you." : "When the Gamdir research team assigns you a brief, it appears here as a private work ticket with its instructions, rate and due date."}</p>
              <Link href="/dashboard#marketplace" className="mt-5 inline-flex rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-200 hover:text-white">Explore training briefs →</Link>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {shown.map(({ ticket }) => <TaskTicket key={ticket.assignment_id} ticket={ticket} />)}
            </div>
          )}
        </section>

        <p className="mt-10 text-center text-[11px] leading-5 text-slate-600">Payment is released only after QA approval. Practice tickets are unpaid. <Link href="/trust" className="text-slate-400 underline underline-offset-4">Read the contributor terms</Link>.</p>
      </div>
    </main>
  );
}
