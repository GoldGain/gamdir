import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy, adminUpdatedCopy, mailSuffixCopy } from "@/lib/admin-messages";
import { WORK_TYPE_META, isWorkType, normalizeLabelSet } from "@/lib/task-work";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, fieldClass, formatDateTime } from "@/components/admin/ui";
import { AssignTaskDialog, ArchiveTaskButton, TaskMarketplaceVisibilityButton, type AssignableWorker } from "@/components/admin/task-actions";
import { CreateTaskDialog, EditTaskDialog, ImportTasksDialog } from "@/components/admin/task-form";
import { PAGE_SIZE, pageIndex, searchTerm } from "../data";

export const metadata: Metadata = { title: "Task library", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; mail?: string; count?: string; q?: string; category?: string; status?: string; tier?: string; page?: string };

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  instructions: string;
  category_id: string | null;
  category_name: string | null;
  tier_requirement: number;
  pay_rate_usd: number | string;
  is_sample: boolean;
  status: string;
  marketplace_visible: boolean;
  task_kind: "standard" | "voice_conversation";
  archived_at: string | null;
  created_at: string;
  assigned_count: number;
  active_count: number;
  completed_count: number;
  total_count: number;
  work_type: string;
  project_code: string | null;
  pending_review_count: number;
  media_url: string | null;
  source_text: string | null;
  label_set: unknown;
  requires_upload: boolean;
};

