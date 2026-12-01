"use client";

import { useState } from "react";
import { reviewCertificate } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { dangerButton, fieldClass, primaryButton, quietButton } from "@/components/admin/ui";

export function DocumentReviewDialog({ verificationId, applicant, certificateId, hasCertificate, hasResume }: {
  verificationId: string;
  applicant: string;
  certificateId: string | null;
  hasCertificate: boolean;
  hasResume: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const ready = hasCertificate && hasResume;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={quietButton} aria-haspopup="dialog">
        Review <span aria-hidden="true">→</span>
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Document review"
        description={`${applicant}${certificateId ? ` · Certificate ${certificateId}` : " · No certificate ID"}`}
      >
        <div role="tablist" aria-label="Review decision" className="grid grid-cols-2 gap-1 rounded-xl border border-white/[.07] bg-[#081320] p-1">
          <button type="button" role="tab" aria-selected={mode === "approve"} onClick={() => setMode("approve")} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${mode === "approve" ? "bg-[#2ee6c8]/15 text-[#8bf1e2]" : "text-slate-400 hover:text-white"}`}>Approve documents</button>
          <button type="button" role="tab" aria-selected={mode === "reject"} onClick={() => setMode("reject")} className={`rounded-lg px-3 py-2 text-xs font-medium transition ${mode === "reject" ? "bg-rose-400/15 text-rose-200" : "text-slate-400 hover:text-white"}`}>Reject with reason</button>
        </div>

        {mode === "approve" ? (
          <form action={reviewCertificate} className="mt-5 space-y-4">
            <input type="hidden" name="verification_id" value={verificationId} />
            <input type="hidden" name="decision" value="approved" />
            <label className="block text-xs text-slate-300">
              Independent identity source
              <textarea name="reviewer_note" minLength={30} maxLength={600} required rows={4} placeholder="Identity source: checked the issuer's public registry, compared the holder name and confirmed the certificate number." className={fieldClass} />
            </label>
            <label className="flex items-start gap-2.5 text-xs leading-5 text-slate-300">
              <input type="checkbox" name="holder_confirmed" required className="mt-0.5 h-4 w-4 accent-[#2ee6c8]" />
              <span>I independently verified the issuer and matched the holder to this applicant.</span>
            </label>
            {!ready && <p className="rounded-lg border border-amber-300/25 bg-amber-300/[.06] px-3 py-2 text-xs leading-5 text-amber-100">Both the certificate and resume must be present. Reject this submission and ask the worker to upload complete documents.</p>}
            <p className="text-[11px] leading-5 text-slate-500">Approving documents unlocks Step 3 (the 10-question assessment). It never grants task access by itself.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
              <SubmitButton className={primaryButton} pendingLabel="Approving…" disabled={!ready}>Approve documents</SubmitButton>
            </div>
          </form>
        ) : (
          <form action={reviewCertificate} className="mt-5 space-y-4">
            <input type="hidden" name="verification_id" value={verificationId} />
            <input type="hidden" name="decision" value="rejected" />
            <label className="block text-xs text-slate-300">
              Rejection reason
              <textarea name="reviewer_note" minLength={12} maxLength={600} required rows={4} placeholder="The certificate image is unreadable and the holder name does not match the applicant's identity document." className={fieldClass} />
            </label>
            <p className="rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-[11px] leading-5 text-rose-100">The worker sees this exact text in a red “Action Required” banner and can re-upload corrected documents immediately.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
              <SubmitButton className={dangerButton} pendingLabel="Rejecting…">Reject documents</SubmitButton>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
