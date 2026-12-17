"use client";

import Link from "next/link";
import { createContext, useContext, useRef } from "react";
import { DocumentUploader } from "@/components/worker/document-uploader";

const VerificationModalContext = createContext<(() => void) | null>(null);

export function useVerificationModal() {
  const open = useContext(VerificationModalContext);
  if (!open) throw new Error("Verification modal provider is missing.");
  return open;
}

export function VerificationModalProvider({ children, allowSubmission }: { children: React.ReactNode; allowSubmission: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <VerificationModalContext.Provider value={() => dialog.current?.showModal()}>
    {children}
    <dialog ref={dialog} aria-labelledby="verification-wall-title" className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#111e2d] p-6 text-white shadow-2xl backdrop:bg-black/75 sm:p-8">
      <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#7ee3d4]">Qualification required</p><h2 id="verification-wall-title" className="mt-3 text-xl font-semibold">Verify to open this brief</h2></div><button type="button" onClick={() => dialog.current?.close()} aria-label="Close verification" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:border-white/30">Close</button></div>
      <p className="mt-4 text-sm leading-6 text-slate-300">Browse freely. First complete the AI voice interview: 80/100 (80%) or higher passes automatically; lower scores stay pending administrator review. Automatic or manual interview approval unlocks document upload. Then submit your Certificate and Resume for administrator approval before brief access unlocks.</p>
      {allowSubmission ? <DocumentUploader /> : <p className="mt-5 rounded-xl border border-white/10 bg-[#0b1523] p-4 text-sm leading-6 text-slate-300">Your qualification may already be in progress, or submissions may be temporarily unavailable. <Link href="/dashboard/verify" className="text-[#91bdff] underline">View verification status and next steps</Link>.</p>}
      <p className="mt-4 text-[11px] leading-5 text-slate-500">Your documents are private. A valid Certalyx registry result never skips administrator document approval.</p>
    </dialog>
  </VerificationModalContext.Provider>;
}
