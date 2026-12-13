import type { Metadata } from "next";
import Link from "next/link";
import { PublicPageFrame } from "@/components/public-page-frame";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Annotation quality principles",
  description: "Practical annotation principles for boundaries, exact spans, uncertainty, speaker attribution, safety labels, and evidence-grounded evaluation.",
  alternates: { canonical: "/annotation-quality" },
  openGraph: { title: "Annotation quality principles", description: "A practical guide to precise, evidence-led annotation decisions.", url: `${SITE_URL}/annotation-quality`, type: "article" },
};

const sections = [
  { title: "Draw the visible object—not its shadow", text: "For a box annotation, include the visible object extent according to the task schema. Keep truncation (the image frame cuts an object) distinct from occlusion (another object blocks it). A shadow, reflection, or neighboring object is not part of the target unless the brief says otherwise." },
  { title: "Preserve exact text boundaries", text: "Transcribe what is shown, including case, punctuation, and confusable characters when the schema asks for literal text. Do not silently normalize a code or serial number. If the source is genuinely unreadable, use the task's uncertainty convention rather than guessing." },
  { title: "Keep scope, subject, and time separate", text: "A negated, suspected, historical, or family-history mention is not automatically a current fact about the speaker or patient. Record the stated subject and temporality; do not convert an order into proof of administration." },
  { title: "Label what the evidence supports", text: "In response evaluation, distinguish a supported statement from a plausible inference. ‘Up to’ is not a universal guarantee, a small pilot is not proof about everyone, and a reported symptom is not a confirmed diagnosis unless the source establishes it." },
  { title: "Keep overlapping speakers distinct", text: "When voices overlap, preserve both attributable utterances and their timing. If identity is genuinely unresolved, use the task's unknown-speaker label rather than assigning a voice based on topic or frequency." },
];

export default function AnnotationQualityPage() {
  return (
    <PublicPageFrame eyebrow="Annotation quality" title="Precision lives in the hard cases." lead="Useful annotation is consistent about boundaries, uncertainty, scope, and evidence. The examples below are general training principles, not client-specific instructions or a substitute for a future task's schema.">
      <div className="space-y-4">
        {sections.map((section, index) => <section key={section.title} className="grid gap-3 rounded-2xl border border-white/10 bg-[#101b2b] p-5 sm:grid-cols-[50px_1fr] sm:p-7"><span className="font-mono text-xs text-[#26d6c2]">0{index + 1}</span><div><h2 className="text-base font-semibold text-white">{section.title}</h2><p className="mt-3 text-sm leading-7 text-slate-400">{section.text}</p></div></section>)}
      </div>
      <aside className="rounded-2xl border border-[#4f8cff]/25 bg-[#4f8cff]/[.06] p-5"><h2 className="font-semibold text-white">Qualification scenarios are reviewed</h2><p className="mt-2 text-sm leading-7 text-slate-300">Gamdir's assessment scenarios are authored and reviewed by our research team to measure annotation judgment. Follow the task brief and annotation schema precisely; those requirements take precedence over generic examples.</p></aside>
      <p>Learn <Link href="/qualification" className="text-[#91bdff] underline underline-offset-4">how the assessment is reviewed</Link> or see the <Link href="/how-it-works" className="text-[#91bdff] underline underline-offset-4">current task-status disclosure</Link>.</p>
    </PublicPageFrame>
  );
}
