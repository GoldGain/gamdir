import "server-only";

import { sanitizeTranscript } from "@/lib/interview-policy";

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";

export function transcriptionConfigured() {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

export type TranscriptionResult = { text: string; durationSeconds: number | null };

/**
 * Groq's whisper-large-v3 endpoint. The audio is the browser recording of the
 * LiveKit microphone track; it is never persisted publicly.
 */
export async function transcribeInterviewAudio(audio: Blob, extension: string): Promise<TranscriptionResult> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error("interview_transcription_not_configured");

  const form = new FormData();
  form.append("file", audio, `answer.${extension}`);
  form.append("model", process.env.GROQ_TRANSCRIPTION_MODEL?.trim() || "whisper-large-v3");
  form.append("language", "en");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("prompt", "This is a spoken onboarding interview answer for an AI data annotation platform. Transcribe verbatim, including filler words and corrections.");

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(GROQ_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        // Two attempts must fit inside the 60s Vercel function budget alongside DeepSeek.
        signal: AbortSignal.timeout(14_000),
        cache: "no-store",
      });
      if (!response.ok) continue;
      const body = await response.json() as { text?: unknown; duration?: unknown };
      const text = typeof body.text === "string" ? sanitizeTranscript(body.text) : "";
      if (!text) return { text: "", durationSeconds: null };
      const duration = Number(body.duration);
      return { text, durationSeconds: Number.isFinite(duration) ? duration : null };
    } catch {
      // Retry once; a transient Groq failure should not lose the answer.
    }
  }
  throw new Error("interview_transcription_failed");
}
