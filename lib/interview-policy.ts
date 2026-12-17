export const INTERVIEW_QUESTION_COUNT = 5;
export const INTERVIEW_MAX_ANSWER_SECONDS = 45;
export const INTERVIEW_MIN_ANSWER_SECONDS = 8;
export const INTERVIEW_PASS_SCORE = 80;
export const INTERVIEW_MAX_ATTEMPTS_PER_DAY = 5;
export const INTERVIEW_MAX_ATTEMPTS = 10;
export const INTERVIEW_STALE_AFTER_MS = 2 * 60 * 60 * 1000;
export const INTERVIEW_MAX_AUDIO_BYTES = 15 * 1024 * 1024;

export type InterviewStatus = "in_progress" | "pending_review" | "approved" | "rejected" | "expired";
export const FINAL_QUESTION_PROMPT = "Thank you for your answers. Before we conclude, do you have one final question for me about the Gamdir platform?";
export const FINAL_COMPLETION_MESSAGE = "Thank you. Your interview is complete. Your result is being prepared now. Have a great day.";

export type InterviewQuestion = { index: number; text: string; created_at?: string };

export type InterviewAnswer = {
  index: number;
  question: string;
  transcript: string;
  score: number;
  feedback: string;
  audio_path: string;
  duration_ms: number;
  fallback?: boolean;
  created_at?: string;
};

export type InterviewRecord = {
  id: string;
  user_id: string;
  status: InterviewStatus;
  attempt_number: number;
  room_name: string;
  questions: InterviewQuestion[];
  answers: InterviewAnswer[];
  current_index: number;
  overall_score: number | null;
  recommendation: "approve" | "reject" | null;
  summary: string | null;
  auto_approved: boolean;
  final_question: string | null;
  final_transcript: string | null;
  final_answer: string | null;
  started_at: string;
  last_activity_at: string;
  completed_at: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
};

export type WrittenAttempt = { score: number; passed: boolean; reviewStatus: string };

/** Mirrors the server-side written-stage rule for redirects and step rendering. */
export function writtenAssessmentApproved(attempt: WrittenAttempt | null | undefined) {
  return Boolean(attempt && attempt.passed && attempt.score >= 8 && attempt.reviewStatus === "approved");
}

export function overallInterviewScore(scores: number[]) {
  if (!scores.length) return 0;
  const total = scores.reduce((sum, score) => sum + (Number.isFinite(score) ? score : 0), 0);
  // Match the database: a score below 80 must never round up into a pass.
  return Math.floor((total / scores.length) * 10) / 10;
}

export function recommendationFor(score: number): "approve" | "reject" {
  return Number.isFinite(score) && score >= INTERVIEW_PASS_SCORE && score <= 100 ? "approve" : "reject";
}

export function interviewAttemptsRemaining(attemptsUsed: number) {
  if (!Number.isFinite(attemptsUsed)) return INTERVIEW_MAX_ATTEMPTS;
  return Math.max(0, INTERVIEW_MAX_ATTEMPTS - Math.max(0, Math.floor(attemptsUsed)));
}

export function interviewAttemptsLocked(attemptsUsed: number) {
  return interviewAttemptsRemaining(attemptsUsed) <= 0;
}

export function scoreBand(score: number | null | undefined) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) {
    return { label: "Awaiting score", tone: "neutral" as const };
  }
  const value = Number(score);
  if (value >= 85) return { label: "Excellent", tone: "green" as const };
  if (value >= INTERVIEW_PASS_SCORE) return { label: "Meets the bar", tone: "green" as const };
  if (value >= 50) return { label: "Needs review", tone: "amber" as const };
  return { label: "Below the bar", tone: "red" as const };
}

export function interviewIsOpen(status: string) {
  return status === "in_progress" || status === "pending_review";
}

/** Interview approval is the first onboarding gate; it unlocks document upload, not tasks. */
export function interviewApproved(status: string | null | undefined) {
  return status === "approved";
}

/** A tab left open for more than two hours is treated as abandoned. */
export function interviewIsStale(record: Pick<InterviewRecord, "status" | "last_activity_at" | "started_at"> | null | undefined, nowMs = Date.now()) {
  if (!record || record.status !== "in_progress") return false;
  const activity = Date.parse(record.last_activity_at || record.started_at);
  return Number.isFinite(activity) && nowMs - activity > INTERVIEW_STALE_AFTER_MS;
}

export function answerWindowMs() {
  return INTERVIEW_MAX_ANSWER_SECONDS * 1000;
}

export function minimumAnswerMs() {
  return INTERVIEW_MIN_ANSWER_SECONDS * 1000;
}

export function canSubmitAnswer(elapsedMs: number, hasSpeech: boolean) {
  return hasSpeech && elapsedMs >= minimumAnswerMs();
}

export function clampAnswerDuration(durationMs: number) {
  if (!Number.isFinite(durationMs)) return 0;
  return Math.max(0, Math.min(Math.round(durationMs), answerWindowMs() + 5_000));
}

export function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatDuration(ms: number | null | undefined) {
  if (!ms || !Number.isFinite(Number(ms))) return "0:00";
  return formatClock(Number(ms) / 1000);
}

export function sanitizeTranscript(value: string) {
  return value.replace(/\s+/g, " ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 4000);
}

export function normalizeAudioType(type: string | undefined) {
  const value = (type ?? "").split(";")[0].trim().toLowerCase();
  if (value === "audio/webm") return { mime: "audio/webm", extension: "webm" };
  if (value === "audio/ogg") return { mime: "audio/ogg", extension: "ogg" };
  if (value === "audio/wav" || value === "audio/x-wav") return { mime: "audio/wav", extension: "wav" };
  if (value === "audio/mp4") return { mime: "audio/mp4", extension: "mp4" };
  if (value === "audio/mpeg") return { mime: "audio/mpeg", extension: "mpeg" };
  if (value === "audio/x-m4a" || value === "audio/m4a") return { mime: "audio/x-m4a", extension: "m4a" };
  return { mime: "audio/webm", extension: "webm" };
}

export function statusCopy(status: InterviewStatus | null | undefined, rejectionReason?: string | null) {
  if (status === "approved") {
    return { title: "Voice interview approved", detail: "Your interview is approved and document upload is unlocked. Continue with your Certificate and Resume for administrator review.", tone: "green" as const };
  }
  if (status === "pending_review") {
    return { title: "Pending interview review", detail: "Your interview is with the review team. The automatic pass mark is 80/100 (80%). Administrator approval is required before document upload unlocks.", tone: "amber" as const };
  }
  if (status === "rejected") {
    return { title: "Interview not passed", detail: rejectionReason?.trim() || "This attempt was rejected. The automatic pass mark is 80/100 (80%); only an administrator can approve a below-threshold interview.", tone: "red" as const };
  }
  if (status === "expired") {
    return { title: "Interview expired", detail: "The previous session timed out before it was submitted. Start a new interview when you are ready.", tone: "neutral" as const };
  }
  return { title: "Ready when you are", detail: "Five spoken questions, about five minutes. Find a quiet room and a reliable microphone.", tone: "blue" as const };
}
