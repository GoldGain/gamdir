"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { startTaskWork, submitTaskWork } from "@/app/dashboard/work/[assignmentId]/actions";
import { formatUsd } from "@/lib/currency";
import { formatDueDate } from "@/lib/task-assignment";
import {
  WORK_TYPE_META,
  instructionSteps,
  ticketCode,
  REJECTED_TASK_MESSAGE,
  ticketStatusMeta,
  validateSubmission,
  type AnnotationTool,
  type BoxAnnotation,
  type EvidenceFile,
  type KeypointAnnotation,
  type LidarBoxAnnotation,
  type MediaSegment,
  type PolygonAnnotation,
  type TextSpan,
  type WorkType,
} from "@/lib/task-work";
import TextAnnotator from "@/components/worker/text-annotator";
import MediaAnnotator from "@/components/worker/media-annotator";
import { EvidenceUploader } from "@/components/worker/evidence-uploader";
import PolygonAnnotator from "@/components/worker/polygon-annotator";
import KeypointAnnotator from "@/components/worker/keypoint-annotator";
import LidarViewer, { type LidarBox, type LidarPoint } from "@/components/worker/lidar-viewer";
import { FormattedText } from "@/components/formatted-text";

const ImageAnnotator = dynamic(() => import("@/components/worker/image-annotator"), {
  ssr: false,
  loading: () => <div className="grid h-[380px] place-items-center rounded-xl border border-white/[.09] bg-[#060d16] text-xs text-slate-500">Preparing the annotation canvas…</div>,
});

export type WorkspaceTask = {
  assignmentId: string;
  taskId: string;
  title: string;
  description: string | null;
  instructions: string | null;
  categoryName: string | null;
  assignmentStatus: string;
  assignmentNote: string | null;
  dueAt: string | null;
  assignedAt: string;
  isSample: boolean;
  payRateUsd: number;
  workType: WorkType;
  projectCode: string | null;
  mediaUrl: string | null;
  sourceText: string | null;
  labels: string[];
  requiresUpload: boolean;
  submissionId: string | null;
  submissionStatus: string | null;
  payload: { boxes?: BoxAnnotation[]; polygons?: PolygonAnnotation[]; keypoints?: KeypointAnnotation[]; lidarBoxes?: LidarBoxAnnotation[]; spans?: TextSpan[]; segments?: MediaSegment[]; transcript?: string; overallNotes?: string; rubric?: string } | null;
  evidence: (EvidenceFile & { url: string | null })[];
  workerNotes: string | null;
  reviewerNote: string | null;
  revisionHistory?: { eventType: string; reviewerNote: string | null; createdAt: string }[];
  submittedAt: string | null;
  reviewedAt: string | null;
  payoutAmountUsd: number | null;
  annotationTool: AnnotationTool | null;
  deviceRequirement: string | null;
  difficulty: number | null;
  assetMetadata: Record<string, unknown> | null;
};

