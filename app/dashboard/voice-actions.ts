"use server";

import { redirect } from "next/navigation";
import { getWorkerQualification } from "@/components/worker-qualification";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { voiceInfrastructureReady } from "@/lib/voice-livekit";

async function eligible(userId: string) {
  const { data, error } = await adminDb().from("gamdir_profiles").select("tier_level,role").eq("id", userId).maybeSingle();
  if (error || !data || data.role !== "worker" || Number(data.tier_level ?? 0) < 1) return false;
  const result = await getWorkerQualification(userId, Number(data.tier_level ?? 0));
  return result.qualified && !result.unavailable;
}

export async function createVoiceInvite(formData: FormData) {
  const hostId = await currentUserId();
  if (!hostId) redirect("/login");
  if (!voiceInfrastructureReady()) redirect("/dashboard/voice-training?error=setup");
  const email = String(formData.get("friend_email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) redirect("/dashboard/voice-training?error=email");
  if (!(await eligible(hostId))) redirect("/dashboard/voice-training?error=qualification");
  const db = adminDb();
  const { data: account, error: lookupError } = await db.from("gamdir_accounts").select("id,status,email_verified_at").eq("email", email).maybeSingle();
  if (lookupError || !account || account.id === hostId || account.status !== "active" || !account.email_verified_at || !(await eligible(account.id))) redirect("/dashboard/voice-training?error=friend");
  const { error } = await db.rpc("gamdir_voice_create_invite", { p_host_user_id: hostId, p_guest_user_id: account.id });
  if (error) {
    const reason = error.message.includes("voice_cleanup_unhealthy") ? "cleanup" : error.message.includes("voice_participant_busy") ? "busy" : "invite";
    redirect(`/dashboard/voice-training?error=${reason}`);
  }
  redirect("/dashboard/voice-training?sent=1");
}

export async function acceptVoiceInvite(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  if (!voiceInfrastructureReady()) redirect("/dashboard/voice-training?error=setup");
  const id = String(formData.get("session_id") ?? "");
  const { error } = await adminDb().rpc("gamdir_voice_accept_invite", { p_session_id: id, p_guest_user_id: userId });
  if (error) redirect(`/dashboard/voice-training?error=${error.message.includes("cleanup_unhealthy") ? "cleanup" : "invite_expired"}`);
  redirect("/dashboard/voice-training?accepted=1");
}

export async function consentVoiceSession(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  if (!voiceInfrastructureReady()) redirect("/dashboard/voice-training?error=setup");
  const id = String(formData.get("session_id") ?? "");
  if (formData.get("consent") !== "on") redirect("/dashboard/voice-training?error=consent");
  const { error } = await adminDb().rpc("gamdir_voice_consent", { p_session_id: id, p_user_id: userId, p_consent: true });
  if (error) redirect("/dashboard/voice-training?error=consent");
  redirect("/dashboard/voice-training?consented=1");
}
