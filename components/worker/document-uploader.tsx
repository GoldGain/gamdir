"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LEGAL_DISCLAIMER, OTHER_PROVIDER, PROVIDERS } from "@/app/dashboard/verify/qualification";
import {
  CERTIFICATE_FORMATS,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_LABEL,
  RESUME_FORMATS,
  formatBytes,
  uploadErrorMessage,
  validateDocumentFile,
} from "@/lib/upload-policy";

const input = "mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-[#2ee6c8]/60 focus:ring-2 focus:ring-[#2ee6c8]/15 disabled:opacity-60";
const choose = "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/12 bg-white/[.03] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white";
const primary = "w-full rounded-full bg-[#2ee6c8] px-5 py-3.5 text-sm font-semibold text-[#04211d] transition hover:bg-[#7ff3e2] disabled:cursor-not-allowed disabled:opacity-60";

type Phase = "idle" | "uploading" | "finishing" | "done";

export function DocumentUploader() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [percent, setPercent] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [certificateName, setCertificateName] = useState("");
  const [resumeName, setResumeName] = useState("");

  const busy = phase === "uploading" || phase === "finishing" || phase === "done";

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const certificate = data.get("certificate_file");
    const resume = data.get("resume_file");
    const certCheck = validateDocumentFile(certificate instanceof File ? certificate : null, "certificate");
    if (!certCheck.ok) { setError(certCheck.error); return; }
    const resumeCheck = validateDocumentFile(resume instanceof File ? resume : null, "resume");
    if (!resumeCheck.ok) { setError(resumeCheck.error); return; }
    setError(null);
    setPercent(0);
    setLoaded(0);
    setTotal((certificate as File).size + (resume as File).size);
    setPhase("uploading");

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/dashboard/verify/submit");
    xhr.upload.onprogress = (progress) => {
      if (!progress.lengthComputable) return;
      setLoaded(progress.loaded);
      setTotal(progress.total);
      setPercent(Math.min(100, Math.round((progress.loaded / progress.total) * 100)));
    };
    xhr.upload.onload = () => { setPercent(100); setPhase("finishing"); };
    xhr.onerror = () => { setPhase("idle"); setError("The upload was interrupted. Check your connection and try again."); };
    xhr.ontimeout = () => { setPhase("idle"); setError("The upload took too long. Try again on a stronger connection."); };
    xhr.onload = () => {
      let finalUrl: URL | null = null;
      try { finalUrl = new URL(xhr.responseURL, window.location.origin); } catch { finalUrl = null; }
      const code = finalUrl?.searchParams.get("error") ?? null;
      if (xhr.status >= 200 && xhr.status < 400 && !code) {
        setPhase("done");
        router.push("/dashboard/verify?submitted=pending");
        router.refresh();
        return;
      }
      setPhase("idle");
      setError(uploadErrorMessage(code ?? undefined) ?? "We could not save the submission. Please try again; no qualification was granted.");
    };
    xhr.send(data);
  }

  return (
    <form ref={formRef} method="post" action="/dashboard/verify/submit" encType="multipart/form-data" onSubmit={onSubmit} className="mt-6 space-y-4" aria-busy={phase === "uploading" || phase === "finishing"}>
      <label className="block text-xs text-slate-300">Select your Certification Provider.
        <select name="issuer" required defaultValue="" disabled={busy} className={input}>
          <option value="" disabled>Select a provider</option>
          {PROVIDERS.map((provider) => <option value={provider} key={provider}>{provider}</option>)}
        </select>
      </label>
      <p className="!mt-2 text-[11px] leading-5 text-slate-500">{LEGAL_DISCLAIMER}</p>
      <label className="block text-xs text-slate-300">If Other, provider name<input name="other_issuer" maxLength={100} disabled={busy} className={input} /></label>
      <label className="block text-xs text-slate-300">Certificate ID / Number<input name="certificate_id" required minLength={2} maxLength={160} autoComplete="off" disabled={busy} className={input} /></label>
      <label className="block text-xs text-slate-300">Holder name as shown on certificate<input name="holder_name" required minLength={2} maxLength={150} autoComplete="name" disabled={busy} className={input} /></label>

      <fieldset disabled={busy} className="rounded-xl border border-white/[.07] bg-white/[.02] p-4">
        <legend className="px-1 text-xs font-medium text-slate-300">Upload your documents</legend>
        <div className="mt-2 space-y-3">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300">Certificate</p>
              <p className="font-mono text-[10px] uppercase tracking-[.1em] text-slate-500">{CERTIFICATE_FORMATS} · max {MAX_DOCUMENT_LABEL}</p>
            </div>
            <input id="certificate_file" name="certificate_file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => setCertificateName(event.target.files?.[0] ? `${event.target.files[0].name} · ${formatBytes(event.target.files[0].size)}` : "")} />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label htmlFor="certificate_file" className={choose}>{certificateName ? "Change certificate" : "Choose certificate"}</label>
              <span className="min-w-0 truncate text-[11px] text-slate-400">{certificateName || "No file chosen"}</span>
            </div>
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-300">Resume</p>
              <p className="font-mono text-[10px] uppercase tracking-[.1em] text-slate-500">{RESUME_FORMATS} · max {MAX_DOCUMENT_LABEL}</p>
            </div>
            <input id="resume_file" name="resume_file" type="file" required accept="application/pdf" className="sr-only" onChange={(event) => setResumeName(event.target.files?.[0] ? `${event.target.files[0].name} · ${formatBytes(event.target.files[0].size)}` : "")} />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label htmlFor="resume_file" className={choose}>{resumeName ? "Change resume" : "Choose resume"}</label>
              <span className="min-w-0 truncate text-[11px] text-slate-400">{resumeName || "No file chosen"}</span>
            </div>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-slate-500">Each file must be {MAX_DOCUMENT_LABEL} or smaller. Files are stored privately and are visible only to authorized reviewers.</p>
      </fieldset>

      <label className="block text-xs text-slate-300">Public verification link (optional)<input name="evidence_url" type="url" maxLength={2048} placeholder="https://" disabled={busy} className={input} /></label>
      <label className="flex items-start gap-2 text-xs leading-5 text-slate-400">
        <input type="checkbox" name="holder_attested" required disabled={busy} className="mt-1 accent-[#2ee6c8]" />
        <span>I confirm this credential belongs to me and authorize Gamdir administrators to review my certificate, resume, and identity information.</span>
      </label>

      {error && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100">{error}</p>}

      {(phase === "uploading" || phase === "finishing" || phase === "done") && (
        <div className="rounded-xl border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.05] p-4" role="status" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#b9f7ec]">{phase === "done" ? "Upload complete. Opening your review status…" : phase === "finishing" ? "Finishing upload and saving your submission…" : "Uploading your documents…"}</span>
            <span className="font-mono text-[11px] text-slate-300">{percent}%{total > 0 && phase === "uploading" ? ` · ${formatBytes(loaded)} of ${formatBytes(total)}` : ""}</span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Document upload progress">
            <div className={`h-full rounded-full bg-gradient-to-r from-[#2ee6c8] to-[#7ff3e2] transition-[width] duration-200 ease-out ${phase === "finishing" || phase === "done" ? "animate-pulse" : ""}`} style={{ width: `${Math.max(3, percent)}%` }} />
          </div>
        </div>
      )}

      <button type="submit" disabled={busy} className={primary}>{busy ? "Uploading…" : "Submit documents for admin review"}</button>
      <p className="text-center text-[11px] leading-5 text-slate-500">Keep this page open until the upload finishes. Your files are validated again on the server before they are stored.</p>
    </form>
  );
}
