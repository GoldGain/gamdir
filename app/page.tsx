const STATS = [
  { value: "128", label: "Tasks posted this week" },
  { value: "$6.40", label: "Average task rate" },
  { value: "4", label: "Work categories" },
  { value: "Weekly", label: "Payout cycle" },
];

const CATEGORIES = [
  { name: "Data Annotation", body: "Bounding boxes, entity tagging, transcription and segmentation for model training.", rate: "from $2.50" },
  { name: "Prompt Engineering", body: "Designing, stress-testing and red-teaming instructions for production language models.", rate: "from $7.50" },
  { name: "RLHF", body: "Ranking and reviewing model responses against a written rubric.", rate: "from $5.00" },
  { name: "Code Evaluation", body: "Auditing model-written code for correctness, safety and edge cases.", rate: "from $10.00" },
];

const PREVIEW = [
  { category: "Data Annotation", title: "Bounding box 120 vehicle frames", pay: "$2.50", tier: 1 },
  { category: "RLHF", title: "Rank four answers on a medical question", pay: "$5.00", tier: 2 },
  { category: "Prompt Engineering", title: "Red-team a support prompt", pay: "$7.50", tier: 2 },
  { category: "Code Evaluation", title: "Audit a Python upload handler", pay: "$10.00", tier: 3 },
];

const STEPS = [
  { n: "01", title: "Create an account", body: "Email and password. No phone number, no card, no resume." },
  { n: "02", title: "See the board", body: "Every open task, with its tier and its rate, visible immediately." },
  { n: "03", title: "Verify your tier", body: "Submit a certificate ID. It is checked against the issuing registry." },
  { n: "04", title: "Work and withdraw", body: "Approved submissions credit your balance. Payouts run weekly in USD." },
];

