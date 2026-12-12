import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getReviewReadiness } from "@/lib/review-readiness";
import { DocumentUploader } from "@/components/worker/document-uploader";
import { RejectionBanner } from "@/components/worker/rejection-banner";
import { rejectionReason } from "@/lib/qualification-steps";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Verify access", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ error?: string; submitted?: string }> }) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const db = adminDb();
  const [profile, attempts, documents, readiness, qualification, approvedDocument, written] = await Promise.all([
    db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_assessment_attempts").select("score,passed,review_status,cooldown_until").eq("user_id", userId).order("submitted_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("gamdir_verifications").select("id,issuer,status,reviewed_by,certificate_file_path,resume_file_path,certificate_verification_status,reviewer_note").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    getReviewReadiness(),
    db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
    db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    db.rpc("gamdir_written_assessment_is_approved", { p_user_id: userId }),
  ]);
  if (profile.error || !profile.data) redirect("/login?error=status");
  if (!qualification.error && qualification.data === true) redirect("/dashboard?verified=1");
  if (!written.error && written.data === true) redirect("/dashboard/interview?passed=1");
  const { error } = await searchParams;
  const doc = documents.data;
  const attempt = attempts.data;
  const expectedDocumentDenial = approvedDocument.error?.message?.includes("documents_not_approved");
  const approvedDocuments = !approvedDocument.error && !!doc?.id && approvedDocument.data === doc.id;
  const unavailable = !!(attempts.error || documents.error || qualification.error || (approvedDocument.error && !expectedDocumentDenial));
  const rejectedReason = rejectionReason(doc ? { status: doc.status, reviewerNote: doc.reviewer_note ?? null } : null);
  const errors: Record<string, string> = {
    missing: "Choose a provider and enter the certificate ID, credential holder and, if needed, the other provider's name.",
    files: "Upload both files: a PDF, PNG, JPEG or WebP certificate and a PDF resume. Each must be 2 MB or smaller.",
    attest: "Confirm the credential belongs to you and authorize review.", pending: "Your documents are already awaiting review.", rate: "Please wait at least 60 seconds between submissions.",
    url: "The optional verification link must be a valid HTTPS URL without credentials.", save: "We could not save the submission. Please retry; no qualification was granted.",
    documents: "Your documents must be approved before the assessment. Submit or wait for the administrator review.",
    reviewer: "Document submissions are paused because an administrator is not available to review them.", auth: "Your session has expired. Please sign in again.",
  };

  return <main className="min-h-screen bg-[#080e17] px-5 py-10 text-white sm:py-16"><div className="mx-auto max-w-5xl">
    <Link href="/dashboard" className="text-xs text-slate-400 hover:text-white">← Dashboard</Link>
    <header className="mt-8 max-w-3xl"><p className="text-[11px] uppercase tracking-[.2em] text-[#7eb6ff]">Access qualification</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Verify your documents, then demonstrate your skills.</h1><p className="mt-4 text-sm leading-6 text-slate-300">All applicants submit a certificate and resume for administrator review. Once approved, complete the assessment. A score of 8/10 or higher is automatically approved; scores below 8/10 show Failed and lock retakes for 24 hours.</p></header>
    {rejectedReason && <div className="mt-6"><RejectionBanner reason={rejectedReason} href="#submit-documents" /></div>}
    {error && errors[error] && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{errors[error]}</p>}
    {unavailable && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">Qualification status could not be confirmed. Submissions and assessments are unavailable until it loads reliably.</p>}
    {!unavailable && !readiness.ready && doc?.status !== "approved" && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">No administrator is available for document review. Document submissions are paused; already-approved documents may still proceed to the assessment.</p>}
    {doc?.status === "pending" && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">Your documents are pending administrator approval. The assessment remains locked until they are approved.</p>}
    {doc?.status === "rejected" && <p role="status" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">The previous submission was not approved. You may submit corrected documents.</p>}
    {doc?.status === "approved" && !approvedDocuments && !unavailable && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">Your approved record does not have both required files available. Please submit them again for a new review.</p>}
    {attempt?.passed && attempt.review_status === "approved" && !unavailable && <p role="status" className="mt-6 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.06] p-4 text-sm text-[#c2f6ee]">Your assessment pass has been automatically approved. The AI voice interview is now available.</p>}
    <div className="mt-8 grid gap-5 lg:grid-cols-2">
      <section id="submit-documents" className="scroll-mt-6 rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8"><p className="font-mono text-xs text-[#7eb6ff]">STEP 01 · DOCUMENTS</p><h2 className="mt-4 text-xl font-semibold">Submit your credential and resume</h2><p className="mt-2 text-sm leading-6 text-slate-300">A certificate ID, certificate PDF or image, and PDF resume are required for every provider, including Certalyx. An administrator reviews the documents and identity match before the assessment is available.</p>
      {approvedDocuments ? <p className="mt-6 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.06] p-4 text-sm text-[#c2f6ee]">Documents approved. Continue to the assessment.</p> : unavailable || readiness.error || !readiness.ready || doc?.status === "pending" ? <p className="mt-6 text-sm text-slate-400">Document submission is currently unavailable.</p> : <DocumentUploader />}
      <p className="mt-4 text-[11px] leading-5 text-slate-500">Provider names are listed for identification only; no endorsement or affiliation is implied. Files are stored privately for authorized review. If you select Certalyx, the certificate ID is sent to its verification API; its response never substitutes for manual approval.</p></section>
      <section className="rounded-2xl border border-[#4f8cff]/30 bg-[#101b2b] p-6 sm:p-8"><p className="font-mono text-xs text-[#7eb6ff]">STEP 02 · ASSESSMENT + INTERVIEW</p><h2 className="mt-4 text-xl font-semibold">Demonstrate annotation judgment</h2><p className="mt-2 text-sm leading-6 text-slate-300">After your documents are approved, answer ten multiple-choice AI annotation scenarios. A score of 8/10 or higher is automatically approved and takes you straight to the AI voice interview. Task access unlocks only after the interview passes administrator review.</p><div className="mt-6 flex flex-wrap gap-3">{[["8/10", "Auto-pass"], ["24h", "Failed retake cooldown"], ["5 min", "AI voice interview"]].map(([value, label]) => <div key={label} className="rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3"><p className="font-mono text-lg">{value}</p><p className="mt-1 text-[10px] uppercase tracking-[.13em] text-slate-500">{label}</p></div>)}</div>
      {!unavailable && approvedDocuments ? <Link href="/dashboard/assessment" className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-[#4f8cff] px-5 py-3 text-sm font-semibold text-[#07101a]">{attempt?.passed && attempt.review_status === "approved" ? "View assessment result" : "Continue to assessment"} ↗</Link> : <button type="button" disabled className="mt-6 w-full cursor-not-allowed rounded-full bg-slate-700 px-5 py-3 text-sm text-slate-300">{unavailable ? "Status unavailable" : "Await document approval"}</button>}
      <p className="mt-4 text-[11px] leading-5 text-slate-500">Document approval remains with an administrator. Assessment scoring and pass approval are automatic.</p></section>
    </div><p className="mt-8 text-center text-xs text-slate-500">No access fee. Referral rewards are paid only after an invited worker qualifies. No hidden charges.</p>
  </div></main>;
}
