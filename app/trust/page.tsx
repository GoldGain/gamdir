import type { Metadata } from "next";
import Link from "next/link";
import { CurrentAvailability } from "@/components/current-availability";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Trust and transparency",
  description: "See what Gamdir verifies, what it does not promise, and why sample briefs and testimonials are clearly distinguished from real work and feedback.",
  alternates: { canonical: "/trust" },
  openGraph: { title: "Trust and transparency at Gamdir", description: "Clear qualification, task-status, and review disclosures.", url: `${SITE_URL}/trust`, type: "article" },
};

const facts = [
  ["No access fees or referrals", "Creating an account, taking the assessment, and viewing the sample catalog are free. Gamdir has no referral reward or invite-based earning scheme."],
  ["Certificate review is more than an ID", "Registry status and applicant identity are separate checks. A certificate stays pending until an authorized administrator independently verifies the issuer and holder match."],
  ["A passing assessment waits for a person", "After document approval, a score of at least 8/10 is queued for admin review; it does not automatically unlock tasks. Failed attempts have a 24-hour cooldown."],
  ["No fabricated reviews or ratings", "This site does not publish invented testimonials, star scores, client logos, or endorsement claims. Genuine public feedback may be added only with permission and a verifiable source."],
];

export default function TrustPage() {
  return (
    <PublicPageFrame eyebrow="Trust & transparency" title="Trust is built with verifiable facts." lead="Gamdir does not ask visitors to infer legitimacy from invented numbers, borrowed endorsements, or promises of earnings. Here is what the current product actually does.">
      <CurrentAvailability />
      <div className="space-y-3">{facts.map(([title, text], index) => <section key={title} className="grid gap-3 rounded-2xl border border-white/10 bg-[#101b2b] p-5 sm:grid-cols-[36px_1fr] sm:p-6"><span className="font-mono text-xs text-[#26d6c2]">0{index + 1}</span><div><h2 className="text-sm font-semibold text-white">{title}</h2><p className="mt-2 text-sm leading-7 text-slate-400">{text}</p></div></section>)}</div>
      <p>No payment processor or live task-submission flow is connected. No legal-entity details, public support contact, or genuine worker testimonials have been provided for publication.</p>
      <section className="rounded-2xl border border-[#4f8cff]/20 bg-[#4f8cff]/[.05] p-5"><h2 className="text-base font-semibold text-white">A note about search and AI answers</h2><p className="mt-3 text-sm leading-7 text-slate-300">Public pages are available to search crawlers, including OpenAI's search crawler. No site owner can guarantee that Google or an AI system will index, recommend, cite, or certify a company as legitimate. Visitors should evaluate the disclosed evidence and current operating status themselves.</p></section>
      <p>See <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">how the process works</Link> or read the <Link href="/qualification" className="text-[#91bdff] underline underline-offset-4">qualification rules</Link>.</p>
    </PublicPageFrame>
  );
}
