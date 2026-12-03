"use client";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="grid min-h-screen place-items-center bg-[#09111c] px-6 text-white"><section className="max-w-md rounded-2xl border border-rose-300/20 bg-[#101c2a] p-7 text-center"><p className="font-mono text-[10px] uppercase tracking-[.2em] text-rose-200">Workspace unavailable</p><h1 className="mt-3 text-2xl font-semibold">We could not load your workspace.</h1><p className="mt-3 text-sm leading-6 text-slate-400">No work was changed. Refresh to retry the request.</p><button type="button" onClick={() => reset()} className="mt-6 rounded-lg bg-[#2ee6c8] px-4 py-3 text-sm font-semibold text-[#06211d]">Retry</button></section></main>;
}
