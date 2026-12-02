import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const db = adminDb();
  const { sessionId } = await params;
  const [session, profile] = await Promise.all([
    db.from("gamdir_voice_sessions").select("host_user_id,guest_user_id,recording_bucket,recording_path,recording_deleted_at").eq("id", sessionId).maybeSingle(),
    db.from("gamdir_profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  const authorized = session.data && (session.data.host_user_id === userId || session.data.guest_user_id === userId || profile.data?.role === "admin");
  if (!authorized || session.error || !session.data?.recording_path || session.data.recording_deleted_at) return NextResponse.json({ error: "Recording not found." }, { status: 404 });
  const { data, error } = await db.storage.from(session.data.recording_bucket).createSignedUrl(session.data.recording_path, 60);
  if (error || !data?.signedUrl) return NextResponse.json({ error: "Recording is not available." }, { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
