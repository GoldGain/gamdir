import "server-only";

import { adminDb } from "@/lib/db";
import type { InterviewAnswer, InterviewQuestion, InterviewRecord, InterviewStatus } from "@/lib/interview-policy";

const COLUMNS = "id,user_id,status,attempt_number,room_name,questions,answers,current_index,overall_score,recommendation,summary,auto_approved,final_question,final_transcript,final_answer,started_at,last_activity_at,completed_at,reviewed_at,rejection_reason,created_at";

function questions(value: unknown): InterviewQuestion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { index?: unknown; text?: unknown; created_at?: unknown };
    const index = Number(row.index);
    if (!Number.isInteger(index) || typeof row.text !== "string") return [];
    return [{ index, text: row.text, created_at: typeof row.created_at === "string" ? row.created_at : undefined }];
  });
}

function answers(value: unknown): InterviewAnswer[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const index = Number(row.index);
    const score = Number(row.score);
    if (!Number.isInteger(index) || !Number.isFinite(score)) return [];
    return [{
      index,
      question: typeof row.question === "string" ? row.question : "",
      transcript: typeof row.transcript === "string" ? row.transcript : "",
      score,
      feedback: typeof row.feedback === "string" ? row.feedback : "",
      audio_path: typeof row.audio_path === "string" ? row.audio_path : "",
      duration_ms: Number(row.duration_ms) || 0,
      fallback: row.fallback === true,
      created_at: typeof row.created_at === "string" ? row.created_at : undefined,
    }];
  });
}

export function normalizeInterview(row: Record<string, unknown>): InterviewRecord {
  const status = ["in_progress", "pending_review", "approved", "rejected", "expired"].includes(String(row.status))
    ? String(row.status) as InterviewStatus
    : "expired";
  const recommendation = row.recommendation === "approve" || row.recommendation === "reject" ? row.recommendation : null;
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    status,
    attempt_number: Number(row.attempt_number) || 1,
    room_name: String(row.room_name ?? ""),
    questions: questions(row.questions),
    answers: answers(row.answers),
    current_index: Number(row.current_index) || 0,
    overall_score: row.overall_score === null || row.overall_score === undefined ? null : Number(row.overall_score),
    recommendation,
    summary: typeof row.summary === "string" ? row.summary : null,
    auto_approved: row.auto_approved === true,
    final_question: typeof row.final_question === "string" ? row.final_question : null,
    final_transcript: typeof row.final_transcript === "string" ? row.final_transcript : null,
    final_answer: typeof row.final_answer === "string" ? row.final_answer : null,
    started_at: String(row.started_at ?? ""),
    last_activity_at: String(row.last_activity_at ?? row.started_at ?? ""),
    completed_at: typeof row.completed_at === "string" ? row.completed_at : null,
    reviewed_at: typeof row.reviewed_at === "string" ? row.reviewed_at : null,
    rejection_reason: typeof row.rejection_reason === "string" ? row.rejection_reason : null,
  };
}

export async function getLatestInterview(userId: string): Promise<{ record: InterviewRecord | null; error: boolean }> {
  const { data, error } = await adminDb()
    .from("gamdir_voice_interviews")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { record: null, error: true };
  return { record: data ? normalizeInterview(data as Record<string, unknown>) : null, error: false };
}

export async function getInterviewById(interviewId: string): Promise<InterviewRecord | null> {
  const { data, error } = await adminDb().from("gamdir_voice_interviews").select(COLUMNS).eq("id", interviewId).maybeSingle();
  if (error || !data) return null;
  return normalizeInterview(data as Record<string, unknown>);
}

export async function getInterviewAttemptUsage(userId: string): Promise<{ used: number; failed: number; error: boolean }> {
  const db = adminDb();
  const [total, failed] = await Promise.all([
    db.from("gamdir_voice_interviews").select("id", { count: "exact", head: true }).eq("user_id", userId),
    db.from("gamdir_voice_interviews").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "rejected"),
  ]);
  if (total.error || failed.error) return { used: 0, failed: 0, error: true };
  return { used: total.count ?? 0, failed: failed.count ?? 0, error: false };
}
