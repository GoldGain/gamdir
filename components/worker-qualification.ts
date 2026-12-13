import "server-only";
import { adminDb } from "@/lib/db";
import type { QualificationAttempt, QualificationDocument } from "@/lib/qualification-steps";

export type WorkerQualification = {
  qualified: boolean;
  /** Compatibility field retained for shared components; written assessment is no longer a gate. */
  writtenQualified: boolean;
  unavailable: boolean;
  manualOverride?: boolean;
  document: QualificationDocument | null;
  attempt: QualificationAttempt | null;
};

/**
 * The database RPC is the source of truth. The current onboarding contract is
 * voice interview approval followed by approved certificate and resume files.
 * Legacy assessment records are intentionally ignored for access decisions.
 */
export async function getWorkerQualification(userId: string, _tier: number): Promise<WorkerQualification> {
  try {
    const db = adminDb();
    const [document, completion] = await Promise.all([
      db.from("gamdir_verifications").select("id,status,reviewed_by,reviewed_at,certificate_file_path,resume_file_path,reviewer_note,submitted_at").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
      db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
    ]);
    if (document.error || completion.error) return { qualified: false, writtenQualified: false, unavailable: true, document: null, attempt: null };
    const doc = document.data;
    const latestDocument = doc ? { status: doc.status, reviewerNote: doc.reviewer_note ?? null } : null;
    const qualified = completion.data === true;
    return {
      qualified,
      writtenQualified: qualified,
      unavailable: false,
      manualOverride: false,
      document: latestDocument,
      attempt: null,
    };
  } catch {
    return { qualified: false, writtenQualified: false, unavailable: true, document: null, attempt: null };
  }
}
