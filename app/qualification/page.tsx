import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contributor qualification and assessment",
  description: "Understand Gamdir's six-step qualification: AI voice interview, admin review, document review and a ten-question written assessment.",
  alternates: { canonical: "/qualification" },
  openGraph: { title: "Gamdir contributor qualification", description: "AI voice interview, document review, written assessment and task access.", url: `${SITE_URL}/qualification`, type: "article" },
};

export default function QualificationPage() {
  return (
    <PublicPageFrame eyebrow="Contributor qualification" title="A clear standard. An immediate result." lead="Every contributor follows the same free, sequential process. The AI voice interview comes first, an administrator reviews it, documents and the written assessment follow, and task access unlocks only after all three are approved.">
      <section className="grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.04] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#8de7d9]">Step 01 · AI voice interview</p><h2 className="mt-3 text-lg font-semibold text-white">Five spoken questions</h2><p className="mt-3 text-sm leading-7 text-slate-300">Immediately after login, complete a roughly five-minute spoken interview. An AI interviewer asks five questions; your answers are transcribed and evaluated and saved with the recording for human review.</p></article>
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 02 · admin interview review</p><h2 className="mt-3 text-lg font-semibold text-white">A human listens</h2><p className="mt-3 text-sm leading-7 text-slate-400">The next steps stay locked while an administrator reviews your transcript, evaluation score and audio. If approved, document upload unlocks; if not, you can retake the interview.</p></article>
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Step 03 · document upload</p><h2 className="mt-3 text-lg font-semibold text-white">Submit your documents</h2><p className="mt-3 text-sm leading-7 text-slate-400">After interview approval, provide your certificate provider and ID, certificate PDF or image, and resume PDF. A Certalyx registry check does not replace administrator review.</p></article>
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 04 · admin document review</p><h2 className="mt-3 text-lg font-semibold text-white">Documents verified</h2><p className="mt-3 text-sm leading-7 text-slate-400">An administrator checks your certificate and resume, including the identity match. The written assessment unlocks only after your documents are approved.</p></article>
        <article className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.05] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 05 · written assessment</p><h2 className="mt-3 text-lg font-semibold text-white">Ten applied scenarios</h2><p className="mt-3 text-sm leading-7 text-slate-300">Answer ten multiple-choice questions about AI annotation. Questions are synthetic training scenarios, not client tasks. A score of 8/10 or higher is automatically approved; below 8/10 shows Failed and starts a 24-hour retake cooldown.</p></article>
        <article className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.05] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Step 06 · task access</p><h2 className="mt-3 text-lg font-semibold text-white">Fully unlocked</h2><p className="mt-3 text-sm leading-7 text-slate-300">With the interview approved, documents approved and the written assessment passed, eligible task details and your work queue unlock. Availability, assignment, hours and earnings remain separate.</p></article>
      </section>
      <section className="rounded-2xl border border-white/10 p-5 sm:p-7"><h2 className="text-lg font-semibold text-white">What happens after an assessment?</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-slate-300"><li>A score of 8/10 or higher is automatically approved. Because the interview and documents are already approved at this stage, task access unlocks immediately.</li><li>A score below 8/10 shows a Failed result and starts a 24-hour retake cooldown.</li><li>Administrators review the voice interview transcript, evaluation and audio, then certificate and resume documents. Written assessment scores are graded automatically.</li><li>Qualification allows access to eligible task details; work availability, assignment, hours, and earnings are separate.</li></ol></section>
      <aside className="rounded-2xl border border-[#26d6c2]/20 bg-[#26d6c2]/[.04] p-5"><h2 className="font-semibold text-white">Eligible AI training tasks</h2><p className="mt-2 text-sm leading-7 text-slate-300">Qualification alone does not guarantee a particular task assignment or earnings. Review each task's eligibility and terms.</p></aside>
      <p>Read the <Link href="/annotation-quality" className="text-[#91bdff] underline underline-offset-4">annotation principles</Link> or the full <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">process and work-status guide</Link>.</p>
    </PublicPageFrame>
  );
}
