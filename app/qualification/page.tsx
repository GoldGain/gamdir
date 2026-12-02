import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contributor qualification and assessment",
  description: "Understand Gamdir's document review and automatically graded ten-question assessment.",
  alternates: { canonical: "/qualification" },
  openGraph: { title: "Gamdir contributor qualification", description: "Document approval, assessment standards, and task access.", url: `${SITE_URL}/qualification`, type: "article" },
};

export default function QualificationPage() {
  return (
    <PublicPageFrame eyebrow="Contributor qualification" title="A clear standard. An immediate result." lead="Qualified contributors can access eligible AI training briefs after their documents are approved and they pass the assessment. Every contributor follows the same free, sequential process.">
      <section className="grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Step 01 · document review</p><h2 className="mt-3 text-lg font-semibold text-white">Submit your documents</h2><p className="mt-3 text-sm leading-7 text-slate-400">Provide your certificate provider and ID, certificate, and resume. An administrator must approve your documents before the assessment unlocks. A Certalyx registry check does not replace that review.</p></article>
        <article className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.05] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 02 · assessment</p><h2 className="mt-3 text-lg font-semibold text-white">Ten applied scenarios</h2><p className="mt-3 text-sm leading-7 text-slate-300">After document approval, answer ten multiple-choice questions about AI annotation. Questions are synthetic training scenarios, not client tasks.</p></article>
      </section>
      <section className="rounded-2xl border border-white/10 p-5 sm:p-7"><h2 className="text-lg font-semibold text-white">What happens after an assessment?</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-slate-300"><li>A score of 8/10 or higher is automatically approved and unlocks eligible tasks immediately, once your documents are approved.</li><li>A score below 8/10 shows a Failed result and starts a 24-hour retake cooldown.</li><li>Administrators continue to review certificate and resume documents. They do not review assessment scores.</li><li>Qualification allows access to eligible task details; work availability, assignment, hours, and earnings are separate.</li></ol></section>
      <aside className="rounded-2xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.04] p-5"><h2 className="font-semibold text-white">Eligible AI training tasks</h2><p className="mt-2 text-sm leading-7 text-slate-300">Qualification alone does not guarantee a particular task assignment or earnings. Review each task's eligibility and terms.</p></aside>
      <p>Read the <Link href="/annotation-quality" className="text-[#91bdff] underline underline-offset-4">annotation principles</Link> or the full <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">process and work-status guide</Link>.</p>
    </PublicPageFrame>
  );
}