export default async function TaskLibraryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const query = searchTerm(params.q);
  const category = searchTerm(params.category);
  const status = searchTerm(params.status);
  const tier = Number.parseInt(searchTerm(params.tier), 10);
  const page = pageIndex(params.page);
  const db = adminDb();

  const [tasksResult, categoriesResult, workersResult, openResult, archivedResult, assignedResult, pendingResult] = await Promise.all([
    db.rpc("list_gamdir_admin_task_library_v3", {
      p_admin_id: userId,
      p_query: query || null,
      p_category_id: category || null,
      p_status: status === "open" || status === "archived" ? status : null,
      p_tier: tier >= 1 && tier <= 3 ? tier : null,
      p_offset: page * PAGE_SIZE,
      p_limit: PAGE_SIZE,
    }),
    db.from("gamdir_categories").select("id,name").order("name").limit(200),
    db.rpc("search_gamdir_workers", { p_admin_id: userId, p_query: null, p_limit: 500 }),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "archived"),
    db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
  ]);

  const tasks = (tasksResult.data ?? []) as TaskRow[];
  const total = tasks[0]?.total_count ? Number(tasks[0].total_count) : 0;
  const categories = categoriesResult.data ?? [];
  const workerRows = (workersResult.data ?? []) as Omit<AssignableWorker, "tier_level">[];
  // Enrich only the admin-authorized worker list; do not change the search RPC's
  // return contract or assume approval automatically grants a paid-task tier.
  const tiersResult = workerRows.length
    ? await db.from("gamdir_profiles").select("id,tier_level").in("id", workerRows.map((worker) => worker.user_id)).limit(500)
    : { data: [], error: null };
  const tiers = new Map((tiersResult.data ?? []).map((profile) => [profile.id, profile.tier_level]));
  const workers: AssignableWorker[] = workerRows.map((worker) => {
    const tierLevel = tiersResult.error ? null : tiers.get(worker.user_id);
    return { ...worker, tier_level: typeof tierLevel === "number" && Number.isInteger(tierLevel) && tierLevel >= 0 && tierLevel <= 5 ? tierLevel : null };
  });
  const pending = pendingResult.error ? null : pendingResult.count ?? 0;
  const mediaErrorsResult = await db.from("gamdir_task_media_errors")
    .select("id,task_id,assignment_id,user_id,media_kind,error_code,attempts,last_reported_at")
    .order("last_reported_at", { ascending: false }).limit(50);
  const importedCount = Number.parseInt(params.count ?? "", 10);
  const notice = params.updated
    ? `${adminUpdatedCopy[params.updated] ?? "Record updated."}${params.updated === "imported" && Number.isFinite(importedCount) ? ` ${importedCount} ticket${importedCount === 1 ? "" : "s"} added.` : ""}${mailSuffixCopy(params.mail)}`
    : null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Work / Task library"
        title="Task library"
        description="Author the exact brief, tool surface, label set and pay rate each worker receives. Publish standard tickets to the marketplace or assign them privately to any approved or verified worker; every submission lands in the review queue before payment."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ImportTasksDialog categories={categories} />
            <CreateTaskDialog categories={categories} />
          </div>
        }
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The task operation was not completed."} />}
      {notice && <AdminNotice key={`updated-${params.updated}-${params.count}-${params.mail}`} error={false} message={notice} />}
      {(tasksResult.error || categoriesResult.error) && <ErrorBanner>The task library could not be loaded completely. Refresh before creating or assigning work.</ErrorBanner>}
      {(workersResult.error || tiersResult.error) && <ErrorBanner>Worker eligibility could not be verified. Refresh before assigning paid work.</ErrorBanner>}

      <section aria-label="Library summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Open tasks</p><p className="mt-2 font-mono text-2xl text-white">{openResult.error ? "—" : openResult.count ?? 0}</p></Card>
        <Link href="/admin/review?status=submitted" className="group block rounded-2xl border border-white/[.07] bg-[#0f1d2e] p-4 transition hover:border-amber-300/30">
          <p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Awaiting review</p>
          <p className="mt-2 font-mono text-2xl text-amber-200">{pending === null ? "—" : pending}</p>
          <p className="mt-1 text-[10px] text-slate-500 group-hover:text-slate-300">Open the Task Review queue →</p>
        </Link>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Archived</p><p className="mt-2 font-mono text-2xl text-white">{archivedResult.error ? "—" : archivedResult.count ?? 0}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Assignments</p><p className="mt-2 font-mono text-2xl text-white">{assignedResult.error ? "—" : assignedResult.count ?? 0}</p><p className="mt-1 text-[10px] text-slate-500">{workersResult.error ? "—" : workers.length} approved / verified workers</p></Card>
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
          <label className="min-w-0 text-xs text-slate-300">Status<select name="status" defaultValue={status} className={fieldClass}><option value="">All statuses</option><option value="open">Open</option><option value="archived">Archived</option></select></label>
          <label className="min-w-0 text-xs text-slate-300">Tier<select name="tier" defaultValue={tier >= 1 && tier <= 3 ? String(tier) : ""} className={fieldClass}><option value="">All tiers</option><option value="1">Tier 1</option><option value="2">Tier 2</option><option value="3">Tier 3</option></select></label>
          <button className="rounded-lg border border-white/12 px-4 py-2.5 text-xs text-slate-300 transition hover:text-white">Filter</button>
          {(query || category || status || Number.isFinite(tier)) && <Link href="/admin/tasks" className="pb-2.5 text-[11px] text-slate-500 hover:text-white">Clear</Link>}
        </form>

        {tasksResult.error ? (
          <Empty title="The task library could not be loaded">Refresh before creating or assigning work.</Empty>
        ) : tasks.length === 0 ? (
          <Empty title={query || category ? "No tasks match these filters" : "The library is empty"}>Create the first work ticket, or clear the filters to see the stored library.</Empty>
        ) : (
          <>
            <TableShell caption="Task library" minWidth={1400}>
              <TableHead columns={["Task", "Category", "Work surface", "Budget", "Assignments", "Activity", "Review", "Marketplace", "Actions"]} />
              <tbody>
                {tasks.map((task) => {
                  const workType = isWorkType(task.work_type) ? task.work_type : "text";
                  const meta = WORK_TYPE_META[workType];
                  return (
                    <tr key={task.id} className="border-t border-white/[.06] align-top">
                      <td className="px-4 py-4">
                        <p className="max-w-80 text-sm font-medium text-white">{task.title}</p>
                        {task.description && <p className="mt-1 max-w-80 truncate text-[11px] text-slate-500" title={task.description}>{task.description}</p>}
                        <p className="mt-1 font-mono text-[10px] text-slate-600">{task.project_code ?? "—"} · Tier {task.tier_requirement} · {formatDateTime(task.created_at)}</p>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-300">{task.category_name || "General"}</td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium ${meta.tint}`}>{meta.label}</span>
                        <p className="mt-1 text-[10px] text-slate-500">{normalizeLabelSet(task.label_set).length} labels{task.requires_upload ? " · upload required" : ""}</p>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-mono text-xs text-slate-200">{Number(task.pay_rate_usd) > 0 ? formatUsd(task.pay_rate_usd) : "Unpaid"}</p>
                        <Badge tone="amber">Paid</Badge>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-mono text-xs text-slate-200">{task.assigned_count} total</p>
                        <p className="mt-1 text-[10px] text-slate-500">{task.active_count} active · {task.completed_count} approved</p>
                      </td>
                      <td className="px-4 py-4"><Badge tone={task.status === "open" ? "green" : "neutral"}>{task.status}</Badge>{task.archived_at && <p className="mt-1 text-[10px] text-slate-600">{formatDateTime(task.archived_at)}</p>}</td>
                      <td className="px-4 py-4">
                        {task.pending_review_count > 0 ? (
                          <Link href={`/admin/review?status=submitted&q=${encodeURIComponent(task.title)}`} className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/[.08] px-2.5 py-1 text-[10px] font-medium text-amber-100 hover:bg-amber-300/[.14]">{task.pending_review_count} pending →</Link>
                        ) : <span className="text-[10px] text-slate-600">Clear</span>}
                      </td>
                      <td className="px-4 py-4">{task.task_kind === "voice_conversation" ? <Badge tone="green">Always public</Badge> : <Badge tone={task.marketplace_visible ? "green" : "neutral"}>{task.marketplace_visible ? "Public" : "Hidden"}</Badge>}</td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <EditTaskDialog
                            categories={categories}
                            task={{
                              id: task.id,
                              title: task.title,
                              description: task.description ?? "",
                              instructions: task.instructions,
                              category_id: task.category_id,
                              tier_requirement: task.tier_requirement,
                              pay_rate_usd: Number(task.pay_rate_usd),
                              is_sample: task.is_sample,
                              work_type: workType,
                              media_url: task.media_url,
                              source_text: task.source_text,
                              label_set: normalizeLabelSet(task.label_set),
                              requires_upload: task.requires_upload,
                            }}
                          />
                          <AssignTaskDialog taskId={task.id} taskTitle={task.title} taskStatus={task.status} taskKind={task.task_kind} taskTier={task.tier_requirement} isSample={task.is_sample} workers={workers} />
                          <Link href={`/admin/tasks/${task.id}`} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-amber-100 hover:border-amber-300/30">Assignments / Release</Link>
                          <ArchiveTaskButton taskId={task.id} archived={task.status === "archived"} />
                          {task.task_kind === "standard" && <TaskMarketplaceVisibilityButton taskId={task.id} visible={task.marketplace_visible} />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/tasks" pageParam="page" page={page} total={total} pageSize={PAGE_SIZE} params={{ q: query, category, status, tier: tier >= 1 && tier <= 3 ? String(tier) : "" }} />
          </>
        )}
        <p className="mt-3 text-[11px] leading-5 text-slate-600">The Budget column is credited to the worker&apos;s wallet after administrator QA approval. Edit the rate before review when the research scope changes. Hidden open standard tickets stay assignable privately; voice-conversation tickets remain public and are never privately assigned.</p>
      </section>
      <section aria-label="Reported task media errors" className="space-y-3">
        <h2 className="text-lg font-semibold text-white">Technical task errors</h2>
        <p className="text-xs leading-6 text-slate-400">Latest 50 worker-reported media failures. These diagnostics do not reject or penalize a worker. Open Assignments / Release for technical recovery; permanent rejection is a separate quality decision.</p>
        {mediaErrorsResult.error ? <p className="text-xs text-slate-500">Media diagnostics are unavailable. Apply the task-media-errors migration to enable this section; assignment release remains separate.</p> : !mediaErrorsResult.data?.length ? <p className="text-xs text-slate-500">No task media errors have been reported.</p> : (
          <TableShell caption="Reported media failures" minWidth={900}>
            <TableHead columns={["Task / assignment", "Worker", "Media", "Error", "Attempts", "Last reported", "Recovery"]} />
            <tbody>{mediaErrorsResult.data.map((failure) => <tr key={failure.id} className="border-t border-white/[.06] text-xs text-slate-300">
              <td className="px-4 py-3"><p>{tasks.find((task) => task.id === failure.task_id)?.title ?? failure.task_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{failure.assignment_id}</p></td>
              <td className="px-4 py-3 font-mono text-[10px]">{failure.user_id}</td>
              <td className="px-4 py-3">{failure.media_kind}</td>
              <td className="px-4 py-3">{failure.error_code.replace(/_/g, " ")}</td>
              <td className="px-4 py-3">{failure.attempts}</td>
              <td className="px-4 py-3">{formatDateTime(failure.last_reported_at)}</td>
              <td className="px-4 py-3"><Link href={`/admin/tasks/${failure.task_id}`} className="text-amber-100 hover:underline">Assignments / Release →</Link></td>
            </tr>)}</tbody>
          </TableShell>
        )}
      </section>
    </div>
  );
}
