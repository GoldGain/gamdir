"use client";

import Link from "next/link";
import { useState } from "react";
import { signOut } from "@/app/dashboard/actions";

type WorkerNavigationProps = {
  active: "dashboard" | "profile" | "payouts";
  email?: string | null;
  isAdmin?: boolean;
};

const links = [
  { label: "Dashboard", href: "/dashboard", key: "dashboard" },
  { label: "Task Marketplace", href: "/dashboard#marketplace", key: "marketplace" },
  { label: "My Profile", href: "/dashboard/profile", key: "profile" },
  { label: "Payouts", href: "/dashboard/payouts", key: "payouts" },
] as const;

export function WorkerNavigation({ active, email, isAdmin = false }: WorkerNavigationProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="border-b border-white/[.08] bg-[#0b1420]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-5 py-4 sm:px-8 lg:px-10">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5" aria-label="Gamdir contributor dashboard">
          <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-[#5be0cd] text-sm font-black text-[#10211f]">g</span>
          <span className="text-base font-bold tracking-[-.04em] text-white">gamdir<span className="ml-2 hidden border-l border-white/15 pl-2 text-[10px] font-medium uppercase tracking-[.13em] text-slate-400 sm:inline">workspace</span></span>
        </Link>
        <nav aria-label="Worker navigation" className="hidden items-center gap-1 lg:flex">
          {links.map((link) => <Link key={link.key} href={link.href} aria-current={active === link.key ? "page" : undefined} className={`rounded-lg px-3 py-2.5 text-[13px] transition ${active === link.key ? "bg-white/[.07] font-medium text-white" : "text-slate-400 hover:bg-white/[.04] hover:text-white"}`}>{link.label}</Link>)}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          {isAdmin && <Link href="/admin" className="text-xs text-[#8ee9dc] hover:text-white">Admin console</Link>}
          {email && <span className="max-w-40 truncate text-xs text-slate-500" title={email}>{email}</span>}
          <form action={signOut}><button className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:border-white/30 hover:text-white">Sign out</button></form>
        </div>
        <div className="relative lg:hidden">
          <button type="button" aria-label={menuOpen ? "Close worker navigation" : "Open worker navigation"} aria-expanded={menuOpen} aria-controls="worker-mobile-menu" onClick={() => setMenuOpen(!menuOpen)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-slate-200">
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          {menuOpen && <div id="worker-mobile-menu" className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-white/10 bg-[#111e2d] p-2 shadow-2xl">
            {email && <p className="truncate border-b border-white/10 px-3 py-3 text-xs text-slate-500">{email}</p>}
            <nav aria-label="Mobile worker navigation" className="py-1">
              {links.map((link) => <Link key={link.key} href={link.href} onClick={() => setMenuOpen(false)} aria-current={active === link.key ? "page" : undefined} className={`block rounded-lg px-3 py-3 text-sm ${active === link.key ? "bg-white/[.07] text-white" : "text-slate-300 hover:bg-white/[.04]"}`}>{link.label}</Link>)}
              {isAdmin && <Link href="/admin" onClick={() => setMenuOpen(false)} className="block rounded-lg px-3 py-3 text-sm text-[#8ee9dc]">Admin console</Link>}
            </nav>
            <form action={signOut} className="border-t border-white/10 pt-1"><button className="w-full rounded-lg px-3 py-3 text-left text-sm text-slate-400 hover:text-white">Sign out</button></form>
          </div>}
        </div>
      </div>
    </header>
  );
}
