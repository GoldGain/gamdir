import Link from "next/link";
import type { ReactNode } from "react";

export const fieldClass = "mt-2 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-[#2ee6c8]/60 focus:ring-2 focus:ring-[#2ee6c8]/15";
export const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#2ee6c8] px-4 py-2.5 text-xs font-semibold text-[#06211d] transition hover:bg-[#7bf3e3] disabled:cursor-not-allowed disabled:opacity-40";
export const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-white/12 px-4 py-2.5 text-xs font-medium text-slate-300 transition hover:border-white/30 hover:text-white";
export const dangerButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-rose-300/25 bg-rose-400/[.08] px-4 py-2.5 text-xs font-medium text-rose-100 transition hover:border-rose-300/50 hover:bg-rose-400/[.14]";
export const quietButton = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[11px] font-medium text-slate-300 transition hover:border-[#2ee6c8]/40 hover:text-white";

const toneClasses = {
  green: "border-[#2ee6c8]/25 bg-[#2ee6c8]/[.08] text-[#8bf1e2]",
  amber: "border-amber-300/25 bg-amber-300/[.08] text-amber-200",
  red: "border-rose-300/25 bg-rose-300/[.08] text-rose-200",
  blue: "border-[#7db4ff]/25 bg-[#7db4ff]/[.08] text-[#b8d6ff]",
  neutral: "border-white/10 bg-white/[.03] text-slate-400",
} as const;

export type Tone = keyof typeof toneClasses;

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium tracking-[.02em] ${toneClasses[tone]}`}>{children}</span>;
}

export function StatusDot({ tone = "neutral" }: { tone?: Tone }) {
  const color = { green: "bg-[#2ee6c8]", amber: "bg-amber-300", red: "bg-rose-400", blue: "bg-[#7db4ff]", neutral: "bg-slate-500" }[tone];
  return <span aria-hidden="true" className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${color}`} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/[.07] bg-[#0f1d2e] ${className}`}>{children}</div>;
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-6">
      <div className="max-w-3xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[.22em] text-[#5fd9c9]">{eyebrow}</p>
        <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-[-.04em] text-white sm:text-[36px]">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionHeader({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500">{eyebrow}</p>
        <h2 className="mt-2 text-lg font-semibold tracking-[-.02em] text-white">{title}</h2>
        {detail && <p className="mt-1.5 max-w-3xl text-xs leading-5 text-slate-500">{detail}</p>}
      </div>
      {action}
    </div>
  );
}

export function StatCard({ label, value, detail, tone = "neutral", href }: { label: string; value: string; detail: string; tone?: Tone; href?: string }) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[.1em] text-slate-500">{label}</p>
        <StatusDot tone={tone} />
      </div>
      <p className="mt-5 font-mono text-[30px] font-semibold leading-none tracking-[-.03em] text-white">{value}</p>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{detail}</p>
    </>
  );
  if (href) {
    return <Link href={href} className="group block rounded-2xl border border-white/[.07] bg-[#0f1d2e] p-5 transition hover:border-[#2ee6c8]/30 hover:bg-[#112236]">{content}</Link>;
  }
  return <div className="rounded-2xl border border-white/[.07] bg-[#0f1d2e] p-5">{content}</div>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[.015] px-6 py-14 text-center">
      <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-slate-500">∅</span>
      <p className="text-sm font-medium text-slate-200">{title}</p>
      {children && <p className="max-w-md text-xs leading-5 text-slate-500">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-xl border border-rose-300/25 bg-rose-400/[.07] px-4 py-3 text-sm leading-6 text-rose-100">{children}</p>;
}

export function TableShell({ caption, minWidth = 900, children }: { caption: string; minWidth?: number; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/[.07] bg-[#0f1d2e]">
      <table className="w-full border-collapse text-left" style={{ minWidth }}>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function TableHead({ columns }: { columns: string[] }) {
  return (
    <thead className="sticky top-0 z-10 bg-[#0b1826] font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">
      <tr>{columns.map((title) => <th key={title} scope="col" className="whitespace-nowrap px-4 py-3.5 font-medium">{title}</th>)}</tr>
    </thead>
  );
}

export function Pager({ basePath, pageParam, page, total, pageSize, params = {} }: { basePath: string; pageParam: string; page: number; total: number; pageSize: number; params?: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
    if (target > 0) search.set(pageParam, String(target));
    const query = search.toString();
    return `${basePath}${query ? `?${query}` : ""}`;
  };
  return (
    <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
      <Link href={href(Math.max(0, page - 1))} aria-disabled={page === 0} className={page === 0 ? "pointer-events-none opacity-30" : "rounded-lg border border-white/10 px-3 py-2 hover:text-white"}>← Previous</Link>
      <span className="font-mono text-[11px]">Page {page + 1} of {pages} · {total} records</span>
      <Link href={href(Math.min(pages - 1, page + 1))} aria-disabled={page + 1 >= pages} className={page + 1 >= pages ? "pointer-events-none opacity-30" : "rounded-lg border border-white/10 px-3 py-2 hover:text-white"}>Next →</Link>
    </nav>
  );
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "—";
  return new Date(parsed).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}
