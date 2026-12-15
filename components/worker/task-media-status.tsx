"use client";

import type { TaskMediaKind } from "@/lib/task-media";

export function TaskMediaStatus({ kind, status, attempt = 0, retry, reportStatus }: {
  kind: TaskMediaKind;
  status: "loading" | "ready" | "error";
  attempt?: number;
  retry: () => void;
  reportStatus: "pending" | "sent" | "failed" | "unavailable";
}) {
  if (status === "ready") return null;
  if (status === "loading") return <div role="status" aria-live="polite" className="grid min-h-52 place-items-center px-6 py-10 text-center text-xs text-slate-400">Loading task {kind}{attempt > 1 ? ` — attempt ${attempt} of 3` : ""}…</div>;
  return <div role="alert" className="flex min-h-52 items-center justify-center px-6 py-10 text-center">
    <div className="max-w-md">
      <p className="text-sm font-semibold text-slate-100">Task {kind} is currently unavailable</p>
      <p className="mt-2 text-xs leading-5 text-slate-400">We couldn’t load the source media. Your annotations have not been changed. Retry the connection before continuing; do not annotate without the source.</p>
      <button type="button" onClick={retry} className="mt-4 min-h-11 rounded-lg border border-[#2ee6c8]/40 bg-[#2ee6c8]/10 px-5 py-2 text-xs font-semibold text-[#8bf1e2] transition hover:bg-[#2ee6c8]/20 focus-visible:outline-2 focus-visible:outline-[#2ee6c8]">Retry loading {kind}</button>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{reportStatus === "sent" ? "The issue has been logged for the administrator. If Retry does not help, contact the research team with your ticket code." : reportStatus === "pending" ? "Reporting the issue to the administrator…" : "If Retry does not help, contact the research team with your ticket code. The automatic report could not be confirmed."}</p>
    </div>
  </div>;
}
