import Image from "next/image";
import Link from "next/link";
import { ToolsShowcase } from "@/components/tools-showcase";

export const dynamic = "force-dynamic";

const STANDARDS = [
  { n: "01", title: "Qualification before access", body: "Submit documents for review, then demonstrate judgment on a ten-question assessment. Documents require administrator approval; a score of 8/10 or higher is approved automatically and unlocks eligible tasks." },
  { n: "02", title: "Specific AI training principles", body: "Training briefs cover image annotation, text and NLP, audio and voice, and model-response evaluation—with clear instructions and quality criteria." },
  { n: "03", title: "Clear task details", body: "Every active training brief includes task-specific instructions and its configured rate before an administrator assigns it." },
];

const GUIDES = [
  ["How it works", "/how-it-works", "Qualification, review stages, and live-work status."],
  ["Qualification", "/qualification", "Document review, automatic assessment results, and task access."],
  ["Annotation quality", "/annotation-quality", "Evidence-led principles for difficult cases."],
  ["Trust & transparency", "/trust", "What the product verifies—and what it does not claim."],
] as const;

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#080e17] text-white">
      <header className="relative z-30 border-b border-white/[.07] bg-[#080e17]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Gamdir home">
            <span className="grid h-8 w-8 place-items-center rounded-lg border border-[#4f8cff]/35 bg-[#4f8cff]/10 text-[#83b2ff]" aria-hidden="true"><svg viewBox="0 0 20 20" className="h-4 w-4" fill="none"><path d="M7 3H4v14h3M13 3h3v14h-3M7 10h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></span>
            <span className="text-[15px] font-semibold tracking-[-.04em]">gamdir</span>
          </Link>
          <nav className="hidden items-center gap-6 text-[11px] text-slate-400 lg:flex" aria-label="Main navigation">
            <Link href="/how-it-works" className="transition hover:text-white">How it works</Link>
            <Link href="/qualification" className="transition hover:text-white">Qualification</Link>
            <Link href="/annotation-quality" className="transition hover:text-white">Annotation quality</Link>
            <Link href="/trust" className="transition hover:text-white">Trust</Link>
          </nav>
          <div className="flex items-center gap-2.5"><Link href="/login" className="rounded-full border border-[#7eb6ff]/35 px-3.5 py-2.5 text-xs font-medium text-[#c8dcff] transition hover:border-[#7eb6ff] hover:bg-[#4f8cff]/10">Sign in</Link><Link href="/signup" className="rounded-full border border-white/15 bg-white/[.04] px-4 py-2.5 text-xs font-medium text-white transition hover:border-[#4f8cff]/60 hover:bg-[#4f8cff]/10">Create account <span className="ml-1 text-[#7eb6ff]">↗</span></Link></div>
        </div>
      </header>

      <section className="relative isolate min-h-[640px] overflow-hidden border-b border-white/[.07] sm:min-h-[700px]">
        <Image src="/images/gamdir-team-hero.webp" alt="A diverse group of professionals reviewing a laptop together in a modern office" fill priority sizes="100vw" className="-z-20 object-cover object-[58%_center] opacity-65" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#080e17_0%,rgba(8,14,23,.98)_22%,rgba(8,14,23,.78)_48%,rgba(8,14,23,.25)_100%)]" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,#080e17_0%,transparent_45%,rgba(8,14,23,.3)_100%)]" />
        <div className="mx-auto grid min-h-[640px] max-w-7xl items-center gap-10 px-5 py-16 sm:min-h-[700px] sm:px-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:py-20">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-[#08101b]/55 px-3 py-1.5 text-[10px] uppercase tracking-[.16em] text-slate-300 backdrop-blur"><span className="h-1.5 w-1.5 rounded-full bg-[#26d6c2] shadow-[0_0_12px_#26d6c2]" />An AI research and model-training platform</div>
            <h1 className="mt-7 text-[clamp(42px,7vw,78px)] font-semibold leading-[.99] tracking-[-.055em]">Better AI starts<br className="hidden sm:block" /> with <span className="bg-gradient-to-r from-[#8ab8ff] via-[#56a4ff] to-[#36d7c5] bg-clip-text text-transparent">better judgment.</span></h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">Qualified contributors work inside enterprise-grade annotation tools on private briefs assigned by our research team—with clear per-task rates and quality-gated payouts.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3"><Link href="/signup" className="rounded-full bg-[#4f8cff] px-6 py-3.5 text-sm font-semibold text-[#07101a] shadow-[0_10px_40px_-14px_rgba(79,140,255,.85)] transition hover:bg-[#78aaff]">Create a free account <span className="ml-1.5">↗</span></Link><Link href="/login" className="rounded-full border border-[#7eb6ff]/45 bg-[#08101b]/55 px-6 py-3.5 text-sm font-medium text-white backdrop-blur transition hover:border-[#7eb6ff] hover:bg-[#4f8cff]/10">Sign in</Link><Link href="/how-it-works" className="rounded-full border border-white/15 bg-[#08101b]/40 px-6 py-3.5 text-sm font-medium text-white backdrop-blur transition hover:border-white/30">How the process works</Link></div>
            <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#26d6c2]" />Certificate-reviewed contributors</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#26d6c2]" />Private task assignments</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#26d6c2]" />QA-gated payments</span>
            </div>
          </div>
          <div className="hidden lg:block"><div className="ml-auto max-w-[310px] rounded-2xl border border-white/15 bg-[#0a1422]/70 p-5 shadow-2xl backdrop-blur-xl"><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Access protocol</p><div className="mt-5 space-y-3"><div className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[.025] p-3"><span className="font-mono text-xs text-[#26d6c2]">A</span><span className="text-xs text-slate-200">Certificate review</span><span className="ml-auto text-[10px] text-slate-500">issuer + holder</span></div><div className="flex items-center gap-3 rounded-xl border border-[#4f8cff]/30 bg-[#4f8cff]/[.07] p-3"><span className="font-mono text-xs text-[#7eb6ff]">B</span><span className="text-xs text-slate-200">Randomized assessment</span><span className="ml-auto text-[10px] text-slate-500">10 questions</span></div></div><div className="mt-5 border-t border-white/10 pt-4 text-[11px] leading-5 text-slate-400">Complete qualification to access the training-task catalog. No access charges or invite incentives.</div></div></div>
        </div>
        <div className="pointer-events-none absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-transparent via-[#4f8cff]/70 to-transparent" />
      </section>

      <ToolsShowcase />

      <section id="standard" className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[.78fr_1.22fr] lg:gap-20 lg:py-28">
        <div><p className="text-[10px] uppercase tracking-[.22em] text-[#7eb6ff]">The operating standard</p><h2 className="mt-4 max-w-lg text-3xl font-semibold leading-tight tracking-[-.04em] sm:text-4xl">Trust is earned at the edges.</h2><p className="mt-5 max-w-md text-sm leading-7 text-slate-400">Quality depends on decisions that survive difficult cases: partial objects, negation, uncertain speech, conflicting evidence, and subtle hallucinations.</p><div className="mt-8 overflow-hidden rounded-2xl border border-white/10"><div className="relative h-52 sm:h-60"><Image src="/images/gamdir-professional-card.webp" alt="A professional focused on laptop-based review work" fill sizes="(max-width: 768px) 100vw, 480px" className="object-cover object-center" /><div className="absolute inset-0 bg-gradient-to-t from-[#080e17]/90 via-transparent to-transparent" /><p className="absolute bottom-4 left-4 font-mono text-[9px] uppercase tracking-[.16em] text-white/80">Precision before volume</p></div></div></div>
        <div className="divide-y divide-white/10 border-y border-white/10">{STANDARDS.map((item) => <article key={item.n} className="grid gap-3 py-6 sm:grid-cols-[58px_1fr] sm:gap-6 sm:py-8"><span className="font-mono text-xs text-[#26d6c2]">{item.n}</span><div><h3 className="text-base font-medium tracking-tight text-white">{item.title}</h3><p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">{item.body}</p></div></article>)}</div>
      </section>

      <section id="qualification" className="border-y border-white/[.07] bg-[#0c1420]"><div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24"><div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><p className="text-[10px] uppercase tracking-[.22em] text-[#7eb6ff]">Qualification</p><h2 className="mt-4 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Two steps. One standard.</h2></div><p className="max-w-md text-sm leading-6 text-slate-400">There is no paid shortcut and no referral route. An 8/10 assessment pass is automatically approved; document approval remains with administrators.</p></div><div className="mt-10 grid gap-4 md:grid-cols-2"><article className="rounded-2xl border border-white/10 bg-[#0a121e] p-6 sm:p-8"><span className="font-mono text-xs text-[#26d6c2]">01 / EXISTING CREDENTIAL</span><h3 className="mt-5 text-xl font-semibold">Bring verified proof.</h3><p className="mt-3 text-sm leading-6 text-slate-400">Upload your certificate and resume with your certificate ID and provider. An administrator reviews your documents before you can take the assessment.</p><Link href="/signup" className="mt-7 inline-flex items-center gap-2 text-sm font-medium text-white hover:text-[#7eb6ff]">Start with a certificate <span aria-hidden="true">→</span></Link></article><article className="rounded-2xl border border-[#4f8cff]/30 bg-[radial-gradient(circle_at_top_right,rgba(79,140,255,.13),transparent_45%),#0a121e] p-6 sm:p-8"><span className="font-mono text-xs text-[#7eb6ff]">02 / APPLIED ASSESSMENT</span><h3 className="mt-5 text-xl font-semibold">Show your annotation judgment.</h3><p className="mt-3 text-sm leading-6 text-slate-400">Ten multiple-choice scenarios test annotation judgment, context, safety, and evidence-bounded evaluation.</p><div className="mt-6 flex flex-wrap gap-2 font-mono text-[11px] text-slate-300"><span className="rounded-lg border border-white/10 px-3 py-2">8/10 to pass</span><span className="rounded-lg border border-white/10 px-3 py-2">Auto-approved 8/10+</span><span className="rounded-lg border border-white/10 px-3 py-2">24h after a fail</span></div><Link href="/qualification" className="mt-7 inline-flex items-center gap-2 text-sm font-medium text-white hover:text-[#7eb6ff]">Read qualification rules <span aria-hidden="true">→</span></Link></article></div></div></section>

      <section id="access" className="mx-auto grid max-w-7xl gap-8 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_auto] lg:items-center lg:py-24"><div><p className="text-[10px] uppercase tracking-[.22em] text-[#26d6c2]">Access policy</p><h2 className="mt-4 text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Free to qualify. Clear about what follows.</h2><p className="mt-4 max-w-2xl text-sm leading-7 text-slate-400">Gamdir charges no fee to create an account, qualify, or view active AI training briefs. Each paid task shows its rate. Qualification does not guarantee a particular assignment or earnings.</p><div className="mt-6 flex flex-wrap gap-4 text-xs"><Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">How it works</Link><Link href="/qualification" className="text-[#91bdff] underline underline-offset-4">Assessment and certificate review</Link><Link href="/trust" className="text-[#91bdff] underline underline-offset-4">Trust and transparency</Link></div></div><Link href="/signup" className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3.5 text-sm font-semibold text-[#080e17] transition hover:bg-[#dce9ff]">Apply for access <span aria-hidden="true">↗</span></Link></section>

      <footer className="border-t border-white/[.07]"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 text-[11px] text-slate-500 sm:px-8"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><span className="font-semibold tracking-[-.02em] text-slate-300">gamdir</span><span>AI training tasks · Clear per-task rates · No task access fees</span></div><nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2"><Link href="/login" className="font-medium text-[#9cc2ff] hover:text-white">Sign in</Link><Link href="/signup" className="font-medium text-[#9cc2ff] hover:text-white">Create account</Link><Link href="/how-it-works" className="hover:text-white">How it works</Link><Link href="/qualification" className="hover:text-white">Qualification</Link><Link href="/annotation-quality" className="hover:text-white">Annotation quality</Link><Link href="/trust" className="hover:text-white">Trust & transparency</Link></nav></div></footer>
    </main>
  );
}
