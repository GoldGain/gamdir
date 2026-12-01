"use client";

import { useState } from "react";
import { reviewAssessmentAttempt } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { dangerButton, fieldClass, primaryButton, quietButton } from "@/components/admin/ui";

export function AssessmentReviewDialog({ attemptId, applicant, score, answers }: {
  attemptId: string;
  applicant: string;
  score: number;
  answers: unknown;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"approve" | "reject">("approve");

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={quietButton} aria-haspopup="dialog">
        Review <span aria-hidden="true">→</span>
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Assessment review"
        description={`${applicant} · ${score}/10 · attempt ${attemptId.slice(0, 8)}`}
      >
        <details className="mb-5 rounded-xl border border-white/[.07] bg-[#081320] px-4 py-3">
          <summary className="cursor-pointer text-xs font-medium text-[#9ec6ff]">Submitted answers</summary>
          <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-300">{JSON.stringify(answers, null, 2)}</pre>
        </details>

        <div role="tablist" aria-label="Assessment decision" className="grid grid-cols-2 gap-1 rounded-xl border border-white/[.07] bg-[#081320] p-1">
          <button type="button" role="tab" aria-selected={mode === "approve"} onClick={() => setMode("approve")} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${mode === "approve" ? "bg-[#2ee6c8]/15 text-[#8bf1e2]" : "text-slate-400 hover:text-white"}`}>Approve</button>
          <button type="button" role="tab" aria-selected={mode === "reject"} onClick={() => setMode("reject")} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${mode === "reject" ? "bg-rose-400/15 text-rose-200" : "text-slate-400 hover:text-white"}`}>Reject</button>
        </div>

        <form action={reviewAssessmentAttempt} className="mt-5 space-y-4">
          <input type="hidden" name="attempt_id" value={attemptId} />
          <input type="hidden" name="decision" value={mode} />
          <label className="block text-xs text-slate-300">
            Decision note
            <textarea name="reviewer_note" minLength={12} maxLength={600} required rows={4} placeholder={mode === "approve" ? "Passing attempt reviewed against the current document record; approved." : "Answers show a systematic misunderstanding of boundary rules; retake required."} className={fieldClass} />
          </label>
          <p className="text-[11px] leading-5 text-slate-500">{mode === "approve" ? "Approving unlocks Step 5 and task access for this worker." : "Rejecting starts the 24-hour retake cooldown and does not unlock access."}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={mode === "approve" ? primaryButton : dangerButton} pendingLabel="Saving…">{mode === "approve" ? "Approve assessment" : "Reject assessment"}</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
