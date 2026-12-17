import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import AdminNotice from "./notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, SectionHeader, StatCard, formatDateTime } from "@/components/admin/ui";
import { emailsFor, waitingFor } from "./data";

export const metadata: Metadata = { title: "Admin overview", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Overview = {
  total_users: number;
  pending_documents: number;
  tasks_assigned: number;
  active_assignments: number;
  total_paid_usd: number | string;
  open_tasks: number;
  qualified_workers: number;
};

type Search = { error?: string; updated?: string; mail?: string };

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const db = adminDb();
  const [overviewResult, documentsResult, assessmentResults, assignmentsResult, emailsResult, reviewsResult, interviewsResult] = await Promise.all([
    db.rpc("get_gamdir_admin_overview", { p_admin_id: userId }),
    db.from("gamdir_verifications").select("id,user_id,holder_name,certificate_id,submitted_at").eq("status", "pending").order("submitted_at", { ascending: true }).limit(4),
    db.from("gamdir_assessment_attempts").select("id,user_id,score,passed,review_status,submitted_at").order("submitted_at", { ascending: false }).limit(4),
    db.from("gamdir_task_assignments").select("id,task_id,user_id,status,assigned_at").order("assigned_at", { ascending: false }).limit(5),
    db.from("gamdir_email_events").select("id,recipient,kind,status,created_at").order("created_at", { ascending: false }).limit(5),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
    db.from("gamdir_voice_interviews").select("id", { count: "exact", head: true }).eq("status", "pending_review"),
  ]);

  const overview = ((overviewResult.data ?? []) as Overview[])[0] ?? null;
  const documents = documentsResult.data ?? [];
  const assessments = assessmentResults.data ?? [];
  const assignments = assignmentsResult.data ?? [];
  const notifications = emailsResult.data ?? [];
  const taskIds = [...new Set(assignments.map((row) => row.task_id).filter((id): id is string => Boolean(id)))];
  const tasksResult = taskIds.length ? await db.from("gamdir_tasks").select("id,title").in("id", taskIds).limit(50) : { data: [], error: null };
  const taskTitles = new Map((tasksResult.data ?? []).map((row) => [row.id as string, row.title as string]));
  const emails = await emailsFor([
    ...documents.map((row) => row.user_id),
    ...assessments.map((row) => row.user_id),
    ...assignments.map((row) => row.user_id),
  ]);

  const loadError = overviewResult.error || documentsResult.error || assessmentResults.error || assignmentsResult.error || emailsResult.error || reviewsResult.error || interviewsResult.error;
  const pendingReviews = reviewsResult.error ? null : reviewsResult.count ?? 0;
  const pendingInterviews = interviewsResult.error ? null : interviewsResult.count ?? 0;
  const metrics = [
    { label: "Total users", value: overview ? String(overview.total_users) : "—", detail: "Registered accounts", tone: "blue" as const, href: "/admin/users" },
    { label: "Pending documents", value: overview ? String(overview.pending_documents) : "—", detail: "Awaiting document review", tone: overview && overview.pending_documents > 0 ? "amber" as const : "green" as const, href: "/admin/verification" },
    { label: "Voice interviews", value: pendingInterviews === null ? "—" : String(pendingInterviews), detail: "Completed interviews awaiting review", tone: pendingInterviews ? "amber" as const : "green" as const, href: "/admin/interviews" },
    { label: "Tasks assigned", value: overview ? String(overview.tasks_assigned) : "—", detail: `${overview?.active_assignments ?? 0} still active`, tone: "blue" as const, href: "/admin/tasks" },
    { label: "Awaiting task review", value: pendingReviews === null ? "—" : String(pendingReviews), detail: "Submitted work to inspect", tone: pendingReviews ? "amber" as const : "green" as const, href: "/admin/review" },
    { label: "Total paid", value: overview ? formatUsd(overview.total_paid_usd) : "—", detail: "Recorded completed payouts", tone: "green" as const, href: "/admin/payouts" },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Gamdir / Operations"
        title="Operations overview"
        description="Every decision that moves a worker from application to assigned work, in one place."
        actions={
          <>
            <Link href="/admin/verification" className="inline-flex items-center gap-2 rounded-lg bg-[#2ee6c8] px-4 py-2.5 text-xs font-semibold text-[#06211d] transition hover:bg-[#7bf3e3]">Open verification queue <span aria-hidden="true">→</span></Link>
            <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-300 transition hover:text-white">Contributor site ↗</Link>
          </>
        }
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The operation was not completed. Refresh and check the current record."} />}
      {params.updated && <AdminNotice key={`updated-${params.updated}`} error={false} message={adminUpdatedCopy[params.updated] ?? "Record updated."} />}
      {loadError && <ErrorBanner>Some overview data could not be loaded. Missing values are unavailable, not proof that no records exist.</ErrorBanner>}

      <section aria-label="Key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map((metric) => <StatCard key={metric.label} {...metric} />)}
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <SectionHeader eyebrow="Queue 01" title="Document reviews" detail="Approve the certificate and resume to unlock the assessment." action={<Badge tone={documents.length ? "amber" : "green"}>{overview?.pending_documents ?? documents.length} waiting</Badge>} />
          {documentsResult.error ? <p className="text-xs text-rose-200">The document queue could not be loaded.</p> : documents.length === 0 ? (
            <Empty title="No documents awaiting review">New submissions appear here immediately after upload.</Empty>
          ) : (
            <ul className="divide-y divide-white/[.06]">
              {documents.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{row.holder_name || "Name not provided"}</p>
                    <p className="truncate text-[11px] text-slate-500">{emails.get(row.user_id) ?? row.user_id} · waiting {waitingFor(row.submitted_at)}</p>
                  </div>
                  <Link href="/admin/verification#documents" className="font-mono text-[11px] text-[#8bf1e2] hover:underline">Review →</Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/admin/verification" className="mt-4 inline-block text-[11px] font-medium text-slate-400 hover:text-white">All document reviews →</Link>
        </Card>

        <Card className="p-5">
          <SectionHeader eyebrow="Qualification" title="Document reviews" detail="Voice interviews pass automatically at 80/100 (80%); administrators review below-threshold interviews and submitted documents." action={<Badge tone="green">Manual review</Badge>} />
          {assessmentResults.error ? <p className="text-xs text-rose-200">Assessment outcomes could not be loaded.</p> : assessments.length === 0 ? (
            <Empty title="No assessment attempts yet">Passing scores are approved by the system when submitted.</Empty>
          ) : (
            <ul className="divide-y divide-white/[.06]">
              {assessments.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{emails.get(row.user_id) ?? row.user_id}</p>
                    <p className="truncate text-[11px] text-slate-500">Score {row.score}/10 · {row.passed && row.review_status === "approved" ? "auto-approved" : "failed or historical result"} · {formatDateTime(row.submitted_at)}</p>
                  </div>
                  <Link href="/admin/assessments" className="font-mono text-[11px] text-[#8bf1e2] hover:underline">Results →</Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/admin/assessments" className="mt-4 inline-block text-[11px] font-medium text-slate-400 hover:text-white">All assessment outcomes →</Link>
        </Card>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
        <Card className="p-5">
          <SectionHeader eyebrow="Distribution" title="Assigned work" detail="Tasks are private: only the assigned worker sees them." action={<Link href="/admin/tasks" className="text-[11px] text-[#8bf1e2] hover:underline">Task library →</Link>} />
          {assignmentsResult.error ? <p className="text-xs text-rose-200">Recent assignments could not be loaded.</p> : assignments.length === 0 ? (
            <Empty title="Nothing assigned yet">Open the task library and use “Assign task” on any open brief.</Empty>
          ) : (
            <ul className="divide-y divide-white/[.06]">
              {assignments.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{taskTitles.get(row.task_id) ?? "Task"}</p>
                    <p className="truncate text-[11px] text-slate-500">{emails.get(row.user_id) ?? row.user_id} · {formatDateTime(row.assigned_at)}</p>
                  </div>
                  <Badge tone={row.status === "completed" ? "green" : "blue"}>{row.status.replaceAll("_", " ")}</Badge>
                </li>
              ))}
            </ul>
          )}
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/[.06] pt-4">
            <div><dt className="font-mono text-[10px] uppercase tracking-[.12em] text-slate-600">Verified workers</dt><dd className="mt-1 font-mono text-lg text-white">{overview?.qualified_workers ?? "—"}</dd></div>
            <div><dt className="font-mono text-[10px] uppercase tracking-[.12em] text-slate-600">Open tasks</dt><dd className="mt-1 font-mono text-lg text-white">{overview?.open_tasks ?? "—"}</dd></div>
            <div><dt className="font-mono text-[10px] uppercase tracking-[.12em] text-slate-600">Active</dt><dd className="mt-1 font-mono text-lg text-white">{overview?.active_assignments ?? "—"}</dd></div>
          </dl>
        </Card>

        <Card className="p-5">
          <SectionHeader eyebrow="Notifications" title="Recent email activity" detail="Resend outcomes for assignments, reminders and suspensions." />
          {emailsResult.error ? <p className="text-xs text-rose-200">Notification history could not be loaded.</p> : notifications.length === 0 ? (
            <Empty title="No notifications sent yet">Delivery outcomes appear here after the first assignment or reminder.</Empty>
          ) : (
            <ul className="space-y-2">
              {notifications.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/[.06] bg-[#081320] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-slate-200">{row.kind.replaceAll("_", " ")}</p>
                    <p className="truncate text-[10px] text-slate-500">{row.recipient} · {formatDateTime(row.created_at)}</p>
                  </div>
                  <Badge tone={row.status === "sent" ? "green" : row.status === "failed" ? "red" : "neutral"}>{row.status}</Badge>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-[10px] leading-5 text-slate-600">Skipped means Resend is not configured in this environment; the assignment itself is still recorded.</p>
        </Card>
      </section>
    </div>
  );
}
