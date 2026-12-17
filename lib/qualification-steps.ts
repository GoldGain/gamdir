export type QualificationStepState = "complete" | "action" | "pending" | "locked" | "unlocked";

export type QualificationDocument = { status: string; reviewerNote: string | null };
export type QualificationAttempt = { score: number; passed: boolean; reviewStatus: string };
export type QualificationInterview = { status: string; score?: number | null; rejectionReason?: string | null } | null;

export type QualificationStep = {
  id: number;
  key: "interview" | "documents" | "document-review" | "access";
  title: string;
  description: string;
  state: QualificationStepState;
  label: string;
  detail: string;
  href: string;
  cta: string | null;
};

/** Current onboarding order: voice interview -> documents -> admin document review -> task access. */
export function qualificationSteps(input: {
  document: QualificationDocument | null;
  attempt?: QualificationAttempt | null;
  qualified: boolean;
  writtenApproved?: boolean;
  interview?: QualificationInterview;
  unavailable?: boolean;
}): QualificationStep[] {
  const { document, qualified } = input;
  const interview = input.interview ?? null;
  const interviewApproved = Boolean(qualified || interview?.status === "approved");
  const documentApproved = document?.status === "approved";
  const documentRejected = document?.status === "rejected";
  const interviewDescription = "Five spoken questions. A score of 80/100 (80%) or higher passes automatically; lower scores await administrator review.";

  const interviewStep: QualificationStep = interviewApproved
    ? { id: 1, key: "interview", title: "AI Voice Interview", description: interviewDescription, state: "complete", label: "Approved", detail: "Your voice interview is approved and document upload is unlocked, whether approval was automatic or manual.", href: "/dashboard/interview", cta: null }
    : interview?.status === "pending_review"
      ? { id: 1, key: "interview", title: "AI Voice Interview", description: interviewDescription, state: "pending", label: "Pending admin review", detail: "Your interview is awaiting an administrator's decision. Document upload stays locked until approval. Manual approval unlocks the same document upload step as an automatic pass.", href: "/dashboard/interview", cta: "View review status" }
      : interview?.status === "rejected"
        ? { id: 1, key: "interview", title: "AI Voice Interview", description: interviewDescription, state: "action", label: "Rejected", detail: `${interview.rejectionReason?.trim() || "An administrator did not approve this interview."} This attempt is permanently rejected and cannot be retried. Check the interview page for any remaining account attempts.`, href: "/dashboard/interview", cta: "View interview decision" }
        : interview?.status === "in_progress"
          ? { id: 1, key: "interview", title: "AI Voice Interview", description: interviewDescription, state: "action", label: "In progress", detail: "Resume your open interview where you left off.", href: "/dashboard/interview", cta: "Resume interview" }
          : { id: 1, key: "interview", title: "AI Voice Interview", description: interviewDescription, state: "action", label: "Required", detail: "Complete the interview first. A score of 80/100 (80%) or higher unlocks document upload automatically. Below 80/100 (80%), wait for administrator review; manual approval also unlocks documents.", href: "/dashboard/interview", cta: "Start interview" };

  const documents: QualificationStep = interviewApproved
    ? document && !documentRejected
      ? { id: 2, key: "documents", title: "Upload Certificate & Resume", description: "Submit your certificate and resume for administrator review.", state: "complete", label: "Submitted", detail: documentApproved ? "Your documents were approved." : "Your documents are with the review team.", href: "/dashboard/verify", cta: null }
      : { id: 2, key: "documents", title: "Upload Certificate & Resume", description: "Submit your certificate and resume for administrator review.", state: "action", label: documentRejected ? "Rejected" : "Required", detail: documentRejected ? (document.reviewerNote || "Upload corrected documents for a new review.") : "Submit both files to start the review.", href: "/dashboard/verify", cta: documentRejected ? "Re-upload documents" : "Upload documents" }
    : { id: 2, key: "documents", title: "Upload Certificate & Resume", description: "Submit your certificate and resume for administrator review.", state: "locked", label: "Locked", detail: "Unlocks after interview approval: an automatic pass at 80/100 (80%) or higher, or manual administrator approval.", href: "/dashboard/verify", cta: null };

  const documentReview: QualificationStep = !interviewApproved
    ? { id: 3, key: "document-review", title: "Admin Document Review", description: "An administrator checks your certificate and resume.", state: "locked", label: "Locked", detail: "Unlocks after you submit documents.", href: "/dashboard/verify", cta: null }
    : documentApproved
      ? { id: 3, key: "document-review", title: "Admin Document Review", description: "An administrator checks your certificate and resume.", state: "complete", label: "Approved", detail: "The review team approved your documents.", href: "/dashboard/verify", cta: null }
      : document
        ? { id: 3, key: "document-review", title: "Admin Document Review", description: "An administrator checks your certificate and resume.", state: documentRejected ? "action" : "pending", label: documentRejected ? "Needs update" : "In review", detail: documentRejected ? (document.reviewerNote || "Upload corrected documents for a new review.") : "Your documents are queued for an administrator. No action is needed.", href: "/dashboard/verify", cta: documentRejected ? "Read the reason" : null }
        : { id: 3, key: "document-review", title: "Admin Document Review", description: "An administrator checks your certificate and resume.", state: "locked", label: "Locked", detail: "Unlocks when your documents are submitted.", href: "/dashboard/verify", cta: null };

  const access: QualificationStep = qualified
    ? { id: 4, key: "access", title: "Task Access Unlocked", description: "Open eligible paid research tasks.", state: "unlocked", label: "Unlocked", detail: "Your voice interview and documents are approved.", href: "/dashboard/tasks", cta: "View tasks" }
    : { id: 4, key: "access", title: "Task Access", description: "Open eligible paid research tasks.", state: "locked", label: "Locked", detail: !interviewApproved ? "Unlocks after interview approval and approval of both documents." : !document ? "Submit your documents, then wait for administrator document approval to unlock task access." : documentApproved ? "Finalizing your task access." : "Unlocks after administrator document approval.", href: "/dashboard/tasks", cta: null };

  const steps = [interviewStep, documents, documentReview, access];
  if (input.unavailable) return steps.map((step) => ({ ...step, state: "locked" as const, label: "Unavailable", detail: "Qualification status could not be confirmed. Refresh before continuing.", cta: null }));
  return steps;
}

export function nextQualificationStep(steps: QualificationStep[]) {
  return steps.find((step) => step.state === "action") ?? steps.find((step) => step.state === "pending") ?? null;
}

export function rejectionReason(document: QualificationDocument | null) {
  if (!document || document.status !== "rejected") return null;
  return document.reviewerNote?.trim() || "No reason was recorded by the reviewer.";
}
