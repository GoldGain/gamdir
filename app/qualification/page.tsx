import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contributor qualification and assessment",
  description: "Understand Gamdir's free certificate-review and randomized annotation-assessment routes, including the pass mark and admin review.",
  alternates: { canonical: "/qualification" },
  openGraph: { title: "Gamdir contributor qualification", description: "Free qualification routes, assessment standards, and review stages.", url: `${SITE_URL}/qualification`, type: "article" },
};

export default function QualificationPage() {
  return (
    <PublicPageFrame eyebrow="Contributor qualification" title="A score is evidence. Approval is a decision." lead="Gamdir uses qualification to control access to its contributor board. The process is free; it is not an accredited professional certificate and does not promise work or income.">
      <section className="grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#26d6c2]">Route 01 · certificate</p><h2 className="mt-3 text-lg font-semibold text-white">Issuer check plus holder review</h2><p className="mt-3 text-sm leading-7 text-slate-400">A certificate ID can be checked with Certalyx when that registry is available. Other issuers require manual verification. A valid registry entry alone does not prove the credential belongs to the applicant; an authorized reviewer must verify the issuer and holder match.</p></article>
        <article className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.05] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">Route 02 · assessment</p><h2 className="mt-3 text-lg font-semibold text-white">Ten randomized applied scenarios</h2><p className="mt-3 text-sm leading-7 text-slate-300">Each attempt draws ten questions across ten annotation disciplines from a larger bank. The 9/10 threshold is required for a pass; the answer key stays server-side. The prompts are synthetic training scenarios, not client tasks.</p></article>
      </section>
      <section className="rounded-2xl border border-white/10 p-5 sm:p-7"><h2 className="text-lg font-semibold text-white">What happens after an assessment?</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-slate-300"><li>A score below 9/10 is a failed attempt and starts a 24-hour retake lockout.</li><li>A score of 9/10 or higher is queued for administrator review. It does not unlock the board automatically.</li><li>An authorized administrator reviews the recorded prompts and responses, then approves or rejects the attempt with an audit note.</li><li>Only an approved assessment changes the contributor's qualification status. Work availability remains a separate question.</li></ol></section>
      <aside className="rounded-2xl border border-amber-200/20 bg-amber-200/[.05] p-5"><h2 className="font-semibold text-amber-50">No shortcut, no guarantee</h2><p className="mt-2 text-sm leading-7 text-amber-50/70">A pass or a reviewed certificate is an access qualification only. The current board contains sample practice briefs; it does not currently have live paid client tasks.</p></aside>
      <p>Read the <Link href="/annotation-quality" className="text-[#91bdff] underline underline-offset-4">annotation principles</Link> or the full <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">process and work-status guide</Link>.</p>
    </PublicPageFrame>
  );
}
