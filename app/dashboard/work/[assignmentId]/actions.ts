"use server";

import { revalidatePath } from "next/cache";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import type { EvidenceFile, KeypointAnnotation, LidarBoxAnnotation, MediaSegment, PolygonAnnotation, SubmissionPayload, TextSpan, BoxAnnotation } from "@/lib/task-work";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function startTaskWork(assignmentId: string): Promise<{ ok: boolean; status?: string }> {
  const userId = await currentUserId();
  if (!userId || !UUID.test(assignmentId)) return { ok: false };
  const { data, error } = await adminDb().rpc("worker_start_gamdir_assignment", {
    p_user_id: userId,
    p_assignment_id: assignmentId,
  });
  if (error) return { ok: false };
  revalidatePath("/dashboard/tasks");
  return { ok: true, status: typeof data === "string" ? data : undefined };
}

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, max) : "";
}

function cleanBoxes(value: unknown): BoxAnnotation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((item) => {
    const box = item as Partial<BoxAnnotation>;
    if (typeof box.id !== "string" || typeof box.label !== "string") return [];
    const x = Number(box.x), y = Number(box.y), width = Number(box.width), height = Number(box.height);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
    return [{ id: box.id.slice(0, 80), x: Math.max(0, x), y: Math.max(0, y), width, height, label: box.label.slice(0, 60), note: cleanText(box.note, 240) }];
  });
}

function cleanSpans(value: unknown, textLength: number): TextSpan[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 300).flatMap((item) => {
    const span = item as Partial<TextSpan>;
    const start = Number(span.start), end = Number(span.end);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > textLength) return [];
    return [{ id: typeof span.id === "string" ? span.id.slice(0, 80) : `span-${start}`, start, end, label: cleanText(span.label, 60), text: cleanText(span.text, 400) }];
  });
}

function cleanSegments(value: unknown): MediaSegment[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 300).flatMap((item) => {
    const segment = item as Partial<MediaSegment>;
    const start = Number(segment.start), end = Number(segment.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return [];
    return [{ id: typeof segment.id === "string" ? segment.id.slice(0, 80) : `seg-${start}`, start, end, label: cleanText(segment.label, 60), text: cleanText(segment.text, 1000) }];
  });
}

function cleanEvidence(value: unknown): EvidenceFile[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((item) => {
    const file = item as Partial<EvidenceFile>;
    if (typeof file.path !== "string" || !file.path || file.path.length > 500) return [];
    if (!/^[0-9a-f-]{36}\/[a-z0-9-]+\.([a-z0-9]{1,8})$/i.test(file.path)) return [];
    return [{ path: file.path, name: cleanText(file.name, 200) || "evidence", size: Number(file.size) || 0, type: cleanText(file.type, 100) || "application/octet-stream" }];
  });
}

function cleanPolygons(value: unknown): PolygonAnnotation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((item) => {
    const polygon = item as Partial<PolygonAnnotation>;
    const points = Array.isArray(polygon.points) ? polygon.points.slice(0, 200).flatMap((point) => {
      const p = point as { x?: unknown; y?: unknown };
      const x = Number(p.x), y = Number(p.y);
      return Number.isFinite(x) && Number.isFinite(y) ? [{ x: Math.max(0, x), y: Math.max(0, y) }] : [];
    }) : [];
    if (points.length < 3 || typeof polygon.label !== "string") return [];
    return [{ id: typeof polygon.id === "string" ? polygon.id.slice(0, 80) : `polygon-${Date.now()}`, points, label: cleanText(polygon.label, 60), closed: true, note: cleanText(polygon.note, 240) }];
  });
}

function cleanKeypoints(value: unknown): KeypointAnnotation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 400).flatMap((item) => {
    const point = item as Partial<KeypointAnnotation>;
    const x = Number(point.x), y = Number(point.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || typeof point.label !== "string") return [];
    const visibility = point.visibility === "occluded" || point.visibility === "not_visible" || point.visibility === "outside" ? point.visibility : "visible";
    return [{ id: typeof point.id === "string" ? point.id.slice(0, 80) : `keypoint-${Date.now()}`, x: Math.max(0, x), y: Math.max(0, y), label: cleanText(point.label, 60), visibility, note: cleanText(point.note, 240) }];
  });
}