function formatHistoryDate(value: string) {
  return `${new Date(value).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

const STEPS = ["Brief", "Annotate", "Submit", "QA review", "Paid"];

function stepIndex(status: string, submissionStatus: string | null) {
  if (status === "approved") return 4;
  if (submissionStatus === "submitted" || status === "submitted") return 3;
  if (status === "in_progress") return 1;
  if (submissionStatus === "rejected") return 3;
  return 0;
}

export default function TaskWorkspace({ task }: { task: WorkspaceTask }) {
  const router = useRouter();
  const meta = ticketStatusMeta(task.assignmentStatus, task.submissionStatus);
  const work = WORK_TYPE_META[task.workType];
  const readOnly = ["submitted", "approved", "rejected", "cancelled"].includes(meta.status);
  const steps = useMemo(() => instructionSteps(task.instructions), [task.instructions]);
  const [status, setStatus] = useState(task.assignmentStatus);
  const [boxes, setBoxes] = useState<BoxAnnotation[]>(task.payload?.boxes ?? []);
  const [polygons, setPolygons] = useState<PolygonAnnotation[]>(task.payload?.polygons ?? []);
  const [keypoints, setKeypoints] = useState<KeypointAnnotation[]>(task.payload?.keypoints ?? []);
  const [lidarBoxes, setLidarBoxes] = useState<LidarBoxAnnotation[]>(task.payload?.lidarBoxes ?? []);
  const [spans, setSpans] = useState<TextSpan[]>(task.payload?.spans ?? []);
  const [segments, setSegments] = useState<MediaSegment[]>(task.payload?.segments ?? []);
  const [transcript, setTranscript] = useState(task.payload?.transcript ?? "");
  const [notes, setNotes] = useState(task.workerNotes ?? "");
  const [rubric, setRubric] = useState(task.payload?.rubric ?? "");
  const [evidence, setEvidence] = useState<EvidenceFile[]>(task.evidence.map(({ url: _url, ...file }) => file));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);
  const edit = <T,>(setter: (value: T) => void) => (value: T) => { if (!readOnly) setter(value); };

  useEffect(() => {
    if (readOnly || started.current || task.assignmentStatus !== "assigned") return;
    started.current = true;
    void startTaskWork(task.assignmentId).then((result) => {
      if (result.ok && result.status) setStatus(result.status);
    });
  }, [task.assignmentId, task.assignmentStatus, readOnly]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !readOnly && !submitting) {
        event.preventDefault();
        void submit();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [readOnly, submitting, boxes, polygons, keypoints, lidarBoxes, spans, segments, evidence, transcript, notes, rubric]);

  async function submit() {
    if (readOnly || submitting) return;
    setError(null);
    const problem = validateSubmission({ workType: task.workType, annotationTool: task.annotationTool, boxes, polygons, keypoints, lidarBoxes, spans, segments, evidence, requiresUpload: task.requiresUpload });
    if (problem) { setError(problem); document.getElementById("workspace-tool")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    setSubmitting(true);
    const result = await submitTaskWork({
      assignmentId: task.assignmentId,
      workType: task.workType,
      annotationTool,
      sourceLength: (task.sourceText ?? "").length,
      boxes, polygons, keypoints, lidarBoxes, spans, segments,
      transcript, notes, rubric, evidence,
    });
    if (!result.ok) { setError(result.error ?? "The submission failed."); setSubmitting(false); return; }
    router.push("/dashboard/tasks?submitted=1");
    router.refresh();
  }

  const currentStep = stepIndex(status, task.submissionStatus);
  const rate = task.payRateUsd;
  const annotationTool = task.annotationTool ?? (task.workType === "image" ? "box" : task.workType === "text" ? "text" : task.workType === "video" ? "video_scrub" : null);
  const toolTitle = annotationTool === "polygon" ? "Segmentation studio" : annotationTool === "keypoint" ? "Keypoint studio" : annotationTool === "lidar" ? "3D point-cloud studio" : work.tool;
  const lidarPoints: LidarPoint[] = Array.isArray(task.assetMetadata?.points)
    ? task.assetMetadata.points as LidarPoint[]
    : Array.from({ length: 120 }, (_, index) => ({ x: ((index * 17) % 38) - 19, y: ((index * 29) % 24) - 12, z: ((index * 11) % 8) / 2, intensity: (index % 10) / 10 }));

  return (
    <div id="main-content" className="min-h-screen bg-[#08111c] text-white">
      <header className="sticky top-0 z-30 border-b border-white/[.08] bg-[#0a1521]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/dashboard/tasks" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-2 text-[11px] text-slate-300 transition hover:border-white/30 hover:text-white">
            <span aria-hidden="true">←</span> Queue
          </Link>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">
              <span>{ticketCode(task.projectCode, task.assignmentId)}</span>
              <span aria-hidden="true" className="text-slate-700">/</span>
              <span>{work.label}</span>
            </p>
            <h1 className="mt-0.5 truncate text-sm font-semibold text-white sm:text-[15px]">{task.title}</h1>
          </div>
          <div className="flex items-center gap-2">
            <a href="#workspace-tool" className="rounded-lg border border-[#2ee6c8]/30 bg-[#2ee6c8]/[.08] px-2.5 py-1.5 text-[11px] font-medium text-[#8bf1e2] lg:hidden">Annotate ↓</a>
            <span className="hidden rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 sm:inline-flex">{rate > 0 ? formatUsd(rate) : "Rate pending"}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.08em] ${meta.tone}`}>
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
              {meta.label}
            </span>
          </div>
        </div>
        <div className="mx-auto max-w-[1500px] px-4 pb-3 sm:px-6 lg:px-8">
          <ol className="flex items-center gap-1.5 text-[9px] uppercase tracking-[.1em]" aria-label="Ticket progress">
            {STEPS.map((step, index) => (
              <li key={step} className="flex flex-1 items-center gap-1.5">
                <span className={`flex items-center gap-1.5 ${index <= currentStep ? "text-[#8bf1e2]" : "text-slate-600"}`}>
                  <span aria-hidden="true" className={`grid h-4 w-4 place-items-center rounded-full text-[8px] font-bold ${index < currentStep ? "bg-[#2ee6c8] text-[#06211d]" : index === currentStep ? "border border-[#2ee6c8] text-[#8bf1e2]" : "border border-white/10"}`}>{index < currentStep ? "✓" : index + 1}</span>
                  <span className="hidden sm:inline">{step}</span>
                </span>
                {index < STEPS.length - 1 && <span aria-hidden="true" className={`h-px flex-1 ${index < currentStep ? "bg-[#2ee6c8]/40" : "bg-white/[.07]"}`} />}
              </li>
            ))}
          </ol>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] px-4 pb-28 pt-5 sm:px-6 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-6 lg:px-8 lg:pb-16">
        <aside className="space-y-4 lg:sticky lg:top-[104px] lg:self-start">
          {meta.status === "approved" && (
            <div className="rounded-xl border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.07] p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-[#b9f7ec]"><span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-[#2ee6c8] text-[11px] font-bold text-[#06211d]">✓</span> Work approved</p>
              <p className="mt-2 text-xs leading-5 text-[#c8f5ee]">{task.payoutAmountUsd && task.payoutAmountUsd > 0 ? `${formatUsd(task.payoutAmountUsd)} was credited to your wallet when this ticket was approved.` : "This ticket was approved by QA. The configured rate was recorded for settlement."}</p>
              {task.reviewerNote && <p className="mt-2 text-[11px] leading-5 text-[#a4ece3]">Reviewer note: {task.reviewerNote}</p>}
            </div>
          )}
          {meta.status === "submitted" && (
            <div className="rounded-xl border border-amber-300/25 bg-amber-300/[.06] p-4">
              <p className="text-sm font-semibold text-amber-100">Submitted for QA review</p>
              <p className="mt-2 text-xs leading-5 text-amber-50/80">The research team will inspect your work. Payment is released on approval. You can review your submission below, but it cannot be edited while in review.</p>
            </div>
          )}
          {meta.status === "rejected" && (
            <div className="rounded-xl border border-red-400/40 bg-red-500/[.12] p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-red-100"><span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-red-500 text-[11px] font-bold text-white">!</span>{REJECTED_TASK_MESSAGE}</p>
              {task.reviewerNote && <p className="mt-2 text-xs leading-5 text-red-50/90">Reviewer note: {task.reviewerNote}</p>}
              <p className="mt-2 text-[11px] leading-5 text-red-100/70">This rejection is permanent. The ticket is read-only and cannot be edited, resubmitted or reassigned to you.</p>
            </div>
          )}
          {meta.status === "revision" && (
            <div className="rounded-xl border border-rose-300/25 bg-rose-300/[.07] p-4">
              <p className="text-sm font-semibold text-rose-100">Revision requested</p>
              {task.reviewerNote && <p className="mt-2 text-xs leading-5 text-rose-50/90">{task.reviewerNote}</p>}
              <p className="mt-2 text-[11px] leading-5 text-rose-100/70">Address each point, then resubmit this same task. Your previous work is pre-loaded; no payment is released until a later QA approval.</p>
            </div>
          )}
          {meta.status === "cancelled" && <div className="rounded-xl border border-white/10 bg-white/[.03] p-4 text-xs text-slate-400">This ticket was cancelled by the research team.</div>}

          <section className="rounded-xl border border-white/[.08] bg-[#0d1a28] p-5" aria-label="Task brief">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[.18em] text-[#5fd9c9]">Task brief</p>
              <span className="font-mono text-[9px] uppercase tracking-[.1em] text-slate-600">v1.0</span>
            </div>
            <h2 className="mt-2 text-lg font-semibold leading-snug tracking-[-.02em]">{task.title}</h2>
            {task.description && <div className="mt-2"><FormattedText text={task.description} className="text-xs leading-6 text-slate-400" /></div>}

            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-white/[.06] bg-[#081320] p-3 text-[11px]">
              <div><dt className="font-mono text-[9px] uppercase tracking-[.12em] text-slate-600">Budget</dt><dd className="mt-1 font-semibold text-white">{rate > 0 ? formatUsd(rate) : "Rate pending"}</dd></div>
              <div><dt className="font-mono text-[9px] uppercase tracking-[.12em] text-slate-600">Due</dt><dd className="mt-1 text-slate-200">{formatDueDate(task.dueAt)}</dd></div>
              <div><dt className="font-mono text-[9px] uppercase tracking-[.12em] text-slate-600">Program</dt><dd className="mt-1 truncate text-slate-200">{task.categoryName || "Research"}</dd></div>
              <div><dt className="font-mono text-[9px] uppercase tracking-[.12em] text-slate-600">Tool</dt><dd className="mt-1 text-slate-200">{toolTitle}</dd></div>
            </dl>

            {task.assignmentNote && <p className="mt-3 rounded-lg border border-white/[.06] bg-white/[.02] px-3 py-2 text-[11px] leading-5 text-slate-400"><span className="font-semibold text-slate-200">Note from Gamdir: </span>{task.assignmentNote}</p>}

            <div className="mt-5">
              <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Step-by-step instructions</p>
              <ol className="mt-3 space-y-3">
                {steps.map((step, index) => (
                  <li key={`${step.title}-${index}`} className="flex gap-3">
                    <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-[#2ee6c8]/30 bg-[#2ee6c8]/[.06] font-mono text-[9px] font-bold text-[#8bf1e2]">{index + 1}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100">{step.title}</p>
                      <div className="mt-0.5 break-words"><FormattedText text={step.body} className="text-[11px] leading-5 text-slate-400" /></div>
                    </div>
                  </li>
                ))}
                {steps.length === 0 && <li className="text-xs text-slate-500">No instructions were attached to this ticket. Contact the research team before starting.</li>}
              </ol>
            </div>

            <div className="mt-5 border-t border-white/[.06] pt-4">
              <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Quality bar</p>
              <ul className="mt-2 space-y-1.5 text-[11px] leading-5 text-slate-400">
                <li className="flex gap-2"><span aria-hidden="true" className="text-[#2ee6c8]">✓</span> Cover every relevant target or event; do not skip difficult cases or add duplicates.</li>
                <li className="flex gap-2"><span aria-hidden="true" className="text-[#2ee6c8]">✓</span> Use only configured labels and ground every annotation in the source.</li>
                <li className="flex gap-2"><span aria-hidden="true" className="text-[#2ee6c8]">✓</span> Make boundaries, spans and timestamps precise; flag ambiguity instead of guessing.</li>
                <li className="flex gap-2"><span aria-hidden="true" className="text-[#2ee6c8]">✓</span> Follow task-specific instructions and attach required evidence.</li>
              </ul>
            </div>

            {Boolean(task.revisionHistory?.length) && <div className="mt-5 border-t border-white/[.06] pt-4">
              <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Correction history</p>
              <ol className="mt-2 space-y-2">
                {task.revisionHistory!.map((entry, index) => (
                  <li key={`${entry.eventType}-${entry.createdAt}-${index}`} className="rounded-lg border border-white/[.06] bg-[#081320] p-3">
                    <p className="text-[10px] font-semibold text-amber-100">{entry.eventType === "revision_requested" ? "Correction requested" : "Resubmitted"} · {formatHistoryDate(entry.createdAt)}</p>
                    {entry.eventType === "revision_requested" && entry.reviewerNote && <p className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-slate-300">{entry.reviewerNote}</p>}
                  </li>
                ))}
              </ol>
            </div>}

            {task.evidence.length > 0 && (
              <div className="mt-5 border-t border-white/[.06] pt-4">
                <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Your submitted files</p>
                <ul className="mt-2 space-y-1.5">
                  {task.evidence.map((file) => (
                    <li key={file.path}>
                      {file.url ? <a href={file.url} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-white/[.07] px-3 py-2 text-[11px] text-slate-300 hover:border-[#2ee6c8]/40 hover:text-white"><span className="truncate">{file.name}</span><span aria-hidden="true">↗</span></a> : <span className="block truncate rounded-lg border border-white/[.07] px-3 py-2 text-[11px] text-slate-400">{file.name}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </aside>

        <main className="mt-5 min-w-0 space-y-4 lg:mt-0">
          <section id="workspace-tool" className="scroll-mt-[110px] rounded-xl border border-white/[.08] bg-[#0d1a28]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[.07] px-4 py-3.5 sm:px-5">
              <div>
                <p className="font-mono text-[9px] font-semibold uppercase tracking-[.18em] text-[#5fd9c9]">{toolTitle}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">{readOnly ? "Submission preview — read only" : task.requiresUpload ? "Complete the annotation and attach the required file." : "All annotations are saved with your submission. Press Ctrl/Cmd + Enter to submit."}</p>
              </div>
              <div className="flex items-center gap-2">
                {task.sourceText && <span className="rounded-md border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[.1em] text-slate-500">{task.sourceText.split(/\s+/).filter(Boolean).length} words</span>}
                {task.labels.length > 0 && <span className="rounded-md border border-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[.1em] text-slate-500">{task.labels.length} labels</span>}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              {task.workType === "image" && annotationTool === "box" && (
                <ImageAnnotator imageUrl={task.mediaUrl} assignmentId={task.assignmentId} labels={task.labels.length ? task.labels : ["Object"]} boxes={boxes} onChange={edit(setBoxes)} disabled={readOnly} />
              )}
              {task.workType === "image" && annotationTool === "polygon" && <PolygonAnnotator mediaUrl={task.mediaUrl} assignmentId={task.assignmentId} polygons={polygons} labels={task.labels.length ? task.labels : ["Region"]} onChange={edit(setPolygons)} disabled={readOnly} />}
              {task.workType === "image" && annotationTool === "keypoint" && <KeypointAnnotator mediaUrl={task.mediaUrl} assignmentId={task.assignmentId} keypoints={keypoints.map((point) => ({ ...point, visibility: point.visibility === "outside" ? "not_visible" : point.visibility }))} onChange={edit((next) => setKeypoints(next))} disabled={readOnly} />}
              {task.workType === "image" && annotationTool === "lidar" && <LidarViewer mediaUrl={task.mediaUrl} assignmentId={task.assignmentId} points={lidarPoints} boxes={lidarBoxes as LidarBox[]} labels={task.labels.length ? task.labels : ["Object"]} onChange={edit((next) => setLidarBoxes(next as LidarBoxAnnotation[]))} disabled={readOnly} />}
              {(task.workType === "text" || task.workType === "response") && (
                <TextAnnotator text={task.sourceText ?? ""} labels={task.labels.length ? task.labels : ["Entity"]} spans={spans} onChange={edit(setSpans)} disabled={readOnly} />
              )}
              {(task.workType === "audio" || task.workType === "video") && (
                <MediaAnnotator mediaUrl={task.mediaUrl} assignmentId={task.assignmentId} kind={task.workType} labels={task.labels.length ? task.labels : ["Segment"]} segments={segments} onChange={edit(setSegments)} transcript={transcript} onTranscriptChange={edit(setTranscript)} disabled={readOnly} />
              )}
            </div>
          </section>

          {task.workType === "response" && (
            <section className="rounded-xl border border-white/[.08] bg-[#0d1a28] p-4 sm:p-5">
              <label className="text-[11px] font-semibold text-slate-200">
                Evaluation rubric and verdict
                <textarea value={rubric} onChange={(event) => { if (!readOnly) setRubric(event.target.value.slice(0, 2000)); }} rows={3} disabled={readOnly} placeholder="Score each rubric dimension and justify the verdict with evidence from the response." className="mt-2 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-xs leading-6 text-white outline-none placeholder:text-slate-600 focus:border-[#2ee6c8]/60 disabled:opacity-60" />
              </label>
            </section>
          )}

          <section className="rounded-xl border border-white/[.08] bg-[#0d1a28] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Supporting files</h2>
              <span className={`rounded-md border px-2 py-1 text-[10px] ${task.requiresUpload ? "border-amber-300/30 bg-amber-300/[.08] text-amber-100" : "border-white/10 text-slate-500"}`}>{task.requiresUpload ? "Required for this task" : "Optional"}</span>
            </div>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">Attach corrected outputs, recordings, screenshots or evidence that helps QA verify your work. Files are uploaded privately and are visible only to the research team.</p>
            <div className="mt-3">
              <EvidenceUploader files={evidence} onChange={edit(setEvidence)} disabled={readOnly} hint={task.requiresUpload ? "This task requires at least one uploaded file. Accepted: images, audio, video, PDF, text, JSON, ZIP." : undefined} />
            </div>
          </section>

          <section className="rounded-xl border border-white/[.08] bg-[#0d1a28] p-4 sm:p-5">
            <label className="text-[11px] font-semibold text-slate-200">
              Submission notes for the reviewer
              <textarea value={notes} onChange={(event) => { if (!readOnly) setNotes(event.target.value.slice(0, 4000)); }} rows={4} disabled={readOnly} placeholder="Summarise your approach, flag ambiguous cases, and mention any file you attached." className="mt-2 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-xs leading-6 text-white outline-none placeholder:text-slate-600 focus:border-[#2ee6c8]/60 disabled:opacity-60" />
            </label>
          </section>

          {error && <p role="alert" className="rounded-xl border border-rose-300/25 bg-rose-400/[.08] px-4 py-3 text-sm text-rose-100">{error}</p>}

          {!readOnly && (
            <div className="hidden items-center justify-between gap-4 rounded-xl border border-white/[.08] bg-[#0b1724] p-4 lg:flex">
              <div>
                <p className="text-xs text-slate-400">{meta.status === "revision" ? "Resubmit the corrections; the earlier version and feedback stay in the audit history." : "Submitting sends this ticket to the QA queue."}</p>
                <p className="mt-1 text-[11px] text-slate-600">The displayed budget is released only after administrator QA approval.</p>
              </div>
              <button type="button" onClick={submit} disabled={submitting} aria-busy={submitting} className="inline-flex items-center gap-2 rounded-lg bg-[#2ee6c8] px-5 py-3 text-sm font-semibold text-[#06211d] transition hover:bg-[#7bf3e3] disabled:cursor-not-allowed disabled:opacity-50">
                {submitting ? "Submitting…" : meta.status === "revision" ? "Resubmit work" : "Submit work"}
                {!submitting && <span aria-hidden="true">→</span>}
              </button>
            </div>
          )}
        </main>
      </div>

      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[.1] bg-[#0a1521]/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">{ticketCode(task.projectCode, task.assignmentId)}</p>
              <p className="text-xs font-semibold text-white">{rate > 0 ? formatUsd(rate) : "Rate pending"}</p>
            </div>
            <button type="button" onClick={submit} disabled={submitting} aria-busy={submitting} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#2ee6c8] px-5 py-3 text-sm font-semibold text-[#06211d] disabled:opacity-50">{submitting ? "Submitting…" : meta.status === "revision" ? "Resubmit" : "Submit work"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
