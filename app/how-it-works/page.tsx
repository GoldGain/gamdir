import type { Metadata } from "next";
import Link from "next/link";
import { CurrentAvailability } from "@/components/current-availability";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "How contributor qualification works",
  description: "Learn how Gamdir handles the AI voice interview, document review and AI training-task access.",
  alternates: { canonical: "/how-it-works" },
  openGraph: { title: "How Gamdir works", description: "A transparent guide to contributor qualification and task availability.", url: `${SITE_URL}/how-it-works`, type: "article" },
};

export default function HowItWorksPage() {
  return (
    <PublicPageFrame eyebrow="How it works" title="A clear path to AI training tasks." lead="Gamdir contributors help generate high-quality data for AI models. Complete qualification, then explore eligible training briefs.">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[["01 · AI voice interview", "Immediately after login, answer five spoken questions with an AI interviewer. A score of 80/100 (80%) or higher passes automatically. Below 80/100 (80%), wait for administrator review; manual approval unlocks the same document upload step as an automatic pass."], ["02 · Submit documents", "Upload your Certificate and Resume after automatic or manual interview approval."], ["03 · Admin document review", "An administrator checks your certificate, resume and identity match."], ["04 · Task access", "Once your documents are approved, eligible task details and your work queue unlock."]].map(([heading, copy]) => <article key={heading} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><h2 className="text-sm font-semibold text-white">{heading}</h2><p className="mt-3 text-xs leading-6 text-slate-400">{copy}</p></article>)}</section>
      <CurrentAvailability />
      <section><h2 className="text-xl font-semibold text-white">What qualification does—and does not—mean</h2><p>Qualification requires interview approval and administrator-approved documents, completed in that order. An interview score of 80/100 (80%) or higher passes automatically; lower scores stay pending administrator review until an administrator approves or rejects the attempt. It unlocks access to eligible task details but does not guarantee a particular assignment, hours, earnings, or a payout date.</p><p>Certificates are not approved from an ID alone. Registry status and holder identity are separate checks; authorized administrator review is required. See the <Link className="text-[#91bdff] underline underline-offset-4" href="/qualification">qualification details</Link> and <Link className="text-[#91bdff] underline underline-offset-4" href="/trust">trust and transparency notes</Link>.</p><p>Task-specific country eligibility and terms are shown with each applicable brief.</p></section>
      <div className="flex flex-wrap gap-3"><Link href="/signup" className="rounded-full bg-[#4f8cff] px-5 py-3 text-xs font-semibold text-[#07101a] hover:bg-[#78aaff]">Create a free account</Link><Link href="/annotation-quality" className="rounded-full border border-white/15 px-5 py-3 text-xs text-white hover:border-[#4f8cff]">Read annotation principles</Link></div>
    </PublicPageFrame>
  );
}
