const CAPABILITIES = [
  { title: "Data Annotation", body: "Image, text, audio and sensor labelling executed against written guidelines with measured agreement rates." },
  { title: "Prompt Engineering", body: "Instruction design, red-teaming and compression reviews for production language systems." },
  { title: "Model Evaluation", body: "RLHF ranking, hallucination detection and domain review against published rubrics." },
];

const PROCESS = [
  { n: "01", title: "Apply", body: "Create an account. Applications are reviewed before portal access is granted." },
  { n: "02", title: "Verify", body: "Submit a certification ID. It is checked against the issuing registry, not taken on trust." },
  { n: "03", title: "Work", body: "Accept briefs matched to your verified tier and deliver against the client specification." },
];

const STANDARDS = [
  ["Credential verification", "Every contributor's certification is validated against the issuing registry before any task access."],
  ["Defined rubrics", "Each brief ships with a written guideline and a pass criterion. Ambiguous cases are escalated, not guessed."],
  ["Audit trail", "Submissions, reviews and decisions are recorded against the contributor and the brief."],
];

export default function Home() {
  return (
    <main className="min-h-screen bg-white text-[#0a1020]">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="text-[15px] font-semibold tracking-[-0.01em]">
            gam<span className="text-[#0b5fff]">dir</span>
          </span>
          <nav className="hidden items-center gap-8 text-[13px] text-slate-600 md:flex">
            <a href="#capabilities" className="hover:text-slate-900">Capabilities</a>
            <a href="#process" className="hover:text-slate-900">Process</a>
            <a href="#standards" className="hover:text-slate-900">Standards</a>
          </nav>
          <a href="/login" className="rounded-full bg-[#0a1020] px-5 py-2.5 text-[13px] font-medium text-white transition hover:bg-[#0b5fff]">
            Access Portal
          </a>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(11,95,255,0.10),transparent_70%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#0b5fff]/30 to-transparent" />
        <div className="relative mx-auto max-w-4xl px-6 pb-24 pt-28 text-center sm:pt-36">
          <p className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0b5fff]" />
            Enterprise AI data operations
          </p>
          <h1 className="mt-8 text-[clamp(34px,5.4vw,64px)] font-semibold leading-[1.03] tracking-[-0.03em]">
            The Enterprise Standard for
            <br className="hidden sm:block" />
            <span className="bg-gradient-to-r from-[#0a1020] via-[#0b5fff] to-[#0a1020] bg-clip-text text-transparent">
              {" "}AI Data Operations.
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-[15.5px] leading-relaxed text-slate-600">
            Gamdir connects highly vetted professionals with US AI companies for data annotation, prompt engineering
            and model evaluation.
          </p>
          <div className="mt-9 flex justify-center">
            <a href="/signup" className="rounded-full bg-[#0b5fff] px-7 py-3.5 text-[14px] font-medium text-white shadow-[0_10px_30px_-12px_rgba(11,95,255,0.6)] transition hover:bg-[#0a54e0]">
              Access Portal
            </a>
          </div>
          <p className="mt-4 text-[12px] text-slate-500">Account review required before portal access.</p>
        </div>
      </section>

      <section id="capabilities" className="border-y border-slate-200/80 bg-slate-50/60">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl text-[clamp(24px,3.2vw,34px)] font-semibold tracking-[-0.02em]">
            Three disciplines, one operating standard
          </h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-3">
            {CAPABILITIES.map((item) => (
              <div key={item.title} className="bg-white p-7">
                <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-[#0b5fff] to-[#0a1020]" />
                <h3 className="mt-5 text-[15px] font-semibold tracking-[-0.01em]">{item.title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="process" className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="max-w-2xl text-[clamp(24px,3.2vw,34px)] font-semibold tracking-[-0.02em]">
          How engagement works
        </h2>
        <div className="mt-10 grid gap-8 sm:grid-cols-3">
          {PROCESS.map((step) => (
            <div key={step.n}>
              <span className="text-[11px] font-semibold tracking-[0.14em] text-[#0b5fff]">{step.n}</span>
              <h3 className="mt-2 text-[16px] font-semibold tracking-[-0.01em]">{step.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="standards" className="border-t border-slate-200/80 bg-[#0a1020] text-white">
        <div className="mx-auto grid max-w-6xl gap-12 px-6 py-20 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#7ea8ff]">Standards</p>
            <h2 className="mt-3 text-[clamp(24px,3.2vw,34px)] font-semibold leading-tight tracking-[-0.02em]">
              Verification is the product, not a formality
            </h2>
            <p className="mt-4 max-w-sm text-[13.5px] leading-relaxed text-slate-300">
              Tasks are not public. Access is granted to contributors whose credentials have been checked, because
              the work is delivered under client quality agreements.
            </p>
          </div>
          <div className="space-y-px overflow-hidden rounded-2xl bg-white/10">
            {STANDARDS.map(([title, body]) => (
              <div key={title} className="bg-[#0a1020] p-6">
                <p className="text-[14px] font-medium">{title}</p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-400">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20 text-center">
        <h2 className="text-[clamp(22px,3vw,32px)] font-semibold tracking-[-0.02em]">Apply for portal access</h2>
        <p className="mx-auto mt-3 max-w-md text-[13.5px] leading-relaxed text-slate-600">
          Accounts are reviewed individually. Certification is verified at onboarding, not claimed.
        </p>
        <a href="/signup" className="mt-7 inline-block rounded-full bg-[#0b5fff] px-7 py-3.5 text-[14px] font-medium text-white transition hover:bg-[#0a54e0]">
          Access Portal
        </a>
      </section>

      <footer className="border-t border-slate-200/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-10 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span className="font-medium text-slate-700">gamdir</span>
          <span>Enterprise AI data operations. Access by verification.</span>
        </div>
      </footer>
    </main>
  );
}
