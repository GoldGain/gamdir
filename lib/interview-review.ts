import "server-only";

import { adminDb } from "@/lib/db";

export const INTERVIEW_REVIEW_PAGE_SIZE = 25;
export const INTERVIEW_REVIEW_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type InterviewReviewStatus = "not_started" | "in_progress" | "pending_review" | "rejected" | "expired";

export type InterviewReviewRow = {
  interview_id: string | null;
  user_id: string;
  email: string | null;
  name: string | null;
  overall_score: number | null;
  attempts_used: number;
  attempt_number: number | null;
  completed_at: string | null;
  queue_date: string;
  status: InterviewReviewStatus;
  can_review: boolean;
  total_count: number;
};

type ReviewQueue = { rows: InterviewReviewRow[]; total: number; error: boolean };

function integer(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseRow(value: unknown): InterviewReviewRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const attempts = integer(row.attempts_used);
  const attempt = row.attempt_number === null ? null : integer(row.attempt_number);
  const total = integer(row.total_count);
  const score = row.overall_score === null ? null
    : typeof row.overall_score === "number" || (typeof row.overall_score === "string" && row.overall_score.trim())
      ? Number(row.overall_score) : Number.NaN;
  const validStatuses: InterviewReviewStatus[] = ["not_started", "in_progress", "pending_review", "rejected", "expired"];
  const noAttempt = row.interview_id === null;
  if (
    (row.interview_id !== null && (typeof row.interview_id !== "string" || !INTERVIEW_REVIEW_UUID.test(row.interview_id))) ||
    typeof row.user_id !== "string" || !INTERVIEW_REVIEW_UUID.test(row.user_id) ||
    (row.email !== null && typeof row.email !== "string") ||
    (row.name !== null && typeof row.name !== "string") ||
    !validStatuses.includes(row.status as InterviewReviewStatus) ||
    typeof row.can_review !== "boolean" ||
    (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) ||
    attempts === null || (noAttempt ? attempts !== 0 || attempt !== null || row.status !== "not_started" || score !== null || row.can_review : attempts < 1 || attempt === null || attempt < 1 || attempts < attempt) ||
    total === null || total < 1 ||
    typeof row.queue_date !== "string" || !Number.isFinite(Date.parse(row.queue_date)) ||
    (row.completed_at !== null && (typeof row.completed_at !== "string" || !Number.isFinite(Date.parse(row.completed_at))))
  ) return null;
  return {
    interview_id: row.interview_id as string | null,
    user_id: row.user_id,
    email: row.email as string | null,
    name: row.name as string | null,
    overall_score: score,
    attempts_used: attempts,
    attempt_number: attempt,
    completed_at: row.completed_at as string | null,
    queue_date: row.queue_date,
    status: row.status as InterviewReviewStatus,
    can_review: row.can_review,
    total_count: total,
  };
}

function cleanSearch(search: string) {
  return search.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
}

/** SQL owns eligibility: every active, unapproved worker is shown once, including accounts with no attempt. */
export async function getInterviewReviewQueue(adminId: string, page = 0, limit = INTERVIEW_REVIEW_PAGE_SIZE, search = "", includeUnreviewable = true): Promise<ReviewQueue> {
  const unavailable: ReviewQueue = { rows: [], total: 0, error: true };
  if (!INTERVIEW_REVIEW_UUID.test(adminId) || !Number.isSafeInteger(page) || page < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(page * limit)) return unavailable;
  const query = cleanSearch(search);
  try {
    const { data, error } = await adminDb().rpc("gamdir_interview_review_queue_v2", {
      p_admin_id: adminId,
      p_limit: limit,
      p_offset: page * limit,
      p_search: query,
      p_include_unreviewable: includeUnreviewable,
    });
    if (error || !Array.isArray(data) || data.length > limit) return unavailable;
    // Window counts have no row to travel on after the last item on a later
    // page is decided. Recount with a bounded first-page request, retaining search.
    if (data.length === 0 && page > 0) {
      const firstPage = await getInterviewReviewQueue(adminId, 0, 1, query, includeUnreviewable);
      return { rows: [], total: firstPage.total, error: firstPage.error };
    }
    const rows = data.map(parseRow);
    if (rows.some((row) => row === null)) return unavailable;
    const valid = rows as InterviewReviewRow[];
    const total = valid[0]?.total_count ?? 0;
    if (valid.some((row) => row.total_count !== total) || total < valid.length ||
        new Set(valid.map((row) => row.user_id)).size !== valid.length) return unavailable;
    return { rows: valid, total, error: false };
  } catch {
    return unavailable;
  }
}
