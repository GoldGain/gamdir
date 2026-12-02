"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";

export async function reviewVoiceSession(formData: FormData) {
  const { userId } = await requireAdmin();
  const sessionId = String(formData.get("session_id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("reviewer_note") ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 600);
  if (!sessionId || !["approved", "rejected"].includes(decision) || note.length < 12) redirect("/admin/voice-review?error=invalid");
  const { error } = await adminDb().rpc("gamdir_voice_review", { p_session_id: sessionId, p_admin_id: userId, p_decision: decision, p_note: note });
  if (error) {
    const key = error.message.includes("recording_expired") ? "expired" : error.message.includes("not_pending") ? "stale" : "review";
    redirect(`/admin/voice-review?error=${key}`);
  }
  redirect(`/admin/voice-review?updated=${decision}`);
}
