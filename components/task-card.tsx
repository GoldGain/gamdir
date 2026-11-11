"use client";

import { useState } from "react";

export type TaskCardProps = {
  title: string;
  category: string;
  description: string;
  pay: string;
  tier: number;
  locked: boolean;
};

export function TaskCard({ title, category, description, pay, tier, locked }: TaskCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => locked && setOpen(true)}
        className={`group relative flex h-full flex-col rounded-2xl border bg-white p-5 text-left transition ${
          locked ? "border-slate-200 hover:border-[#0b5fff]/40" : "border-slate-200 hover:border-[#00c2a8]"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] uppercase tracking-[0.12em] text-slate-600">
            {category}
          </span>
          <span className="text-[15px] font-semibold text-[#0b1220]">{pay}</span>
        </div>

        <h3 className="mt-3 text-[15px] font-medium leading-snug text-[#0b1220]">{title}</h3>
        <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-slate-600">{description}</p>

        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          <span className="text-[11.5px] text-slate-500">Tier {tier} required</span>
          {locked ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-[10.5px] font-medium text-white">
              Locked
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#00c2a8]/12 px-2.5 py-1 text-[10.5px] font-medium text-[#04786b]">
              Open
            </span>
          )}
        </div>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-900 text-white">🔒</div>
            <h2 className="mt-4 text-[20px] font-semibold tracking-tight text-[#0b1220]">Verification required</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
              You must be a verified AI professional to accept this task. Certification protects the quality of work
              delivered to our clients.
            </p>
            <div className="mt-5 flex gap-2">
              <a
                href="/dashboard/verify"
                className="flex-1 rounded-full bg-[#0b5fff] px-4 py-2.5 text-center text-[13px] font-medium text-white hover:bg-[#0a54e0]"
              >
                Verify certification
              </a>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full border border-slate-300 px-4 py-2.5 text-[13px] text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
