import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy, adminUpdatedCopy, mailSuffixCopy } from "@/lib/admin-messages";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, fieldClass, formatDateTime } from "@/components/admin/ui";
import { AssignTaskDialog, ArchiveTaskButton, CreateTaskDialog, type AssignableWorker } from "@/components/admin/task-actions";
import { PAGE_SIZE, pageIndex, searchTerm } from "../data";

export const metadata: Metadata = { title: "Task library", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; mail?: string; q?: string; category?: string; page?: string };

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  tier_requirement: number;
  pay_rate_usd: number | string;
  is_sample: boolean;
  status: string;
  archived_at: string | null;
  created_at: string;
  assigned_count: number;
  active_count: number;
  completed_count: number;
  total_count: number;
};

export default async function TaskLibraryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const query = searchTerm(params.q);
  const category = searchTerm(params.category);
  const page = pageIndex(params.page);
  const db = adminDb();

  const [tasksResult, categoriesResult, workersResult, openResult, archivedResult, assignedResult] = await Promise.all([
    db.rpc("list_gamdir_admin_tasks", {
      p_admin_id: userId,
      p_query: query || null,
      p_category_id: category || null,
      p_offset: page * PAGE_SIZE,
      p_limit: PAGE_SIZE,
    }),
    db.from("gamdir_categories").select("id,name").order("name").limit(200),
    db.rpc("search_gamdir_workers", { p_admin_id: userId, p_query: null, p_limit: 200 }),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "archived"),
    db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }),
  ]);

  const tasks = (tasksResult.data ?? []) as TaskRow[];
  const total = tasks[0]?.total_count ? Number(tasks[0].total_count) : 0;
  const categories = categoriesResult.data ?? [];
  const workers = (workersResult.data ?? []) as AssignableWorker[];
  const notice = params.updated ? `${adminUpdatedCopy[params.updated] ?? "Record updated."}${mailSuffixCopy(params.mail)}` : null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Work / Task library"
        title="Task library"
        description="Create and store briefs, then assign one privately to a verified worker. Assigned tasks are visible only to that worker."
        actions={<CreateTaskDialog categories={categories} />}
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The task operation was not completed."} />}
      {notice && <AdminNotice key={`updated-${params.updated}-${params.mail}`} error={false} message={notice} />}
      {(tasksResult.error || categoriesResult.error) && <ErrorBanner>The task library could not be loaded completely. Refresh before creating or assigning work.</ErrorBanner>}

      <section aria-label="Library summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Open tasks</p><p className="mt-2 font-mono text-2xl text-white">{openResult.error ? "—" : openResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Archived</p><p className="mt-2 font-mono text-2xl text-white">{archivedResult.error ? "—" : archivedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Assignments</p><p className="mt-2 font-mono text-2xl text-white">{assignedResult.error ? "—" : assignedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Verified workers</p><p className="mt-2 font-mono text-2xl text-white">{workersResult.error ? "—" : workers.length}</p></Card>
      </section>

      <section id="tasks" className="scroll-mt-24">
        <form action="/admin/tasks" className="mb-4 flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 text-xs text-slate-300 sm:max-w-sm">
            Search the library
            <input name="q" defaultValue={query} maxLength={120} placeholder="Boundary, OCR, diarization…" className={fieldClass} />
          </label>
          <label className="min-w-0 text-xs text-slate-300">
            Category
            <select name="category" defaultValue={category} className={fieldClass}>
              <option value="">All categories</option>
              {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button className="rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-300 transition hover:text-white">Filter</button>
          {(query || category) && <a href="/admin/tasks" className="pb-2.5 text-[11px] text-slate-500 hover:text-white">Clear</a>}
        </form>

        {tasksResult.error ? (
          <Empty title="The task library could not be loaded">Refresh before creating or assigning work.</Empty>
        ) : tasks.length === 0 ? (
          <Empty title={query || category ? "No tasks match these filters" : "The library is empty"}>Create the first task, or clear the filters to see the stored library.</Empty>
        ) : (
          <>
            <TableShell caption="Task library" minWidth={1120}>
              <TableHead columns={["Task", "Category", "Type", "Rate", "Assignments", "Status", "Actions"]} />
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id} className="border-t border-white/[.06] align-top">
                    <td className="px-4 py-4">
                      <p className="max-w-80 text-sm font-medium text-white">{task.title}</p>
                      {task.description && <p className="mt-1 max-w-80 truncate text-[11px] text-slate-500" title={task.description}>{task.description}</p>}
                      <p className="mt-1 font-mono text-[10px] text-slate-600">Tier {task.tier_requirement} · created {formatDateTime(task.created_at)}</p>
                    </td>
                    <td className="px-4 py-4 text-xs text-slate-300">{task.category_name || "General"}</td>
                    <td className="px-4 py-4"><Badge tone={task.is_sample ? "neutral" : "amber"}>{task.is_sample ? "Sample" : "Non-sample"}</Badge></td>
                    <td className="px-4 py-4 font-mono text-xs text-slate-200">{Number(task.pay_rate_usd) > 0 ? formatUsd(task.pay_rate_usd) : "Unpaid"}</td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs text-slate-200">{task.assigned_count} total</p>
                      <p className="mt-1 text-[10px] text-slate-500">{task.active_count} active · {task.completed_count} completed</p>
                    </td>
                    <td className="px-4 py-4"><Badge tone={task.status === "open" ? "green" : "neutral"}>{task.status}</Badge>{task.archived_at && <p className="mt-1 text-[10px] text-slate-600">{formatDateTime(task.archived_at)}</p>}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <AssignTaskDialog taskId={task.id} taskTitle={task.title} taskStatus={task.status} workers={workers} />
                        <ArchiveTaskButton taskId={task.id} archived={task.status === "archived"} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/tasks" pageParam="page" page={page} total={total} pageSize={PAGE_SIZE} params={{ q: query, category }} />
          </>
        )}
        <p className="mt-3 text-[11px] leading-5 text-slate-600">Sample records remain available for internal testing. Only mark AI training work non-sample after source material and its per-task rate are confirmed; those tasks appear in the contributor catalog.</p>
      </section>
    </div>
  );
}
