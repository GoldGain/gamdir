import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { formatUsd } from "@/lib/currency";
import { WorkerNavigation } from "@/components/worker-navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { assignmentStatusLabel, assignmentStatusTone, formatDueDate } from "@/lib/task-assignment";

export const metadata: Metadata = { title: "My assigned tasks", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };
export const dynamic = "force-dynamic";

type Assignment = {
  assignment_id: string;
  task_id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  category_name: string | null;
  status: string;
  note: string | null;
  due_at: string | null;
  assigned_at: string;
  is_sample: boolean;
  pay_rate_usd: number | string;
};

const tone: Record<"good" | "warn" | "neutral", string> = {
  good: "border-[#2ee6c8]/35 bg-[#2ee6c8]/10 text-[#b9f7ec]",
  warn: "border-amber-300/30 bg-amber-300/10 text-amber-100",
  neutral: "border-white/10 bg-white/[.03] text-slate-400",
};

function date(value: string | null) {
  if (!value) return "—";
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default async function MyTasksPage() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profileResult, assignmentsResult] = await Promise.all([
    db.from("gamdir_profiles").select("email,role,tier_level").eq("id", userId).maybeSingle(),
    db.rpc("get_gamdir_worker_assignments", { p_user_id: userId }),
  ]);
  if (profileResult.error || !profileResult.data) redirect("/login?error=status");
  const profile = profileResult.data;
  const qualification = await getWorkerQualification(userId, Number(profile.tier_level ?? 0));
  const assignments = (assignmentsResult.data ?? []) as Assignment[];
  const active = assignments.filter((item) => ["assigned", "in_progress", "submitted"].includes(item.status));
  const done = assignments.filter((item) => item.status === "completed");
  const cancelled = assignments.filter((item) => item.status === "cancelled");

  return (
    <main className="min-h-screen bg-[#09111c] text-white">
      <WorkerNavigation active="tasks" email={profile.email} isAdmin={profile.role === "admin"} />
      <div className="mx-auto max-w-[1200px] px-5 pb-16 pt-8 sm:px-8 sm:pt-11 lg:px-10">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.19em] text-[#7edfcf]">Contributor workspace <span className="mx-2 text-slate-600">/</span> My tasks</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">My assigned tasks</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">Your private AI training assignments, task instructions and due dates appear here after a Gamdir administrator assigns them.</p>
          </div>
          <Link href="/dashboard#marketplace" className="inline-flex items-center gap-2 rounded-lg border border-white/12 px-4 py-2.5 text-sm text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white">Browse marketplace ↗</Link>
        </header>

        {assignmentsResult.error && <p role="alert" className="mt-6 rounded-xl border border-rose-300/25 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100">Your assigned tasks could not be loaded. A blank page does not mean you have no assignments; refresh before starting work.</p>}
        {!qualification.qualified && !qualification.unavailable && (
          <p role="status" className="mt-6 rounded-xl border border-amber-300/25 bg-amber-300/[.06] p-4 text-sm leading-6 text-amber-50">Task access is locked until both administrator reviews are approved. <Link href="/dashboard/verify" className="font-medium underline">View your application steps</Link>.</p>
        )}

        <section aria-label="Active assignments" className="mt-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-lg font-semibold">Active assignments <span className="ml-1 font-mono text-xs text-slate-500">{active.length}</span></h2>
            {active.some((item) => item.due_at) && <p className="text-[11px] text-slate-500">Due dates are shown in your local time</p>}
          </div>
          {assignmentsResult.error ? null : active.length === 0 ? (
            <div className="mt-4 rounded-xl border border-white/[.08] bg-[#101c2a] p-8 text-center">
              <p className="text-sm font-medium text-white">No active assignments yet</p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-slate-500">When an administrator assigns a brief to you, it will appear here with its instructions and due date.</p>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {active.map((item) => (
                <article key={item.assignment_id} className="rounded-2xl border border-white/[.08] bg-[#0f1d2e]/70 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">{item.category_name || "General"} · {item.is_sample ? "Sample" : Number(item.pay_rate_usd) > 0 ? `${formatUsd(item.pay_rate_usd)} per task` : "Rate not set"}</p>
                      <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${tone[assignmentStatusTone(item.status)]}`}>{assignmentStatusLabel(item.status)}</span>
                  </div>
                  {item.description && <p className="mt-3 text-sm leading-6 text-slate-300">{item.description}</p>}
                  {item.instructions && (
                    <details className="mt-3 rounded-xl border border-white/[.07] bg-white/[.02] p-4">
                      <summary className="cursor-pointer text-xs font-medium text-[#8ff3e4]">Read the task instructions</summary>
                      <p className="mt-3 whitespace-pre-wrap break-words text-xs leading-6 text-slate-300">{item.instructions}</p>
                    </details>
                  )}
                  {item.note && <p className="mt-3 rounded-lg border border-white/[.06] bg-white/[.02] px-3 py-2 text-xs leading-5 text-slate-400">Note from Gamdir: {item.note}</p>}
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[.06] pt-3 text-[11px]">
                    <div><dt className="text-slate-500">Due</dt><dd className="mt-0.5 text-slate-200">{formatDueDate(item.due_at)}</dd></div>
                    <div><dt className="text-slate-500">Assigned</dt><dd className="mt-0.5 text-slate-200">{date(item.assigned_at)}</dd></div>
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>

        {(done.length > 0 || cancelled.length > 0) && (
          <section aria-label="Completed assignments" className="mt-10">
            <h2 className="text-lg font-semibold">History</h2>
            <div className="mt-4 overflow-x-auto rounded-xl border border-white/[.08]">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <caption className="sr-only">Completed and cancelled assignments</caption>
                <thead className="bg-white/[.03] font-mono text-[10px] uppercase tracking-[.12em] text-slate-500">
                  <tr><th scope="col" className="px-4 py-3 font-medium">Task</th><th scope="col" className="px-4 py-3 font-medium">Category</th><th scope="col" className="px-4 py-3 font-medium">Assigned</th><th scope="col" className="px-4 py-3 font-medium">Status</th></tr>
                </thead>
                <tbody>
                  {[...done, ...cancelled].map((item) => (
                    <tr key={item.assignment_id} className="border-t border-white/[.06]">
                      <td className="px-4 py-3 text-slate-200">{item.title}</td>
                      <td className="px-4 py-3 text-slate-400">{item.category_name || "General"}</td>
                      <td className="px-4 py-3 text-slate-400">{date(item.assigned_at)}</td>
                      <td className="px-4 py-3"><span className={`rounded-full border px-2 py-0.5 text-[10px] ${tone[assignmentStatusTone(item.status)]}`}>{assignmentStatusLabel(item.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
