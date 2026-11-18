import { adminDb } from "@/lib/db";
import { requireAdmin } from "@/lib/admin";
import { QUALIFICATION_BUCKET } from "@/app/dashboard/verify/qualification";
import { documentResponseInfo, isDocumentId } from "@/app/admin/document-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ verificationId: string; type: string }> }) {
  await requireAdmin();
  const { verificationId, type } = await context.params;
  if (!isDocumentId(verificationId) || !["certificate", "resume"].includes(type)) return new Response("Not found", { status: 404 });
  const db = adminDb();
  const { data, error } = await db.from("gamdir_verifications").select("user_id,certificate_file_path,resume_file_path").eq("id", verificationId).maybeSingle();
  if (error || !data) return new Response("Not found", { status: 404 });
  const path: unknown = type === "certificate" ? data.certificate_file_path : data.resume_file_path;
  const info = documentResponseInfo(path, data.user_id, type);
  if (!info || typeof path !== "string") return new Response("Not found", { status: 404 });
  const { data: document, error: downloadError } = await db.storage.from(QUALIFICATION_BUCKET).download(path);
  if (downloadError || !document) return new Response("Not found", { status: 404 });
  return new Response(document, { headers: {
    "Content-Type": info.contentType,
    "Content-Disposition": `inline; filename="${info.filename}"`,
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "Referrer-Policy": "no-referrer",
  } });
}
