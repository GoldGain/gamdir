export type QualificationStepState = "complete" | "action" | "pending" | "locked" | "unlocked";

export type QualificationDocument = { status: string; reviewerNote: string | null };
export type QualificationAttempt = { score: number; passed: boolean; reviewStatus: string };

export type QualificationStep = {
  id: number;
  key: "documents" | "document-review" | "assessment" | "assessment-review" | "access";
  title: string;
  description: string;
  state: QualificationStepState;
  label: string;
  detail: string;
  href: string;
  cta: string | null;
};

const PASS_MARK = 8;

export function isPassingAttempt(attempt: QualificationAttempt | null | undefined) {
  return Boolean(attempt && attempt.passed && attempt.score >= PASS_MARK);
}

export function isPendingReview(status: string | null | undefined) {
  return status === "pending_review" || status === "pending_admin_review";
}

/**
 * Derives the five-step application tracker from the worker's latest document
 * record and assessment attempt. The order is fixed: documents, document
 * review, assessment, assessment review, task access. A step only becomes
 * available after every earlier step is approved, mirroring the server-side
 * qualification rules rather than navigation.
 */
export function qualificationSteps(input: {
  document: QualificationDocument | null;
  attempt: QualificationAttempt | null;
  qualified: boolean;
  unavailable?: boolean;
}): QualificationStep[] {
  const { document, attempt, qualified } = input;
  const documentApproved = document?.status === "approved";
  const documentRejected = document?.status === "rejected";
  const passing = isPassingAttempt(attempt);
  const assessmentPending = passing && isPendingReview(attempt?.reviewStatus);
  const assessmentApproved = passing && attempt?.reviewStatus === "approved";

  const documents: QualificationStep = qualified || (document && !documentRejected)
    ? {
        id: 1,
        key: "documents",
        title: "Upload Certificate & Resume",
        description: "Certificate (PDF or JPG) and resume (PDF), up to 2 MB each.",
        state: "complete",
        label: "Submitted",
        detail: documentApproved ? "Your documents were approved." : "Your documents are with the review team.",
        href: "/dashboard/verify",
        cta: null,
      }
    : {
        id: 1,
        key: "documents",
        title: "Upload Certificate & Resume",
        description: "Certificate (PDF or JPG) and resume (PDF), up to 2 MB each.",
        state: "action",
        label: documentRejected ? "Rejected" : "Pending",
        detail: documentRejected ? "Your last submission was rejected. Re-upload corrected documents." : "Submit both files to start the review.",
        href: "/dashboard/verify",
        cta: documentRejected ? "Re-upload documents" : "Upload documents",
      };

  const documentReview: QualificationStep = qualified || documentApproved
    ? {
        id: 2,
        key: "document-review",
        title: "Admin Document Review",
        description: "An administrator checks the certificate, resume and holder identity.",
        state: "complete",
        label: "Approved",
        detail: "The review team approved your documents.",
        href: "/dashboard/verify",
        cta: null,
      }
    : !document
      ? {
          id: 2,
          key: "document-review",
          title: "Admin Document Review",
          description: "An administrator checks the certificate, resume and holder identity.",
          state: "locked",
          label: "Locked",
          detail: "Unlocks when your documents are submitted.",
          href: "/dashboard/verify",
          cta: null,
        }
      : documentRejected
        ? {
            id: 2,
            key: "document-review",
            title: "Admin Document Review",
            description: "An administrator checks the certificate, resume and holder identity.",
            state: "action",
            label: "Rejected",
            detail: document.reviewerNote || "The reviewer did not approve the previous submission.",
            href: "/dashboard/verify",
            cta: "Read the reason and re-upload",
          }
        : {
            id: 2,
            key: "document-review",
            title: "Admin Document Review",
            description: "An administrator checks the certificate, resume and holder identity.",
            state: "pending",
            label: "In review",
            detail: "Your documents are queued for an administrator. No action is needed.",
            href: "/dashboard/verify",
            cta: null,
          };

  const assessment: QualificationStep = qualified || assessmentApproved || assessmentPending
    ? {
        id: 3,
        key: "assessment",
        title: "Take 10-Question Assessment",
        description: "Ten multiple-choice annotation scenarios. 8/10 or higher passes.",
        state: "complete",
        label: attempt ? `Scored ${attempt.score}/10` : "Completed",
        detail: passing ? "You met the 8/10 pass mark." : "Your attempt was recorded.",
        href: "/dashboard/assessment",
        cta: null,
      }
    : !documentApproved
      ? {
          id: 3,
          key: "assessment",
          title: "Take 10-Question Assessment",
          description: "Ten multiple-choice annotation scenarios. 8/10 or higher passes.",
          state: "locked",
          label: "Locked",
          detail: "Unlocks after an administrator approves your documents.",
          href: "/dashboard/assessment",
          cta: null,
        }
      : {
          id: 3,
          key: "assessment",
          title: "Take 10-Question Assessment",
          description: "Ten multiple-choice annotation scenarios. 8/10 or higher passes.",
          state: "action",
          label: attempt ? "Retake available" : "Ready",
          detail: attempt ? `Your last score was ${attempt.score}/10. A failed attempt locks retakes for 24 hours.` : "Your documents are approved. Start the timed challenge.",
          href: "/dashboard/assessment",
          cta: attempt ? "Retake assessment" : "Start assessment",
        };

  const assessmentReview: QualificationStep = qualified || assessmentApproved
    ? {
        id: 4,
        key: "assessment-review",
        title: "Admin Assessment Review",
        description: "A separate administrator decision unlocks task access.",
        state: "complete",
        label: "Approved",
        detail: "Your passing attempt was approved by an administrator.",
        href: "/dashboard/verify",
        cta: null,
      }
    : assessmentPending
      ? {
          id: 4,
          key: "assessment-review",
          title: "Admin Assessment Review",
          description: "A separate administrator decision unlocks task access.",
          state: "pending",
          label: "Pending review",
          detail: `You scored ${attempt?.score ?? PASS_MARK}/10. An administrator must approve it before access opens.`,
          href: "/dashboard/verify",
          cta: null,
        }
      : passing && attempt?.reviewStatus === "rejected"
        ? {
            id: 4,
            key: "assessment-review",
            title: "Admin Assessment Review",
            description: "A separate administrator decision unlocks task access.",
            state: "action",
            label: "Rejected",
            detail: "The reviewer did not approve this attempt. Retake the assessment after the cooldown.",
            href: "/dashboard/assessment",
            cta: "Review the assessment",
          }
        : {
            id: 4,
            key: "assessment-review",
            title: "Admin Assessment Review",
            description: "A separate administrator decision unlocks task access.",
            state: "locked",
            label: "Locked",
            detail: "Unlocks when you pass the assessment.",
            href: "/dashboard/assessment",
            cta: null,
          };

  const access: QualificationStep = qualified
    ? {
        id: 5,
        key: "access",
        title: "Task Access Unlocked",
        description: "Open briefs and review any task assigned directly to you.",
        state: "unlocked",
        label: "Unlocked",
        detail: "Documents and assessment are approved. Task details are available.",
        href: "/dashboard/tasks",
        cta: "View my assigned tasks",
      }
    : {
        id: 5,
        key: "access",
        title: "Task Access Unlocked",
        description: "Open briefs and review any task assigned directly to you.",
        state: "locked",
        label: "Locked",
        detail: "Unlocks after both administrator approvals.",
        href: "/dashboard/verify",
        cta: null,
      };

  const steps = [documents, documentReview, assessment, assessmentReview, access];

  if (input.unavailable) {
    return steps.map((step) => ({
      ...step,
      state: "locked" as const,
      label: "Unavailable",
      detail: "Qualification status could not be confirmed. Refresh before continuing.",
      cta: null,
    }));
  }

  return steps;
}

export function nextQualificationStep(steps: QualificationStep[]) {
  return steps.find((step) => step.state === "action") ?? steps.find((step) => step.state === "pending") ?? null;
}

export function rejectionReason(document: QualificationDocument | null) {
  if (!document || document.status !== "rejected") return null;
  return document.reviewerNote?.trim() || "No reason was recorded by the reviewer.";
}
