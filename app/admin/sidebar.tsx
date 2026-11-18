"use client";
import { useState } from "react";
import Link from "next/link";
type Item = { href: string; label: string; icon: "overview" | "analytics" | "users" | "verify" | "assessment" | "tasks" | "payouts" | "audit" };
const items: Item[] = [
  { href: "/admin#overview", label: "Overview", icon: "overview" },
  { href: "/admin/analytics", label: "Analytics", icon: "analytics" },
  { href: "/admin#users", label: "User Management", icon: "users" },
  { href: "/admin#verification", label: "Verification Queue", icon: "verify" },
  { href: "/admin#assessments", label: "Assessment Queue", icon: "assessment" },
  { href: "/admin#tasks", label: "Task Management", icon: "tasks" },
  { href: "/admin#payouts", label: "Payout Requests", icon: "payouts" },
  { href: "/admin/audit", label: "Audit Log", icon: "audit" },
];
function Icon({ name }: { name: Item["icon"] }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "overview") return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>;
  if (name === "analytics") return <svg {...common}><path d="M4 19V5m0 14h16"/><path d="m7 15 3-4 3 2 5-7"/></svg>;
  if (name === "users") return <svg {...common}><circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/></svg>;
  if (name === "verify") return <svg {...common}><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></svg>;
  if (name === "assessment") return <svg {...common}><path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h3"/></svg>;
  if (name === "tasks") return <svg {...common}><rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 3v3m8-3v3M8 11h8M8 15h8"/></svg>;
  if (name === "payouts") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M16 15h2"/></svg>;
  return <svg {...common}><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>;
}
export default function AdminSidebar({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false);
  const navigation = <><p className="px-4 pb-3 pt-7 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Workspace</p><nav aria-label="Admin sections" className="space-y-1">{items.map((item) => <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className="group flex items-center gap-3 rounded-xl px-4 py-3 text-[13px] font-medium text-slate-400 transition hover:bg-white/[.055] hover:text-white focus-visible:outline-2 focus-visible:outline-[#26d6c2]"><span className="text-slate-500 group-hover:text-[#26d6c2]"><Icon name={item.icon}/></span>{item.label}</Link>)}</nav></>;
  return <>
    <div className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[.08] bg-[#0b1421] px-5 lg:hidden"><Link href="/admin" className="flex items-center gap-2.5 font-semibold tracking-[-.04em] text-white"><span className="grid h-8 w-8 place-items-center rounded-lg bg-[#26d6c2] text-sm font-bold text-[#071821]">g</span> gamdir <span className="ml-1 text-[9px] uppercase tracking-[.14em] text-slate-500">Admin</span></Link><button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="mobile-admin-navigation" aria-label={open ? "Close navigation" : "Open navigation"} className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 text-slate-200"><span className="text-xl leading-none" aria-hidden="true">{open ? "×" : "☰"}</span></button></div>
    {open && <div id="mobile-admin-navigation" className="fixed inset-x-0 top-16 z-30 max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-white/10 bg-[#0b1421] px-4 pb-5 shadow-2xl lg:hidden">{navigation}<Link onClick={() => setOpen(false)} href="/dashboard" className="mt-6 block rounded-xl border border-white/10 px-4 py-3 text-xs text-slate-300">← Contributor board</Link></div>}
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-[242px] flex-col border-r border-white/[.08] bg-[#0b1421] px-4 lg:flex"><Link href="/admin" className="flex h-20 items-center gap-2.5 px-3 font-semibold tracking-[-.04em] text-white"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#26d6c2] text-base font-bold text-[#071821]">g</span><span className="text-lg">gamdir</span><span className="ml-1 rounded-md border border-white/10 px-1.5 py-1 text-[9px] font-medium uppercase tracking-[.12em] text-slate-400">admin</span></Link>{navigation}<div className="mt-auto border-t border-white/[.08] px-3 py-5"><p className="text-[10px] uppercase tracking-[.15em] text-slate-500">Signed in as</p><p className="mt-2 truncate text-xs text-slate-300">{email || "Administrator"}</p><Link href="/dashboard" className="mt-4 inline-block text-xs text-slate-500 hover:text-white">← Contributor board</Link></div></aside>
  </>;
}
