import "server-only";

import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

function config() {
  const url = process.env.LIVEKIT_URL?.trim();
  const apiKey = process.env.LIVEKIT_API_KEY?.trim();
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  if (!url || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
}

export function interviewInfrastructureReady() {
  return Boolean(config());
}

function websocketUrl(url: string) {
  if (url.startsWith("https://")) return url.replace(/^https:/, "wss:");
  if (url.startsWith("http://")) return url.replace(/^http:/, "ws:");
  return url;
}

function roomService() {
  const value = config();
  if (!value) throw new Error("interview_livekit_not_configured");
  return new RoomServiceClient(value.url, value.apiKey, value.apiSecret);
}

/** One candidate per room; the room is disposable and closes when empty. */
export async function createInterviewRoom(roomName: string) {
  await roomService().createRoom({
    name: roomName,
    emptyTimeout: 180,
    departureTimeout: 20,
    maxParticipants: 1,
    metadata: JSON.stringify({ purpose: "ai_voice_interview" }),
  });
}

export async function deleteInterviewRoom(roomName: string) {
  try {
    await roomService().deleteRoom(roomName);
  } catch {
    // The room may already be closed; cleanup must never fail the interview.
  }
}

export async function issueInterviewToken(roomName: string, userId: string) {
  const value = config();
  if (!value) throw new Error("interview_livekit_not_configured");
  const token = new AccessToken(value.apiKey, value.apiSecret, {
    identity: `candidate_${userId}`,
    name: "Interview candidate",
    ttl: "30m",
    metadata: JSON.stringify({ purpose: "ai_voice_interview", userId }),
  });
  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: false,
    canPublishData: false,
    canPublishSources: [TrackSource.MICROPHONE],
  });
  return { token: await token.toJwt(), url: websocketUrl(value.url) };
}
