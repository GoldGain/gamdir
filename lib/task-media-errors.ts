import type { TaskMediaErrorCode, TaskMediaKind } from "@/lib/task-media";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: readonly string[] = ["image", "audio", "video"];
const CODES: readonly string[] = ["missing_source", "load_failed", "load_timeout", "decode_failed", "playback_failed"];
export type TaskMediaReport = { assignmentId: string; mediaKind: TaskMediaKind; errorCode: TaskMediaErrorCode; attempts: number };

export function parseTaskMediaReport(value: unknown): TaskMediaReport | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.assignmentId !== "string" || !UUID.test(body.assignmentId)) return null;
  if (typeof body.mediaKind !== "string" || !KINDS.includes(body.mediaKind)) return null;
  if (typeof body.errorCode !== "string" || !CODES.includes(body.errorCode)) return null;
  if (typeof body.attempts !== "number" || !Number.isInteger(body.attempts) || body.attempts < 0 || body.attempts > 3) return null;
  return { assignmentId: body.assignmentId, mediaKind: body.mediaKind as TaskMediaKind, errorCode: body.errorCode as TaskMediaErrorCode, attempts: body.attempts };
}

/** Diagnostics must not retain signed query strings, credentials or fragments. */
export function redactTaskMediaUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol)) return null;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString().slice(0, 2048);
  } catch { return null; }
}
