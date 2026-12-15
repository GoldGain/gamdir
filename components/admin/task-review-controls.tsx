"use client";

import { useState } from "react";
import { rejectTaskSubmissionPermanently, releaseTaskAssignment } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { fieldClass, secondaryButton, quietButton } from "@/components/admin/ui";

export function RejectTaskPermanentlyDialog({ submissionId, submittedAt }: { submissionId: string; submittedAt: string }) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="rounded-xl border border-rose-300/20 bg-rose-400/[.04] p-4">
      <p className="text-sm font-semibold text-rose-100">Reject Permanently</p>
      <p className="mt-1 text-[11px] leading-5 text-rose-100/70">For failed quality review only. This worker can never retry or be reassigned this task, even after release. The shared task remains available to other workers.</p>
      <button type="button" onClick={() => { setConfirmed(false); setOpen(true); }} className={`${secondaryButton} mt-3 w-full border-rose-300/30 text-rose-100`} aria-haspopup="dialog">Reject Permanently</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Confirm permanent rejection" description="This is irreversible for this worker and task. For technical errors, cancel and use Delete / Release Task instead.">
        <form action={rejectTaskSubmissionPermanently} className="space-y-4">
          <input type="hidden" name="submission_id" value={submissionId} />
          <input type="hidden" name="submitted_at" value={submittedAt} />
          <label className="block text-xs text-slate-300">Rejection reason (shared with the worker)
            <textarea name="reviewer_note" required minLength={12} maxLength={1200} rows={4} className={fieldClass} />
          </label>
          <label className="flex items-start gap-3 text-xs leading-5 text-rose-100">
            <input type="checkbox" name="confirmed" value="1" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1" />
            I confirm this is a permanent quality rejection. This worker cannot retry or be reassigned this task; other workers are not blocked.
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={quietButton}>Cancel</button>
            <SubmitButton disabled={!confirmed} className={`${secondaryButton} border-rose-300/30 text-rose-100`} pendingLabel="Rejecting permanently…">Reject Permanently</SubmitButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function ReleaseTaskDialog({ assignmentId, updatedAt, taskId, submissionId, workerLabel }: {
  assignmentId: string;
  updatedAt: string;
  taskId: string;
  submissionId?: string;
  workerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <>
      <button type="button" onClick={() => { setConfirmed(false); setOpen(true); }} className={`${quietButton} border-amber-300/30 text-amber-100`} aria-haspopup="dialog">Delete / Release Task</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Confirm Delete / Release Task" description={workerLabel ? `Release the assignment for ${workerLabel}. The shared task will not be deleted.` : "Recover a technical error by releasing this assignment, not by permanently rejecting the worker."}>
        <form action={releaseTaskAssignment} className="space-y-4">
          <input type="hidden" name="assignment_id" value={assignmentId} />
          <input type="hidden" name="updated_at" value={updatedAt} />
          <input type="hidden" name="task_id" value={taskId} />
          {submissionId && <input type="hidden" name="return_submission_id" value={submissionId} />}
          <p className="text-xs leading-6 text-slate-300">The assignment is released. Existing work, files and audit history are retained. This does not create or remove a permanent rejection. Approved or paid work cannot be released; its payment and wallet ledger remain unchanged.</p>
          <p className="text-xs leading-6 text-slate-300">To let the same worker retry, use Assign task in the task library after release. The task must be open and the worker eligible; a prior permanent rejection cannot be overridden.</p>
          <label className="block text-xs text-slate-300">Technical recovery reason (audit only)
            <textarea name="reviewer_note" required minLength={12} maxLength={1200} rows={3} className={fieldClass} />
          </label>
          <label className="flex items-start gap-3 text-xs leading-5 text-amber-100">
            <input type="checkbox" name="confirmed" value="1" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1" />
            I confirm this is technical recovery, not permanent rejection. Release only this assignment; do not delete the shared task or paid work.
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={quietButton}>Cancel</button>
            <SubmitButton disabled={!confirmed} className={`${secondaryButton} border-amber-300/30 text-amber-100`} pendingLabel="Releasing…">Delete / Release Task</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
