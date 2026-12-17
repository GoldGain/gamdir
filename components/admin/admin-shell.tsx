"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { signOut } from "@/app/dashboard/actions";

type IconName = "overview" | "verify" | "users" | "tasks" | "review" | "payouts" | "analytics" | "audit" | "audio" | "mic" | "settings" | "email";

type NavItem = { href: string; label: string; icon: IconName; badge?: number; exact?: boolean };

export type AdminBadges = { documents: number; assignments: number; reviews: number; interviews: number };

function Icon({ name }: { name: IconName }) {
  const common = { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "overview") return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
  if (name === "verify") return <svg {...common}><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></svg>;
  if (name === "users") return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1" /></svg>;
  if (name === "tasks") return <svg {...common}><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M8 3v3m8-3v3M8 11h8M8 15h5" /></svg>;
  if (name === "payouts") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 9h18M16 15h2" /></svg>;
  if (name === "review") return <svg {...common}><path d="M9 11.5 11 13.5l4-4.5" /><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 21v-3h8v3" /></svg>;
  if (name === "analytics") return <svg {...common}><path d="M4 19V5m0 14h16" /><path d="m7 15 3-4 3 2 5-7" /></svg>;
  if (name === "audio") return <svg {...common}><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" /></svg>;
  if (name === "mic") return <svg {...common}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" /></svg>;
  if (name === "settings") return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>;
  if (name === "email") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
  return <svg {...common}><path d="M4 4h16v16H4z" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>;
}

const titles: Record<string, string> = {
  "/admin": "Overview",
  "/admin/verification": "Verification Queue",
  "/admin/assessments": "Assessment Outcomes",
  "/admin/interviews": "Voice Interviews",
  "/admin/interview-review": "Interview Review",
  "/admin/users": "User Management",
  "/admin/tasks": "Task Library",
  "/admin/review": "Task Review",
  "/admin/payouts": "Payout Requests",
  "/admin/voice-review": "Voice Conversation Review",
  "/admin/analytics": "Analytics",
  "/admin/audit": "Audit Log",
  "/admin/settings": "Global Settings",
  "/admin/email": "Email Center",
};

function Brand() {
  return (
    <Link href="/admin" className="flex items-center gap-2.5" aria-label="Gamdir operations home">
      <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-xl bg-[#2ee6c8] text-base font-black text-[#06211d]">g</span>
      <span className="text-lg font-semibold tracking-[-.04em] text-white">gamdir</span>
      <span className="ml-1 border-l border-white/12 pl-2 font-mono text-[9px] uppercase tracking-[.16em] text-[#5fd9c9]">ops</span>
    </Link>
  );
}

export function AdminShell({ email, badges, children }: { email: string | null; badges: AdminBadges; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);

  const groups: { label: string; items: NavItem[] }[] = [
    { label: "Operations", items: [
      { href: "/admin", label: "Overview", icon: "overview", exact: true },
      { href: "/admin/verification", label: "Verification Queue", icon: "verify", badge: badges.documents },
      { href: "/admin/interview-review", label: "Interview Review", icon: "mic", badge: badges.interviews },
      { href: "/admin/interviews", label: "Voice Interviews", icon: "mic" },
      { href: "/admin/users", label: "User Management", icon: "users" },
      { href: "/admin/settings", label: "Global Settings", icon: "settings" },
      { href: "/admin/email", label: "Email Center", icon: "email" },
    ] },
    { label: "Work", items: [
      { href: "/admin/tasks", label: "Task Library", icon: "tasks", badge: badges.assignments },
      { href: "/admin/review", label: "Task Review", icon: "review", badge: badges.reviews },
      { href: "/admin/payouts", label: "Payout Requests", icon: "payouts" },
      { href: "/admin/voice-review", label: "Voice Conversation Review", icon: "audio" },
    ] },
    { label: "Insights", items: [
      { href: "/admin/analytics", label: "Analytics", icon: "analytics" },
      { href: "/admin/audit", label: "Audit Log", icon: "audit" },
    ] },
  ];

  const currentTitle = titles[pathname] ?? Object.entries(titles).find(([href]) => href !== "/admin" && pathname.startsWith(`${href}/`))?.[1] ?? "Operations";

  const navigation = (
    <nav aria-label="Admin sections" className="flex-1 overflow-y-auto px-3 pb-4">
      {groups.map((group) => (
        <div key={group.label} className="mt-6 first:mt-2">
          <p className="px-3 pb-2 font-mono text-[9px] font-semibold uppercase tracking-[.18em] text-slate-600">{group.label}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition ${active ? "bg-[#2ee6c8]/[.09] font-medium text-white" : "text-slate-400 hover:bg-white/[.04] hover:text-white"}`}
                  >
                    {active && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-[#2ee6c8]" />}
                    <span className={active ? "text-[#5fd9c9]" : "text-slate-500 group-hover:text-slate-300"}><Icon name={item.icon} /></span>
                    <span className="flex-1">{item.label}</span>
                    {item.badge ? <span className="rounded-full bg-[#2ee6c8]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#8bf1e2]">{item.badge}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (
    <div className="border-t border-white/[.07] px-5 py-4">
      <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-600">Signed in as</p>
      <p className="mt-1.5 truncate text-xs text-slate-300" title={email ?? undefined}>{email || "Administrator"}</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <Link href="/dashboard" className="text-[11px] text-slate-500 transition hover:text-white">Contributor view ↗</Link>
        <form action={signOut}>
          <button className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:border-white/30 hover:text-white">Sign out</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#081320] text-white">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#2ee6c8] focus:px-4 focus:py-2 focus:text-[#06211d]">Skip to content</a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r border-white/[.07] bg-[#0a1725] lg:flex">
        <div className="flex h-16 items-center px-5"><Brand /></div>
        {navigation}
        {footer}
      </aside>

      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[.07] bg-[#0a1725]/95 px-4 backdrop-blur lg:hidden">
        <Brand />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="admin-mobile-drawer"
          aria-label="Open navigation"
          className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 text-slate-200"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="absolute inset-0 bg-[#02070d]/80 backdrop-blur-sm" />
          <div id="admin-mobile-drawer" className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col border-r border-white/10 bg-[#0a1725] shadow-2xl">
            <div className="flex h-14 items-center justify-between px-4">
              <Brand />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation" className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-slate-300">×</button>
            </div>
            {navigation}
            {footer}
          </div>
        </div>
      )}

      <div className="min-w-0 lg:pl-[264px]">
        <header className="sticky top-0 z-20 hidden h-16 items-center justify-between border-b border-white/[.07] bg-[#081320]/90 px-8 backdrop-blur lg:flex">
          <p className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-mono text-[10px] uppercase tracking-[.16em]">Operations</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-200">{currentTitle}</span>
          </p>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2 rounded-full border border-[#2ee6c8]/20 bg-[#2ee6c8]/[.06] px-3 py-1.5 text-[11px] text-[#8bf1e2]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#2ee6c8]" /> Restricted admin access
            </span>
          </div>
        </header>
        <main id="main-content" className="mx-auto max-w-[1360px] px-5 pb-20 pt-7 sm:px-7 lg:px-9 lg:pt-9">{children}</main>
      </div>
    </div>
  );
}
