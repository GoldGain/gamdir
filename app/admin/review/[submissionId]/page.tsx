import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { formatUsd } from "@/lib/currency";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import { instructionSteps, isWorkType, normalizeLabelSet, ticketCode, WORK_TYPE_META, type EvidenceFile, type SubmissionPayload } from "@/lib/task-work";
import { reviewTaskSubmission } from "@/app/admin/actions";
import { Badge, Card, fieldClass, formatDateTime, primaryButton, type Tone } from "@/components/admin/ui";
import { SubmitButton } from "@/components/admin/dialog";
import { RejectTaskPermanentlyDialog, ReleaseTaskDialog, RequestTaskCorrectionDialog } from "@/components/admin/task-review-controls";
import AdminNotice from "../../notice";
import WorkPreview, { type PreviewEvidence } from "@/components/admin/work-preview";
import { FormattedText } from "@/components/formatted-text";

export const metadata: Metadata = { title: "Submission review", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Submission = {
  id: string;
  assignment_id: string;
  task_id: string;
  user_id: string;
  status: string;
  payload: SubmissionPayload | null;
  worker_notes: string | null;
  evidence: unknown;
  pay_rate_usd: number | string;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer_note: string | null;
  paid_at: string | null;
  payout_amount_usd: number | string | null;
};

type Bundle = {
  submission: Submission;
  task: {
    id: string;
    title: string;
    description: string | null;
    instructions: string | null;
    work_type: string | null;
    media_url: string | null;
    source_text: string | null;
    label_set: unknown;
    is_sample: boolean;
    pay_rate_usd: number | string;
    project_code: string | null;
    requires_upload: boolean;
    category_name: string | null;
  };
  worker: { id: string; email: string; name: string | null };
  assignment: { id: string; status: string; note: string | null; due_at: string | null; assigned_at: string };
  wallet: { balance_usd: number | string };
};

const STATUS_TONE: Record<string, Tone> = { submitted: "amber", revision_requested: "amber", approved: "green", rejected: "red", released: "neutral" };
const STATUS_LABEL: Record<string, string> = { submitted: "Awaiting review", revision_requested: "Correction requested", approved: "Approved", rejected: "Rejected permanently", released: "Released (technical recovery)" };

export default async function SubmissionReviewPage({ params, searchParams }: { params: Promise<{ submissionId: string }>; searchParams: Promise<{ error?: string; updated?: string; amount?: string }> }) {
  const { submissionId } = await params;
  const query = await searchParams;
  if (!UUID.test(submissionId)) notFound();
  const { userId } = await requireAdmin();

  const db = adminDb();
  // Read the version BEFORE the display bundle. A concurrent retry then makes
  // this token stale instead of letting an old work preview release newer work.
  const { data: versionRow } = await db.from("gamdir_task_submissions")
    .select("assignment:gamdir_task_assignments(updated_at,status)").eq("id", submissionId).maybeSingle();
  const assignmentVersion = versionRow?.assignment as unknown as { updated_at: string; status: string } | null;
  const { data, error } = await db.rpc("admin_get_gamdir_task_submission", { p_admin_id: userId, p_submission_id: submissionId });
  if (error || !data) notFound();
  const bundle = data as Bundle;
  const { submission, task, worker, assignment, wallet } = bundle;
  const { data: revisionHistory } = await db.from("gamdir_task_submission_history")
    .select("id,event_type,actor_id,reviewer_note,created_at")
    .eq("submission_id", submission.id).order("created_at", { ascending: true }).limit(20);

  const rawEvidence = Array.isArray(submission.evidence) ? submission.evidence : [];
  const evidence: PreviewEvidence[] = (await Promise.all(rawEvidence.slice(0, 20).map(async (item) => {
    const file = item as Partial<EvidenceFile>;
    if (typeof file.path !== "string" || !file.path) return null;
    const { data: signed } = await db.storage.from("gamdir-task-submissions").createSignedUrl(file.path, 60 * 60);
    return {
      path: file.path,
      name: typeof file.name === "string" ? file.name : "evidence",
      size: Number(file.size) || 0,
      type: typeof file.type === "string" ? file.type : "application/octet-stream",
      url: signed?.signedUrl ?? null,
    };
  }))).filter((file): file is PreviewEvidence => file !== null);

  const workType = isWorkType(task.work_type) ? task.work_type : "text";
  const meta = WORK_TYPE_META[workType];
  const labels = normalizeLabelSet(task.label_set);
  const steps = instructionSteps(task.instructions);
  const pending = submission.status === "submitted";
  const rate = Number(task.pay_rate_usd ?? 0);
  const payout = Number(submission.payout_amount_usd ?? 0);
  const walletBalance = Number(wallet?.balance_usd ?? 0);

  return (
    <div className="space-y-6">
      {query.error && <AdminNotice key={`error-${query.error}`} error message={adminErrorCopy[query.error] ?? "The review operation was not completed."} />}
      {query.updated === "approved" && <AdminNotice key="approved" error={false} message={`Work approved. ${formatUsd(Number(query.amount ?? rate))} was credited to ${worker.name || worker.email}'s wallet.`} />}
      {query.updated === "rejected" && <AdminNotice key="rejected" error={false} message="Task rejected permanently. The worker cannot reopen or resubmit this ticket." />}
      {query.updated === "revision_requested" && <AdminNotice key="revision_requested" error={false} message="Correction requested. The worker can revise and resubmit this same task; no payout was released." />}
      {query.updated === "task_released" && <AdminNotice key="task_released" error={false} message={adminUpdatedCopy.task_released} />}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/review" className="text-[11px] text-slate-500 transition hover:text-white">← Review queue</Link>
            <span aria-hidden="true" className="text-slate-700">/</span>
            <span className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">{ticketCode(task.project_code, submission.assignment_id)}</span>
            <Badge tone={STATUS_TONE[submission.status] ?? "neutral"}>{STATUS_LABEL[submission.status] ?? submission.status}</Badge>
          </div>
          <h1 className="mt-2 max-w-3xl text-2xl font-semibold leading-tight tracking-[-.03em] text-white sm:text-[30px]">{task.title}</h1>
          <p className="mt-2 text-xs text-slate-500">{task.category_name ?? "General"} · submitted {formatDateTime(submission.submitted_at)} · assignment {assignment.status.replace(/_/g, " ")}</p>
        </div>
        <div className="rounded-xl border border-white/[.08] bg-[#0f1d2e] px-4 py-3 text-right">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Ticket rate</p>
          <p className="mt-1 font-mono text-xl text-white">{rate > 0 ? formatUsd(rate) : "Rate pending"}</p>
          <p className="mt-0.5 text-[10px] text-slate-500">Wallet balance {formatUsd(walletBalance)}</p>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Card className="p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/[.06] pb-3">
              <div>
                <p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#5fd9c9]">Submitted work</p>
                <p className="mt-1 text-sm text-slate-200">{meta.label}</p>
              </div>
              <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium ${meta.tint}`}>{meta.tool}</span>
            </div>
            <WorkPreview workType={workType} mediaUrl={task.media_url} sourceText={task.source_text} labels={labels.length ? labels : ["Object"]} payload={submission.payload} evidence={evidence} />
          </Card>

          <Card className="p-4 sm:p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#5fd9c9]">Worker submission notes</p>
            <p className="mt-2 whitespace-pre-wrap text-[12px] leading-6 text-slate-300">{submission.worker_notes || "The worker did not add notes."}</p>
          </Card>

          {Boolean(revisionHistory?.length) && <Card className="p-4 sm:p-5">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-400">Correction & resubmission history</p>
            <ol className="mt-3 space-y-3">
              {revisionHistory!.map((entry) => (
                <li key={entry.id} className="rounded-lg border border-white/[.07] bg-[#081320] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className={entry.event_type === "revision_requested" ? "font-semibold text-amber-100" : "font-semibold text-[#8bf1e2]"}>{entry.event_type === "revision_requested" ? "Corrections requested" : "Worker resubmitted"}</span>
                    <time className="text-slate-500">{formatDateTime(entry.created_at)}</time>
                  </div>
                  {entry.event_type === "revision_requested" && entry.reviewer_note && <p className="mt-2 whitespace-pre-wrap text-[11px] leading-5 text-slate-300">{entry.reviewer_note}</p>}
                </li>
              ))}
            </ol>
          </Card>}

          {pending ? (
            <Card className="border-[#2ee6c8]/20 p-4 sm:p-5">
              <p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#5fd9c9]">Decision</p>
              <p className="mt-1 text-[11px] leading-5 text-slate-400">Approve only training-ready work after checking it against the source, configured labels and task-specific instructions. Every failed review stays unpaid.</p>
              <div className="mt-3 grid gap-4 xl:grid-cols-3">
                <form action={reviewTaskSubmission} className="rounded-xl border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.05] p-4">
                  <input type="hidden" name="submission_id" value={submission.id} />
                  <input type="hidden" name="decision" value="approved" />
                  <p className="text-sm font-semibold text-[#c8f5ee]">Approve & pay</p>
                  <p className="mt-1 text-[11px] leading-5 text-[#a4ece3]">{`${rate > 0 ? formatUsd(rate) : "The configured rate"} is credited to the worker's wallet immediately and written to the wallet ledger.`}</p>
                  <fieldset className="mt-3 space-y-2 text-[10px] leading-4 text-[#c8f5ee]">
                    <legend className="mb-2 font-semibold">Required quality gates — all must pass</legend>
                    <label className="flex gap-2"><input type="checkbox" name="qa_completeness" value="1" required className="mt-0.5" />Coverage: all relevant targets/events are included; no material omissions or duplicates.</label>
                    <label className="flex gap-2"><input type="checkbox" name="qa_grounding" value="1" required className="mt-0.5" />Source grounding: every annotation is supported by the media or source text.</label>
                    <label className="flex gap-2"><input type="checkbox" name="qa_labels" value="1" required className="mt-0.5" />Label fidelity: configured labels and task rubric are followed exactly and consistently.</label>
                    <label className="flex gap-2"><input type="checkbox" name="qa_precision" value="1" required className="mt-0.5" />Precision: boundaries, offsets and time ranges are accurate enough for model training.</label>
                    <label className="flex gap-2"><input type="checkbox" name="qa_task_criteria" value="1" required className="mt-0.5" />Task criteria: instructions, ambiguity notes and any required evidence are satisfied.</label>
                  </fieldset>
                  <label className="mt-3 block text-[11px] text-[#c8f5ee]">
                    Reviewer note (required, shared with worker; at least 20 characters)
                    <textarea name="reviewer_note" required minLength={20} rows={3} maxLength={1100} placeholder="Record what was checked and any quality observation." className={fieldClass} />
                  </label>
                  <SubmitButton className={`${primaryButton} mt-3 w-full`} pendingLabel="Approving…">Approve & pay {rate > 0 ? formatUsd(rate) : ""}</SubmitButton>
                </form>
                {submission.submitted_at && <RequestTaskCorrectionDialog submissionId={submission.id} submittedAt={submission.submitted_at} />}
                {submission.submitted_at && <RejectTaskPermanentlyDialog submissionId={submission.id} submittedAt={submission.submitted_at} />}
              </div>
            </Card>
          ) : (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Review outcome</p>
                <Badge tone={STATUS_TONE[submission.status] ?? "neutral"}>{STATUS_LABEL[submission.status] ?? submission.status}</Badge>
              </div>
              <dl className="mt-3 grid gap-3 text-[11px] sm:grid-cols-3">
                <div><dt className="text-slate-500">Reviewed</dt><dd className="mt-1 text-slate-200">{formatDateTime(submission.reviewed_at)}</dd></div>
                <div><dt className="text-slate-500">Payout credited</dt><dd className="mt-1 font-mono text-slate-200">{payout > 0 ? formatUsd(payout) : "None"}</dd></div>
                <div><dt className="text-slate-500">Worker wallet now</dt><dd className="mt-1 font-mono text-slate-200">{formatUsd(walletBalance)}</dd></div>
              </dl>
              {submission.reviewer_note && <p className="mt-3 rounded-lg border border-white/[.07] bg-[#081320] px-3 py-2.5 text-[11px] leading-5 text-slate-300"><span className="font-semibold text-slate-100">Reviewer note: </span>{submission.reviewer_note}</p>}
            </Card>
          )}
          {submission.status !== "approved" && submission.status !== "rejected" && assignmentVersion && ["assigned", "in_progress", "submitted"].includes(assignmentVersion.status) && (
            <Card className="border-amber-300/20 p-4 sm:p-5">
              <p className="mb-3 text-xs leading-6 text-slate-300">Technical error? Use Delete / Release Task, not Reject permanently. The task itself and this work history are retained; the same worker can be assigned again unless permanently rejected.</p>
              <ReleaseTaskDialog assignmentId={assignment.id} updatedAt={assignmentVersion.updated_at} taskId={task.id} submissionId={submission.id} workerLabel={worker.name || worker.email} />
            </Card>
          )}
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Worker</p>
            <p className="mt-2 text-sm font-medium text-white">{worker.name || "Unnamed contributor"}</p>
            <p className="mt-0.5 break-all text-[11px] text-slate-400">{worker.email}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[.06] pt-3 text-[11px]">
              <div><p className="text-slate-500">Wallet</p><p className="mt-1 font-mono text-slate-200">{formatUsd(walletBalance)}</p></div>
              <div><p className="text-slate-500">Due</p><p className="mt-1 text-slate-200">{formatDateTime(assignment.due_at)}</p></div>
            </div>
            {assignment.note && <p className="mt-3 rounded-lg border border-white/[.07] bg-[#081320] px-3 py-2 text-[11px] leading-5 text-slate-400"><span className="font-semibold text-slate-200">Assignment note: </span>{assignment.note}</p>}
          </Card>

          <Card className="p-4">
            <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Task brief</p>
            {task.description && <div className="mt-2"><FormattedText text={task.description} className="text-[11px] leading-5 text-slate-400" /></div>}
            <ol className="mt-3 space-y-2.5">
              {steps.map((step, index) => (
                <li key={`${step.title}-${index}`} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#2ee6c8]/30 font-mono text-[8px] font-bold text-[#8bf1e2]">{index + 1}</span>
                  <div className="min-w-0 text-[11px] leading-5"><p className="font-medium text-slate-200">{step.title}</p><FormattedText text={step.body} className="text-slate-500" /></div>
                </li>
              ))}
              {steps.length === 0 && <li className="text-[11px] text-slate-500">No instructions attached.</li>}
            </ol>
            <div className="mt-3 border-t border-white/[.06] pt-3 text-[11px] text-slate-500">
              <p>Labels: <span className="text-slate-300">{labels.length ? labels.join(", ") : "None configured"}</span></p>
              <p className="mt-1">Upload required: <span className="text-slate-300">{task.requires_upload ? "Yes" : "No"}</span></p>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
