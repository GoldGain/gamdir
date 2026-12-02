import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { endLivekitRoom, startRecordedRoom, stopLivekitEgress, voiceInfrastructureReady } from "@/lib/voice-livekit";

export const runtime = "nodejs";
export async function POST(_request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to start the session." }, { status: 401 });
  if (!voiceInfrastructureReady()) return NextResponse.json({ error: "Voice recording is not configured yet. Sessions are blocked until private recording and cleanup are ready." }, { status: 503 });
  const { sessionId } = await params;
  const db = adminDb();
  const { data, error } = await db.rpc("gamdir_voice_begin", { p_session_id: sessionId, p_host_user_id: userId });
  if (error || !Array.isArray(data) || !data[0]) return NextResponse.json({ error: error?.message.includes("cleanup_unhealthy") ? "Cleanup is unhealthy; new sessions are paused." : "The session cannot start until both participants consent." }, { status: 409 });
  const { room_name: roomName, recording_path: recordingPath } = data[0] as { room_name: string; recording_path: string };
  let egressId: string | undefined;
  try {
    egressId = await startRecordedRoom(roomName, recordingPath, sessionId);
    const { error: updateError } = await db.rpc("gamdir_voice_mark_room_started", { p_session_id: sessionId, p_egress_id: egressId });
    if (updateError) throw new Error("voice_start_state_changed");
    return NextResponse.json({ ok: true });
  } catch {
    if (egressId) {
      let stopped = false;
      try { stopped = await stopLivekitEgress(egressId); } catch { /* keep the recording until a signed terminal webhook arrives */ }
      try { await endLivekitRoom(roomName); } catch { /* the cleanup worker retries room closure */ }
      try {
        const { error: abortError } = await db.rpc("gamdir_voice_abort_started_egress", {
          p_session_id: sessionId,
          p_egress_id: egressId,
          p_stopped: stopped,
          p_reason: "LiveKit room start did not finish cleanly",
        });
        if (abortError) console.error("Could not persist the aborted voice startup state", abortError.message);
      } catch { /* the cleaner will close the room and alert on a stale Egress state */ }
    } else {
      try { await endLivekitRoom(roomName); } catch { /* the cleanup worker retries room closure */ }
      try { await db.rpc("gamdir_voice_cancel_start", { p_session_id: sessionId, p_reason: "LiveKit or recording setup failed" }); } catch { /* fail closed; alerting is handled by the cleanup worker */ }
    }
    return NextResponse.json({ error: "The room or private recording could not be started. No session credit will be created." }, { status: 503 });
  }
}
