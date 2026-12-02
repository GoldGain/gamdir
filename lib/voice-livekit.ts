import "server-only";

import {
  AccessToken,
  EncodedFileType,
  EgressStatus,
  FileOutput,
  LiveKitAPI,
  MediaSource,
  Output,
  S3Upload,
  StartEgressRequest,
  TrackSource,
  WebhookReceiver,
} from "livekit-server-sdk";
import { adminDb } from "@/lib/db";

const requiredSecrets = [
  "LIVEKIT_URL",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "LIVEKIT_EGRESS_STORAGE_ACCESS_KEY",
  "LIVEKIT_EGRESS_STORAGE_SECRET",
  "LIVEKIT_EGRESS_STORAGE_ENDPOINT",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

export function voiceInfrastructureReady() {
  const bucket = process.env.LIVEKIT_EGRESS_STORAGE_BUCKET?.trim();
  return requiredSecrets.every((name) => Boolean(process.env[name]?.trim())) &&
    Boolean((process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL)?.trim()) &&
    (!bucket || bucket === "gamdir-voice-recordings");
}

function client() {
  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) throw new Error("voice_livekit_not_configured");
  return new LiveKitAPI({ host: url, apiKey, secret: apiSecret });
}

export function livekitWebSocketUrl() {
  const value = process.env.LIVEKIT_URL?.trim();
  if (!value) throw new Error("voice_livekit_not_configured");
  if (value.startsWith("https://")) return value.replace(/^https:/, "wss:");
  if (value.startsWith("http://")) return value.replace(/^http:/, "ws:");
  return value;
}

export async function startRecordedRoom(roomName: string, recordingPath: string, sessionId: string) {
  if (!voiceInfrastructureReady()) throw new Error("voice_recording_not_configured");
  const api = client();
  await api.room.createRoom({ name: roomName, emptyTimeout: 300, departureTimeout: 30, maxParticipants: 2, metadata: JSON.stringify({ purpose: "voice_training", sessionId }) });
  const bucket = "gamdir-voice-recordings";
  const s3 = new S3Upload({
    accessKey: process.env.LIVEKIT_EGRESS_STORAGE_ACCESS_KEY!,
    secret: process.env.LIVEKIT_EGRESS_STORAGE_SECRET!,
    endpoint: process.env.LIVEKIT_EGRESS_STORAGE_ENDPOINT!,
    bucket,
    region: process.env.LIVEKIT_EGRESS_STORAGE_REGION?.trim() || "us-east-1",
    forcePathStyle: true,
  });
  const output = new Output({
    config: { case: "file", value: new FileOutput({ fileType: EncodedFileType.OGG, filepath: recordingPath }) },
    storage: { provider: { case: "s3", value: s3 } },
  });
  const egress = await api.egress.startEgress(new StartEgressRequest({
    roomName,
    source: { case: "media", value: new MediaSource({ audio: { captureAll: true } }) },
    outputs: [output],
  }));
  return egress.egressId;
}

export async function endLivekitRoom(roomName: string) {
  await client().room.deleteRoom(roomName);
}

export async function stopLivekitEgress(egressId: string) {
  const result = await client().egress.stopEgress(egressId);
  return [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_FAILED, EgressStatus.EGRESS_ABORTED, EgressStatus.EGRESS_LIMIT_REACHED].includes(result.status);
}

export async function issueParticipantToken(sessionId: string, userId: string) {
  const { data, error } = await adminDb().rpc("gamdir_voice_session_for_user", { p_session_id: sessionId, p_user_id: userId });
  if (error || !Array.isArray(data) || !data[0]) throw new Error("voice_session_not_found");
  const row = data[0] as { room_name: string; status: string };
  if (row.status !== "active" || !voiceInfrastructureReady()) throw new Error("voice_session_not_joinable");
  const grant = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, { identity: userId, ttl: "15m" });
  grant.addGrant({ roomJoin: true, room: row.room_name, canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: [TrackSource.MICROPHONE] });
  return { token: await grant.toJwt(), url: livekitWebSocketUrl() };
}

export function webhookReceiver() {
  const key = process.env.LIVEKIT_API_KEY?.trim();
  const secret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!key || !secret) throw new Error("voice_livekit_not_configured");
  return new WebhookReceiver(key, secret);
}

export function isEgressComplete(status: number | string | undefined) {
  return status === EgressStatus.EGRESS_COMPLETE || status === "EGRESS_COMPLETE" || status === "3";
}
