export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_DOCUMENT_LABEL = "2 MB";

export const CERTIFICATE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export const CERTIFICATE_FORMATS = "PDF, JPG or PNG";
export const RESUME_ACCEPT = "application/pdf";
export const RESUME_FORMATS = "PDF";

const CERTIFICATE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const RESUME_TYPES = ["application/pdf"];

export type UploadKind = "certificate" | "resume";

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Client-side pre-flight validation. The server re-validates every file by
 * magic bytes, so this only exists to give the worker a fast, clear message.
 */
export function validateDocumentFile(
  file: { name: string; size: number; type: string } | null | undefined,
  kind: UploadKind,
): { ok: true } | { ok: false; error: string } {
  if (!file || !file.name) return { ok: false, error: kind === "resume" ? "Choose your resume PDF." : "Choose your certificate file." };
  if (file.size <= 0) return { ok: false, error: "That file is empty." };
  if (file.size > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: `${file.name} is ${formatBytes(file.size)}. The maximum size is ${MAX_DOCUMENT_LABEL} per file.` };
  }
  const accepted = kind === "resume" ? RESUME_TYPES : CERTIFICATE_TYPES;
  const extensionOk = kind === "resume" ? /\.pdf$/i.test(file.name) : /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
  if (file.type && !accepted.includes(file.type)) {
    return { ok: false, error: kind === "resume" ? "Your resume must be a PDF." : `Certificates must be ${CERTIFICATE_FORMATS}.` };
  }
  if (!extensionOk) {
    return { ok: false, error: kind === "resume" ? "Your resume must be a PDF." : `Certificates must be ${CERTIFICATE_FORMATS}.` };
  }
  return { ok: true };
}

export function uploadErrorMessage(error: string | undefined) {
  switch (error) {
    case "missing": return "Choose a provider and enter the certificate ID, credential holder and provider name.";
    case "files": return `Upload both files: a certificate (${CERTIFICATE_FORMATS}) and a resume (${RESUME_FORMATS}), each ${MAX_DOCUMENT_LABEL} or smaller.`;
    case "attest": return "Confirm the credential belongs to you and authorize review.";
    case "pending": return "Your documents are already awaiting review.";
    case "rate": return "Please wait at least 60 seconds between submissions.";
    case "url": return "The optional verification link must be a valid HTTPS URL without credentials.";
    case "save": return "We could not save the submission. Please retry; no qualification was granted.";
    case "reviewer": return "Submissions are paused because an administrator is not available to review them.";
    case "auth": return "Your session has expired. Please sign in again.";
    default: return null;
  }
}
