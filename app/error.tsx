"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main id="main-content" className="grid min-h-screen place-items-center bg-[#080e17] px-6 text-white"><section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101b2b] p-7 text-center shadow-2xl"><p className="font-mono text-[10px] uppercase tracking-[.2em] text-rose-200">Something went wrong</p><h1 className="mt-3 text-2xl font-semibold">We could not load this page.</h1><p className="mt-3 text-sm leading-6 text-slate-400">Your work is safe. Try again, and if the problem continues contact the Gamdir research team.</p><button type="button" onClick={() => reset()} className="mt-6 rounded-lg bg-[#26d6c2] px-4 py-3 text-sm font-semibold text-[#06211d] hover:bg-[#7bf3e3]">Try again</button></section></main>;
}
