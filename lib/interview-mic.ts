/**
 * Browser microphone helpers for the AI voice interview.
 *
 * The interview uses exactly ONE capture path: `getUserMedia` → `AnalyserNode`
 * (live level meter) + `MediaRecorder` (the answer uploaded to the server,
 * where Groq Whisper transcribes it). The browser SpeechRecognition API and
 * the LiveKit WebRTC microphone are deliberately NOT used while recording, so
 * they can never compete for the microphone with the recorder.
 */

export type MicEnvironment = {
  /** `window.isSecureContext` — getUserMedia and MediaRecorder need HTTPS. */
  secure: boolean;
  /** `navigator.mediaDevices.getUserMedia` exists. */
  mediaDevices: boolean;
  /** `window.MediaRecorder` exists. */
  recorder: boolean;
};

export type MicEnvironmentStatus =
  | { ok: true; code: "ok"; message: "" }
  | { ok: false; code: "insecure_context" | "no_media_devices" | "no_recorder"; message: string };

export const INSECURE_CONTEXT_MESSAGE =
  "The microphone only works on a secure HTTPS connection. Open https://gamdir.com in your browser (not an http:// address or a preview link) and reload this page.";

export function micEnvironmentStatus(env: MicEnvironment): MicEnvironmentStatus {
  if (!env.secure) return { ok: false, code: "insecure_context", message: INSECURE_CONTEXT_MESSAGE };
  if (!env.mediaDevices) {
    return {
      ok: false,
      code: "no_media_devices",
      message: "This browser does not give the page access to a microphone. Open gamdir.com in the latest Chrome, Safari, Edge or Firefox. If this page is inside an app (Facebook, Instagram, Messenger, WhatsApp, LinkedIn), open the menu and choose “Open in browser”.",
    };
  }
  if (!env.recorder) {
    return { ok: false, code: "no_recorder", message: "This browser cannot record audio. Update to the latest Chrome, Safari, Edge or Firefox, then reload this page." };
  }
  return { ok: true, code: "ok", message: "" };
}

export type MicFailureKind = "denied" | "missing" | "busy" | "constraint" | "insecure" | "unsupported" | "unknown";

export type MicFailure = { kind: MicFailureKind; name: string; message: string };

const DENIED_MESSAGE = "Microphone access was blocked. Allow the microphone for gamdir.com (tap the lock icon or the site settings in your browser), then tap “Enable microphone” again.";

/**
 * Map a getUserMedia / MediaRecorder failure to an actionable message.
 * Never returns an empty string: the UI must always explain what to do.
 */