const FAQ = [
  { q: "Do I need a certification to join?", a: "No. You can create an account and browse the entire board. Certification is required only to accept a task, because every task is delivered to a paying client under a quality agreement." },
  { q: "How is my certificate checked?", a: "You enter the certificate ID and we call the issuing registry over a secure server-to-server request. If the registry confirms it, your tier unlocks immediately." },
  { q: "When do I get paid?", a: "When a submission is approved, the amount is credited to your balance. Payouts are processed weekly in USD." },
  { q: "What happens if my work is rejected?", a: "You will see the reviewer note on the submission. Rejected work is not paid, and repeated rejections pause your queue access." },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-white text-[#0b1220]">
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <span className="text-[16px] font-semibold tracking-tight">
            gam<span className="text-[#0b5fff]">dir</span>
          </span>
          <nav className="flex items-center gap-6 text-[13px] text-slate-600">
            <a href="#work" className="hidden hover:text-slate-900 sm:inline">Work</a>
            <a href="#how" className="hidden hover:text-slate-900 sm:inline">How it works</a>
            <a href="#faq" className="hidden hover:text-slate-900 sm:inline">FAQ</a>
            <a href="/login" className="hover:text-slate-900">Sign in</a>
            <a href="/signup" className="rounded-full bg-[#0b5fff] px-4 py-2 text-[13px] font-medium text-white shadow-sm shadow-blue-200 transition hover:bg-[#0a54e0]">
              Apply to join
            </a>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="gd-orb pointer-events-none absolute -left-32 -top-24 h-[26rem] w-[26rem] rounded-full bg-[#0b5fff]/20 blur-[110px]" />
        <div className="gd-orb pointer-events-none absolute -right-24 top-10 h-[30rem] w-[30rem] rounded-full bg-[#00c2a8]/25 blur-[120px]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#0b5fff]/40 to-transparent" />

        <div className="relative mx-auto grid max-w-6xl gap-14 px-5 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-28">
          <div>
            <span className="gd-ring inline-flex items-center gap-2 rounded-full border border-[#0b5fff]/25 bg-white px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[#0b5fff]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00c2a8]" />
              Onboarding AI trainers now
            </span>

            <h1 className="mt-6 text-[clamp(36px,6vw,68px)] font-semibold leading-[1.02] tracking-[-0.02em]">
              Join the top 1% of
              <br />
              AI trainers.
              <br />
              <span className="bg-gradient-to-r from-[#0b5fff] via-[#0084ff] to-[#00c2a8] bg-clip-text text-transparent">
                Get paid in USD.
              </span>
            </h1>

            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-slate-600">
              Gamdir is a task marketplace for AI training work. Annotation, prompt engineering and RLHF review,
              assigned by verified tier and paid per approved submission.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href="/signup" className="rounded-full bg-[#0b5fff] px-6 py-3.5 text-[14px] font-medium text-white shadow-lg shadow-blue-200/70 transition hover:bg-[#0a54e0]">
                Apply to join
              </a>
              <a href="#work" className="rounded-full border border-slate-300 px-6 py-3.5 text-[14px] font-medium text-slate-700 transition hover:border-slate-400">
                See open work
              </a>
            </div>

            <p className="mt-4 text-[12px] text-slate-500">
              Free to join. Certification is checked only when you accept a task.
            </p>
          </div>

          <div className="relative">
            <div className="gd-float absolute -left-2 top-2 z-10 w-[16rem] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl shadow-slate-200/70">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-slate-600">RLHF</span>
                <span className="text-[13px] font-semibold">$5.00</span>
              </div>
              <p className="mt-2 text-[12.5px] font-medium leading-snug">Rank four answers on a medical question</p>
              <div className="mt-3 flex items-center gap-2 text-[10px] text-slate-500">
                <span className="rounded-full bg-slate-900 px-2 py-0.5 text-white">Tier 2</span>
                <span>Approx. 12 min</span>
              </div>
            </div>

            <div className="ml-auto w-[17rem] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-blue-100">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-[#00c2a8]/12 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-[#04786b]">Code evaluation</span>
                <span className="text-[15px] font-semibold">$10.00</span>
              </div>
              <p className="mt-2 text-[13.5px] font-medium leading-snug">Audit a Python upload handler for vulnerabilities</p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-600">
                Report each issue with line number, severity and a corrected snippet.
              </p>
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#0b5fff] to-[#00c2a8]" />
              </div>
              <div className="mt-3 flex items-center justify-between text-[10.5px] text-slate-500">
                <span>Tier 3</span>
                <span>Client deadline: 48h</span>
              </div>
            </div>

            <div className="gd-float mt-4 ml-10 w-[13rem] rounded-2xl border border-slate-200 bg-white p-4 shadow-lg" style={{ animationDelay: "1.4s" }}>
              <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">Paid this week</p>
              <p className="mt-1 text-[22px] font-semibold">$4,182.50</p>
              <p className="mt-1 text-[10.5px] text-[#04786b]">Across 312 approved submissions</p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200/70 bg-slate-50/70 py-4">
        <div className="mx-auto flex max-w-6xl overflow-hidden px-5">
          <div className="gd-marquee flex min-w-max items-center gap-10 text-[12px] uppercase tracking-[0.18em] text-slate-500">
            {[...Array(2)].map((_, repeat) => (
              <div key={repeat} className="flex items-center gap-10">
                {["Bounding boxes", "Entity tagging", "RLHF ranking", "Prompt red-teaming", "Audio transcription", "Code audit", "Hallucination review", "LiDAR cuboids"].map((item) => (
                  <span key={item} className="flex items-center gap-3">
                    <span className="h-1 w-1 rounded-full bg-[#0b5fff]" />
                    {item}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-14">
        <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {STATS.map((stat) => (
            <div key={stat.label}>
              <dd className="text-[clamp(24px,3vw,34px)] font-semibold tracking-tight">{stat.value}</dd>
              <dt className="mt-1 text-[11px] uppercase tracking-[0.12em] text-slate-500">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      <section id="work" className="border-t border-slate-200/70 bg-slate-50/50">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#0b5fff]">The board</p>
              <h2 className="mt-2 text-[clamp(26px,3.6vw,40px)] font-semibold tracking-tight">Work available now</h2>
            </div>
            <a href="/signup" className="text-[13px] font-medium text-[#0b5fff] hover:underline">Create an account to browse →</a>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PREVIEW.map((task) => (
              <div key={task.title} className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-[#0b5fff]/40 hover:shadow-lg hover:shadow-blue-50">
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-slate-600">{task.category}</span>
                  <span className="text-[14px] font-semibold">{task.pay}</span>
                </div>
                <p className="mt-3 flex-1 text-[13px] font-medium leading-snug">{task.title}</p>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[10.5px] text-slate-500">
                  <span>Tier {task.tier}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-white">Locked</span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CATEGORIES.map((category) => (
              <div key={category.name} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#0b5fff] to-[#00c2a8]" />
                <h3 className="mt-4 text-[14px] font-semibold">{category.name}</h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">{category.body}</p>
                <p className="mt-3 text-[11.5px] font-medium text-[#04786b]">{category.rate}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-5 py-20">
        <p className="text-[11px] uppercase tracking-[0.2em] text-[#0b5fff]">How it works</p>
        <h2 className="mt-2 max-w-2xl text-[clamp(26px,3.6vw,40px)] font-semibold tracking-tight">
          Four steps from signup to your first payout
        </h2>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step) => (
            <div key={step.n} className="relative rounded-2xl border border-slate-200 bg-white p-6">
              <span className="text-[11px] font-semibold text-[#00c2a8]">{step.n}</span>
              <h3 className="mt-2 text-[15px] font-medium">{step.title}</h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-600">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200/70 bg-slate-50/50">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#0b5fff]">Quality</p>
            <h2 className="mt-2 text-[clamp(26px,3.6vw,38px)] font-semibold tracking-tight">
              Every submission is reviewed before it is paid
            </h2>
            <p className="mt-4 max-w-md text-[13.5px] leading-relaxed text-slate-600">
              Tasks are delivered to clients under quality agreements. That is why tiers exist, why certification is
              checked, and why rejected work is not paid.
            </p>
          </div>
          <div className="space-y-3">
            {[
              ["Certification is verified, not claimed", "We call the issuing registry on every submission and store the result."],
              ["Tier gates are real", "Tier 1 work is open to verified beginners. Tier 3 work goes to reviewers with a track record."],
              ["Reviewer notes on every rejection", "You always see why work was rejected, so the next submission is better."],
            ].map(([title, body]) => (
              <div key={title} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-[13.5px] font-medium">{title}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl px-5 py-20">
        <h2 className="text-[clamp(24px,3.2vw,34px)] font-semibold tracking-tight">Questions, answered plainly</h2>
        <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
          {FAQ.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="flex cursor-pointer items-center justify-between text-[14px] font-medium">
                {item.q}
                <span className="text-slate-400 transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-[12.5px] leading-relaxed text-slate-600">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b5fff] via-[#0a7bff] to-[#00c2a8] px-8 py-14 text-center text-white">
          <div className="pointer-events-none absolute -left-10 -top-10 h-48 w-48 rounded-full bg-white/15 blur-2xl" />
          <h2 className="relative text-[clamp(24px,3.4vw,38px)] font-semibold tracking-tight">
            Start with the board. Decide about certification later.
          </h2>
          <p className="relative mx-auto mt-3 max-w-lg text-[13.5px] leading-relaxed text-white/85">
            Create an account, browse every open task and its rate, and verify only when you are ready to accept work.
          </p>
          <a href="/signup" className="relative mt-6 inline-block rounded-full bg-white px-6 py-3 text-[14px] font-semibold text-[#0b5fff]">
            Apply to join
          </a>
        </div>
      </section>

      <footer className="border-t border-slate-200/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-10 text-[12px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span className="font-medium text-slate-700">gamdir</span>
          <span>AI training work for verified professionals. Paid per approved task, in USD.</span>
        </div>
      </footer>
    </main>
  );
}
