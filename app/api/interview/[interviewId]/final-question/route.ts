import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { answerFinalQuestion } from "@/lib/interview-ai";
import { INTERVIEW_MAX_AUDIO_BYTES, normalizeAudioType, sanitizeTranscript } from "@/lib/interview-policy";
import { transcribeInterviewAudio, transcriptionConfigured } from "@/lib/interview-transcribe";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;
const BUCKET = "gamdir-interview-recordings";
const noStore = { "Cache-Control": "no-store" };
const reply = (body: object, status: number) => NextResponse.json(body, { status, headers: noStore });

export async function POST(request: Request, { params }: { params: Promise<{ interviewId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return reply({ error: "Sign in required." }, 401);
  const { interviewId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(interviewId)) return reply({ error: "Interview not found." }, 404);
  if (!transcriptionConfigured()) return reply({ error: "Transcription is not configured." }, 503);
  let form: FormData;
  try { form = await request.formData(); } catch { return reply({ error: "The recording could not be read." }, 400); }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size < 1_500) return reply({ error: "No final question was recorded." }, 400);
  if (audio.size > INTERVIEW_MAX_AUDIO_BYTES) return reply({ error: "That recording is too large." }, 413);
  const durationMs = Number(form.get("duration_ms"));
  if (!Number.isFinite(durationMs) || durationMs < 2_000 || durationMs > 45_000) return reply({ error: "The final question was too short or too long." }, 400);
  const db = adminDb();
  const { error: contextError } = await db.rpc("gamdir_interview_final_context", { p_interview_id: interviewId, p_user_id: userId });
  if (contextError) {
    if (contextError.message.includes("not_found")) return reply({ error: "Interview not found." }, 404);
    if (contextError.message.includes("already_submitted") || contextError.message.includes("unavailable")) return reply({ error: "The final question has already been submitted." }, 409);
    return reply({ error: "The interview is not ready for a final question." }, 409);
  }
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const { mime, extension } = normalizeAudioType(audio.type);
  const audioPath = `${userId}/${interviewId}/final-${randomUUID()}.${extension}`;
  const { error: uploadError } = await db.storage.from(BUCKET).upload(audioPath, Buffer.from(bytes), { contentType: mime, upsert: false, cacheControl: "3600" });
  if (uploadError) return reply({ error: "The recording could not be stored. Please retry." }, 503);
  const cleanup = async () => { try { await db.storage.from(BUCKET).remove([audioPath]); } catch { /* best effort */ } };
  let transcript = "";
  try {
    const result = await transcribeInterviewAudio(new Blob([bytes], { type: mime }), extension);
    transcript = sanitizeTranscript(result.text);
  } catch {
    await cleanup();
    return reply({ error: "We could not transcribe that question. Please try again." }, 502);
  }
  if (transcript.length < 2) { await cleanup(); return reply({ error: "We did not hear a final question." }, 422); }
  const answer = await answerFinalQuestion(transcript);
  const { data: completeData, error: completeError } = await db.rpc("gamdir_interview_complete_final", {
    p_interview_id: interviewId, p_user_id: userId,
    p_final_question: "Thank you for your answers. Before we conclude, do you have one final question for me about the Gamdir platform?",
    p_final_transcript: transcript, p_final_answer: answer, p_final_audio_path: audioPath,
  });
  if (completeError) { await cleanup(); if (completeError.message.includes("already_submitted")) return reply({ error: "The final question has already been submitted." }, 409); return reply({ error: "The interview could not be submitted." }, 503); }
  const result = (Array.isArray(completeData) ? completeData[0] : completeData) as {
    status?: string; overall_score?: number | string; recommendation?: string;
    auto_approved?: boolean; attempts_remaining?: number; locked?: boolean;
  } | null;
  const status = result?.status === "approved" ? "approved" : result?.status === "rejected" ? "rejected" : "pending_review";
  return reply({
    status,
    overallScore: result?.overall_score === null || result?.overall_score === undefined ? null : Number(result.overall_score),
    recommendation: result?.recommendation === "approve" || result?.recommendation === "reject" ? result.recommendation : null,
    autoApproved: result?.auto_approved === true,
    attemptsRemaining: Number.isFinite(Number(result?.attempts_remaining)) ? Number(result?.attempts_remaining) : null,
    locked: result?.locked === true,
    transcript,
    answer,
  }, 200);
}
