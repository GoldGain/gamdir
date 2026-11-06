export default function Home() {
  const stats = [
    { label: "Tasks posted this week", value: "128" },
    { label: "Average task rate", value: "$6.40" },
    { label: "Payout cycle", value: "Weekly" },
  ];

  const categories = [
    { name: "Data Annotation", body: "Image, text and audio labelling for model training." },
    { name: "Prompt Engineering", body: "Designing and stress-testing instructions for language models." },
    { name: "RLHF", body: "Ranking and reviewing model responses against a rubric." },
  ];

  return (
    <main className="min-h-screen bg-white">
      <header className="border-b border-slate-200/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <span className="text-[15px] font-semibold tracking-tight">
            gam<span className="text-[#0b5fff]">dir</span>
          </span>
          <nav className="flex items-center gap-5 text-[13px] text-slate-600">
            <a href="#work" className="hover:text-slate-900">How it works</a>
            <a href="/login" className="hover:text-slate-900">Sign in</a>
            <a
              href="/signup"
              className="rounded-full bg-[#0b5fff] px-4 py-2 text-[13px] font-medium text-white shadow-sm shadow-blue-200 hover:bg-[#0a54e0]"
            >
              Apply to join
            </a>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="gd-orb pointer-events-none absolute -left-24 top-0 h-72 w-72 rounded-full bg-[#0b5fff]/15 blur-[90px]" />
        <div className="gd-orb pointer-events-none absolute -right-16 top-24 h-80 w-80 rounded-full bg-[#00c2a8]/20 blur-[100px]" />

        <div className="relative mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <p className="inline-flex items-center gap-2 rounded-full border border-[#0b5fff]/25 bg-[#0b5fff]/5 px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-[#0b5fff]">
            Now onboarding AI trainers
          </p>

          <h1 className="mt-5 max-w-3xl text-[clamp(34px,6vw,64px)] font-semibold leading-[1.04] tracking-tight">
            Join the top 1% of AI trainers.
            <br />
            <span className="bg-gradient-to-r from-[#0b5fff] via-[#0084ff] to-[#00c2a8] bg-clip-text text-transparent">
              Work with US companies. Get paid in USD.
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-600">
            Gamdir is a task marketplace for AI training work. Annotation, prompt engineering and RLHF
            review, assigned by tier, paid per completed task.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="/signup"
              className="rounded-full bg-[#0b5fff] px-6 py-3 text-[14px] font-medium text-white shadow-lg shadow-blue-200/70 hover:bg-[#0a54e0]"
            >
              Apply to join
            </a>
            <a
              href="/login"
              className="rounded-full border border-slate-300 px-6 py-3 text-[14px] font-medium text-slate-700 hover:border-slate-400"
            >
              Sign in
            </a>
          </div>

          <dl className="mt-14 grid max-w-2xl grid-cols-1 gap-6 sm:grid-cols-3">
            {stats.map((stat) => (
              <div key={stat.label}>
                <dt className="text-[11px] uppercase tracking-[0.16em] text-slate-500">{stat.label}</dt>
                <dd className="mt-1 text-[26px] font-semibold text-slate-900">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="work" className="border-t border-slate-200/70 bg-slate-50/60">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-[clamp(24px,3.4vw,34px)] font-semibold tracking-tight">
            Three kinds of work, one quality bar
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {categories.map((category) => (
              <div key={category.name} className="gd-float rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-[#0b5fff] to-[#00c2a8]" />
                <h3 className="mt-4 text-[16px] font-semibold">{category.name}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{category.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-slate-200/70">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-[clamp(24px,3.4vw,34px)] font-semibold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-4">
            {[
              ["1", "Create an account", "Email and password. No phone number."],
              ["2", "Submit your certification", "Upload your resume and certificate ID for verification."],
              ["3", "Unlock your tier", "Tier 1, 2 or 3 tasks open as you verify."],
              ["4", "Get paid", "Weekly payouts in USD to your balance."],
            ].map(([step, title, body]) => (
              <li key={step}>
                <span className="text-[12px] font-semibold text-[#00c2a8]">STEP {step}</span>
                <p className="mt-1 text-[15px] font-medium">{title}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <footer className="border-t border-slate-200/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-10 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>Gamdir — AI training work for verified professionals.</span>
          <span>Work is assigned by certification tier. Payment in USD.</span>
        </div>
      </footer>
    </main>
  );
}
