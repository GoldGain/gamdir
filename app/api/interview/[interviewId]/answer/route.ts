import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { evaluateAnswer, type InterviewTurn } from "@/lib/interview-ai";
import {
  FINAL_QUESTION_PROMPT,
  INTERVIEW_MAX_AUDIO_BYTES,
  clampAnswerDuration,
  normalizeAudioType,
  sanitizeTranscript,
} from "@/lib/interview-policy";
import { transcribeInterviewAudio, transcriptionConfigured } from "@/lib/interview-transcribe";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

const BUCKET = "gamdir-interview-recordings";
const noStore = { "Cache-Control": "no-store" };

function reply(body: object, status: number) {
  return NextResponse.json(body, { status, headers: noStore });
}

type ContextRow = {
  question: string;
  question_index: number;
  total_questions: number;
  status: string;
  answers: { question?: string; transcript?: string; score?: number }[];
  room_name: string;
};

export async function POST(request: Request, { params }: { params: Promise<{ interviewId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return reply({ error: "Sign in required." }, 401);

  const { interviewId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(interviewId)) return reply({ error: "Interview not found." }, 404);
  if (!transcriptionConfigured()) return reply({ error: "Transcription is not configured.", code: "interview_transcription_not_configured" }, 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return reply({ error: "The recording could not be read." }, 400);
  }

  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size < 1_500) return reply({ error: "No audio was recorded. Please try that answer again." }, 400);
  if (audio.size > INTERVIEW_MAX_AUDIO_BYTES) return reply({ error: "That recording is too large. Please keep answers under 45 seconds." }, 413);
  // Read the upload once; Groq and the private bucket both consume these bytes.
  const audioBytes = new Uint8Array(await audio.arrayBuffer());

  const index = Number(form.get("index"));
  if (!Number.isInteger(index) || index < 0 || index > 4) return reply({ error: "Invalid question index." }, 400);
  const durationMs = clampAnswerDuration(Number(form.get("duration_ms")));
  if (durationMs < 2_000) return reply({ error: "The answer was too short to evaluate. Please speak for at least a few seconds." }, 400);

  const db = adminDb();
  const { data, error } = await db.rpc("gamdir_interview_answer_context", {
    p_interview_id: interviewId,
    p_user_id: userId,
    p_index: index,
  });
  if (error) {
    if (error.message.includes("interview_not_found")) return reply({ error: "Interview not found." }, 404);
    if (error.message.includes("interview_question_out_of_order") || error.message.includes("interview_not_active")) {
      return reply({ error: "This question has already been submitted. Refresh to see the current question.", code: "interview_out_of_order" }, 409);
    }
    console.error("interview_context_failed", error.message.slice(0, 300));
    return reply({ error: "The interview state could not be confirmed. Please retry." }, 503);
  }
  const context = (Array.isArray(data) ? data[0] : data) as ContextRow | null;
  if (!context || !context.question) return reply({ error: "Interview question unavailable." }, 409);

  const { mime, extension } = normalizeAudioType(audio.type);
  const audioPath = `${userId}/${interviewId}/${index}-${randomUUID()}.${extension}`;
  const { error: uploadError } = await db.storage.from(BUCKET).upload(audioPath, Buffer.from(audioBytes), {
    contentType: mime,
    upsert: false,
    cacheControl: "3600",
  });
  if (uploadError) {
    console.error("interview_upload_failed", uploadError.message.slice(0, 300));
    return reply({ error: "The recording could not be stored. Please retry." }, 503);
  }

  const cleanup = async () => {
    try { await db.storage.from(BUCKET).remove([audioPath]); } catch { /* best effort */ }
  };

  let transcript: string;
  try {
    const result = await transcribeInterviewAudio(new Blob([audioBytes], { type: mime }), extension);
    transcript = sanitizeTranscript(result.text);
  } catch (transcriptionError) {
    console.error("interview_transcription_failed", transcriptionError instanceof Error ? transcriptionError.message.slice(0, 300) : "unknown");
    await cleanup();
    return reply({ error: "We could not transcribe that answer. Please try speaking it again.", code: "interview_transcription_failed" }, 502);
  }
  if (transcript.length < 2) {
    await cleanup();
    return reply({ error: "We did not hear any speech. Check your microphone and try that answer again.", code: "interview_no_speech" }, 422);
  }

  const history: InterviewTurn[] = (context.answers ?? []).flatMap((answer) => {
    const question = typeof answer?.question === "string" ? answer.question : "";
    const text = typeof answer?.transcript === "string" ? answer.transcript : "";
    const score = Number(answer?.score);
    return question && text ? [{ question, transcript: text, score: Number.isFinite(score) ? score : 0 }] : [];
  });

  const evaluation = await evaluateAnswer({ question: context.question, transcript, index, history });
  if (!evaluation.nextQuestion && index < 4) {
    await cleanup();
    return reply({ error: "The next question could not be prepared. Please retry this answer.", code: "interview_evaluation_failed" }, 502);
  }

  const { data: recorded, error: recordError } = await db.rpc("gamdir_interview_record_answer", {
    p_interview_id: interviewId,
    p_user_id: userId,
    p_index: index,
    p_question: context.question,
    p_transcript: transcript,
    p_score: evaluation.score,
    p_feedback: evaluation.feedback,
    p_audio_path: audioPath,
    p_duration_ms: durationMs,
    p_next_question: evaluation.nextQuestion,
    p_fallback: evaluation.fallback,
  });
  if (recordError) {
    console.error("interview_record_failed", recordError.message.slice(0, 300));
    await cleanup();
    return reply({ error: "The answer could not be saved. Please retry." }, 503);
  }

  const row = (Array.isArray(recorded) ? recorded[0] : recorded) as { status: string; next_index: number; overall_score: number | null; recommendation: string | null } | null;
  const completed = row?.status === "pending_review";
  return reply({
    status: row?.status ?? "in_progress",
    completed,
    index,
    nextIndex: completed ? 5 : row?.next_index ?? index + 1,
    transcript,
    score: evaluation.score,
    feedback: evaluation.feedback,
    fallback: evaluation.fallback,
    finalQuestionPrompt: !completed && row?.next_index === 5 ? FINAL_QUESTION_PROMPT : null,
    nextQuestion: completed || row?.next_index === 5 ? null : evaluation.nextQuestion,
    overallScore: row?.overall_score ?? null,
    recommendation: row?.recommendation ?? null,
  }, 200);
}
