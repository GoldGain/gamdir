import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { getReviewReadiness } from "@/lib/review-readiness";
import { checkCertalyx } from "../certalyx";
import { documentType, MAX_DOCUMENT_BYTES, MAX_REQUEST_BYTES, OTHER_PROVIDER, PROVIDERS, QUALIFICATION_BUCKET } from "../qualification";

export const runtime = "nodejs";
const result = (request: Request, query: string) => NextResponse.redirect(new URL(`/dashboard/verify?${query}`, request.url), 303);

// Bound even chunked bodies before the multipart parser sees them.
async function readForm(request: Request): Promise<FormData> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_REQUEST_BYTES || !request.body) throw new Error("body_too_large");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BYTES) { await reader.cancel(); throw new Error("body_too_large"); }
    chunks.push(value);
  }
  const payload = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { payload.set(chunk, offset); offset += chunk.byteLength; }
  return new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: payload }).formData();
}
function text(form: FormData, name: string, maximum: number): string | null {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") return null;
  const value = values[0].trim();
  return value.length <= maximum && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
}
async function file(form: FormData, name: string, resume: boolean) {
  const values = form.getAll(name);
  const entry = values[0];
  if (values.length !== 1 || !entry || typeof entry === "string" || entry.size === 0 || entry.size > MAX_DOCUMENT_BYTES) return null;
  const bytes = new Uint8Array(await entry.arrayBuffer());
  const type = documentType(bytes, resume);
  return type ? { bytes, type } : null;
}
export async function POST(request: Request) {
  // Unlike a Server Action this route must perform its own CSRF origin check.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  try { if (!origin || !host || new URL(origin).host !== host) return new Response("Invalid origin", { status: 403 }); }
  catch { return new Response("Invalid origin", { status: 403 }); }
  const userId = await currentUserId();
  if (!userId) return result(request, "error=auth");
  const db = adminDb();
  const [qualification, interview] = await Promise.all([
    db.rpc("gamdir_qualification_is_complete", { p_user_id: userId }),
    db.rpc("gamdir_voice_interview_is_approved", { p_user_id: userId }),
  ]);
  if (!qualification.error && qualification.data === true) return NextResponse.redirect(new URL("/dashboard", request.url), 303);
  if (interview.error || interview.data !== true) return NextResponse.redirect(new URL("/dashboard/interview", request.url), 303);
  if (!(await getReviewReadiness()).ready) return result(request, "error=reviewer");
  let form: FormData;
  try { form = await readForm(request); } catch { return result(request, "error=files"); }
  const selectedIssuer = text(form, "issuer", 100);
  const customIssuer = text(form, "other_issuer", 100);
  const issuer = selectedIssuer === OTHER_PROVIDER ? customIssuer : selectedIssuer;
  const certificateId = text(form, "certificate_id", 160);
  const holderName = text(form, "holder_name", 150);
  const evidenceRaw = text(form, "evidence_url", 2048);
  if (!selectedIssuer || !PROVIDERS.includes(selectedIssuer as (typeof PROVIDERS)[number]) || !issuer || issuer.length < 2 || !certificateId || certificateId.length < 2 || !holderName || holderName.length < 2 || evidenceRaw === null) return result(request, "error=missing");
  if (form.getAll("holder_attested").length !== 1 || form.get("holder_attested") !== "on") return result(request, "error=attest");
  let evidenceUrl: string | null = null;
  if (evidenceRaw) {
    try { const parsed = new URL(evidenceRaw); if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error(); evidenceUrl = parsed.toString(); }
    catch { return result(request, "error=url"); }
  }
  const [certificate, resume] = await Promise.all([file(form, "certificate_file", false), file(form, "resume_file", true)]);
  if (!certificate || !resume) return result(request, "error=files");
  const prefix = `${userId}/${randomUUID()}`;
  const certificatePath = `${prefix}/certificate.${certificate.type.extension}`;
  const resumePath = `${prefix}/resume.pdf`;
  const store = db.storage.from(QUALIFICATION_BUCKET);
  const first = await store.upload(certificatePath, certificate.bytes, { contentType: certificate.type.mime, upsert: false });
  if (first.error) return result(request, "error=save");
  const second = await store.upload(resumePath, resume.bytes, { contentType: resume.type.mime, upsert: false });
  if (second.error) { await store.remove([certificatePath]); return result(request, "error=save"); }
  const { data: verificationId, error } = await db.rpc("submit_gamdir_verification_v2", {
    p_user_id: userId, p_certificate_id: certificateId, p_issuer: issuer, p_holder_name: holderName,
    p_holder_attested: true, p_evidence_url: evidenceUrl, p_certificate_file_path: certificatePath, p_resume_file_path: resumePath,
  });
  if (error || !verificationId) {
    // Only a definitive PostgreSQL exception proves the transaction rolled back.
    // On ambiguous transport failure leave the private objects for reconciliation;
    // the transaction may still commit after a lookup has returned no row.
    if (error && ["P0001", "P0002", "22023"].includes(error.code ?? "")) {
      await store.remove([certificatePath, resumePath]);
    }
    if (error?.message.includes("interview_not_approved")) return NextResponse.redirect(new URL("/dashboard/interview", request.url), 303);
    if (error?.message.includes("certificate_pending")) return result(request, "error=pending");
    if (error?.message.includes("certificate_rate_limited")) return result(request, "error=rate");
    return result(request, "error=save");
  }
  if (issuer.toLowerCase() === "certalyx") {
    const { outcome, note } = await checkCertalyx(certificateId);
    // Never change document status or tier based on this untrusted registry result.
    const { error: registrySaveError } = await db.from("gamdir_verifications").update({ certificate_verification_status: outcome, reviewer_note: note }).eq("id", verificationId).eq("user_id", userId).eq("status", "pending");
    if (registrySaveError) console.error("Could not record Certalyx registry status.", { code: registrySaveError.code });
  }
  return result(request, "submitted=pending");
}
