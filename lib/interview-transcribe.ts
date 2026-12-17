import "server-only";

import { sanitizeTranscript } from "@/lib/interview-policy";

export type TranscriptionResult = { text: string; durationSeconds: number | null; provider?: string };

type Provider = { name: string; endpoint: string; key: string; model: string };

/**
 * Server-side speech-to-text for the browser MediaRecorder upload.
 *
 * Groq Whisper is primary; an OpenAI Whisper-compatible provider is used as a
 * fallback when OPENAI_API_KEY is configured (or when Groq is missing). The
 * client never runs SpeechRecognition: one capture path, one transcription
 * source of truth.
 */
function providers(): Provider[] {
  const list: Provider[] = [];
  const groq = process.env.GROQ_API_KEY?.trim();
  if (groq) {
    list.push({
      name: "groq",
      endpoint: process.env.GROQ_TRANSCRIPTION_URL?.trim() || "https://api.groq.com/openai/v1/audio/transcriptions",
      key: groq,
      model: process.env.GROQ_TRANSCRIPTION_MODEL?.trim() || "whisper-large-v3",
    });
  }
  const openai = process.env.OPENAI_API_KEY?.trim();
  if (openai) {
    list.push({
      name: "openai",
      endpoint: process.env.OPENAI_TRANSCRIPTION_URL?.trim() || "https://api.openai.com/v1/audio/transcriptions",
      key: openai,
      model: process.env.OPENAI_TRANSCRIPTION_MODEL?.trim() || "whisper-1",
    });
  }
  return list;
}

export function transcriptionConfigured() {
  return providers().length > 0;
}

function transcriptionForm(provider: Provider, audio: Blob, extension: string) {
  const form = new FormData();
  form.append("file", audio, `answer.${extension}`);
  form.append("model", provider.model);
  form.append("language", "en");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("prompt", "This is a spoken onboarding interview answer for an AI data annotation platform. Transcribe verbatim, including filler words and corrections.");
  return form;
}

export async function transcribeInterviewAudio(audio: Blob, extension: string): Promise<TranscriptionResult> {
  const list = providers();
  if (!list.length) throw new Error("interview_transcription_not_configured");

  let answeredEmpty = false;
  let lastError = "";
  for (const provider of list) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(provider.endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${provider.key}` },
          body: transcriptionForm(provider, audio, extension),
          // Attempts must fit inside the 60s Vercel function budget alongside DeepSeek.
          signal: AbortSignal.timeout(14_000),
          cache: "no-store",
        });
        if (!response.ok) {
          lastError = `${provider.name}_http_${response.status}`;
          continue;
        }
        const body = await response.json() as { text?: unknown; duration?: unknown };
        const text = typeof body.text === "string" ? sanitizeTranscript(body.text) : "";
        if (!text) {
          // A real recording of speech should never transcribe to nothing; give
          // the next provider a chance before reporting "no speech".
          answeredEmpty = true;
          break;
        }
        const duration = Number(body.duration);
        return { text, durationSeconds: Number.isFinite(duration) ? duration : null, provider: provider.name };
      } catch (error) {
        lastError = `${provider.name}_${error instanceof Error ? error.name : "error"}`;
      }
    }
  }
  if (answeredEmpty) return { text: "", durationSeconds: null };
  console.error("interview_transcription_failed", lastError.slice(0, 200));
  throw new Error("interview_transcription_failed");
}
