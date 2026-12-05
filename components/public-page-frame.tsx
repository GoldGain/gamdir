import Link from "next/link";
import type { ReactNode } from "react";

const NAV = [
  ["How it works", "/how-it-works"],
  ["Qualification", "/qualification"],
  ["Annotation quality", "/annotation-quality"],
  ["Trust & transparency", "/trust"],
  ["Privacy", "/privacy"],
] as const;

export function PublicPageFrame({ eyebrow, title, lead, children }: { eyebrow: string; title: string; lead: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#080e17] text-white">
      <header className="border-b border-white/[.07] bg-[#080e17]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" className="text-base font-semibold tracking-[-.04em]" aria-label="Gamdir home">gamdir</Link>
          <nav aria-label="Public information" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-400">
            {NAV.map(([label, href]) => <Link key={href} href={href} className="transition hover:text-white">{label}</Link>)}
          </nav>
          <Link href="/signup" className="rounded-full bg-[#4f8cff] px-4 py-2.5 text-[11px] font-semibold text-[#07101a] transition hover:bg-[#78aaff]">Create a free account</Link>
        </div>
      </header>
      <article className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-16 lg:py-20">
        <nav aria-label="Breadcrumb" className="mb-9 text-[11px] text-slate-500"><Link href="/" className="hover:text-white">Home</Link><span className="mx-2">/</span><span>{eyebrow}</span></nav>
        <header className="max-w-3xl border-b border-white/10 pb-9">
          <p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">{eyebrow}</p>
          <h1 className="mt-4 text-[clamp(34px,6vw,56px)] font-semibold leading-[1.02] tracking-[-.05em]">{title}</h1>
          <p className="mt-5 text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">{lead}</p>
        </header>
        <div className="public-prose mt-9 space-y-7 text-sm leading-7 text-slate-300 sm:text-[15px]">{children}</div>
      </article>
      <footer className="border-t border-white/[.07]">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-8 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <Link href="/" className="font-semibold tracking-[-.02em] text-slate-300">gamdir</Link>
          <span>Human judgment · Private workspaces · No access fees</span>
        </div>
      </footer>
    </main>
  );
}
