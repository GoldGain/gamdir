import Link from "next/link";
import type { QualificationStep, QualificationStepState } from "@/lib/qualification-steps";

const tone: Record<QualificationStepState, { ring: string; dot: string; badge: string; line: string }> = {
  complete: { ring: "border-[#2ee6c8]/40 bg-[#2ee6c8]/[.06]", dot: "bg-[#2ee6c8] text-[#04211d]", badge: "border-[#2ee6c8]/35 bg-[#2ee6c8]/10 text-[#b9f7ec]", line: "bg-[#2ee6c8]/60" },
  unlocked: { ring: "border-[#2ee6c8]/40 bg-[#2ee6c8]/[.06]", dot: "bg-[#2ee6c8] text-[#04211d]", badge: "border-[#2ee6c8]/35 bg-[#2ee6c8]/10 text-[#b9f7ec]", line: "bg-[#2ee6c8]/60" },
  pending: { ring: "border-amber-300/30 bg-amber-300/[.05]", dot: "bg-amber-300 text-[#2a1f04]", badge: "border-amber-300/30 bg-amber-300/10 text-amber-100", line: "bg-amber-300/50" },
  action: { ring: "border-rose-400/35 bg-rose-500/[.07]", dot: "bg-rose-400 text-[#2a0608]", badge: "border-rose-400/35 bg-rose-500/10 text-rose-100", line: "bg-rose-400/50" },
  locked: { ring: "border-white/[.07] bg-white/[.02]", dot: "border border-white/15 text-slate-500", badge: "border-white/10 bg-white/[.03] text-slate-400", line: "bg-white/10" },
};

function glyph(state: QualificationStepState) {
  if (state === "complete" || state === "unlocked") return "✓";
  if (state === "pending") return "•";
  if (state === "action") return "!";
  return "—";
}

export function ProgressTracker({ steps }: { steps: QualificationStep[] }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6" aria-label="Application progress">
      {steps.map((step) => {
        const t = tone[step.state];
        const locked = step.state === "locked";
        const body = (
          <>
            <div className="flex items-start justify-between gap-3">
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${t.dot}`} aria-hidden="true">{glyph(step.state)}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${t.badge}`}>{step.label}</span>
            </div>
            <p className="mt-4 font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Step {step.id}</p>
            <p className={`mt-1 text-sm font-medium ${locked ? "text-slate-400" : "text-white"}`}>{step.title}</p>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-500">{step.detail}</p>
            {step.cta && !locked && <p className="mt-3 text-[11px] font-medium text-[#8ff3e4]">{step.cta} →</p>}
          </>
        );
        return (
          <li key={step.key} className="relative">
            <div className={`h-full rounded-xl border p-4 ${t.ring} ${locked ? "" : "transition hover:border-white/25"}`}>
              {locked ? <div aria-disabled="true">{body}</div> : <Link href={step.href} className="block h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2ee6c8]/60">{body}</Link>}
            </div>
            <span aria-hidden="true" className={`absolute -right-2.5 top-1/2 hidden h-px w-2.5 xl:block ${t.line}`} />
          </li>
        );
      })}
    </ol>
  );
}
