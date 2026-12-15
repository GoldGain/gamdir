import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import { ReleaseTaskDialog } from "@/components/admin/task-review-controls";
import { Badge, Card, Empty, Pager, PageHeader, TableHead, TableShell, formatDateTime } from "@/components/admin/ui";
import AdminNotice from "../../notice";
import { PAGE_SIZE, pageIndex } from "../../data";
import { isTaskControlId } from "../task-control-policy";

export const metadata: Metadata = { title: "Task assignments", robots: { index: false, follow: false } };

type Assignment = { id: string; user_id: string; status: string; updated_at: string; assigned_at: string };
type Submission = { id: string; assignment_id: string; status: string; paid_at: string | null; payout_amount_usd: number | string | null };

export default async function TaskAssignmentsPage({ params, searchParams }: {
  params: Promise<{ taskId: string }>;
  searchParams: Promise<{ error?: string; updated?: string; page?: string }>;
}) {
  await requireAdmin();
  const { taskId } = await params;
  const query = await searchParams;
  if (!isTaskControlId(taskId)) notFound();
  const page = pageIndex(query.page);
  const db = adminDb();
  const [taskResult, assignmentsResult] = await Promise.all([
    db.from("gamdir_tasks").select("id,title,status").eq("id", taskId).maybeSingle(),
    db.from("gamdir_task_assignments").select("id,user_id,status,updated_at,assigned_at", { count: "exact" }).eq("task_id", taskId).order("assigned_at", { ascending: false }).order("id").range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1),
  ]);
  if (!taskResult.data) notFound();
  const assignments = (assignmentsResult.data ?? []) as Assignment[];
  const ids = assignments.map((assignment) => assignment.id);
  const userIds = [...new Set(assignments.map((assignment) => assignment.user_id))];
  const [submissionsResult, accountsResult] = ids.length ? await Promise.all([
    db.from("gamdir_task_submissions").select("id,assignment_id,status,paid_at,payout_amount_usd").in("assignment_id", ids).limit(PAGE_SIZE),
    db.from("gamdir_accounts").select("id,email").in("id", userIds).limit(PAGE_SIZE),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const submissions = new Map((submissionsResult.data as Submission[] | null ?? []).map((submission) => [submission.assignment_id, submission]));
  const emails = new Map((accountsResult.data ?? []).map((account) => [account.id, account.email]));
  const incomplete = Boolean(assignmentsResult.error || submissionsResult.error || accountsResult.error);

  return <div className="space-y-6">
    <PageHeader eyebrow="Work / Assignment recovery" title={taskResult.data.title} description="Release a broken assignment without permanently rejecting the worker or deleting the shared task. To reopen it for the same worker, use Assign task in the library after release." actions={<Link href="/admin/tasks" className="text-xs text-slate-300 hover:text-white">← Task library</Link>} />
    {query.error && <AdminNotice error message={adminErrorCopy[query.error] ?? "The task control was not completed."} />}
    {query.updated && <AdminNotice error={false} message={adminUpdatedCopy[query.updated] ?? "Record updated."} />}
    <Card className="p-4 text-xs leading-6 text-slate-300">Reject Permanently is a separate quality decision on the submission review page. It blocks only that worker and task forever, even after release. Delete / Release Task is technical recovery only. Approved or paid work is protected. Task status: <Badge tone="neutral">{taskResult.data.status}</Badge></Card>
    {incomplete ? <Empty title="Assignment details could not be loaded completely">Refresh before releasing work. Controls are disabled until the protected-work checks can be displayed.</Empty> : assignments.length === 0 ? <Empty title="No assignments for this task">Use Assign task in the library to assign an eligible worker.</Empty> : <>
      <TableShell caption="Task assignments" minWidth={840}>
        <TableHead columns={["Worker", "Assigned", "Assignment", "Submission", "Actions"]} />
        <tbody>{assignments.map((assignment) => {
          const submission = submissions.get(assignment.id);
          const protectedWork = assignment.status === "completed" || submission?.status === "approved" || Boolean(submission?.paid_at) || Number(submission?.payout_amount_usd ?? 0) > 0;
          const rejected = submission?.status === "rejected";
          const active = ["assigned", "in_progress", "submitted"].includes(assignment.status);
          return <tr key={assignment.id} className="border-t border-white/[.06] align-top">
            <td className="px-4 py-4 text-xs text-slate-200">{emails.get(assignment.user_id) || assignment.user_id}</td>
            <td className="px-4 py-4 text-xs text-slate-400">{formatDateTime(assignment.assigned_at)}</td>
            <td className="px-4 py-4"><Badge tone="neutral">{assignment.status.replace(/_/g, " ")}</Badge></td>
            <td className="px-4 py-4 text-xs text-slate-300">{rejected ? "Rejected permanently" : submission?.status === "released" ? "Released (technical recovery)" : submission?.status ?? "Not submitted"}</td>
            <td className="px-4 py-4"><div className="flex flex-wrap items-center gap-3">
              {submission && <Link href={`/admin/review/${submission.id}`} className="text-xs text-[#8bf1e2] hover:underline">{submission.status === "submitted" ? "Review work" : "View work history"}</Link>}
              {protectedWork ? <span className="text-xs text-slate-500">Paid / approved work protected</span> : rejected ? <span className="text-xs text-rose-200">Permanent block cannot be lifted</span> : active ? <ReleaseTaskDialog assignmentId={assignment.id} updatedAt={assignment.updated_at} taskId={taskId} workerLabel={emails.get(assignment.user_id)} /> : <span className="text-xs text-slate-500">Released — assign again from the library</span>}
            </div></td>
          </tr>;
        })}</tbody>
      </TableShell>
      <Pager basePath={`/admin/tasks/${taskId}`} pageParam="page" page={page} total={assignmentsResult.count ?? 0} pageSize={PAGE_SIZE} params={{}} />
    </>}
  </div>;
}
