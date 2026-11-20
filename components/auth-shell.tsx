import Link from "next/link";
import type { ReactNode } from "react";

export function GamdirMark({ compact = false }: { compact?: boolean }) {
  return <span className="flex items-center gap-2.5" aria-label="Gamdir">
    <span aria-hidden="true" className={`${compact ? "h-8 w-8 rounded-lg" : "h-10 w-10 rounded-xl"} grid place-items-center border border-[#4f8cff]/40 bg-[linear-gradient(145deg,rgba(79,140,255,.22),rgba(38,214,194,.1))] text-[#9cc2ff] shadow-[0_0_28px_-10px_rgba(79,140,255,.9)]`}>
      <svg viewBox="0 0 24 24" className={compact ? "h-4 w-4" : "h-5 w-5"} fill="none"><path d="M8 4H5v16h3M16 4h3v16h-3M8 12h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
    </span>
    <span className={`${compact ? "text-base" : "text-lg"} font-semibold tracking-[-.045em] text-white`}>gamdir</span>
  </span>;
}

export function AuthShell({ mode, children, showAccountSwitch = true }: { mode: "login" | "signup"; children: ReactNode; showAccountSwitch?: boolean }) {
  const login = mode === "login";
  return <main className="min-h-screen bg-[#070d16] text-white">
    <div className="mx-auto grid min-h-screen max-w-[1600px] lg:grid-cols-[minmax(0,1fr)_minmax(430px,520px)]">
      <section className="relative flex min-h-screen flex-col overflow-hidden border-r border-white/[.07] bg-[#080e17]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_8%,rgba(79,140,255,.14),transparent_27%),radial-gradient(circle_at_80%_88%,rgba(38,214,194,.08),transparent_30%)]" />
        <header className="relative flex items-center justify-between px-5 py-5 sm:px-10 lg:px-14 lg:py-7"><Link href="/" aria-label="Gamdir home"><GamdirMark /></Link>{showAccountSwitch && <div className="flex items-center gap-3 text-xs text-slate-400"><span className="hidden sm:inline">{login ? "New to Gamdir?" : "Already registered?"}</span><Link href={login ? "/signup" : "/login"} className="rounded-full border border-white/15 px-3.5 py-2 font-medium text-white transition hover:border-[#7eb6ff]/60 hover:bg-white/[.05]">{login ? "Create account" : "Sign in"}</Link></div>}</header>
        <div className="relative flex flex-1 items-center px-5 py-10 sm:px-10 lg:px-14 lg:py-14"><div className="mx-auto w-full max-w-2xl">{children}</div></div>
        <footer className="relative flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[.07] px-5 py-5 text-[11px] text-slate-500 sm:px-10 lg:px-14"><span>© {new Date().getFullYear()} Gamdir</span><Link href="/trust" className="transition hover:text-slate-200">Trust & transparency</Link><Link href="/qualification" className="transition hover:text-slate-200">Qualification rules</Link><span className="ml-auto hidden items-center gap-1.5 sm:inline-flex"><span className="h-1.5 w-1.5 rounded-full bg-[#26d6c2]" /> Secure account access</span></footer>
      </section>
      <aside className="relative hidden overflow-hidden bg-[#0b1523] lg:flex lg:flex-col lg:justify-between lg:p-14"><div className="absolute inset-0 bg-[linear-gradient(145deg,rgba(79,140,255,.11),transparent_42%),radial-gradient(circle_at_72%_18%,rgba(38,214,194,.14),transparent_32%)]" /><div className="relative"><p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">{login ? "Contributor workspace" : "Start with clarity"}</p><h2 className="mt-6 max-w-md text-4xl font-semibold leading-[1.03] tracking-[-.055em]">{login ? "A serious workspace for careful judgment." : "Qualification without the pressure to pay."}</h2><p className="mt-6 max-w-md text-sm leading-7 text-slate-400">{login ? "Your account opens the practice catalog. Brief details remain protected until the required documents and assessment are reviewed through the official process." : "Create an account for free, confirm your email, and follow the same documented review path as every contributor."}</p></div><div className="relative space-y-3"><div className="rounded-2xl border border-white/10 bg-white/[.035] p-5"><p className="text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Official process</p><div className="mt-4 grid gap-3 text-xs text-slate-300"><div className="flex items-center gap-3"><span className="font-mono text-[#26d6c2]">01</span><span>Email confirmation and protected account</span></div><div className="flex items-center gap-3"><span className="font-mono text-[#7eb6ff]">02</span><span>Document review before assessment access</span></div><div className="flex items-center gap-3"><span className="font-mono text-slate-400">03</span><span>Administrator decision before task details</span></div></div></div><p className="text-[11px] leading-5 text-slate-500">No access fees. No referral rewards. Practice briefs are clearly labeled and do not promise paid work.</p></div></aside>
    </div>
  </main>;
}

export function AuthField({ label, hint, ...props }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="block"><span className="flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[.13em] text-slate-300"><span>{label}</span>{props.required && <span className="font-normal normal-case tracking-normal text-slate-600">Required</span>}</span><input {...props} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3.5 text-sm text-white shadow-inner shadow-black/10 outline-none transition placeholder:text-slate-600 hover:border-white/20 focus:border-[#6eabff] focus:bg-[#122039] focus:ring-4 focus:ring-[#4f8cff]/10" />{hint && <span className="mt-2 block text-[11px] leading-5 text-slate-500">{hint}</span>}</label>;
}
