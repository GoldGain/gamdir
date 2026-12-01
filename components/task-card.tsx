"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useVerificationModal } from "@/components/verification-modal";

export type TaskCardProps = {
  id: string;
  title: string;
  category: string;
  description: string;
  tier: number;
  payRateUsd: number;
  verified: boolean;
  isSample: boolean;
};

type TaskDetails = { instructions: string; pay: string | null; isSample: boolean };
type AccessError = "AUTH_REQUIRED" | "QUALIFICATION_REQUIRED" | "TIER_REQUIRED" | "NOT_FOUND" | "UNAVAILABLE";

const errors: Record<AccessError, string> = {
  AUTH_REQUIRED: "Your session is no longer valid or your account is unavailable. Sign in again to check access.",
  QUALIFICATION_REQUIRED: "Your qualification could not be confirmed. Check your verification status and complete any required steps.",
  TIER_REQUIRED: "Your current tier does not meet this live listing's requirements.",
  NOT_FOUND: "This brief is no longer available.",
  UNAVAILABLE: "Access could not be confirmed right now. Please close and try again.",
};

export function TaskCard({ id, title, category, description, tier, payRateUsd, verified, isSample }: TaskCardProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const openVerification = useVerificationModal();
  const headingId = useId();
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [error, setError] = useState<AccessError | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  function closeBrief() {
    request.current?.abort();
    request.current = null;
    setDetails(null);
    setError(null);
    setLoading(false);
  }

  function dismissBrief() {
    closeBrief();
    dialog.current?.close();
  }

  async function openBrief() {
    if (!dialog.current || dialog.current.open) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setDetails(null);
    setError(null);
    setLoading(true);
    dialog.current.showModal();
    try {
      const response = await fetch(`/dashboard/tasks/${encodeURIComponent(id)}`, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      const body = await response.json();
      if (controller.signal.aborted || request.current !== controller) return;
      if (response.ok && typeof body.instructions === "string" && typeof body.isSample === "boolean" && (typeof body.pay === "string" || body.pay === null) && (!body.isSample || body.pay === null)) {
        setDetails({ instructions: body.instructions, isSample: body.isSample, pay: body.pay });
      } else if (response.status === 403 && body.code === "QUALIFICATION_REQUIRED" && !verified) {
        // Use the shared verification form for users already known to need verification.
        dismissBrief();
        openVerification();
        return;
      } else {
        const code: AccessError = response.status === 401 ? "AUTH_REQUIRED"
          : response.status === 403 && body.code === "QUALIFICATION_REQUIRED" ? "QUALIFICATION_REQUIRED"
          : response.status === 403 && body.code === "TIER_REQUIRED" ? "TIER_REQUIRED"
          : response.status === 404 ? "NOT_FOUND" : "UNAVAILABLE";
        setError(code);
      }
    } catch {
      if (!controller.signal.aborted && request.current === controller) setError("UNAVAILABLE");
    } finally {
      if (!controller.signal.aborted && request.current === controller) setLoading(false);
    }
  }

  const genericInstructions = details?.instructions.trim().toLowerCase() === "follow the written guideline, label every instance, and flag ambiguous cases with a reviewer note.";
  return <>
    <button type="button" onClick={openBrief} aria-haspopup="dialog" className="group flex min-h-48 w-full flex-col rounded-xl border border-white/[.08] bg-[#111e2d] p-5 text-left transition hover:-translate-y-0.5 hover:border-[#5be0cd]/30 hover:bg-[#152536] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7eb6ff]">
      <div className="flex items-start justify-between gap-3"><span className="rounded-md border border-[#88a6bd]/15 bg-[#1b2b3c] px-2.5 py-1 text-[10px] font-medium text-[#b2c7d8]">{category}</span><span className={`shrink-0 text-[10px] font-medium ${isSample ? "text-slate-500" : "text-[#69dfcf]"}`}>{isSample ? "Practice" : "AI training task"}</span></div>
      <h3 className="mt-5 text-[15px] font-semibold leading-snug text-white">{title}</h3>
      <p className="mt-2 line-clamp-3 text-[13px] leading-5 text-slate-400">{description}</p>
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-white/[.07] pt-4 text-[11px]"><span className="text-slate-300">{isSample ? "Practice brief" : `$${payRateUsd.toFixed(2)} per task`}</span><span className="font-medium text-[#85e8d9]">{verified ? "View brief" : "Verify to open"} <span aria-hidden="true">↗</span></span></div>
    </button>
    <dialog ref={dialog} onCancel={closeBrief} onClose={() => { if (!dialog.current?.open) closeBrief(); }} aria-labelledby={headingId} className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#111e2d] p-6 text-white shadow-2xl backdrop:bg-black/75 sm:p-8">
      <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#7ee3d4]">{details ? details.isSample ? "Practice brief" : "AI training task · paid rate shown" : "Brief access"}</p><h2 id={headingId} className="mt-3 text-xl font-semibold">{title}</h2></div><button type="button" onClick={dismissBrief} aria-label="Close brief" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:border-white/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7eb6ff]">Close</button></div>
      {loading && <p role="status" className="mt-5 text-sm text-slate-300">Checking access to this brief…</p>}
      {error && <div role="alert" className="mt-5 rounded-xl border border-amber-300/15 bg-amber-300/[.05] p-4 text-sm leading-6 text-amber-100"><p>{errors[error]}</p>{error === "AUTH_REQUIRED" && <Link href="/login" className="mt-3 inline-block font-medium text-[#91bdff] underline">Sign in</Link>}{error === "QUALIFICATION_REQUIRED" && <Link href="/dashboard/verify" className="mt-3 inline-block font-medium text-[#91bdff] underline">View verification status</Link>}</div>}
      {details && <><p className="mt-4 text-sm leading-6 text-slate-300">{description}</p><div className="mt-6 rounded-xl border border-white/[.08] bg-[#0b1523] p-4"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Briefing notes</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-300">{details.isSample && genericInstructions ? "This practice record has no task-specific guideline or client data attached." : details.instructions || "No additional briefing notes are available."}</p></div><div className="mt-5 rounded-xl border border-white/[.08] bg-white/[.025] p-4 text-xs leading-5 text-slate-400">{details.isSample ? "This is a sample brief, not a paid training assignment." : `Rate: ${details.pay ?? "Not stated"} per completed task. Ask a Gamdir administrator to assign this brief before starting.`}</div></>}
    </dialog>
  </>;
}
