"use client";

import { useFormStatus } from "react-dom";
import { dangerButton, fieldClass, primaryButton } from "@/components/admin/ui";
import { reviewVoiceInterview } from "@/app/admin/interviews/actions";

function DecisionButtons({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <div className="flex flex-wrap gap-2">
    <button name="decision" value="approved" disabled={disabled || pending} className={primaryButton}>
      {pending ? "Saving decision…" : "Approve Manually"}
    </button>
    <button
      name="decision"
      value="rejected"
      disabled={disabled || pending}
      className={`${dangerButton} disabled:cursor-not-allowed disabled:opacity-40`}
      onClick={(event) => {
        if (!window.confirm("Reject this interview attempt? This decision is final for this attempt and it cannot be approved later. The worker may retry if attempts remain.")) event.preventDefault();
      }}
    >Reject</button>
  </div>;
}

export function InterviewDecisionForm({ interviewId, returnTo, page = 0, disabled = false }: {
  interviewId: string;
  returnTo: "/admin/interview-review" | "/admin/interviews";
  page?: number;
  disabled?: boolean;
}) {
  const noteId = `review-note-${interviewId}`;
  const hintId = `review-note-hint-${interviewId}`;
  return <form action={reviewVoiceInterview} className="min-w-64 space-y-3">
    <input type="hidden" name="interview_id" value={interviewId} />
    <input type="hidden" name="return_to" value={returnTo} />
    <input type="hidden" name="page" value={page} />
    <label htmlFor={noteId} className="block text-[11px] text-slate-400">Decision note (optional)
      <textarea
        id={noteId}
        name="reviewer_note"
        minLength={12}
        maxLength={600}
        disabled={disabled}
        aria-describedby={hintId}
        placeholder="Add a specific reason, or leave blank to use the standard decision note."
        className={`${fieldClass} min-h-20 text-xs disabled:opacity-40`}
      />
    </label>
    <p id={hintId} className="text-[10px] leading-4 text-slate-500">12–600 characters if entered. If left blank, approval records an administrator review of the results; rejection records that this attempt did not meet the required standard.</p>
    <DecisionButtons disabled={disabled} />
  </form>;
}
