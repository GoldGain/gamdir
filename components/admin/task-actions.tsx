"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { assignTask, setTaskArchived, setTaskMarketplaceVisibility } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { fieldClass, primaryButton, quietButton, secondaryButton } from "@/components/admin/ui";

export type AssignableWorker = {
  user_id: string;
  email: string;
  display_name: string | null;
  certificate_id: string | null;
  assessment_score: number | null;
  active_assignments: number;
  qualified: boolean;
  identity_status: string | null;
};

export function AssignTaskDialog({ taskId, taskTitle, taskStatus, taskKind, workers }: {
  taskId: string;
  taskTitle: string;
  taskStatus: string;
  taskKind: "standard" | "voice_conversation";
  workers: AssignableWorker[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return workers;
    return workers.filter((worker) => `${worker.display_name ?? ""} ${worker.email} ${worker.certificate_id ?? ""}`.toLowerCase().includes(needle));
  }, [query, workers]);

  const closed = taskStatus !== "open";
  const voiceTask = taskKind === "voice_conversation";

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={closed || voiceTask} className={`${quietButton} disabled:cursor-not-allowed disabled:opacity-40`} aria-haspopup="dialog" title={voiceTask ? "Voice-conversation tasks are public and cannot be privately assigned." : undefined}>
        {voiceTask ? "Public task" : "Assign task"}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Assign task privately"
        description={taskTitle}
        wide
      >
        <form action={assignTask} className="space-y-5">
          <input type="hidden" name="task_id" value={taskId} />
          <input type="hidden" name="user_id" value={selected} />

          <div>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label className="flex-1 text-xs text-slate-300">
                Search approved or verified workers
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Name, email or certificate ID"
                  className={fieldClass}
                  autoComplete="off"
                />
              </label>
              <span className="pb-2.5 font-mono text-[10px] uppercase tracking-[.12em] text-slate-500">{filtered.length} available</span>
            </div>

            <div role="radiogroup" aria-label="Approved or verified workers" className="mt-3 max-h-72 space-y-1 overflow-y-auto rounded-xl border border-white/[.07] bg-[#081320] p-2">
              {filtered.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs leading-5 text-slate-500">
                  {workers.length === 0 ? (
                    <>
                      No worker has been approved or verified yet, so there is nobody to assign this task to.
                      <Link href="/admin/verification" className="mt-2 block text-[#8bf1e2] hover:underline">Open the verification queue →</Link>
                    </>
                  ) : "No approved or verified worker matches that search."}
                </div>
              ) : filtered.map((worker) => (
                <label key={worker.user_id} className={`flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 transition ${selected === worker.user_id ? "bg-[#2ee6c8]/[.08]" : "hover:bg-white/[.03]"}`}>
                  <input type="radio" name="worker_choice" value={worker.user_id} checked={selected === worker.user_id} onChange={() => setSelected(worker.user_id)} className="mt-1 h-4 w-4 accent-[#2ee6c8]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-white">{worker.display_name || "Name not provided"}</span>
                    <span className="block truncate text-[11px] text-slate-400">{worker.email}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 font-mono text-[10px] text-slate-500">
                      <span className={`rounded border px-1.5 py-0.5 ${worker.qualified ? "border-[#2ee6c8]/30 bg-[#2ee6c8]/[.08] text-[#8bf1e2]" : "border-amber-300/30 bg-amber-300/[.08] text-amber-100"}`}>
                        {worker.qualified ? "Fully qualified" : `Approved · ${worker.identity_status ?? "verified"}`}
                      </span>
                      <span>{worker.certificate_id ? `Cert ${worker.certificate_id}` : "No certificate ID"} · Score {worker.assessment_score == null ? "—" : `${worker.assessment_score}/10`} · {worker.active_assignments} active</span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs text-slate-300">
              Due date (optional)
              <input type="date" name="due_date" className={fieldClass} />
            </label>
            <label className="text-xs text-slate-300">
              Note to the worker (optional)
              <input name="note" maxLength={600} placeholder="Priority batch for the quality review" className={fieldClass} />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.07] pt-4">
            <p className="text-[11px] leading-5 text-slate-500">Only this worker will see the task under My Assigned Tasks. A Resend notification is sent on assignment.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
              <SubmitButton className={primaryButton} pendingLabel="Assigning…" disabled={!selected || closed || voiceTask}>Assign task</SubmitButton>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function ArchiveTaskButton({ taskId, archived }: { taskId: string; archived: boolean }) {
  return (
    <form action={setTaskArchived}>
      <input type="hidden" name="task_id" value={taskId} />
      <input type="hidden" name="archived" value={archived ? "0" : "1"} />
      <SubmitButton className={archived ? secondaryButton : `${quietButton} hover:!border-rose-300/40`} pendingLabel="Saving…">{archived ? "Restore" : "Archive"}</SubmitButton>
    </form>
  );
}

export function TaskMarketplaceVisibilityButton({ taskId, visible }: { taskId: string; visible: boolean }) {
  return (
    <form action={setTaskMarketplaceVisibility}>
      <input type="hidden" name="task_id" value={taskId} />
      <input type="hidden" name="marketplace_visible" value={visible ? "0" : "1"} />
      <SubmitButton className={visible ? quietButton : secondaryButton} pendingLabel="Saving…">{visible ? "Hide from market" : "Make public"}</SubmitButton>
    </form>
  );
}