export function micErrorMessage(error: unknown): MicFailure {
  const name = typeof error === "object" && error && "name" in error ? String((error as { name: unknown }).name) : "";
  const rawMessage = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : typeof error === "object" && error && "message" in error && typeof (error as { message: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return { kind: "denied", name: name || "NotAllowedError", message: DENIED_MESSAGE };
    case "NotFoundError":
    case "DevicesNotFoundError":
      return { kind: "missing", name, message: "No microphone was found. Connect a microphone or headset, then tap “Enable microphone” again." };
    case "NotReadableError":
    case "TrackStartError":
      return { kind: "busy", name, message: "Your microphone could not start. It may be in use by another app (a call, Zoom, Teams, a screen recorder) or blocked by a device switch. Close that app or unplug and reconnect the microphone, then try again." };
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return { kind: "constraint", name, message: "The selected microphone is no longer available. Choose another microphone from the list, then try again." };
    case "AbortError":
      return { kind: "unknown", name, message: "The microphone request was interrupted. Tap “Enable microphone” again." };
    case "NotSupportedError":
    case "TypeError":
      return { kind: rawMessage.toLowerCase().includes("secure") ? "insecure" : "unsupported", name, message: rawMessage.toLowerCase().includes("secure") ? INSECURE_CONTEXT_MESSAGE : "This browser could not start the microphone. Try the latest Chrome, Safari, Edge or Firefox." };
    default:
      return { kind: "unknown", name: name || "Error", message: rawMessage ? `The microphone could not start: ${rawMessage.slice(0, 160)}` : "The microphone could not start. Tap “Enable microphone” again, or reload the page." };
  }
}

export type MicProcessing = "standard" | "reduced";

/**
 * Audio constraints. `deviceId: { exact }` pins the chosen microphone; the
 * caller retries without the pin when the device disappeared (Overconstrained).
 */
export function audioConstraints(deviceId?: string | null, processing: MicProcessing = "standard"): MediaStreamConstraints {
  const audio: MediaTrackConstraints = { channelCount: 1, autoGainControl: true, echoCancellation: true, noiseSuppression: true };
  if (processing === "reduced") {
    // Some USB / Bluetooth / Android microphones go nearly silent when the
    // browser's noise suppression or echo cancellation is applied.
    audio.echoCancellation = false;
    audio.noiseSuppression = false;
  }
  if (deviceId) audio.deviceId = { exact: deviceId };
  return { audio, video: false };
}

export function microphoneLabel(label: string | null | undefined, index: number): string {
  const clean = (label ?? "").replace(/\s+/g, " ").trim();
  return clean || `Microphone ${index + 1}`;
}

/** Recorder container preference; Safari (iOS/macOS) only supports audio/mp4. */
export const RECORDER_MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"] as const;

export function pickRecorderMime(isSupported: (type: string) => boolean): string {
  for (const type of RECORDER_MIME_TYPES) {
    try {
      if (isSupported(type)) return type;
    } catch {
      // Safari throws for unknown types instead of returning false.
    }
  }
  return "";
}

export const MIN_RECORDING_BYTES = 1_500;
export const SILENT_PEAK = 0.012;

/**
 * Decide whether a recording is worth uploading. The client NEVER drops a
 * recording because its own level meter looked quiet: the level meter depends
 * on an AudioContext that some mobile browsers keep suspended, which would
 * silently throw away real speech. The server transcription is the source of
 * truth; `silentHint` is only an advisory shown next to the upload.
 */
export function speechGate(input: { blobBytes: number; peakLevel: number; analyserHealthy: boolean }): { upload: boolean; silentHint: boolean } {
  return {
    upload: input.blobBytes >= MIN_RECORDING_BYTES,
    silentHint: input.analyserHealthy && input.peakLevel < SILENT_PEAK,
  };
}

/** Root-mean-square amplitude (0–1) → 0–1 meter value. */
export function normalizeMicLevel(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  return Math.max(0, Math.min(1, (rms - 0.004) / 0.1));
}

export function micLevelLabel(level: number): "Silent" | "Quiet" | "Good" | "Loud" {
  if (level < 0.04) return "Silent";
  if (level < 0.25) return "Quiet";
  if (level < 0.8) return "Good";
  return "Loud";
}

/** A recording that captured (almost) no audible signal. */
export function recordingLooksSilent(peakLevel: number): boolean {
  return !(peakLevel >= SILENT_PEAK);
}

export const NO_SPEECH_CLIENT_MESSAGE =
  "We didn’t hear any speech. Pick the right microphone in the “Microphone” list, unmute it, then press Start answer and speak clearly.";

export type MicDiagnosticEvent =
  | "mic_requested" | "mic_acquired" | "mic_failed" | "mic_device_changed" | "room_connected" | "room_failed"
  | "recording_started" | "recording_stopped" | "no_speech" | "answer_accepted" | "answer_error";

export const MIC_DIAGNOSTIC_EVENTS: MicDiagnosticEvent[] = [
  "mic_requested", "mic_acquired", "mic_failed", "mic_device_changed", "room_connected", "room_failed",
  "recording_started", "recording_stopped", "no_speech", "answer_accepted", "answer_error",
];

export function isMicDiagnosticEvent(value: unknown): value is MicDiagnosticEvent {
  return typeof value === "string" && (MIC_DIAGNOSTIC_EVENTS as string[]).includes(value);
}

/** Trim, cap and flatten a diagnostics payload so it can never bloat a request. */
export function sanitizeDiagnostics(details: unknown, limit = 4_000): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!details || typeof details !== "object" || Array.isArray(details)) return out;
  let budget = limit;
  for (const [key, value] of Object.entries(details as Record<string, unknown>).slice(0, 24)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    let normalized: string | number | boolean | null;
    if (typeof value === "number") normalized = Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
    else if (typeof value === "boolean" || value === null) normalized = value;
    else if (value === undefined) continue;
    else normalized = String(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
    budget -= String(normalized).length;
    if (budget < 0) break;
    out[key] = normalized;
  }
  return out;
}
