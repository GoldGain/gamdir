import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/session";
import { issueParticipantToken } from "@/lib/voice-livekit";

export const runtime = "nodejs";
export async function POST(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const { sessionId } = await params;
    return NextResponse.json(await issueParticipantToken(sessionId, userId), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "This session is not available to your account." }, { status: 403 });
  }
}
