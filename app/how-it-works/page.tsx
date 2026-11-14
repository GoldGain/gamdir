import type { Metadata } from "next";
import Link from "next/link";
import { CurrentAvailability } from "@/components/current-availability";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "How contributor qualification works",
  description: "Learn how Gamdir handles free qualification, certificate review, assessment approval, and sample-versus-live task status.",
  alternates: { canonical: "/how-it-works" },
  openGraph: { title: "How Gamdir works", description: "A transparent guide to contributor qualification and task availability.", url: `${SITE_URL}/how-it-works`, type: "article" },
};

export default function HowItWorksPage() {
  return (
    <PublicPageFrame eyebrow="How it works" title="A clear path to contributor access." lead="Qualification is a quality gate—not a job offer. Gamdir does not charge workers to apply, take the assessment, or review sample briefs.">
      <section className="grid gap-4 md:grid-cols-3">{[["01 · Create an account", "Registration is free. It starts a qualification profile; it does not claim that paid work is available."], ["02 · Verify or demonstrate", "Submit an annotation certificate for issuer and holder review, or take the randomized ten-task assessment. Passing assessment scores still wait for admin review."], ["03 · Check the board", "Approved contributors can access the board. A sample brief is practice material. Only a separately verified live listing can be treated as client work."]].map(([heading, copy]) => <article key={heading} className="rounded-2xl border border-white/10 bg-[#101b2b] p-5"><h2 className="text-sm font-semibold text-white">{heading}</h2><p className="mt-3 text-xs leading-6 text-slate-400">{copy}</p></article>)}</section>
      <CurrentAvailability />
      <section><h2 className="text-xl font-semibold text-white">What qualification does—and does not—mean</h2><p>Qualification records that a certificate was reviewed or that an assessment attempt was approved. It does not guarantee work, selection for a client assignment, hours, earnings, or a payout date.</p><p>Certificates are not approved from an ID alone. Registry status and holder identity are separate checks; authorized review is required. See the <Link className="text-[#91bdff] underline underline-offset-4" href="/qualification">qualification details</Link> and <Link className="text-[#91bdff] underline underline-offset-4" href="/trust">trust and transparency notes</Link>.</p><p>Country options are not inferred from a worker's residence or from a sample. They will be shown only when an actual listing states a verified eligible-country set.</p></section>
      <div className="flex flex-wrap gap-3"><Link href="/signup" className="rounded-full bg-[#4f8cff] px-5 py-3 text-xs font-semibold text-[#07101a] hover:bg-[#78aaff]">Create a free account</Link><Link href="/annotation-quality" className="rounded-full border border-white/15 px-5 py-3 text-xs text-white hover:border-[#4f8cff]">Read annotation principles</Link></div>
    </PublicPageFrame>
  );
}
