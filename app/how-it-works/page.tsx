import type { Metadata } from "next";
import Link from "next/link";
import { CurrentAvailability } from "@/components/current-availability";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "How contributor qualification works",
  description: "Learn how Gamdir handles document review, automatic assessment approval, the AI voice interview and AI training-task access.",
  alternates: { canonical: "/how-it-works" },
  openGraph: { title: "How Gamdir works", description: "A transparent guide to contributor qualification and task availability.", url: `${SITE_URL}/how-it-works`, type: "article" },
};

export default function HowItWorksPage() {
  return (
    <PublicPageFrame eyebrow="How it works" title="A clear path to AI training tasks." lead="Gamdir contributors help generate high-quality data for AI models. Complete qualification, then explore eligible training briefs.">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[["01 · Create an account", "Registration is free and starts your contributor qualification profile."], ["02 · Submit documents", "Submit your certificate, certificate ID and resume for administrator review."], ["03 · Complete the assessment", "After document approval, take the ten-question assessment. Scores of 8/10 or higher are automatically approved and take you straight to the AI voice interview; lower scores show Failed and start a 24-hour cooldown."], ["04 · Voice interview", "Answer five spoken questions with an AI interviewer, then an administrator reviews your transcript, evaluation and audio. Approval unlocks eligible task details."]].map(([heading, copy]) => <article key={heading} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><h2 className="text-sm font-semibold text-white">{heading}</h2><p className="mt-3 text-xs leading-6 text-slate-400">{copy}</p></article>)}</section>
      <CurrentAvailability />
      <section><h2 className="text-xl font-semibold text-white">What qualification does—and does not—mean</h2><p>Qualification requires administrator-approved documents, an automatically approved assessment pass and an administrator-approved AI voice interview. It unlocks access to eligible task details but does not guarantee a particular assignment, hours, earnings, or a payout date.</p><p>Certificates are not approved from an ID alone. Registry status and holder identity are separate checks; authorized administrator review is required. See the <Link className="text-[#91bdff] underline underline-offset-4" href="/qualification">qualification details</Link> and <Link className="text-[#91bdff] underline underline-offset-4" href="/trust">trust and transparency notes</Link>.</p><p>Task-specific country eligibility and terms are shown with each applicable brief.</p></section>
      <div className="flex flex-wrap gap-3"><Link href="/signup" className="rounded-full bg-[#4f8cff] px-5 py-3 text-xs font-semibold text-[#07101a] hover:bg-[#78aaff]">Create a free account</Link><Link href="/annotation-quality" className="rounded-full border border-white/15 px-5 py-3 text-xs text-white hover:border-[#4f8cff]">Read annotation principles</Link></div>
    </PublicPageFrame>
  );
}
