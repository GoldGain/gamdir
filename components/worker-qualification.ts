import "server-only";
import { adminDb } from "@/lib/db";
import { latestRecordsPermitAccess } from "@/components/worker-qualification-rules";
import type { QualificationAttempt, QualificationDocument } from "@/lib/qualification-steps";

export type WorkerQualification = {
  qualified: boolean;
  writtenQualified: boolean;
  unavailable: boolean;
  manualOverride?: boolean;
  document: QualificationDocument | null;
  attempt: QualificationAttempt | null;
};

/**
 * The database RPC is the source of truth. It enforces the normal document +
 * assessment chain and also supports an explicitly audited admin override for
 * seeded demo accounts or documented operational exceptions.
 */
export async function getWorkerQualification(userId: string, _tier: number): Promise<WorkerQualification> {
  try {
    const db = adminDb();
    const [document, attempt, completion, written] = await Promise.all([
      db.from("gamdir_verifications").select("id,status,reviewed_by,reviewed_at,certificate_file_path,resume_file_path,reviewer_note,submitted_at").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
      db.from("gamdir_assessment_attempts").select("challenge_id,score,passed,review_status,reviewed_at,submitted_at,assessment_version").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
      db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
      db.rpc("gamdir_written_assessment_is_approved", { p_user_id: userId }),
    ]);
    let manualOverride = false;
    try {
      const override = await db.from("gamdir_qualification_overrides").select("action").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      manualOverride = !override.error && override.data?.action === "enabled";
    } catch {
      // The audit table is additive; its absence must not break normal qualification.
    }
    if (document.error || attempt.error || completion.error || written.error) return { qualified: false, writtenQualified: false, unavailable: true, document: null, attempt: null };
    const doc = document.data;
    const result = attempt.data;
    const latestDocument = doc ? { status: doc.status, reviewerNote: doc.reviewer_note ?? null } : null;
    const latestAttempt = result ? { score: Number(result.score), passed: Boolean(result.passed), reviewStatus: result.review_status } : null;
    const writtenQualified = manualOverride || written.data === true;
    if (!manualOverride) {
      if (!latestRecordsPermitAccess(doc, result, _tier)) return { qualified: false, writtenQualified, unavailable: false, manualOverride, document: latestDocument, attempt: latestAttempt };
      if (!doc?.id || !doc.reviewed_at || !result?.challenge_id) return { qualified: false, writtenQualified, unavailable: false, manualOverride, document: latestDocument, attempt: latestAttempt };
      const challenge = await db.from("gamdir_assessment_challenges").select("verification_id,assessment_version,created_at").eq("id", result.challenge_id).eq("user_id", userId).maybeSingle();
      if (challenge.error) return { qualified: false, writtenQualified, unavailable: true, manualOverride, document: latestDocument, attempt: latestAttempt };
      if (!challenge.data || challenge.data.verification_id !== doc.id || challenge.data.assessment_version !== "2026-11-v3" ||
          !Number.isFinite(Date.parse(challenge.data.created_at)) || Date.parse(challenge.data.created_at) < Date.parse(doc.reviewed_at)) return { qualified: false, writtenQualified: false, unavailable: false, manualOverride, document: latestDocument, attempt: latestAttempt };
    }
    if (completion.data === true) {
      try { await db.rpc("settle_gamdir_referral", { p_referred_user_id: userId }); } catch { /* Referral settlement must never block contributor access. */ }
    }
    return {
      qualified: completion.data === true,
      writtenQualified,
      unavailable: false,
      manualOverride,
      document: latestDocument,
      attempt: latestAttempt,
    };
  } catch {
    return { qualified: false, writtenQualified: false, unavailable: true, document: null, attempt: null };
  }
}
