import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getWorkerQualification } from "@/components/worker-qualification";
import TaskWorkspace, { type WorkspaceTask } from "@/components/worker/task-workspace";
import { isWorkType, normalizeLabelSet, type AnnotationTool, type EvidenceFile } from "@/lib/task-work";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Task workspace", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  assignment_id: string;
  task_id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  category_name: string | null;
  assignment_status: string;
  assignment_note: string | null;
  due_at: string | null;
  assigned_at: string;
  is_sample: boolean;
  pay_rate_usd: number | string;
  work_type: string | null;
  project_code: string | null;
  media_url: string | null;
  source_text: string | null;
  label_set: unknown;
  requires_upload: boolean;
  submission_id: string | null;
  submission_status: string | null;
  submission_payload: Record<string, unknown> | null;
  submission_evidence: unknown;
  worker_notes: string | null;
  reviewer_note: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  payout_amount_usd: number | string | null;
};

export default async function TaskWorkspacePage({ params }: { params: Promise<{ assignmentId: string }> }) {
  const { assignmentId } = await params;
  if (!UUID.test(assignmentId)) notFound();
  const userId = await currentUserId();
  if (!userId) redirect("/login");

  const db = adminDb();
  const profile = await db.from("gamdir_profiles").select("role,tier_level").eq("id", userId).maybeSingle();
  if (profile.error || !profile.data) redirect("/login?error=status");
  const qualification = await getWorkerQualification(userId, Number(profile.data.tier_level ?? 0));
  if (!qualification.qualified && !qualification.manualOverride && profile.data.role !== "admin") {
    const [interview, documents] = await Promise.all([
      db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }),
      db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    ]);
    if (interview.error || interview.data !== true) redirect("/dashboard/interview");
    if (documents.error || !documents.data) redirect("/dashboard/verify");
    redirect("/dashboard");
  }
  const { data, error } = await db.rpc("worker_get_gamdir_task_workspace", { p_user_id: userId, p_assignment_id: assignmentId });
  const row = ((data ?? []) as Row[])[0];
  if (error || !row) notFound();
  const { data: taskMetadata } = await db.from("gamdir_tasks").select("annotation_tool,device_requirement,difficulty,asset_metadata").eq("id", row.task_id).maybeSingle();

  const rawEvidence = Array.isArray(row.submission_evidence) ? row.submission_evidence : [];
  const evidence = (await Promise.all(rawEvidence.slice(0, 12).map(async (item) => {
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
  }))).filter((file): file is EvidenceFile & { url: string | null } => file !== null);
  const historyResult = row.submission_id
    ? await db.from("gamdir_task_submission_history").select("event_type,reviewer_note,created_at")
      .eq("submission_id", row.submission_id).eq("user_id", userId)
      .order("created_at", { ascending: true }).limit(20)
    : { data: [] };

  const task: WorkspaceTask = {
    assignmentId: row.assignment_id,
    taskId: row.task_id,
    title: row.title,
    description: row.description,
    instructions: row.instructions,
    categoryName: row.category_name,
    assignmentStatus: row.assignment_status,
    assignmentNote: row.assignment_note,
    dueAt: row.due_at,
    assignedAt: row.assigned_at,
    isSample: Boolean(row.is_sample),
    payRateUsd: Number(row.pay_rate_usd ?? 0),
    workType: isWorkType(row.work_type) ? row.work_type : "text",
    projectCode: row.project_code,
    mediaUrl: row.media_url,
    sourceText: row.source_text,
    labels: normalizeLabelSet(row.label_set),
    requiresUpload: Boolean(row.requires_upload),
    submissionId: row.submission_id,
    submissionStatus: row.submission_status,
    payload: row.submission_payload as WorkspaceTask["payload"],
    evidence,
    workerNotes: row.worker_notes,
    reviewerNote: row.reviewer_note,
    revisionHistory: (historyResult.data ?? []).map((entry) => ({ eventType: entry.event_type, reviewerNote: entry.reviewer_note, createdAt: entry.created_at })),
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    payoutAmountUsd: row.payout_amount_usd == null ? null : Number(row.payout_amount_usd),
    annotationTool: (taskMetadata?.annotation_tool as AnnotationTool | null) ?? (row.work_type === "image" ? "box" : row.work_type === "text" ? "text" : row.work_type === "video" ? "video_scrub" : null),
    deviceRequirement: taskMetadata?.device_requirement ?? null,
    difficulty: taskMetadata?.difficulty == null ? null : Number(taskMetadata.difficulty),
    assetMetadata: (taskMetadata?.asset_metadata as Record<string, unknown> | null) ?? null,
  };

  return <TaskWorkspace task={task} />;
}
