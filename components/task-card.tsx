"use client";

import { useState } from "react";

export type TaskCardProps = {
  title: string;
  category: string;
  description: string;
  instructions: string;
  pay?: string | null;
  tier: number;
  locked: boolean;
  isSample: boolean;
};

export function TaskCard({ title, category, description, instructions, pay, tier, locked, isSample }: TaskCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="group relative flex h-full flex-col rounded-2xl border border-white/10 bg-[#101b2b] p-5 text-left transition hover:-translate-y-0.5 hover:border-[#4f8cff]/45 hover:bg-[#111e30]"
      >
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full border border-white/10 bg-white/[.03] px-2.5 py-1 text-[9px] uppercase tracking-[.13em] text-slate-400">
            {category}
          </span>
          <span className={`text-[9px] uppercase tracking-[.12em] ${isSample ? "text-slate-500" : "text-[#26d6c2]"}`}>{isSample ? "Sample brief" : "Live listing"}</span>
        </div>

        <h3 className="mt-4 text-[15px] font-medium leading-snug text-white">{title}</h3>
        <p className="mt-2 line-clamp-3 text-[12px] leading-5 text-slate-400">{description}</p>

        <div className="mt-auto flex items-center justify-between border-t border-white/[.07] pt-4">
          <span className="text-[10px] text-slate-500">Tier {tier} {locked ? "· additional qualification" : "· qualified"}</span>
          <span className="font-mono text-[10px] text-[#7eb6ff]">Preview →</span>
        </div>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="task-dialog-title" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#101b2b] p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><span className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">{isSample ? "Sample brief · synthetic exercise" : "Live listing · availability subject to confirmation"}</span><h2 id="task-dialog-title" className="mt-3 text-xl font-semibold text-white">{title}</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close brief" className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:border-white/25">Close</button>
            </div>
            <p className="mt-4 text-sm leading-6 text-slate-300">{description}</p>
            {locked ? <p className="mt-5 rounded-xl border border-amber-300/15 bg-amber-300/[.05] p-4 text-xs text-amber-100">A higher qualification tier is required before this listing’s instructions can be accessed.</p> : <div className="mt-6 rounded-xl border border-white/8 bg-[#0b1523] p-4"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Briefing notes</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-300">{instructions?.trim().toLowerCase() === "follow the written guideline, label every instance, and flag ambiguous cases with a reviewer note." ? "This sample seed record has no task-specific guideline or client data attached." : instructions || "This sample has no task-specific guideline or client data attached."}</p></div>}
            <div className="mt-5 rounded-xl border border-white/8 bg-white/[.025] p-4 text-xs leading-5 text-slate-400">
              {isSample ? "This is sample content. It contains no client assignment, and no payment is attached." : `Listed rate: ${pay ?? "Not stated"}. Opening a listing does not claim it or transfer funds.`}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
