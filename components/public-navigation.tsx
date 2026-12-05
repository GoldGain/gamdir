"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const links = [
  ["How it works", "/how-it-works"],
  ["Qualification", "/qualification"],
  ["Annotation quality", "/annotation-quality"],
  ["Trust", "/trust"],
  ["Privacy", "/privacy"],
] as const;

function Mark() {
  return <span className="grid h-8 w-8 place-items-center rounded-lg border border-[#4f8cff]/35 bg-[#4f8cff]/10 text-[#83b2ff]" aria-hidden="true"><svg viewBox="0 0 20 20" className="h-4 w-4" fill="none"><path d="M7 3H4v14h3M13 3h3v14h-3M7 10h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></span>;
}

export function PublicNavigation() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, []);

  return <header className="relative z-30 border-b border-white/[.07] bg-[#080e17]/90 backdrop-blur-xl">
    <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
      <Link href="/" className="flex items-center gap-2.5" aria-label="Gamdir home"><Mark /><span className="text-[15px] font-semibold tracking-[-.04em]">gamdir</span></Link>
      <nav className="hidden items-center gap-6 text-[11px] text-slate-400 lg:flex" aria-label="Main navigation">
        {links.map(([label, href]) => <Link key={href} href={href} className="transition hover:text-white">{label}</Link>)}
      </nav>
      <div className="hidden items-center gap-2.5 sm:flex">
        <Link href="/login" className="rounded-full border border-[#7eb6ff]/35 px-3.5 py-2.5 text-xs font-medium text-[#c8dcff] transition hover:border-[#7eb6ff] hover:bg-[#4f8cff]/10">Sign in</Link>
        <Link href="/signup" className="rounded-full border border-white/15 bg-white/[.04] px-4 py-2.5 text-xs font-medium text-white transition hover:border-[#4f8cff]/60 hover:bg-[#4f8cff]/10">Create account <span className="ml-1 text-[#7eb6ff]">↗</span></Link>
      </div>
      <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 text-slate-200 sm:hidden" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="public-mobile-menu" onClick={() => setOpen((value) => !value)}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={open ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} /></svg>
      </button>
    </div>
    {open && <div id="public-mobile-menu" className="border-t border-white/[.07] bg-[#0b1420] px-5 py-4 sm:hidden">
      <nav aria-label="Mobile navigation" className="grid gap-1">
        {links.map(([label, href]) => <Link key={href} href={href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-3 text-sm text-slate-300 transition hover:bg-white/[.05] hover:text-white">{label}</Link>)}
      </nav>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[.07] pt-3"><Link href="/login" onClick={() => setOpen(false)} className="rounded-lg border border-white/12 px-3 py-3 text-center text-xs font-medium text-slate-200">Sign in</Link><Link href="/signup" onClick={() => setOpen(false)} className="rounded-lg bg-[#4f8cff] px-3 py-3 text-center text-xs font-semibold text-[#07101a]">Create account</Link></div>
    </div>}
  </header>;
}
