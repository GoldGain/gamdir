export type WorkerDocumentRecord = {
  status: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  certificate_file_path: string | null;
  resume_file_path: string | null;
};
export type WorkerAttemptRecord = {
  assessment_version: string | null;
  score: number | null;
  passed: boolean | null;
  review_status: string | null;
  reviewed_by: string | null;
  submitted_at: string | null;
};

/** Requires the latest two records; the RPC separately confirms the challenge/document binding and stored files. */
export function latestRecordsPermitAccess(document: WorkerDocumentRecord | null, attempt: WorkerAttemptRecord | null, tier: number) {
  if (!document || document.status !== "approved" || !document.reviewed_by || !document.reviewed_at || !document.certificate_file_path || !document.resume_file_path) return false;
  if (!attempt || attempt.assessment_version !== "2026-11-v3" || attempt.passed !== true || attempt.review_status !== "approved" || !attempt.reviewed_by || !Number.isFinite(attempt.score) || Number(attempt.score) < 8 || !attempt.submitted_at || tier < 1) return false;
  const documentReviewed = Date.parse(document.reviewed_at);
  const assessmentSubmitted = Date.parse(attempt.submitted_at);
  return Number.isFinite(documentReviewed) && Number.isFinite(assessmentSubmitted) && assessmentSubmitted >= documentReviewed;
}
