import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { sessionId } = await params;
  const { data, error } = await adminDb().rpc("gamdir_voice_session_for_user", { p_session_id: sessionId, p_user_id: userId });
  if (error || !Array.isArray(data) || !data[0]) return NextResponse.json({ error: "Session not found." }, { status: 404 });
  return NextResponse.json(data[0], { headers: { "Cache-Control": "no-store" } });
}
