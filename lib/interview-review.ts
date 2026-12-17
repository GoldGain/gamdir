import "server-only";

import { adminDb } from "@/lib/db";

export const INTERVIEW_REVIEW_PAGE_SIZE = 25;
export const INTERVIEW_REVIEW_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InterviewReviewRow = {
  interview_id: string;
  user_id: string;
  email: string | null;
  name: string | null;
  overall_score: number | null;
  attempts_used: number;
  attempt_number: number;
  completed_at: string | null;
  status: "pending_review" | "rejected";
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
  const attempt = integer(row.attempt_number);
  const total = integer(row.total_count);
  const score = row.overall_score === null ? null
    : typeof row.overall_score === "number" || (typeof row.overall_score === "string" && row.overall_score.trim())
      ? Number(row.overall_score) : Number.NaN;
  if (
    typeof row.interview_id !== "string" || !INTERVIEW_REVIEW_UUID.test(row.interview_id) ||
    typeof row.user_id !== "string" || !INTERVIEW_REVIEW_UUID.test(row.user_id) ||
    (row.email !== null && typeof row.email !== "string") ||
    (row.name !== null && typeof row.name !== "string") ||
    (row.status !== "pending_review" && row.status !== "rejected") ||
    (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) ||
    (row.status === "rejected" && (score === null || score >= 80)) ||
    attempts === null || attempts < 1 || attempt === null || attempt < 1 || attempts < attempt ||
    total === null || total < 1 ||
    (row.completed_at !== null && (typeof row.completed_at !== "string" || !Number.isFinite(Date.parse(row.completed_at))))
  ) return null;
  return {
    interview_id: row.interview_id,
    user_id: row.user_id,
    email: row.email as string | null,
    name: row.name as string | null,
    overall_score: score,
    attempts_used: attempts,
    attempt_number: attempt,
    completed_at: row.completed_at as string | null,
    status: row.status,
    total_count: total,
  };
}

/** SQL owns eligibility: latest attempt, unqualified worker, no prior approval or final admin rejection. */
export async function getInterviewReviewQueue(adminId: string, page = 0, limit = INTERVIEW_REVIEW_PAGE_SIZE): Promise<ReviewQueue> {
  const unavailable: ReviewQueue = { rows: [], total: 0, error: true };
  if (!INTERVIEW_REVIEW_UUID.test(adminId) || !Number.isSafeInteger(page) || page < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(page * limit)) return unavailable;
  try {
    const { data, error } = await adminDb().rpc("gamdir_interview_review_queue", {
      p_admin_id: adminId,
      p_limit: limit,
      p_offset: page * limit,
    });
    if (error || !Array.isArray(data) || data.length > limit) return unavailable;
    // Window counts have no row to travel on after the last item on a later
    // page is decided. Recount with a bounded first-page request, not a guess.
    if (data.length === 0 && page > 0) {
      const firstPage = await getInterviewReviewQueue(adminId, 0, 1);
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
