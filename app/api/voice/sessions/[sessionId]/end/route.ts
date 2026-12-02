import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { endLivekitRoom } from "@/lib/voice-livekit";

export const runtime = "nodejs";
export async function POST(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { sessionId } = await params;
  const { data: roomName, error } = await adminDb().rpc("gamdir_voice_request_end", { p_session_id: sessionId, p_user_id: userId });
  if (error || typeof roomName !== "string") return NextResponse.json({ error: "The server deadline has not been reached." }, { status: 409 });
  try { await endLivekitRoom(roomName); return NextResponse.json({ ok: true }); }
  catch { return NextResponse.json({ error: "Room closure is delayed; the scheduled cleanup worker will retry." }, { status: 503 }); }
}
