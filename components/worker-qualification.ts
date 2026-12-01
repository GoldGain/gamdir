import "server-only";
import { adminDb } from "@/lib/db";
import { latestRecordsPermitAccess } from "@/components/worker-qualification-rules";
import type { QualificationAttempt, QualificationDocument } from "@/lib/qualification-steps";

export type WorkerQualification = {
  qualified: boolean;
  unavailable: boolean;
  document: QualificationDocument | null;
  attempt: QualificationAttempt | null;
};

/** Legacy tiers are not proof of the current two-stage document and assessment flow. */
export async function getWorkerQualification(userId: string, tier: number): Promise<WorkerQualification> {
  try {
    const db = adminDb();
    const [document, attempt] = await Promise.all([
      db.from("gamdir_verifications").select("id,status,reviewed_by,reviewed_at,certificate_file_path,resume_file_path,reviewer_note,submitted_at").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
      db.from("gamdir_assessment_attempts").select("challenge_id,score,passed,review_status,reviewed_by,submitted_at,assessment_version").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (document.error || attempt.error) return { qualified: false, unavailable: true, document: null, attempt: null };
    const doc = document.data;
    const result = attempt.data;
    const latestDocument: QualificationDocument | null = doc ? { status: doc.status, reviewerNote: doc.reviewer_note ?? null } : null;
    const latestAttempt: QualificationAttempt | null = result ? { score: Number(result.score), passed: Boolean(result.passed), reviewStatus: result.review_status } : null;
    if (!latestRecordsPermitAccess(doc, result, tier)) {
      return { qualified: false, unavailable: false, document: latestDocument, attempt: latestAttempt };
    }
    if (!doc?.id || !doc.reviewed_at || !result?.challenge_id) return { qualified: false, unavailable: false, document: latestDocument, attempt: latestAttempt };
    const challenge = await db.from("gamdir_assessment_challenges").select("verification_id,assessment_version,created_at").eq("id", result.challenge_id).eq("user_id", userId).maybeSingle();
    if (challenge.error) return { qualified: false, unavailable: true, document: latestDocument, attempt: latestAttempt };
    if (!challenge.data || challenge.data.verification_id !== doc.id || challenge.data.assessment_version !== "2026-11-v3" ||
        !Number.isFinite(Date.parse(challenge.data.created_at)) || Date.parse(challenge.data.created_at) < Date.parse(doc.reviewed_at)) return { qualified: false, unavailable: false, document: latestDocument, attempt: latestAttempt };
    // The shared RPC also checks private objects and that the challenge is bound to these documents.
    const { data, error } = await db.rpc("gamdir_qualification_is_complete", { p_user_id: userId });
    if (error) return { qualified: false, unavailable: true, document: latestDocument, attempt: latestAttempt };
    return { qualified: data === true, unavailable: false, document: latestDocument, attempt: latestAttempt };
  } catch {
    return { qualified: false, unavailable: true, document: null, attempt: null };
  }
}
