import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const SUBMISSION_TYPES = ["image/", "audio/", "video/", "application/pdf", "text/plain", "application/json", "application/zip"];
const ASSET_TYPES = ["image/", "audio/", "video/"];

function safeName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80) || "file";
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to upload files." }, { status: 401 });

  let body: { kind?: string; filename?: string; contentType?: string; size?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const kind = body.kind === "task-asset" ? "task-asset" : body.kind === "submission" ? "submission" : null;
  if (!kind) return NextResponse.json({ error: "Unknown upload type." }, { status: 400 });

  const filename = safeName(String(body.filename ?? ""));
  const contentType = String(body.contentType ?? "application/octet-stream").toLowerCase();
  const size = Number(body.size ?? 0);
  const maxSize = kind === "task-asset" ? 50 * 1024 * 1024 : 100 * 1024 * 1024;
  const allowed = kind === "task-asset" ? ASSET_TYPES : SUBMISSION_TYPES;

  if (!filename || !Number.isFinite(size) || size <= 0 || size > maxSize) {
    return NextResponse.json({ error: `Files must be smaller than ${Math.round(maxSize / 1024 / 1024)} MB.` }, { status: 400 });
  }
  if (!allowed.some((prefix) => contentType.startsWith(prefix) || contentType === prefix)) {
    return NextResponse.json({ error: "That file type is not supported." }, { status: 400 });
  }

  const db = adminDb();
  if (kind === "task-asset") {
    const { data: profile, error } = await db.from("gamdir_profiles").select("role").eq("id", userId).maybeSingle();
    if (error || profile?.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  const bucket = kind === "task-asset" ? "gamdir-task-assets" : "gamdir-task-submissions";
  const extension = filename.includes(".") ? filename.split(".").pop()!.toLowerCase().slice(0, 8) : "bin";
  const path = `${userId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
  const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) {
    return NextResponse.json({ error: "The upload could not be prepared. Try again." }, { status: 502 });
  }

  const publicUrl = kind === "task-asset"
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`
    : null;

  return NextResponse.json({ bucket, path, token: data.token, signedUrl: data.signedUrl, publicUrl, filename });
}
