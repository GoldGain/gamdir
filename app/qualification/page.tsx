import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contributor qualification",
  description: "Understand Gamdir's four-step contributor qualification: voice interview, document upload, administrator review and task access.",
  alternates: { canonical: "/qualification" },
  openGraph: { title: "Gamdir contributor qualification", description: "Voice interview, document review and task access.", url: `${SITE_URL}/qualification`, type: "article" },
};

const stages = [
  ["Step 01 · voice interview", "AI Voice Interview", "Immediately after signup, complete the spoken interview. A score of 80/100 (80%) or higher passes automatically. Below 80/100 (80%), the interview stays pending administrator review. Automatic or manual approval unlocks document upload."],
  ["Step 02 · document upload", "Certificate & Resume", "Upload your Certificate and Resume after automatic or manual interview approval. Both files are stored privately for review."],
  ["Step 03 · admin review", "Documents Verified", "An administrator checks your certificate, resume and identity match. You wait for this manual decision."],
  ["Step 04 · task access", "Paid Task Access", "Once your documents are approved, eligible paid research tasks and your work queue unlock."],
];

export default function QualificationPage() {
  return <PublicPageFrame eyebrow="Contributor qualification" title="A clear standard. A transparent review process." lead="Every contributor follows the same four-step process: receive automatic or manual AI voice interview approval, submit your Certificate and Resume, wait for administrator document approval, then access eligible paid tasks.">
    <section className="grid gap-4 sm:grid-cols-2">{stages.map(([eyebrow, title, copy]) => <article key={title} className="rounded-2xl border border-white/10 bg-[#101b2b] p-6"><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#7eb6ff]">{eyebrow}</p><h2 className="mt-3 text-lg font-semibold text-white">{title}</h2><p className="mt-3 text-sm leading-7 text-slate-400">{copy}</p></article>)}</section>
    <section className="rounded-2xl border border-white/10 p-5 sm:p-7"><h2 className="text-lg font-semibold text-white">What qualification means</h2><p className="mt-4 text-sm leading-7 text-slate-300">Qualification requires interview approval and administrator-approved Certificate and Resume documents, completed in that order. An interview score of 80/100 (80%) or higher passes automatically; lower scores await administrator review. A manual interview pass unlocks the same document upload step as an automatic pass. It unlocks access to eligible task details but does not guarantee a particular assignment, hours, earnings or payout date.</p><p className="mt-4 text-sm leading-7 text-slate-300">Certificates are not approved from an ID alone. Registry status and holder identity are separate checks; authorized administrator review is required. See the <Link className="text-[#91bdff] underline underline-offset-4" href="/trust">trust and transparency notes</Link>.</p></section>
    <div className="flex flex-wrap gap-3"><Link href="/signup" className="rounded-full bg-[#4f8cff] px-5 py-3 text-xs font-semibold text-[#07101a] hover:bg-[#78aaff]">Create a free account</Link><Link href="/how-it-works" className="rounded-full border border-white/15 px-5 py-3 text-xs text-white hover:border-[#4f8cff]">How it works</Link></div>
  </PublicPageFrame>;
}