function cleanLidarBoxes(value: unknown): LidarBoxAnnotation[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).flatMap((item) => {
    const box = item as Partial<LidarBoxAnnotation>;
    const x = Number(box.x), y = Number(box.y), z = Number(box.z), width = Number(box.width), depth = Number(box.depth), height = Number(box.height);
    if (![x, y, z, width, depth, height].every(Number.isFinite) || width <= 0 || depth <= 0 || height <= 0 || typeof box.label !== "string") return [];
    return [{ id: typeof box.id === "string" ? box.id.slice(0, 80) : `lidar-${Date.now()}`, x, y, z, width, depth, height, rotation: Number.isFinite(Number(box.rotation)) ? Number(box.rotation) : 0, label: cleanText(box.label, 60), note: cleanText(box.note, 240) }];
  });
}

export async function submitTaskWork(input: {
  assignmentId: string;
  workType: string;
  sourceLength: number;
  boxes: unknown;
  polygons: unknown;
  keypoints: unknown;
  lidarBoxes: unknown;
  spans: unknown;
  segments: unknown;
  transcript: unknown;
  notes: unknown;
  rubric: unknown;
  evidence: unknown;
}): Promise<{ ok: boolean; error?: string }> {
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Your session has expired. Sign in again." };
  if (!UUID.test(input.assignmentId)) return { ok: false, error: "That work ticket could not be found." };

  const boxes = cleanBoxes(input.boxes);
  const polygons = cleanPolygons(input.polygons);
  const keypoints = cleanKeypoints(input.keypoints);
  const lidarBoxes = cleanLidarBoxes(input.lidarBoxes);
  const spans = cleanSpans(input.spans, Math.max(0, Number(input.sourceLength) || 0));
  const segments = cleanSegments(input.segments);
  const evidence = cleanEvidence(input.evidence);
  const databaseBoxes = boxes.length > 0 ? boxes : polygons.length > 0
    ? [{ id: "polygon-envelope", x: Math.min(...polygons.flatMap((polygon) => polygon.points.map((point) => point.x))), y: Math.min(...polygons.flatMap((polygon) => polygon.points.map((point) => point.y))), width: 4, height: 4, label: polygons[0].label }]
    : keypoints.length > 0
      ? [{ id: "keypoint-envelope", x: keypoints[0].x, y: keypoints[0].y, width: 4, height: 4, label: keypoints[0].label }]
      : lidarBoxes.length > 0
        ? [{ id: "lidar-envelope", x: 0, y: 0, width: 4, height: 4, label: lidarBoxes[0].label }]
        : [];
  const payload: SubmissionPayload = {
    version: 1,
    boxes: databaseBoxes,
    polygons,
    keypoints,
    lidarBoxes,
    spans,
    segments,
    transcript: cleanText(input.transcript, 8000),
    overallNotes: cleanText(input.notes, 4000),
    rubric: cleanText(input.rubric, 2000),
  };
  const workType = input.workType;
  if (workType === "image" && databaseBoxes.length === 0) return { ok: false, error: "Complete the annotation tool before submitting." };
  if ((workType === "text" || workType === "response") && spans.length === 0) return { ok: false, error: "Highlight at least one labelled entity before submitting." };
  if ((workType === "audio" || workType === "video") && segments.length === 0 && evidence.length === 0) {
    return { ok: false, error: "Add at least one labelled segment or upload the requested media." };
  }

  const { error } = await adminDb().rpc("worker_submit_gamdir_assignment", {
    p_user_id: userId,
    p_assignment_id: input.assignmentId,
    p_payload: payload,
    p_worker_notes: payload.overallNotes ?? "",
    p_evidence: evidence,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("assignment_not_submittable")) return { ok: false, error: "This ticket is no longer open for submission. Refresh to see its current status." };
    if (message.includes("submission_upload_required")) return { ok: false, error: "This task requires an uploaded file." };
    if (message.includes("submission_boxes_required") || message.includes("submission_spans_required") || message.includes("submission_segments_required")) {
      return { ok: false, error: "Complete the annotation tool before submitting." };
    }
    if (message.includes("assignment_not_found")) return { ok: false, error: "That work ticket does not belong to your account." };
    return { ok: false, error: "Your work could not be submitted. Try again; nothing was lost." };
  }

  revalidatePath("/dashboard/tasks");
  revalidatePath(`/dashboard/work/${input.assignmentId}`);
  revalidatePath("/admin/review");
  return { ok: true };
}
