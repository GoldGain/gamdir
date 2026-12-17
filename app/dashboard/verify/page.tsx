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
  const [profile, documents, readiness, qualification, approvedDocument, interview] = await Promise.all([
    db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle(),
    db.from("gamdir_verifications").select("id,issuer,status,reviewed_by,certificate_file_path,resume_file_path,certificate_verification_status,reviewer_note").eq("user_id", userId).order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    getReviewReadiness(),
    db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
    db.rpc("require_gamdir_approved_documents", { p_user_id: userId }),
    db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }),
  ]);
  if (profile.error || !profile.data) redirect("/login?error=status");
  if (!qualification.error && qualification.data === true) redirect("/dashboard?verified=1");
  if (!interview.error && interview.data !== true) redirect("/dashboard/interview");
  const { error } = await searchParams;
  const doc = documents.data;
  const expectedDocumentDenial = approvedDocument.error?.message?.includes("documents_not_approved");
  const approvedDocuments = !approvedDocument.error && !!doc?.id && approvedDocument.data === doc.id;
  const unavailable = !!(documents.error || qualification.error || interview.error || (approvedDocument.error && !expectedDocumentDenial));
  const rejectedReason = rejectionReason(doc ? { status: doc.status, reviewerNote: doc.reviewer_note ?? null } : null);
  const errors: Record<string, string> = {
    missing: "Choose a provider and enter the certificate ID, credential holder and, if needed, the other provider's name.",
    files: "Upload both files: a PDF, PNG, JPEG or WebP certificate and a PDF resume. Each must be 2 MB or smaller.",
    attest: "Confirm the credential belongs to you and authorize review.", pending: "Your documents are already awaiting review.", rate: "Please wait at least 60 seconds between submissions.",
    url: "The optional verification link must be a valid HTTPS URL without credentials.", save: "We could not save the submission. Please retry; no qualification was granted.",
    documents: "Your documents must be approved before task access. Submit or wait for administrator review.", reviewer: "Document submissions are paused because an administrator is not available to review them.", auth: "Your session has expired. Please sign in again.",
  };

  return <main className="min-h-screen bg-[#080e17] px-5 py-10 text-white sm:py-16"><div className="mx-auto max-w-5xl">
    <Link href="/dashboard" className="text-xs text-slate-400 hover:text-white">← Dashboard</Link>
    <header className="mt-8 max-w-3xl"><p className="text-[11px] uppercase tracking-[.2em] text-[#7eb6ff]">Access qualification</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Submit your documents for review.</h1><p className="mt-4 text-sm leading-6 text-slate-300">Your AI voice interview is approved, either automatically at 80/100 (80%) or higher or through manual administrator approval. Upload your Certificate and Resume, then wait for administrator document approval. Once both documents are approved, task access unlocks.</p></header>
    {rejectedReason && <div className="mt-6"><RejectionBanner reason={rejectedReason} href="#submit-documents" /></div>}
    {error && errors[error] && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">{errors[error]}</p>}
    {unavailable && <p role="alert" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">Qualification status could not be confirmed. Document submission is unavailable until it loads reliably.</p>}
    {!unavailable && !readiness.ready && doc?.status !== "approved" && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">No administrator is available for document review. Submissions are paused.</p>}
    {doc?.status === "pending" && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">Your documents are pending administrator approval. Task access remains locked until they are approved.</p>}
    {doc?.status === "rejected" && <p role="status" className="mt-6 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4 text-sm text-rose-100">The previous submission was not approved. You may submit corrected documents.</p>}
    {doc?.status === "approved" && !approvedDocuments && !unavailable && <p role="status" className="mt-6 rounded-xl border border-amber-200/20 bg-amber-200/10 p-4 text-sm text-amber-50">Your approved record does not have both required files available. Please submit them again for a new review.</p>}
    <div className="mt-8 grid gap-5 lg:grid-cols-2">
      <section id="submit-documents" className="scroll-mt-6 rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8"><p className="font-mono text-xs text-[#7eb6ff]">STEP 02 · DOCUMENTS</p><h2 className="mt-4 text-xl font-semibold">Submit your Certificate & Resume</h2><p className="mt-2 text-sm leading-6 text-slate-300">A certificate ID, certificate PDF or image, and PDF resume are required. An administrator reviews the documents and identity match before task access is enabled.</p>
      {approvedDocuments ? <p className="mt-6 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.06] p-4 text-sm text-[#c2f6ee]">Documents approved. Your task access is unlocked.</p> : unavailable || readiness.error || !readiness.ready || doc?.status === "pending" ? <p className="mt-6 text-sm text-slate-400">Document submission is currently unavailable.</p> : <DocumentUploader />}
      <p className="mt-4 text-[11px] leading-5 text-slate-500">Provider names are listed for identification only; no endorsement or affiliation is implied. Files are stored privately for authorized review. If you select Certalyx, its registry response never substitutes for manual approval.</p></section>
      <section className="rounded-2xl border border-[#4f8cff]/30 bg-[#101b2b] p-6 sm:p-8"><p className="font-mono text-xs text-[#7eb6ff]">STEP 03 · ADMIN REVIEW</p><h2 className="mt-4 text-xl font-semibold">Wait for document approval</h2><p className="mt-2 text-sm leading-6 text-slate-300">The Gamdir research team checks your Certificate and Resume manually. There is no additional written test. Approved documents unlock paid task access.</p><div className="mt-6 grid gap-3 sm:grid-cols-3">{[["01", "Submit", "Upload both files"], ["02", "Review", "Admin checks them"], ["03", "Access", "Tasks unlock"]].map(([value, label, detail]) => <div key={label} className="rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3"><p className="font-mono text-lg">{value}</p><p className="mt-1 text-[10px] uppercase tracking-[.13em] text-slate-300">{label}</p><p className="mt-1 text-[10px] text-slate-500">{detail}</p></div>)}</div>
      <p className="mt-6 text-[11px] leading-5 text-slate-500">Document approval remains with an administrator. Once approved, you can open eligible paid research tasks.</p></section>
    </div><p className="mt-8 text-center text-xs text-slate-500">No access fee. Referral rewards are paid only after an invited worker qualifies. No hidden charges.</p>
  </div></main>;
}
