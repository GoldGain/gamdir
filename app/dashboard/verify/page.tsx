import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUserId } from "@/lib/session";
import { adminDb } from "@/lib/db";
import { submitVerification } from "./actions";

export const metadata = { title: "Verify access — Gamdir" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ error?: string; submitted?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { data: profile } = await adminDb().from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle();
  if ((profile?.tier_level ?? 0) > 0) redirect("/dashboard");
  const { error, submitted } = await searchParams;

  return (
    <main className="min-h-screen bg-[#080e17] px-5 py-10 text-white sm:py-16">
      <div className="mx-auto max-w-5xl">
        <Link href="/dashboard" className="text-xs text-slate-400 transition hover:text-white">← Contributor area</Link>
        <div className="mt-8 max-w-3xl">
          <p className="text-[11px] uppercase tracking-[.2em] text-[#7eb6ff]">Access qualification</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Prove your craft. Unlock the board.</h1>
          <p className="mt-4 text-sm leading-6 text-slate-300">Choose one path: submit a certificate ID from a recognized annotation platform for review, or complete the ten-task technical assessment. Access is free; a valid ID alone is not proof that a credential belongs to the applicant.</p>
        </div>

        {error === "missing" && <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">Enter the issuing platform, certificate ID, and holder name as shown by the issuer.</p>}
        {error === "attest" && <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">Confirm that the credential belongs to you before submitting it.</p>}
        {error === "pending" && <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">A certificate is already awaiting review for this account. It cannot be resubmitted while pending.</p>}
        {error === "rate" && <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">Please wait at least 60 seconds between certificate submissions.</p>}
        {error === "url" && <p className="mt-6 rounded-xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">The verification link must be a valid HTTPS URL.</p>}
        {error === "save" && <p className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">We could not save this submission. Please retry; no access was granted.</p>}
        {submitted && <p className="mt-6 rounded-xl border border-[#4f8cff]/25 bg-[#4f8cff]/10 p-4 text-sm text-[#c2dcff]">{submitted === "rejected" ? "The Certalyx registry did not confirm that ID. You can correct it or take the assessment." : "Your certificate is queued for authorized review. Even a valid registry ID stays locked until an admin confirms the holder matches the applicant."}</p>}

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
            <span className="font-mono text-xs text-[#7eb6ff]">PATH 01 · CERTIFICATE</span>
            <h2 className="mt-4 text-xl font-semibold">Verify an existing credential</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">Certalyx IDs are checked against its registry when the service is available. Other recognized issuers go to a human review queue. An authorized admin must verify the issuer record and confirm the named holder matches the applicant.</p>
            <form action={submitVerification} className="mt-6 space-y-4">
              <label className="block"><span className="text-xs text-slate-300">Issuing platform</span><input name="issuer" required minLength={2} maxLength={100} placeholder="Certalyx or another issuer" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
              <label className="block"><span className="text-xs text-slate-300">Certificate ID</span><input name="certificate_id" required maxLength={160} autoComplete="off" placeholder="Enter the ID as issued" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 font-mono text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
              <label className="block"><span className="text-xs text-slate-300">Holder name as shown by issuer</span><input name="holder_name" required minLength={2} maxLength={150} autoComplete="name" placeholder="Name printed on the credential" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
              <label className="block"><span className="text-xs text-slate-300">Public verification link <span className="text-slate-500">(optional)</span></span><input name="evidence_url" type="url" maxLength={2048} placeholder="https://issuer.example/verify/…" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
              <label className="flex items-start gap-2 text-[11px] leading-5 text-slate-400"><input type="checkbox" name="holder_attested" required className="mt-1 accent-[#4f8cff]" /><span>I confirm this credential belongs to me and authorize Gamdir admins to verify the issuer and holder before granting access.</span></label>
              <button type="submit" className="w-full rounded-full border border-white/15 px-5 py-3 text-sm font-medium text-white transition hover:border-[#4f8cff] hover:bg-white/[.03]">Submit credential for verification</button>
            </form>
            <p className="mt-4 text-[11px] leading-5 text-slate-500">The certificate ID is sent server-to-server to Certalyx when selected. Gamdir stores the ID, issuer, holder name, and optional public link for authorized review; do not submit private documents.</p>
          </section>

          <section className="relative overflow-hidden rounded-2xl border border-[#4f8cff]/30 bg-[radial-gradient(circle_at_top_right,rgba(79,140,255,.16),transparent_45%),#101b2b] p-6 sm:p-8">
            <span className="font-mono text-xs text-[#7eb6ff]">PATH 02 · ASSESSMENT</span>
            <h2 className="mt-4 text-xl font-semibold">Demonstrate annotation judgment</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">Ten applied tasks across bounding boxes, medical entity tagging, diarization, OCR, safety, and grounded response evaluation. The answer key is server-side.</p>
            <div className="mt-6 flex gap-3"><div className="rounded-xl border border-white/10 bg-[#0b1523]/70 px-4 py-3"><p className="font-mono text-lg text-white">9/10</p><p className="mt-1 text-[10px] uppercase tracking-[.13em] text-slate-500">Pass mark</p></div><div className="rounded-xl border border-white/10 bg-[#0b1523]/70 px-4 py-3"><p className="font-mono text-lg text-white">24h</p><p className="mt-1 text-[10px] uppercase tracking-[.13em] text-slate-500">If you fail</p></div></div>
            <Link href="/dashboard/assessment" className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-[#4f8cff] px-5 py-3 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Begin the assessment <span className="ml-2" aria-hidden="true">↗</span></Link>
            <p className="mt-4 text-[11px] leading-5 text-slate-500">It is free to take. Your score and answers are recorded for security and admin review.</p>
          </section>
        </div>
        <p className="mt-8 text-center text-xs text-slate-500">No access fee. No referral program. No hidden charges.</p>
      </div>
    </main>
  );
}
