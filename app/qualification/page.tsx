import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contributor qualification and assessment",
  description: "Understand Gamdir's document review, ten-question assessment and administrator approval process.",
  alternates: { canonical: "/qualification" },
  openGraph: { title: "Gamdir contributor qualification", description: "Document review, assessment standards, and approval stages.", url: `${SITE_URL}/qualification`, type: "article" },
};

export default function QualificationPage() {
  return (
    <PublicPageFrame eyebrow="Contributor qualification" title="A score is evidence. Approval is a decision." lead="Browse the practice marketplace after signing in. To qualify, every contributor follows the same free, sequential review process; qualification does not promise work or income.">
      <section className="grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Step 01 · document review</p><h2 className="mt-3 text-lg font-semibold text-white">Submit your documents</h2><p className="mt-3 text-sm leading-7 text-slate-400">Choose your certificate provider and provide your certificate ID, certificate and resume. An administrator must approve your documents before the assessment unlocks. A Certalyx registry check does not replace that review.</p></article>
        <article className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.05] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 02 · assessment</p><h2 className="mt-3 text-lg font-semibold text-white">Ten applied scenarios</h2><p className="mt-3 text-sm leading-7 text-slate-300">After document approval, answer ten multiple-choice questions about AI annotation. A score of at least 8/10 is needed to pass. Questions are synthetic training scenarios, not client tasks.</p></article>
      </section>
      <section className="rounded-2xl border border-white/10 p-5 sm:p-7"><h2 className="text-lg font-semibold text-white">What happens after an assessment?</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-slate-300"><li>A score below 8/10 is a failed attempt and starts a 24-hour retake lockout.</li><li>A score of 8/10 or higher is queued for administrator review. It does not automatically unlock tasks.</li><li>An administrator reviews the score and responses and decides whether to approve or reject the attempt.</li><li>Document approval and a manually approved assessment are both required for qualification. Work availability remains a separate question.</li></ol></section>
      <aside className="rounded-2xl border border-amber-200/20 bg-amber-200/[.05] p-5"><h2 className="font-semibold text-amber-50">No shortcut, no guarantee</h2><p className="mt-2 text-sm leading-7 text-amber-50/70">The current marketplace contains unpaid practice briefs; no live paid client tasks are currently available.</p></aside>
      <p>Read the <Link href="/annotation-quality" className="text-[#91bdff] underline underline-offset-4">annotation principles</Link> or the full <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">process and work-status guide</Link>.</p>
    </PublicPageFrame>
  );
}
