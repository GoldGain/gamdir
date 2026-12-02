import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { isEgressComplete, webhookReceiver } from "@/lib/voice-livekit";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const raw = await request.text();
  const authorization = request.headers.get("authorization");
  if (!authorization || raw.length > 1_000_000) return NextResponse.json({ error: "Invalid webhook." }, { status: 400 });
  let event;
  try { event = await webhookReceiver().receive(raw, authorization); }
  catch { return NextResponse.json({ error: "Webhook signature rejected." }, { status: 401 }); }
  const allowed = new Set(["participant_joined", "participant_left", "room_finished", "egress_started", "egress_ended"]);
  if (!allowed.has(event.event) || !event.id || !event.room?.name) return NextResponse.json({ ok: true });
  const participantIdentity = event.participant?.identity ?? null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const participantId = participantIdentity && uuid.test(participantIdentity) ? participantIdentity : null;
  const egress = event.egressInfo;
  const occurredAt = event.createdAt ? new Date(Number(event.createdAt) * 1000).toISOString() : new Date().toISOString();
  const { error } = await adminDb().rpc("gamdir_voice_apply_webhook", {
    p_event_id: event.id,
    p_event_type: event.event,
    p_room_name: event.room.name,
    p_participant_user_id: participantId,
    p_egress_id: egress?.egressId ?? null,
    p_egress_complete: event.event === "egress_ended" ? isEgressComplete(egress?.status) : null,
    p_occurred_at: occurredAt,
  });
  if (error) return NextResponse.json({ error: "Webhook persistence failed; LiveKit will retry." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
