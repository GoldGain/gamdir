import Image from "next/image";
import Link from "next/link";

const TOOLS = [
  {
    name: "Image annotation studio",
    detail: "Bounding boxes, label sets, occlusion notes and reviewer-ready geometry on a purpose-built canvas.",
    icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m3 16 5-4 4 3 3-2 6 5" /><circle cx="15.5" cy="9" r="1.4" /></>,
  },
  {
    name: "Text & NLP workbench",
    detail: "Token-precise entity highlighting with offsets, label taxonomies and ambiguity notes.",
    icon: <><path d="M4 6h16M4 12h10M4 18h13" /><path d="M17 9h4v6h-4z" /></>,
  },
  {
    name: "Audio & video studio",
    detail: "Timestamped segments, speaker labels, transcripts and frame-accurate review in the browser.",
    icon: <><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" /></>,
  },
  {
    name: "Response evaluation",
    detail: "Rubric-guided quality review, hallucination checks and evidence-linked verdicts for model outputs.",
    icon: <><path d="M12 3 4 7v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7l-8-4Z" /><path d="m9 12 2 2 4-4" /></>,
  },
];

export function ToolsShowcase() {
  return (
    <section id="tools" className="relative border-b border-white/[.07] bg-[#0a1320]">
      <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-[1.02fr_.98fr] lg:gap-16">
          <div>
            <p className="text-[10px] uppercase tracking-[.22em] text-[#5fd9c9]">The annotation stack</p>
            <h2 className="mt-4 max-w-2xl text-3xl font-semibold leading-[1.08] tracking-[-.045em] sm:text-[44px]">
              Access enterprise-grade AI annotation tools.
            </h2>
            <p className="mt-5 max-w-xl text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">
              Complete tasks assigned by our research team and get paid for quality data.
            </p>
            <p className="mt-4 max-w-xl text-sm leading-7 text-slate-400">
              Every ticket arrives with a structured brief, a configured label set and the right working surface—so contributors spend their time on judgment, not setup.
            </p>
            <ul className="mt-7 grid max-w-xl gap-3 sm:grid-cols-2">
              {[
                "Private, research-team assignments",
                "Purpose-built annotation canvases",
                "QA review before every payment",
                "Direct-to-storage evidence uploads",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5 text-sm text-slate-300">
                  <span aria-hidden="true" className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#2ee6c8]/35 bg-[#2ee6c8]/[.08] text-[9px] font-bold text-[#8bf1e2]">✓</span>
                  {item}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="rounded-full bg-[#2ee6c8] px-6 py-3.5 text-sm font-semibold text-[#06211d] transition hover:bg-[#7bf3e3]">Apply for access <span aria-hidden="true">↗</span></Link>
              <Link href="/how-it-works" className="rounded-full border border-white/15 px-6 py-3.5 text-sm font-medium text-white transition hover:border-white/30">See the workflow</Link>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-6 -z-10 rounded-[32px] bg-[radial-gradient(circle_at_30%_20%,rgba(46,230,200,.16),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(100,166,255,.14),transparent_50%)] blur-2xl" aria-hidden="true" />
            <div className="overflow-hidden rounded-2xl border border-white/[.12] bg-[#0b1725] shadow-[0_30px_80px_-30px_rgba(0,0,0,.8)]">
              <div className="flex items-center justify-between gap-3 border-b border-white/[.08] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#2ee6c8]" />
                  <span className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-400">GD-4821 · Image annotation</span>
                </div>
                <span className="rounded-full border border-[#7db4ff]/30 bg-[#7db4ff]/[.08] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[.08em] text-[#b8d6ff]">In progress</span>
              </div>
              <div className="relative aspect-[4/3] overflow-hidden bg-[#060d16]">
                <Image src="/images/gamdir-professional-card.webp" alt="A research contributor working at a laptop, shown inside the Gamdir annotation studio" fill sizes="(max-width: 1024px) 100vw, 560px" className="object-cover opacity-90" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060d16]/40 via-transparent to-[#060d16]/10" />
                <div className="absolute left-[10%] top-[46%] h-[34%] w-[38%] rounded-[3px] border-2 border-[#64a6ff] bg-[#64a6ff]/10">
                  <span className="absolute -top-5 left-0 rounded-sm bg-[#64a6ff] px-1.5 py-0.5 text-[8px] font-bold text-[#04101f]">LAPTOP</span>
                  <span aria-hidden="true" className="absolute -right-1 -bottom-1 h-2 w-2 rounded-full border border-[#64a6ff] bg-[#0b1725]" />
                </div>
                <div className="absolute left-[52%] top-[12%] h-[62%] w-[30%] rounded-[3px] border-2 border-[#2ee6c8] bg-[#2ee6c8]/[.07]">
                  <span className="absolute -top-5 left-0 rounded-sm bg-[#2ee6c8] px-1.5 py-0.5 text-[8px] font-bold text-[#04101f]">PERSON</span>
                </div>
                <div className="absolute left-[16%] top-[30%] h-[16%] w-[20%] rounded-[3px] border-2 border-[#f0c36b] bg-[#f0c36b]/[.06]">
                  <span className="absolute -top-5 left-0 rounded-sm bg-[#f0c36b] px-1.5 py-0.5 text-[8px] font-bold text-[#1c1405]">NOTEBOOK</span>
                </div>
                <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#081320]/85 px-3 py-2 backdrop-blur">
                  <div className="flex items-center gap-1.5">
                    {["LAPTOP", "PERSON", "NOTEBOOK"].map((label, index) => (
                      <span key={label} className={`rounded px-1.5 py-1 text-[8px] font-semibold ${index === 0 ? "bg-white/[.1] text-white" : "text-slate-400"}`}>{label}</span>
                    ))}
                  </div>
                  <span className="font-mono text-[8px] text-slate-500">3 boxes · 98% confidence</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-px bg-white/[.06]">
                {[["Instructions", "Step-by-step brief"], ["Quality gate", "Administrator review"], ["Payout", "Wallet credit"]].map(([title, detail]) => (
                  <div key={title} className="bg-[#0b1725] px-3 py-3">
                    <p className="text-[10px] font-semibold text-white">{title}</p>
                    <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{detail}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="absolute -bottom-5 -left-4 hidden rounded-xl border border-white/12 bg-[#0d1a28]/95 px-3.5 py-2.5 shadow-xl backdrop-blur sm:block">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#8bf1e2]"><span aria-hidden="true" className="grid h-3.5 w-3.5 place-items-center rounded-full bg-[#2ee6c8] text-[8px] text-[#06211d]">✓</span> QA approved</p>
              <p className="mt-0.5 font-mono text-[9px] text-slate-500">Payment released to wallet</p>
            </div>
          </div>
        </div>

        <div className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-white/[.08] bg-white/[.06] sm:grid-cols-2 lg:grid-cols-4">
          {TOOLS.map((tool) => (
            <article key={tool.name} className="bg-[#0b1624] p-6">
              <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-lg border border-[#2ee6c8]/20 bg-[#2ee6c8]/[.06] text-[#8bf1e2]">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{tool.icon}</svg>
              </span>
              <h3 className="mt-4 text-sm font-semibold text-white">{tool.name}</h3>
              <p className="mt-2 text-[12px] leading-6 text-slate-400">{tool.detail}</p>
            </article>
          ))}
        </div>
        <p className="mt-4 text-[11px] leading-5 text-slate-500">Tools are provided to qualified contributors inside assigned work tickets. Qualification is free; a certificate review and applied assessment apply before task access.</p>
      </div>
    </section>
  );
}
