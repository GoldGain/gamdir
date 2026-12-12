export type QualificationStepState = "complete" | "action" | "pending" | "locked" | "unlocked";

export type QualificationDocument = { status: string; reviewerNote: string | null };
export type QualificationAttempt = { score: number; passed: boolean; reviewStatus: string };
export type QualificationInterview = { status: string; score?: number | null; rejectionReason?: string | null } | null;

export type QualificationStep = {
  id: number;
  key: "documents" | "document-review" | "assessment" | "interview" | "access";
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

/** Derives current progress from the latest document, assessment and interview records. */
export function qualificationSteps(input: {
  document: QualificationDocument | null;
  attempt: QualificationAttempt | null;
  qualified: boolean;
  writtenApproved?: boolean;
  interview?: QualificationInterview;
  unavailable?: boolean;
}): QualificationStep[] {
  const { document, attempt, qualified } = input;
  const interview = input.interview ?? null;
  const documentApproved = document?.status === "approved";
  const documentRejected = document?.status === "rejected";
  const passing = isPassingAttempt(attempt);
  const assessmentApproved = passing && attempt?.reviewStatus === "approved";
  const writtenApproved = Boolean(qualified || input.writtenApproved || assessmentApproved);
  const interviewApproved = interview?.status === "approved";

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

  const assessment: QualificationStep = writtenApproved
    ? {
        id: 3,
        key: "assessment",
        title: "10-Question Assessment",
        description: "Ten multiple-choice annotation scenarios. 8/10 or higher is automatically approved.",
        state: "complete",
        label: attempt ? `Approved · ${attempt.score}/10` : "Approved",
        detail: "Your passing score was automatically approved.",
        href: "/dashboard/assessment",
        cta: null,
      }
    : !documentApproved
      ? {
          id: 3,
          key: "assessment",
          title: "10-Question Assessment",
          description: "Ten multiple-choice annotation scenarios. 8/10 or higher is automatically approved.",
          state: "locked",
          label: "Locked",
          detail: "Unlocks after an administrator approves your documents.",
          href: "/dashboard/assessment",
          cta: null,
        }
      : {
          id: 3,
          key: "assessment",
          title: "10-Question Assessment",
          description: "Ten multiple-choice annotation scenarios. 8/10 or higher is automatically approved.",
          state: "action",
          label: attempt ? "Retake available" : "Ready",
          detail: attempt ? `Your last score was ${attempt.score}/10. A failed attempt locks retakes for 24 hours.` : "Your documents are approved. Start the randomized challenge.",
          href: "/dashboard/assessment",
          cta: attempt ? "Retake assessment" : "Start assessment",
        };

  const interviewStep: QualificationStep = qualified || interviewApproved
    ? {
        id: 4,
        key: "interview",
        title: "AI Voice Interview",
        description: "Five spoken questions with an AI interviewer, reviewed by an administrator.",
        state: "complete",
        label: "Approved",
        detail: "Your voice interview was approved. Task access is unlocked.",
        href: "/dashboard/interview",
        cta: null,
      }
    : !writtenApproved
      ? {
          id: 4,
          key: "interview",
          title: "AI Voice Interview",
          description: "Five spoken questions with an AI interviewer, reviewed by an administrator.",
          state: "locked",
          label: "Locked",
          detail: "Unlocks immediately after an 8/10 assessment pass.",
          href: "/dashboard/interview",
          cta: null,
        }
      : interview?.status === "pending_review"
        ? {
            id: 4,
            key: "interview",
            title: "AI Voice Interview",
            description: "Five spoken questions with an AI interviewer, reviewed by an administrator.",
            state: "pending",
            label: interview.score ? `In review · ${Math.round(interview.score)}/100` : "In review",
            detail: "Your transcript and recording are with the review team.",
            href: "/dashboard/interview",
            cta: "View interview status",
          }
        : interview?.status === "rejected"
          ? {
              id: 4,
              key: "interview",
              title: "AI Voice Interview",
              description: "Five spoken questions with an AI interviewer, reviewed by an administrator.",
              state: "action",
              label: "Retake",
              detail: interview.rejectionReason?.trim() || "The reviewer did not approve the last attempt. Start a new interview.",
              href: "/dashboard/interview",
              cta: "Retake interview",
            }
          : {
              id: 4,
              key: "interview",
              title: "AI Voice Interview",
              description: "Five spoken questions with an AI interviewer, reviewed by an administrator.",
              state: "action",
              label: interview?.status === "expired" ? "Expired" : "Ready",
              detail: interview?.status === "expired" ? "The previous session timed out. Start a new interview." : "About five minutes. A quiet room and microphone are all you need.",
              href: "/dashboard/interview",
              cta: interview?.status === "expired" ? "Restart interview" : "Start interview",
            };

  const access: QualificationStep = qualified
    ? {
        id: 5,
        key: "access",
        title: "Task Access Unlocked",
        description: "Open eligible briefs and review any task assigned directly to you.",
        state: "unlocked",
        label: "Unlocked",
        detail: "Your documents, assessment and voice interview are approved.",
        href: "/dashboard/tasks",
        cta: "View my assigned tasks",
      }
    : {
        id: 5,
        key: "access",
        title: "Task Access Unlocked",
        description: "Open eligible briefs and review any task assigned directly to you.",
        state: "locked",
        label: "Locked",
        detail: writtenApproved ? "Unlocks after an administrator approves your voice interview." : "Unlocks after document approval, an 8/10 assessment pass and voice interview approval.",
        href: "/dashboard/interview",
        cta: null,
      };

  const steps = [documents, documentReview, assessment, interviewStep, access];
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
