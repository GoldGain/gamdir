"use client";

import { Room, RoomEvent } from "livekit-client";
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { FINAL_COMPLETION_MESSAGE, FINAL_QUESTION_PROMPT, formatClock, type InterviewAnswer, type InterviewQuestion } from "@/lib/interview-policy";
import { startSpeechPlayback } from "@/lib/interview-speech";
import {
  audioConstraints,
  micEnvironmentStatus,
  micErrorMessage,
  microphoneLabel,
  micLevelLabel,
  normalizeMicLevel,
  NO_SPEECH_CLIENT_MESSAGE,
  pickRecorderMime,
  sanitizeDiagnostics,
  SILENT_PEAK,
  speechGate,
  type MicDiagnosticEvent,
  type MicEnvironmentStatus,
  type MicFailure,
  type MicProcessing,
} from "@/lib/interview-mic";

type Phase = "idle" | "connecting" | "speaking" | "ready" | "recording" | "processing" | "feedback" | "complete" | "error";

type Session = { interviewId: string; attemptNumber: number; token: string; url: string };
type MicStatus = "idle" | "requesting" | "ready" | "error" | "unavailable";
type MicDevice = { deviceId: string; label: string };
type MicResult = { ok: true } | { ok: false; failure: MicFailure };

export type InterviewStudioProps = {
  resume: {
    interviewId: string;
    attemptNumber: number;
    token: string;
    url: string;
    questions: InterviewQuestion[];
    answers: InterviewAnswer[];
    currentIndex: number;
  } | null;
  totalQuestions: number;
  maxSeconds: number;
  minSeconds: number;
  attemptsRemaining: number;
};

type Outcome = {
  status: "approved" | "rejected" | "pending_review";
  overallScore: number | null;
  attemptsRemaining: number | null;
  locked: boolean;
};

const LISTENING_FOR = [
  ["01", "Your story", "Background, motivation and how you communicate."],
  ["02", "Quality instinct", "How you spot subtle errors and protect data quality."],
  ["03", "Judgment", "What you do when instructions are ambiguous."],
  ["04", "Coachability", "How you respond to feedback and correction."],
  ["05", "Reliability", "How you keep standards high across long sessions."],
] as const;

const BARS = 32;

function MicIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" />
    </svg>
  );
}

function SparkIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8M8.4 15.6l-2.8 2.8" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.2 4.2L19 6.8" />
    </svg>
  );
}

function pickEnglishVoice() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  return voices.find((voice) => /Google UK English Female/i.test(voice.name))
    ?? voices.find((voice) => /Samantha|Ava|Allison|Serena|Jenny|Aria/i.test(voice.name))
    ?? voices.find((voice) => voice.lang === "en-US" && voice.localService)
    ?? voices.find((voice) => voice.lang?.startsWith("en"))
    ?? null;
}

/** Checks HTTPS, getUserMedia and MediaRecorder before any capture is attempted. */
function detectMicEnvironment(): MicEnvironmentStatus {
  if (typeof window === "undefined") return { ok: true, code: "ok", message: "" };
  return micEnvironmentStatus({
    secure: window.isSecureContext === true,
    mediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    recorder: typeof MediaRecorder !== "undefined",
  });
}

function createAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function readStoredMic(): string {
  try {
    return window.localStorage.getItem("gamdir-interview-mic") ?? "";
  } catch {
    return "";
  }
}

function storeMic(deviceId: string) {
  try {
    if (deviceId) window.localStorage.setItem("gamdir-interview-mic", deviceId);
    else window.localStorage.removeItem("gamdir-interview-mic");
  } catch {
    // Private browsing can refuse storage; the in-memory choice still applies.
  }
}

const MIC_METER_BARS = 18;

/** Live microphone meter + device picker + explicit permission button. */
function MicPanel(props: {
  compact?: boolean;
  status: MicStatus;
  error: string;
  environment: MicEnvironmentStatus | null;
  devices: MicDevice[];
  selected: string;
  levelRef: MutableRefObject<number>;
  quiet: boolean;
  listening: boolean;
  processing: MicProcessing;
  disabled?: boolean;
  onEnable: () => void;
  onSelect: (deviceId: string) => void;
  onProcessing: (processing: MicProcessing) => void;
}) {
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const [open, setOpen] = useState(false);
  const ready = props.status === "ready";
  const requesting = props.status === "requesting";
  const blocked = props.error && props.status !== "ready";

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const level = props.levelRef.current;
      barsRef.current.forEach((bar, index) => {
        if (!bar) return;
        const shape = 0.25 + 0.75 * Math.abs(Math.sin(performance.now() / 220 + index * 0.7));
        const value = Math.max(0.08, Math.min(1, level * 1.35 * shape));
        bar.style.transform = `scaleY(${value.toFixed(3)})`;
        bar.style.backgroundColor = level > 0.5 ? "#fb7185" : level > 0.04 ? "#2ee6c8" : "rgba(148,163,184,.35)";
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [props.levelRef]);

  const statusTone = ready ? (props.quiet ? "text-amber-200" : "text-[#8de7d9]") : blocked ? "text-rose-200" : "text-slate-400";
  const statusText = ready
    ? props.listening ? "Recording your answer…" : props.quiet ? "No sound detected — check the microphone and unmute it." : "Microphone is hearing you."
    : requesting ? "Waiting for your permission…"
    : props.status === "error" ? "Microphone problem"
    : props.status === "unavailable" ? "Microphone unavailable" : "Microphone not enabled";

  return (
    <div className={`rounded-2xl border ${ready ? "border-[#2ee6c8]/25" : blocked ? "border-rose-300/25" : "border-white/[.08]"} bg-white/[.025] p-4 ${props.compact ? "" : "sm:p-5"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs font-medium text-white">
          <MicIcon className="h-4 w-4 text-[#7edfcf]" /> Microphone
          <span className={`text-[10px] font-normal ${statusTone}`} role="status" aria-live="polite">· {statusText}</span>
        </p>
        {!ready && (
          <button type="button" onClick={props.onEnable} disabled={requesting || props.disabled} className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#8dfff0] to-[#2ee6c8] px-4 py-2 text-xs font-semibold text-[#04211d] transition hover:shadow-[0_0_24px_rgba(46,230,200,.4)] disabled:cursor-wait disabled:opacity-60">
            <MicIcon className="h-3.5 w-3.5" />
            {requesting ? "Requesting permission…" : props.status === "error" ? "Enable microphone again" : "Enable microphone"}
          </button>
        )}
      </div>
      <div className="mt-3 flex h-9 items-center gap-1" aria-hidden="true">
        {Array.from({ length: MIC_METER_BARS }, (_, index) => (
          <span key={index} ref={(node) => { barsRef.current[index] = node; }} className="h-8 w-1.5 origin-center rounded-full transition-colors" style={{ transform: "scaleY(0.08)", backgroundColor: "rgba(148,163,184,.35)" }} />
        ))}
      </div>
      {ready && !props.quiet && <p className="mt-1 text-[10px] text-slate-500">Speak a few words: the bars should move. This is the microphone the interviewer records.</p>}
      {!ready && !blocked && !requesting && <p className="mt-1 text-[10px] text-slate-500">Tap “Enable microphone” and allow access when your browser asks. We ask before the interview starts so nothing interrupts your answers.</p>}

      {props.devices.length > 1 && (
        <label className="mt-3 block text-[10px] uppercase tracking-[.14em] text-slate-500">
          Select microphone
          <select
            aria-label="Select microphone"
            value={props.selected}
            disabled={props.disabled}
            onChange={(event) => props.onSelect(event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0a1520] px-3 py-2 text-xs normal-case tracking-normal text-white outline-none focus:border-[#2ee6c8]/50 disabled:opacity-60"
          >
            <option value="">System default microphone</option>
            {props.devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label}</option>
            ))}
          </select>
        </label>
      )}
      {(props.environment && !props.environment.ok) && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-xs leading-5 text-rose-100">{props.environment.message}</p>}
      {props.error && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-xs leading-5 text-rose-100">{props.error}</p>}
      {!props.compact && ready && (
        <button type="button" onClick={() => setOpen((value) => !value)} className="mt-2 text-[10px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline">
          {open ? "Hide microphone troubleshooting" : "Microphone not working?"}
        </button>
      )}
      {!props.compact && open && ready && (
        <label className="mt-2 flex items-start gap-2 rounded-lg border border-white/[.06] p-2 text-[10px] leading-4 text-slate-400">
          <input type="checkbox" className="mt-0.5" checked={props.processing === "reduced"} onChange={(event) => props.onProcessing(event.target.checked ? "reduced" : "standard")} />
          Turn off noise suppression and echo cancellation (try this if your microphone is muted, very quiet or a USB/Bluetooth headset).
        </label>
      )}
    </div>
  );
}

export function InterviewStudio({ resume, totalQuestions, maxSeconds, minSeconds, attemptsRemaining }: InterviewStudioProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [question, setQuestion] = useState<InterviewQuestion | null>(resume?.questions[resume.currentIndex] ?? null);
  const [questionIndex, setQuestionIndex] = useState(resume?.currentIndex ?? 0);
  const [answers, setAnswers] = useState<InterviewAnswer[]>(resume?.answers ?? []);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [lastFeedback, setLastFeedback] = useState<{ score: number; feedback: string; transcript: string } | null>(null);
  const [overall, setOverall] = useState<{ score: number | null; recommendation: string | null } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [audioUnlocking, setAudioUnlocking] = useState(false);
  const [audioError, setAudioError] = useState("");
  const [audioNeedsRetry, setAudioNeedsRetry] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatus>("idle");
  const [micError, setMicError] = useState("");
  const [micEnvironment, setMicEnvironment] = useState<MicEnvironmentStatus | null>(null);
  const [micDevices, setMicDevices] = useState<MicDevice[]>([]);
  const [selectedMic, setSelectedMic] = useState("");
  const [micQuiet, setMicQuiet] = useState(false);
  const [micProcessing, setMicProcessing] = useState<MicProcessing>("standard");
  const [finale, setFinale] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const roomRef = useRef<Room | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sinkRef = useRef<GainNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const peakRef = useRef(0);
  const analyserHealthyRef = useRef(false);
  const levelRef = useRef(0);
  const quietSinceRef = useRef<number | null>(null);
  const levelLabelRef = useRef<"Silent" | "Quiet" | "Good" | "Loud">("Silent");
  const micStatusRef = useRef<MicStatus>("idle");
  const micDevicesRef = useRef<MicDevice[]>([]);
  const selectedMicRef = useRef("");
  const micProcessingRef = useRef<MicProcessing>("standard");
  const micLabelRef = useRef("");
  const diagQueueRef = useRef<{ event: MicDiagnosticEvent; details: Record<string, unknown> }[]>([]);
  const retryRef = useRef<{ blob: Blob; durationMs: number; index: number } | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const speechSeqRef = useRef(0);
  const questionRef = useRef<InterviewQuestion | null>(question);
  const indexRef = useRef(questionIndex);
  const finaleRef = useRef(false);
  const speakRef = useRef<(text: string, onDone: () => void) => void>(() => undefined);
  const speechRetryRef = useRef<{ text: string; onDone: () => void } | null>(null);
  const stopRecordingRef = useRef<() => void>(() => undefined);

  useEffect(() => { questionRef.current = question; }, [question]);
  useEffect(() => { indexRef.current = questionIndex; }, [questionIndex]);
  useEffect(() => { finaleRef.current = finale; }, [finale]);
  useEffect(() => { micStatusRef.current = micStatus; }, [micStatus]);
  useEffect(() => { micDevicesRef.current = micDevices; }, [micDevices]);
  useEffect(() => { selectedMicRef.current = selectedMic; }, [selectedMic]);
  useEffect(() => { micProcessingRef.current = micProcessing; }, [micProcessing]);

  const setPhaseSafe = useCallback((next: Phase) => {
    phaseRef.current = next;
    if (mountedRef.current) setPhase(next);
  }, []);

  const stopVisualizer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    for (const bar of barRefs.current) {
      if (bar) bar.style.transform = "scaleY(0.18)";
    }
  }, []);

  /**
   * Single metering loop for the whole session. It drives the meter and the
   * on-screen bars, and records the peak level of each answer as an advisory
   * signal only (it never blocks an upload).
   */
  const visualizer = useCallback(() => {
    if (rafRef.current !== null) return;
    const data = new Uint8Array(512);
    let lastLabelAt = 0;
    const tick = () => {
      const analyser = analyserRef.current;
      const context = audioContextRef.current;
      if (!analyser || !context || context.state === "closed") { rafRef.current = null; return; }
      analyserHealthyRef.current = context.state === "running";
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const value = (data[i] - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / data.length);
      const level = normalizeMicLevel(rms);
      levelRef.current = level;
      const recording = phaseRef.current === "recording";
      if (recording && rms > peakRef.current) peakRef.current = rms;
      const now = performance.now();
      if (now - lastLabelAt > 70) {
        lastLabelAt = now;
        const label = micLevelLabel(level);
        if (label !== levelLabelRef.current) levelLabelRef.current = label;
        const quietNow = analyserHealthyRef.current && rms < SILENT_PEAK;
        if (quietNow) quietSinceRef.current ??= now; else quietSinceRef.current = null;
        const quietFor = quietNow && quietSinceRef.current !== null ? now - quietSinceRef.current : 0;
        const quiet = quietFor > 2_500 && ["idle", "ready", "speaking", "recording"].includes(phaseRef.current);
        setMicQuiet((previous) => (previous === quiet ? previous : quiet));
      }
      const wave = now / 180;
      barRefs.current.forEach((bar, index) => {
        if (!bar) return;
        const barLevel = recording
          ? 0.18 + Math.min(1, rms * 9) * (0.55 + 0.45 * Math.abs(Math.sin(wave + index * 0.55)))
          : 0.14 + 0.12 * Math.abs(Math.sin(wave + index * 0.3));
        bar.style.transform = `scaleY(${Math.max(0.08, Math.min(1, barLevel)).toFixed(3)})`;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  /** Device / AudioContext snapshot attached to every diagnostic event. */
  const deviceSnapshot = useCallback(() => {
    const track = streamRef.current?.getAudioTracks()[0];
    let settings: MediaTrackSettings = {};
    try { settings = track?.getSettings() ?? {}; } catch { /* some browsers refuse on ended tracks */ }
    const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
    return {
      ua: userAgent.slice(0, 240),
      mobile: /Mobi|Android|iPhone|iPad|iPod/i.test(userAgent),
      secure: typeof window !== "undefined" && window.isSecureContext === true,
      contextState: audioContextRef.current?.state ?? "none",
      trackState: track?.readyState ?? "none",
      trackLabel: micLabelRef.current.slice(0, 80),
      sampleRate: settings.sampleRate ?? 0,
      channels: settings.channelCount ?? 0,
      echoCancellation: settings.echoCancellation ?? null,
      noiseSuppression: settings.noiseSuppression ?? null,
      autoGainControl: settings.autoGainControl ?? null,
      deviceCount: micDevicesRef.current.length,
      processing: micProcessingRef.current,
    };
  }, []);

  const report = useCallback((event: MicDiagnosticEvent, details: Record<string, unknown> = {}) => {
    const payload = sanitizeDiagnostics({ ...deviceSnapshot(), ...details });
    const active = sessionRef.current;
    if (!active) {
      if (diagQueueRef.current.length < 12) diagQueueRef.current.push({ event, details: payload });
      return;
    }
    void fetch(`/api/interview/${active.interviewId}/diagnostics`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, details: payload }),
      cache: "no-store",
      keepalive: true,
    }).catch(() => undefined);
  }, [deviceSnapshot]);

  const disconnect = useCallback(() => {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    if (feedbackTimerRef.current !== null) { window.clearTimeout(feedbackTimerRef.current); feedbackTimerRef.current = null; }
    speechSeqRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    if (recorderRef.current && recorderRef.current.state === "recording") {
      try { recorderRef.current.stop(); } catch { /* already stopped */ }
    }
    recorderRef.current = null;
    stopVisualizer();
    if (sourceRef.current) { try { sourceRef.current.disconnect(); } catch { /* already closed */ } sourceRef.current = null; }
    if (sinkRef.current) { try { sinkRef.current.disconnect(); } catch { /* already closed */ } sinkRef.current = null; }
    if (audioContextRef.current) { void audioContextRef.current.close().catch(() => undefined); audioContextRef.current = null; }
    analyserRef.current = null;
    analyserHealthyRef.current = false;
    levelRef.current = 0;
    quietSinceRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (roomRef.current) {
      const room = roomRef.current;
      roomRef.current = null;
      void room.disconnect().catch(() => undefined);
    }
    micStatusRef.current = "idle";
    if (mountedRef.current) { setMicStatus("idle"); setMicQuiet(false); }
  }, [stopVisualizer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      disconnect();
    };
  }, [disconnect]);

  /**
   * (Re)build the analyser on the getUserMedia stream. A silent sink keeps the
   * graph rendered (some WebKit/Blink versions return zeros for an analyser
   * that is not connected to the destination) without producing any sound.
   */
  const attachAnalyser = useCallback(async (stream: MediaStream) => {
    let context = audioContextRef.current;
    if (!context || context.state === "closed") {
      context = createAudioContext();
      if (!context) return false;
      audioContextRef.current = context;
    }
    try { if (context.state !== "running") await context.resume(); } catch { /* retried on the next gesture */ }
    try { sourceRef.current?.disconnect(); } catch { /* replaced below */ }
    try { sinkRef.current?.disconnect(); } catch { /* replaced below */ }
    try {
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.5;
      const sink = context.createGain();
      sink.gain.value = 0;
      source.connect(analyser);
      analyser.connect(sink);
      sink.connect(context.destination);
      sourceRef.current = source;
      sinkRef.current = sink;
      analyserRef.current = analyser;
    } catch {
      return false;
    }
    analyserHealthyRef.current = context.state === "running";
    return true;
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const seen = new Set<string>();
      const inputs: MicDevice[] = [];
      list.filter((device) => device.kind === "audioinput").forEach((device, index) => {
        const key = device.deviceId || `input-${index}`;
        if (seen.has(key)) return;
        seen.add(key);
        inputs.push({ deviceId: device.deviceId, label: microphoneLabel(device.label, index) });
      });
      if (mountedRef.current) setMicDevices(inputs);
      micDevicesRef.current = inputs;
      return inputs;
    } catch {
      return [];
    }
  }, []);

  /** getUserMedia — call it directly inside a click handler so mobile browsers keep the gesture. */
  const acquireMicrophone = useCallback(async (deviceId: string | null): Promise<MicResult> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      const failure = micErrorMessage({ name: "NotSupportedError", message: "mediaDevices" });
      return { ok: false, failure };
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(audioConstraints(deviceId, micProcessingRef.current));
    } catch (firstError) {
      const failure = micErrorMessage(firstError);
      if (deviceId && failure.kind === "constraint") {
        try {
          stream = await navigator.mediaDevices.getUserMedia(audioConstraints(null, micProcessingRef.current));
          deviceId = null;
        } catch (secondError) {
          return { ok: false, failure: micErrorMessage(secondError) };
        }
      } else {
        return { ok: false, failure };
      }
    }
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach((item) => item.stop());
      return { ok: false, failure: micErrorMessage({ name: "NotFoundError" }) };
    }
    streamRef.current?.getTracks().forEach((item) => item.stop());
    streamRef.current = stream;
    micLabelRef.current = track.label || "";
    track.onended = () => {
      if (streamRef.current !== stream || !mountedRef.current) return;
      micStatusRef.current = "error";
      setMicStatus("error");
      setMicError("Your microphone was disconnected. Reconnect it (or choose another microphone), then press Start answer again.");
      setError("Your microphone was disconnected. Reconnect it, then press Start answer again.");
      if (phaseRef.current === "recording") stopRecordingRef.current();
    };
    await attachAnalyser(stream);
    let settings: MediaTrackSettings = {};
    try { settings = track.getSettings(); } catch { /* ignore */ }
    const liveId = settings.deviceId || deviceId || "";
    selectedMicRef.current = liveId;
    if (mountedRef.current) setSelectedMic(liveId);
    storeMic(liveId);
    const devices = await refreshDevices();
    if (liveId && devices.length && !devices.some((device) => device.deviceId === liveId)) {
      selectedMicRef.current = "";
      if (mountedRef.current) setSelectedMic("");
    }
    quietSinceRef.current = null;
    levelLabelRef.current = "Silent";
    micStatusRef.current = "ready";
    if (mountedRef.current) {
      setMicStatus("ready");
      setMicError("");
      setMicDenied(false);
      setMicQuiet(false);
    }
    report("mic_acquired", { requested: deviceId ? "selected" : "default", liveDeviceTail: liveId.slice(-6), devices: devices.length });
    visualizer();
    return { ok: true };
  }, [attachAnalyser, refreshDevices, report, visualizer]);

  const failMicrophone = useCallback((failure: MicFailure) => {
    micStatusRef.current = "error";
    if (!mountedRef.current) return;
    setMicStatus("error");
    setMicError(failure.message);
    setMicDenied(failure.kind === "denied");
    report("mic_failed", { errorName: failure.name, kind: failure.kind });
  }, [report]);

  /** Explicit "Enable microphone" click: the first getUserMedia call happens inside the gesture. */
  const enableMicrophone = useCallback(async () => {
    const environment = detectMicEnvironment();
    if (!mountedRef.current) return;
    setMicEnvironment(environment);
    if (!environment.ok) {
      micStatusRef.current = "unavailable";
      setMicStatus("unavailable");
      setMicError("");
      return;
    }
    micStatusRef.current = "requesting";
    setMicStatus("requesting");
    setMicError("");
    report("mic_requested", { requested: selectedMicRef.current ? "selected" : "default" });
    const result = await acquireMicrophone(selectedMicRef.current || null);
    if (!result.ok) failMicrophone(result.failure);
  }, [acquireMicrophone, failMicrophone, report]);

  /** Used before Start interview / Resume / Start answer. Reuses a live track; re-acquires if it ended. */
  const ensureMicrophone = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    const environment = detectMicEnvironment();
    if (mountedRef.current) setMicEnvironment(environment);
    if (!environment.ok) {
      micStatusRef.current = "unavailable";
      if (mountedRef.current) { setMicStatus("unavailable"); setMicError(""); }
      return { ok: false, message: environment.message };
    }
    const track = streamRef.current?.getAudioTracks()[0];
    if (micStatusRef.current === "ready" && track && track.readyState === "live") {
      const context = audioContextRef.current;
      if (context && context.state === "suspended") { try { await context.resume(); } catch { /* meter stays silent, recording continues */ } }
      analyserHealthyRef.current = audioContextRef.current?.state === "running";
      visualizer();
      return { ok: true };
    }
    const result = await acquireMicrophone(selectedMicRef.current || null);
    if (!result.ok) {
      failMicrophone(result.failure);
      return { ok: false, message: result.failure.message };
    }
    return { ok: true };
  }, [acquireMicrophone, failMicrophone, visualizer]);

  const selectMicrophone = useCallback(async (deviceId: string) => {
    if (phaseRef.current === "recording") return;
    selectedMicRef.current = deviceId;
    setSelectedMic(deviceId);
    storeMic(deviceId);
    report("mic_device_changed", { deviceTail: deviceId.slice(-6) });
    if (micStatusRef.current !== "ready") return;
    micStatusRef.current = "requesting";
    setMicStatus("requesting");
    const result = await acquireMicrophone(deviceId || null);
    if (!result.ok) failMicrophone(result.failure);
  }, [acquireMicrophone, failMicrophone, report]);

  const changeMicProcessing = useCallback(async (processing: MicProcessing) => {
    micProcessingRef.current = processing;
    setMicProcessing(processing);
    if (micStatusRef.current === "ready" && phaseRef.current !== "recording") {
      micStatusRef.current = "requesting";
      setMicStatus("requesting");
      const result = await acquireMicrophone(selectedMicRef.current || null);
      if (!result.ok) failMicrophone(result.failure);
    }
  }, [acquireMicrophone, failMicrophone]);

  // Restore the last chosen microphone and react to devices being plugged in.
  useEffect(() => {
    setMicEnvironment(detectMicEnvironment());
    const stored = readStoredMic();
    if (stored) { selectedMicRef.current = stored; setSelectedMic(stored); }
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media?.addEventListener) return undefined;
    const onChange = () => {
      void refreshDevices().then((devices) => {
        const wanted = selectedMicRef.current;
        const track = streamRef.current?.getAudioTracks()[0];
        if (micStatusRef.current === "ready" && track?.readyState !== "live") {
          void acquireMicrophone(wanted || null).then((result) => { if (!result.ok) failMicrophone(result.failure); });
        } else if (wanted && devices.length && !devices.some((device) => device.deviceId === wanted) && phaseRef.current !== "recording") {
          void selectMicrophone("");
        }
      });
    };
    media.addEventListener("devicechange", onChange);
    return () => media.removeEventListener("devicechange", onChange);
  }, [acquireMicrophone, failMicrophone, refreshDevices, selectMicrophone]);

  useEffect(() => {
    if (!navigator.permissions?.query) return;
    let cancelled = false;
    navigator.permissions.query({ name: "microphone" as PermissionName }).then((status) => {
      if (cancelled || status.state !== "denied" || !mountedRef.current) return;
      const failure = micErrorMessage({ name: "NotAllowedError" });
      micStatusRef.current = "error";
      setMicStatus("error");
      setMicError(failure.message);
      setMicDenied(true);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  /**
   * The private room is joined for the session, but no room microphone is
   * published. The single capture path is
   * getUserMedia → MediaRecorder → /api/interview/:id/answer → server-side
   * speech-to-text.
   */
  const connectRoom = useCallback(async (credentials: Session) => {
    if (roomRef.current) {
      const previous = roomRef.current;
      roomRef.current = null;
      void previous.disconnect().catch(() => undefined);
    }
    const room = new Room({ adaptiveStream: false, dynacast: false });
    roomRef.current = room;
    room.on(RoomEvent.Disconnected, () => {
      if (phaseRef.current !== "complete" && phaseRef.current !== "idle") {
        setMessage("The voice room disconnected. Your answers already saved are safe; reconnect to continue.");
      }
    });
    try {
      await room.connect(credentials.url, credentials.token);
      report("room_connected");
    } catch (error) {
      report("room_failed", { error: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
      if (roomRef.current === room) roomRef.current = null;
      void room.disconnect().catch(() => undefined);
      // The interview itself is HTTP-based; a room failure must not block it.
    }
  }, [report]);

  const uploadFinalQuestion = useCallback(async (blob: Blob, durationMs: number) => {
    const active = sessionRef.current;
    if (!active) return;
    setPhaseSafe("processing");
    setError("");
    setMessage("Transcribing your final question and preparing the answer…");
    const form = new FormData();
    form.append("audio", blob, `final-question.${blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "mp4" : "webm"}`);
    form.append("duration_ms", String(Math.round(durationMs)));
    try {
      const response = await fetch(`/api/interview/${active.interviewId}/final-question`, { method: "POST", body: form, cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.code === "interview_no_speech" || /did not hear/i.test(String(data.error ?? ""))) {
          report("no_speech", { stage: "final", bytes: blob.size, mime: blob.type });
          if (!mountedRef.current) return;
          setMicDenied(false);
          setError("We didn’t hear a final question. Check the microphone list above, then press Start answer and ask your question again.");
          setMessage("Press Start answer and ask your question clearly.");
          setPhaseSafe("ready");
          return;
        }
        report("answer_error", { stage: "final", status: response.status });
        throw new Error(typeof data.error === "string" ? data.error : "The final question could not be processed.");
      }
      if (!mountedRef.current) return;
      report("answer_accepted", { stage: "final", bytes: blob.size, durationMs: Math.round(durationMs) });
      const resultStatus = data.status === "approved" ? "approved" : data.status === "rejected" ? "rejected" : "pending_review";
      setOutcome({
        status: resultStatus,
        overallScore: data.overallScore === null || data.overallScore === undefined ? null : Number(data.overallScore),
        attemptsRemaining: Number.isFinite(Number(data.attemptsRemaining)) ? Number(data.attemptsRemaining) : null,
        locked: data.locked === true,
      });
      const finishSubmission = () => {
        if (!mountedRef.current) return;
        setMessage("Interview complete. Preparing your result…");
        setFinale(false);
        setPhaseSafe("complete");
        disconnect();
      };
      if (typeof data.answer === "string" && data.answer.trim()) {
        setPhaseSafe("speaking");
        setMessage("The interviewer is answering your final question…");
        speakRef.current(data.answer, () => speakRef.current(FINAL_COMPLETION_MESSAGE, finishSubmission));
      } else speakRef.current(FINAL_COMPLETION_MESSAGE, finishSubmission);
    } catch (finalError) {
      if (!mountedRef.current) return;
      setError(finalError instanceof Error ? finalError.message : "The final question could not be processed.");
      setPhaseSafe("error");
      setMessage("");
    }
  }, [disconnect, report, setPhaseSafe]);

  const uploadAnswer = useCallback(async (blob: Blob, durationMs: number, index: number) => {
    const active = sessionRef.current;
    if (!active) return;
    setPhaseSafe("processing");
    setError("");
    setMessage("Transcribing and evaluating your answer…");
    retryRef.current = { blob, durationMs, index };
    const form = new FormData();
    form.append("audio", blob, `answer.${blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "mp4" : "webm"}`);
    form.append("index", String(index));
    form.append("duration_ms", String(Math.round(durationMs)));

    try {
      const response = await fetch(`/api/interview/${active.interviewId}/answer`, { method: "POST", body: form, cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.code === "interview_no_speech" || /did not hear/i.test(String(data.error ?? ""))) {
          retryRef.current = null;
          report("no_speech", { stage: "answer", index, bytes: blob.size, mime: blob.type, durationMs: Math.round(durationMs) });
          if (!mountedRef.current) return;
          setMicDenied(false);
          setError(NO_SPEECH_CLIENT_MESSAGE);
          setMessage("Press Start answer and speak clearly into the selected microphone.");
          setPhaseSafe("ready");
          return;
        }
        report("answer_error", { stage: "answer", status: response.status, code: typeof data.code === "string" ? data.code : "" });
        throw new Error(typeof data.error === "string" ? data.error : "The answer could not be processed.");
      }
      retryRef.current = null;
      report("answer_accepted", { stage: "answer", index, bytes: blob.size, durationMs: Math.round(durationMs), transcriptLength: typeof data.transcript === "string" ? data.transcript.length : 0 });
      if (mountedRef.current) {
        setLastFeedback({ score: Number(data.score) || 0, feedback: typeof data.feedback === "string" ? data.feedback : "Answer recorded.", transcript: typeof data.transcript === "string" ? data.transcript : "" });
        setAnswers((current) => [...current.filter((answer) => answer.index !== index), {
          index,
          question: questionRef.current?.text ?? "",
          transcript: typeof data.transcript === "string" ? data.transcript : "",
          score: Number(data.score) || 0,
          feedback: typeof data.feedback === "string" ? data.feedback : "",
          audio_path: "",
          duration_ms: durationMs,
          fallback: data.fallback === true,
        }].sort((a, b) => a.index - b.index));
      }

      if (data.finalQuestionPrompt || Number(data.nextIndex) >= totalQuestions) {
        setOverall({ score: data.overallScore === null ? null : Number(data.overallScore), recommendation: data.recommendation ?? null });
        setFinale(true);
        finaleRef.current = true;
        setPhaseSafe("feedback");
        setMessage("One final question — the interviewer will answer, then your interview will be submitted.");
        feedbackTimerRef.current = window.setTimeout(() => {
          if (!mountedRef.current) return;
          askQuestionRef.current({ index: totalQuestions, text: typeof data.finalQuestionPrompt === "string" ? data.finalQuestionPrompt : FINAL_QUESTION_PROMPT }, totalQuestions);
        }, 1800);
        return;
      }

      if (data.completed) {
        if (mountedRef.current) setMessage("Interview complete. Preparing your result…");
        setPhaseSafe("complete");
        disconnect();
        return;
      }

      setPhaseSafe("feedback");
      setMessage("Answer saved. Here is what the interviewer noted.");
      const nextQuestion = data.nextQuestion as string;
      const nextIndex = Number(data.nextIndex) || index + 1;
      feedbackTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return;
        askQuestionRef.current({ index: nextIndex, text: nextQuestion }, nextIndex);
      }, 2600);
    } catch (uploadError) {
      if (!mountedRef.current) return;
      setError(uploadError instanceof Error ? uploadError.message : "The answer could not be processed.");
      setPhaseSafe("error");
      setMessage("");
    }
  }, [disconnect, report, setPhaseSafe]);

  const stopRecording = useCallback(() => {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    stopVisualizer();
    const recorder = recorderRef.current;
    if (recorder && recorder.state === "recording") {
      setPhaseSafe("processing");
      setMessage("Processing your answer…");
      recorder.stop();
    }
  }, [setPhaseSafe, stopVisualizer]);
  useEffect(() => { stopRecordingRef.current = stopRecording; }, [stopRecording]);

  const startRecording = useCallback(async () => {
    if (!sessionRef.current || phaseRef.current === "recording" || phaseRef.current === "processing") return;
    if (typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. Please use the latest Chrome, Edge or Safari.");
      setPhaseSafe("error");
      return;
    }
    setError("");
    // Re-uses the already-permitted microphone; re-acquires it if the device changed or ended.
    const mic = await ensureMicrophone();
    if (!mic.ok || !streamRef.current || !mountedRef.current) {
      setError(mic.message ? `Your microphone is not ready. ${mic.message}` : "Your microphone is not ready. Tap “Enable microphone” and try again.");
      setPhaseSafe("ready");
      setMessage("Enable your microphone, then press Start answer.");
      return;
    }
    const context = audioContextRef.current;
    if (context && context.state === "suspended") { try { await context.resume(); } catch { /* recorder still captures audio */ } }
    analyserHealthyRef.current = audioContextRef.current?.state === "running";
    speechSeqRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    chunksRef.current = [];
    elapsedRef.current = 0;
    peakRef.current = 0;
    quietSinceRef.current = null;
    if (mountedRef.current) { setElapsedMs(0); setMicQuiet(false); }
    const mimeType = pickRecorderMime((type) => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(streamRef.current, mimeType ? { mimeType, audioBitsPerSecond: 64_000 } : undefined);
    } catch (recorderError) {
      try {
        recorder = new MediaRecorder(streamRef.current);
      } catch {
        const failure = micErrorMessage(recorderError);
        setError(`The recorder could not start. ${failure.message}`);
        setPhaseSafe("error");
        return;
      }
    }
    recorderRef.current = recorder;
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
    recorder.onerror = (event) => {
      const failure = micErrorMessage((event as unknown as { error?: unknown }).error ?? { name: "RecorderError" });
      report("answer_error", { stage: "recorder", kind: failure.kind, errorName: failure.name });
      if (mountedRef.current) {
        setError(`Recording failed: ${failure.message}`);
        setPhaseSafe("ready");
        setMessage("Check the microphone list above, then press Start answer again.");
      }
    };
    recorder.onstop = () => {
      if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
      const durationMs = Math.min(elapsedRef.current, maxSeconds * 1000);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
      recorderRef.current = null;
      const gate = speechGate({ blobBytes: blob.size, peakLevel: peakRef.current, analyserHealthy: analyserHealthyRef.current });
      report("recording_stopped", { bytes: blob.size, peak: peakRef.current, analyserHealthy: analyserHealthyRef.current, mime: blob.type, durationMs: Math.round(durationMs), silentHint: gate.silentHint });
      stopVisualizer();
      visualizer();
      if (mountedRef.current) setMicQuiet(false);
      if (!mountedRef.current) return;
      if (!gate.upload) {
        setError("No audio reached the browser from your microphone. Check the microphone list above, unmute it, then press Start answer again.");
        setPhaseSafe("ready");
        setMessage("Ready when you are. Press Start answer and speak clearly.");
        return;
      }
      // A quiet level meter is never a reason to throw a recording away: the
      // server transcription decides whether the answer contained speech.
      if (finaleRef.current) void uploadFinalQuestion(blob, durationMs);
      else void uploadAnswer(blob, durationMs, indexRef.current);
    };
    try {
      recorder.start(500);
    } catch {
      recorderRef.current = null;
      setError("The recorder could not start. Reload the page and try again.");
      setPhaseSafe("error");
      return;
    }
    setPhaseSafe("recording");
    setMessage("Listening now — answer naturally in your own words.");
    report("recording_started", { mime: recorder.mimeType || mimeType || "default", analyserHealthy: analyserHealthyRef.current });
    visualizer();
    timerRef.current = window.setInterval(() => {
      elapsedRef.current += 100;
      if (mountedRef.current) setElapsedMs(elapsedRef.current);
      if (elapsedRef.current >= maxSeconds * 1000) stopRecording();
    }, 100);
  }, [ensureMicrophone, maxSeconds, report, setPhaseSafe, stopRecording, stopVisualizer, uploadAnswer, uploadFinalQuestion, visualizer]);

  const enableAudio = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setAudioError("This browser does not provide speech playback. Try the latest Safari, Chrome, or Edge on a device with audio enabled.");
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    // Calling speak directly in this tap primes speech playback before any
    // network or microphone permission awaits can consume transient activation.
    const utterance = new SpeechSynthesisUtterance("Audio check. The interviewer will speak each question aloud.");
    utterance.lang = "en-US";
    utterance.rate = 0.98;
    utterance.volume = 1;
    const voice = pickEnglishVoice();
    if (voice) utterance.voice = voice;
    setAudioUnlocking(true);
    setAudioError("");
    void startSpeechPlayback(synth, utterance, utterance.text.length).then((result) => {
      setAudioUnlocking(false);
      if (result === "ended") {
        setAudioEnabled(true);
        setAudioNeedsRetry(false);
        setAudioError("");
      } else {
        setAudioEnabled(false);
        setAudioError("Audio did not start. Check your device volume and browser audio permission, then tap to enable audio again.");
      }
    });
  }, []);

  const speak = useCallback((text: string, onDone: () => void) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setAudioEnabled(false);
      setAudioNeedsRetry(true);
      setAudioError("The interviewer audio is unavailable in this browser. The microphone will not start until audio playback works.");
      setMessage("Audio unavailable. Replay the question after enabling audio.");
      setPhaseSafe("error");
      return;
    }
    const seq = speechSeqRef.current + 1;
    speechSeqRef.current = seq;
    const synth = window.speechSynthesis;
    synth.cancel();
    let finished = false;
    const fail = () => {
      if (finished || seq !== speechSeqRef.current) return;
      finished = true;
      setAudioEnabled(false);
      setAudioNeedsRetry(true);
      setAudioError("I could not play the interviewer question. Tap “Enable audio and replay” to hear it before recording starts.");
      setMessage("Audio did not play. Your microphone has not started.");
      setPhaseSafe("error");
    };
    const finish = () => {
      if (finished || seq !== speechSeqRef.current) return;
      finished = true;
      speechRetryRef.current = null;
      setAudioNeedsRetry(false);
      setAudioError("");
      onDone();
    };
    speechRetryRef.current = { text, onDone };
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickEnglishVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = "en-US";
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.volume = 1;
    void startSpeechPlayback(synth, utterance, text.length).then((result) => {
      if (seq !== speechSeqRef.current) return;
      if (result === "ended") finish();
      else fail();
    });
  }, [setPhaseSafe]);
  useEffect(() => { speakRef.current = speak; }, [speak]);

  const askQuestion = useCallback((next: InterviewQuestion, index: number) => {
    if (!mountedRef.current) return;
    setQuestion(next);
    setQuestionIndex(index);
    questionRef.current = next;
    indexRef.current = index;
    setLastFeedback(null);
    setError("");
    setElapsedMs(0);
    elapsedRef.current = 0;
    setPhaseSafe("speaking");
    setMessage(index >= totalQuestions ? "Final platform question. Listen, then ask one question naturally." : `Question ${index + 1} of ${totalQuestions}. Listen, then answer naturally.`);
    speak(next.text, () => {
      if (!mountedRef.current || phaseRef.current !== "speaking") return;
      void startRecording();
    });
  }, [setPhaseSafe, speak, startRecording, totalQuestions]);
  const askQuestionRef = useRef(askQuestion);
  useEffect(() => { askQuestionRef.current = askQuestion; }, [askQuestion]);

  const beginWithSession = useCallback(async (nextSession: Session, first: InterviewQuestion, index: number) => {
    sessionRef.current = nextSession;
    setSession(nextSession);
    // Flush microphone diagnostics captured before the interview existed.
    const queued = diagQueueRef.current.splice(0, diagQueueRef.current.length);
    for (const item of queued) {
      void fetch(`/api/interview/${nextSession.interviewId}/diagnostics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: item.event, details: sanitizeDiagnostics(item.details) }),
        cache: "no-store",
        keepalive: true,
      }).catch(() => undefined);
    }
    await connectRoom(nextSession);
    const isFinalPhase = index >= totalQuestions;
    setFinale(isFinalPhase);
    finaleRef.current = isFinalPhase;
    askQuestion(isFinalPhase ? { index: totalQuestions, text: FINAL_QUESTION_PROMPT } : first, isFinalPhase ? totalQuestions : index);
  }, [askQuestion, connectRoom, totalQuestions]);

  const handleStart = useCallback(async () => {
    if (!audioEnabled) {
      setAudioError("Tap “Enable audio” and listen to the short audio check before starting the interview.");
      return;
    }
    setError("");
    setMicDenied(false);
    // Ask for the microphone inside this click, before any network request.
    const mic = await ensureMicrophone();
    if (!mic.ok) {
      setError(mic.message ?? "Your microphone is not ready.");
      setMessage("");
      return;
    }
    setPhaseSafe("connecting");
    setMessage("Preparing your private interview room…");
    try {
      const response = await fetch("/api/interview/start", { method: "POST", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The interview could not be started.");
      const nextSession: Session = { interviewId: data.interviewId, attemptNumber: Number(data.attemptNumber) || 1, token: data.token, url: data.url };
      await beginWithSession(nextSession, { index: 0, text: String(data.question?.text ?? "") }, 0);
    } catch (startError) {
      if (!mountedRef.current) return;
      const text = startError instanceof Error ? startError.message : "The interview could not be started.";
      setMicDenied(/permission|microphone|notallowed|denied/i.test(text));
      setError(text);
      setPhaseSafe("error");
      setMessage("");
      disconnect();
    }
  }, [audioEnabled, beginWithSession, disconnect, ensureMicrophone, setPhaseSafe]);

  const handleTryAgain = useCallback(() => {
    sessionRef.current = null;
    retryRef.current = null;
    setSession(null);
    setAnswers([]);
    setQuestion(null);
    setQuestionIndex(0);
    setOverall(null);
    setOutcome(null);
    setLastFeedback(null);
    setFinale(false);
    finaleRef.current = false;
    setError("");
    setMessage("");
    setPhaseSafe("idle");
    void handleStart();
  }, [handleStart, setPhaseSafe]);

  const handleResume = useCallback(async () => {
    if (!resume) return;
    if (!audioEnabled) {
      setAudioError("Tap “Enable audio” and listen to the short audio check before resuming the interview.");
      return;
    }
    setError("");
    const mic = await ensureMicrophone();
    if (!mic.ok) {
      setError(mic.message ?? "Your microphone is not ready.");
      return;
    }
    setPhaseSafe("connecting");
    setMessage("Reconnecting to your interview room…");
    try {
      await beginWithSession({ interviewId: resume.interviewId, attemptNumber: resume.attemptNumber, token: resume.token, url: resume.url }, resume.questions[resume.currentIndex] ?? resume.questions[resume.questions.length - 1], resume.currentIndex);
    } catch (resumeError) {
      if (!mountedRef.current) return;
      const text = resumeError instanceof Error ? resumeError.message : "Could not reconnect.";
      setMicDenied(/permission|microphone|notallowed|denied/i.test(text));
      setError(text);
      setPhaseSafe("error");
      disconnect();
    }
  }, [audioEnabled, beginWithSession, disconnect, ensureMicrophone, resume, setPhaseSafe]);

  const reconnectSession = useCallback(async (active: Session) => {
    setPhaseSafe("connecting");
    setMessage("Reconnecting to your interview room…");
    const response = await fetch(`/api/interview/${active.interviewId}/token`, { method: "POST", cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The interview room is unavailable. Refresh the page.");
    const next: Session = { ...active, token: data.token, url: data.url };
    const nextQuestion = (data.question as InterviewQuestion | null) ?? questionRef.current ?? { index: indexRef.current, text: "" };
    await beginWithSession(next, nextQuestion, Number(data.index) || indexRef.current);
  }, [beginWithSession, setPhaseSafe]);

  const handleRetry = useCallback(() => {
    setError("");
    if (retryRef.current) {
      const { blob, durationMs, index } = retryRef.current;
      void uploadAnswer(blob, durationMs, index);
    } else if (phase === "ready") {
      void startRecording();
    } else if (sessionRef.current) {
      void reconnectSession(sessionRef.current).catch((retryError) => {
        if (!mountedRef.current) return;
        setMicDenied(/permission|microphone|notallowed|denied/i.test(retryError instanceof Error ? retryError.message : ""));
        setError(retryError instanceof Error ? retryError.message : "Could not reconnect.");
        setPhaseSafe("error");
        disconnect();
      });
    } else {
      void handleStart();
    }
  }, [disconnect, handleStart, phase, reconnectSession, setPhaseSafe, startRecording, uploadAnswer]);

  const replayQuestion = useCallback(() => {
    if (!question || !["speaking", "ready", "error"].includes(phaseRef.current)) return;
    if (feedbackTimerRef.current !== null) { window.clearTimeout(feedbackTimerRef.current); feedbackTimerRef.current = null; }
    setPhaseSafe("speaking");
    setAudioError("");
    setMessage(`Question ${indexRef.current + 1} of ${totalQuestions}. Listen, then answer naturally.`);
    speak(question.text, () => {
      if (phaseRef.current === "speaking") void startRecording();
    });
  }, [question, setPhaseSafe, speak, startRecording, totalQuestions]);

  const retryAudioPlayback = useCallback(() => {
    const retry = speechRetryRef.current;
    if (!retry) {
      replayQuestion();
      return;
    }
    setPhaseSafe("speaking");
    setAudioError("");
    setMessage("Listen to the interviewer. Recording will begin only after audio finishes.");
    speak(retry.text, retry.onDone);
  }, [replayQuestion, setPhaseSafe, speak]);

  const remaining = Math.max(0, maxSeconds - elapsedMs / 1000);
  const progress = Math.min(1, elapsedMs / (maxSeconds * 1000));
  const circumference = 2 * Math.PI * 54;
  // The level meter never blocks submitting: the server transcription decides
  // whether the answer contained speech.
  const canSubmit = phase === "recording" && elapsedMs >= minSeconds * 1000;
  const orbTone = phase === "recording" ? "recording" : phase === "speaking" ? "speaking" : phase === "processing" ? "processing" : "idle";
  const orbClasses = {
    idle: "from-[#7bf8e7] via-[#2ee6c8] to-[#0f9f92] shadow-[0_0_80px_rgba(46,230,200,.35)]",
    speaking: "from-[#d6c4ff] via-[#9b7bff] to-[#5b3bd6] shadow-[0_0_90px_rgba(155,123,255,.45)]",
    recording: "from-[#ffc7d3] via-[#fb7185] to-[#c0264a] shadow-[0_0_100px_rgba(251,113,133,.45)]",
    processing: "from-[#ffe9b8] via-[#fbbf24] to-[#b7791f] shadow-[0_0_80px_rgba(251,191,36,.4)]",
  }[orbTone];
  const answered = answers.length;

  const progressDots = Array.from({ length: totalQuestions }, (_, index) => {
    const done = index < answered;
    const current = index === questionIndex && !["idle", "complete"].includes(phase);
    return (
      <div key={index} className="flex items-center gap-2">
        <span className={`grid h-8 w-8 place-items-center rounded-full border text-[11px] font-semibold transition ${done ? "border-[#2ee6c8]/50 bg-[#2ee6c8] text-[#04211d]" : current ? "border-[#7bf8e7]/70 bg-[#2ee6c8]/10 text-[#b9f7ec] shadow-[0_0_20px_rgba(46,230,200,.35)]" : "border-white/10 bg-white/[.02] text-slate-500"}`}>
          {done ? <CheckIcon /> : index + 1}
        </span>
        {index < totalQuestions - 1 && <span aria-hidden="true" className={`h-px w-5 sm:w-8 ${done ? "bg-[#2ee6c8]/50" : "bg-white/10"}`} />}
      </div>
    );
  });

  if (phase === "idle") {
    return (
      <div className="space-y-5">
        <section className="relative overflow-hidden rounded-[30px] border border-white/[.09] bg-[#060d16]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.35]" style={{ backgroundImage: "linear-gradient(rgba(126,223,207,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(126,223,207,.10) 1px, transparent 1px)", backgroundSize: "56px 56px", maskImage: "radial-gradient(ellipse at 50% 30%, black, transparent 75%)" }} />
          <div aria-hidden="true" className="pointer-events-none absolute -top-32 left-1/4 h-[420px] w-[420px] rounded-full bg-[#2ee6c8]/20 blur-[130px]" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 right-0 h-[360px] w-[360px] rounded-full bg-[#7c5cff]/20 blur-[130px]" />
          <div className="relative grid gap-12 p-6 sm:p-10 lg:grid-cols-[1.08fr_.92fr] lg:items-center lg:p-14">
            <div>
              <p className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[.22em] text-[#7edfcf]">
                <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2ee6c8] opacity-70" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#2ee6c8]" /></span>
                AI voice interview · Step 1 of 4
              </p>
              <h2 className="mt-5 text-[34px] font-semibold leading-[1.05] tracking-[-.05em] sm:text-[46px]">
                Five questions.<br /><span className="bg-gradient-to-r from-[#9dfff2] via-[#5be0cd] to-[#8bbcff] bg-clip-text text-transparent">One real conversation.</span>
              </h2>
              <p className="mt-5 max-w-xl text-sm leading-7 text-slate-300">
                Meet our AI interviewer for a short spoken conversation, the first step of onboarding. It is not a trick: speak naturally, give real examples, and let us hear how you think about quality.
              </p>
              <dl className="mt-7 flex flex-wrap gap-2.5">
                {[["5", "questions"], ["~5 min", "duration"], [`${attemptsRemaining}/10`, "attempts left"], ["80/100 (80%)", "automatic pass"]].map(([value, label]) => (
                  <div key={label} className="rounded-xl border border-white/10 bg-white/[.03] px-3.5 py-2">
                    <dt className="font-mono text-sm text-white">{value}</dt>
                    <dd className="mt-0.5 text-[9px] uppercase tracking-[.14em] text-slate-500">{label}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                {!audioEnabled ? <button type="button" onClick={enableAudio} disabled={audioUnlocking} className="inline-flex items-center gap-3 rounded-full border border-[#8dfff0]/40 bg-[#2ee6c8]/[.08] px-6 py-4 text-sm font-semibold text-[#b9f7ec] transition hover:bg-[#2ee6c8]/[.15] disabled:opacity-60">
                  {audioUnlocking ? "Checking audio…" : "Tap to enable audio"}
                </button> : <>
                  <button type="button" onClick={() => void (resume ? handleResume() : handleStart())} disabled={micStatus !== "ready"} className="group relative inline-flex items-center gap-3 overflow-hidden rounded-full bg-gradient-to-r from-[#8dfff0] to-[#2ee6c8] px-7 py-4 text-sm font-semibold text-[#04211d] transition hover:shadow-[0_0_40px_rgba(46,230,200,.45)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none">
                    <MicIcon className="h-5 w-5" />
                    {resume ? "Resume interview" : "Start interview"}
                    <span aria-hidden="true" className="transition group-hover:translate-x-0.5">→</span>
                  </button>
                  <p role="status" className="max-w-xs text-[11px] leading-5 text-[#9dfff2]">{micStatus === "ready" ? "Audio and microphone are ready. The first question will play, then recording starts automatically." : "Enable your microphone below to start the interview."}</p>
                </>}
              </div>
              {audioError && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-xs leading-5 text-rose-100">{audioError}</p>}
              {micEnvironment && !micEnvironment.ok && <p role="alert" className="mt-3 max-w-xl rounded-lg border border-rose-300/30 bg-rose-400/[.08] px-3 py-2 text-xs font-medium leading-5 text-rose-100">{micEnvironment.message}</p>}
              {audioEnabled && (
                <div className="mt-5 max-w-xl">
                  <MicPanel
                    status={micStatus}
                    error={micError}
                    environment={micEnvironment}
                    devices={micDevices}
                    selected={selectedMic}
                    levelRef={levelRef}
                    quiet={micQuiet}
                    listening={false}
                    processing={micProcessing}
                    onEnable={() => void enableMicrophone()}
                    onSelect={(deviceId) => void selectMicrophone(deviceId)}
                    onProcessing={(processing) => void changeMicProcessing(processing)}
                  />
                </div>
              )}
              <p className="mt-3 max-w-xl text-[11px] leading-5 text-slate-500">The microphone needs an HTTPS connection and your permission. We ask for it before the interview so your first answer is never interrupted.</p>
              <p className="mt-6 max-w-xl border-t border-white/[.07] pt-4 text-[10px] leading-5 text-slate-500">
                By starting, you consent to this interview being recorded and transcribed for onboarding review. Recordings are private to authorised Gamdir reviewers and are never published.
              </p>
            </div>

            <div className="relative">
              <div className="relative mx-auto grid h-64 w-64 place-items-center sm:h-72 sm:w-72">
                <span aria-hidden="true" className="gd-halo absolute inset-0 rounded-full border border-[#2ee6c8]/20" />
                <span aria-hidden="true" className="absolute inset-6 rounded-full border border-[#2ee6c8]/15" />
                <span aria-hidden="true" className="absolute inset-12 rounded-full border border-[#2ee6c8]/10" />
                <span aria-hidden="true" className="absolute inset-16 rounded-full bg-[#2ee6c8]/10 blur-2xl" />
                <div className="relative grid h-28 w-28 place-items-center rounded-full bg-gradient-to-br from-[#7bf8e7] via-[#2ee6c8] to-[#0f9f92] text-[#04211d] shadow-[0_0_70px_rgba(46,230,200,.4)]">
                  <MicIcon className="h-10 w-10" />
                </div>
                <span className="absolute -bottom-1 rounded-full border border-white/10 bg-[#0a1725]/90 px-3 py-1.5 font-mono text-[9px] uppercase tracking-[.16em] text-[#8de7d9] backdrop-blur">AI interviewer · online</span>
              </div>
              <div className="mt-8 rounded-2xl border border-white/[.08] bg-white/[.025] p-5 backdrop-blur">
                <p className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.18em] text-slate-500"><SparkIcon className="text-[#7edfcf]" /> What we listen for</p>
                <ul className="mt-4 space-y-3">
                  {LISTENING_FOR.map(([number, title, detail]) => (
                    <li key={number} className="flex gap-3">
                      <span className="font-mono text-[10px] text-[#5fd9c9]">{number}</span>
                      <div><p className="text-xs font-medium text-white">{title}</p><p className="mt-0.5 text-[10px] leading-4 text-slate-500">{detail}</p></div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          {[
            ["Speak naturally", "No scripts. Short, honest answers with a concrete example work best."],
            ["Find a quiet room", "Use headphones if you can and keep the tab in the foreground."],
            ["Interview approval", "A score of 80/100 (80%) or higher passes automatically. Lower scores stay pending administrator review. Automatic or manual approval unlocks document upload."],
          ].map(([title, detail]) => (
            <div key={title} className="rounded-2xl border border-white/[.07] bg-[#0a1520] p-5">
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">{detail}</p>
            </div>
          ))}
        </section>
      </div>
    );
  }

  if (phase === "complete") {
    const passed = outcome?.status === "approved";
    const failed = outcome?.status === "rejected";
    const pending = !passed && !failed;
    const score = outcome?.overallScore ?? overall?.score ?? null;
    const left = outcome?.attemptsRemaining ?? attemptsRemaining;
    const locked = outcome?.locked === true || left <= 0;
    return (
      <section className={`gd-rise relative overflow-hidden rounded-[30px] border p-8 sm:p-12 ${failed ? "border-rose-300/25 bg-[#160a10]" : pending ? "border-amber-200/25 bg-[#14120b]" : "border-[#2ee6c8]/20 bg-[#060d16]"}`}>
        <div aria-hidden="true" className={`pointer-events-none absolute -top-40 left-1/3 h-[420px] w-[420px] rounded-full blur-[120px] ${failed ? "bg-rose-400/10" : pending ? "bg-amber-200/10" : "bg-[#2ee6c8]/15"}`} />
        <div className="relative mx-auto max-w-2xl text-center">
          <div className={`mx-auto grid h-20 w-20 place-items-center rounded-full border ${failed ? "border-rose-300/40 bg-rose-400/10 text-rose-200" : pending ? "border-amber-200/40 bg-amber-200/10 text-amber-100" : "border-[#2ee6c8]/40 bg-[#2ee6c8]/10 text-[#9dfff2] shadow-[0_0_50px_rgba(46,230,200,.25)]"}`}>
            {failed ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg> : pending ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg> : <CheckIcon />}
          </div>
          <p className={`mt-6 font-mono text-[10px] uppercase tracking-[.22em] ${failed ? "text-rose-200/80" : pending ? "text-amber-100" : "text-[#7edfcf]"}`}>
            {passed ? "Interview approved" : failed ? "Attempt permanently rejected" : "Pending administrator review"}
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-.04em]">
            {passed ? "Congratulations — your interview is approved." : failed ? "This interview attempt was not approved." : "Your interview is awaiting a decision."}
          </h2>
          <p className="mt-4 text-sm leading-7 text-slate-300">
            {passed
              ? "Your interview is approved, either automatically at 80/100 (80%) or higher or through manual administrator approval. Document upload is now unlocked. Submit both documents for review before task access can unlock."
              : failed
                ? locked
                  ? "An administrator rejected this interview attempt. This attempt is permanently closed, and your account has no interview attempts remaining. The voice interview is now permanently locked for this account. Document upload stays locked."
                  : `An administrator rejected this interview attempt permanently; it cannot be retried. A separate new interview is available only while account attempts remain${outcome?.attemptsRemaining === null || outcome?.attemptsRemaining === undefined ? "" : ` — ${left} of 10 attempt${left === 1 ? "" : "s"} left`}.`
                : "Your answers are saved. Interviews below 80/100 (80%) remain pending administrator review, not automatically rejected. Document upload stays locked until the administrator approves your interview. Manual approval unlocks the same document step as an automatic pass; both documents must then be approved before tasks open."}
          </p>
          <div className="mx-auto mt-8 grid max-w-md gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-white/[.03] p-5"><p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">Overall score</p><p className="mt-2 font-mono text-4xl font-semibold text-white">{score ?? "—"}<span className="text-base text-slate-500">/100</span></p></div>
            <div className="rounded-2xl border border-white/10 bg-white/[.03] p-5"><p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">{failed ? "Attempts left" : "Result"}</p><p className={`mt-3 text-lg font-semibold ${passed ? "text-[#8de7d9]" : failed ? "text-rose-200" : "text-amber-200"}`}>{passed ? "Approved" : failed ? (locked ? "Locked" : `${left} of 10`) : "Pending"}</p><p className="mt-1 text-[10px] text-slate-500">{passed ? "80/100 (80%) automatic pass or manual approval" : failed ? "Rejected attempt cannot be retried" : "Documents locked until interview approval"}</p></div>
          </div>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {passed ? (
              <a href="/dashboard/verify" className="rounded-full bg-[#2ee6c8] px-6 py-3 text-sm font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Continue to document upload →</a>
            ) : failed ? (
              locked ? (
                <a href="/dashboard" className="rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-white transition hover:border-white/30">Back to dashboard</a>
              ) : (
                <>
                  <button type="button" onClick={handleTryAgain} className="rounded-full bg-[#2ee6c8] px-6 py-3 text-sm font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Try Again — new interview attempt</button>
                  <a href="/dashboard" className="rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-white transition hover:border-white/30">Back to dashboard</a>
                </>
              )
            ) : (
              <><a href="/dashboard/interview" className="rounded-full border border-amber-200/30 bg-amber-200/10 px-6 py-3 text-sm font-semibold text-amber-100 transition hover:bg-amber-200/20">Refresh review status</a><a href="/dashboard" className="rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-white transition hover:border-white/30">Back to dashboard</a></>
            )}
          </div>
          {!passed && !failed && <p className="mt-6 text-[10px] text-slate-600">You can leave this page. Use Refresh review status to check for an administrator decision; document upload stays locked until approval.</p>}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-[30px] border border-white/[.09] bg-[#060d16] p-5 sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-25" style={{ backgroundImage: "linear-gradient(rgba(126,223,207,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(126,223,207,.08) 1px, transparent 1px)", backgroundSize: "48px 48px", maskImage: "radial-gradient(ellipse at 50% 0%, black, transparent 80%)" }} />
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-[.2em] text-[#7edfcf]">Live interview · Attempt {session?.attemptNumber ?? resume?.attemptNumber ?? 1}</p>
              <p className="mt-1 text-xs text-slate-400">{finale ? "Final platform question" : `Question ${Math.min(questionIndex + 1, totalQuestions)} of ${totalQuestions}`}</p>
            </div>
            <span className="flex items-center gap-1.5 rounded-full border border-[#2ee6c8]/20 bg-[#2ee6c8]/[.05] px-3 py-1.5 text-[10px] text-[#8de7d9]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2ee6c8]" /> Secure private room</span>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">{progressDots}</div>

          <div className="mt-7 grid gap-6 lg:grid-cols-[1fr_320px] lg:items-stretch">
            <div className="flex flex-col rounded-2xl border border-white/[.08] bg-[#0a1520]/80 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="rounded-full border border-[#7edfcf]/25 bg-[#2ee6c8]/[.07] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[.16em] text-[#9dfff2]">{finale ? "Final question" : `Question ${String(questionIndex + 1).padStart(2, "0")}`}</span>
                <button type="button" onClick={replayQuestion} disabled={phase === "recording" || phase === "processing"} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[10px] text-slate-300 transition hover:border-white/25 hover:text-white disabled:opacity-40">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" /></svg>
                  Replay
                </button>
              </div>
              <p className="mt-5 text-[22px] font-medium leading-9 tracking-[-.02em] text-white sm:text-[26px]" aria-live="polite">{question?.text ?? "Preparing your question…"}</p>
              <p className="mt-4 text-[11px] leading-5 text-slate-500">{finale ? "You have one chance to ask a platform question. After the answer, the interview submits immediately." : "Answer in 30–45 seconds. Speak naturally; there is no need to rush."}</p>

              {lastFeedback && (
                <div className="gd-rise mt-6 rounded-xl border border-[#2ee6c8]/20 bg-[#2ee6c8]/[.04] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#7edfcf]">Interviewer note</p><span className="rounded-full border border-[#2ee6c8]/25 px-2 py-0.5 font-mono text-[10px] text-[#b9f7ec]">{Math.round(lastFeedback.score)}/100</span></div>
                  <p className="mt-2 text-xs leading-5 text-slate-200">{lastFeedback.feedback}</p>
                  {lastFeedback.transcript && <p className="mt-3 border-t border-white/[.06] pt-3 text-[10px] leading-5 text-slate-500">“{lastFeedback.transcript.slice(0, 240)}{lastFeedback.transcript.length > 240 ? "…" : ""}”</p>}
                </div>
              )}

              <div className="mt-auto pt-6">
                <div className="flex flex-wrap items-center gap-3">
                  {phase === "recording" ? (
                    <button type="button" onClick={stopRecording} disabled={!canSubmit} className="inline-flex items-center gap-2 rounded-full bg-[#fb7185] px-6 py-3 text-sm font-semibold text-[#2a0608] transition hover:bg-[#ffa3b3] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-500">
                      <span className="h-2 w-2 rounded-sm bg-current" /> {canSubmit ? (finale ? "Submit question" : "Submit answer") : `Keep speaking · ${Math.max(0, Math.ceil(minSeconds - elapsedMs / 1000))}s`}
                    </button>
                  ) : phase === "ready" ? (
                    <button type="button" onClick={() => void startRecording()} className="inline-flex items-center gap-2 rounded-full bg-[#2ee6c8] px-6 py-3 text-sm font-semibold text-[#04211d] transition hover:bg-[#8dfff0]"><MicIcon className="h-4 w-4" /> Start answer</button>
                  ) : phase === "error" && audioNeedsRetry ? (
                    <button type="button" onClick={retryAudioPlayback} className="inline-flex items-center gap-2 rounded-full bg-[#2ee6c8] px-6 py-3 text-sm font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Tap to enable audio and replay</button>
                  ) : phase === "error" && !finale ? (
                    <button type="button" onClick={handleRetry} className="inline-flex items-center gap-2 rounded-full bg-[#2ee6c8] px-6 py-3 text-sm font-semibold text-[#04211d] transition hover:bg-[#8dfff0]">Try again</button>
                  ) : (
                    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-5 py-3 text-xs text-slate-500">
                      <span className="h-3 w-3 animate-spin rounded-full border border-slate-500 border-t-transparent" />
                      {phase === "processing" ? "Transcribing & evaluating" : phase === "feedback" ? "Next question loading" : phase === "connecting" ? "Connecting" : "Interviewer speaking"}
                    </span>
                  )}
                  <p role="status" aria-live="polite" className="text-[11px] leading-5 text-slate-400">{message}</p>
                </div>
                {audioError && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-xs leading-5 text-rose-100">{audioError}</p>}
                {error && <p role="alert" className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/[.06] px-3 py-2 text-xs leading-5 text-rose-100">{error}{micDenied ? " If you blocked the microphone, open the site settings in your browser, allow the microphone, then reload." : ""}</p>}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/[.08] bg-[radial-gradient(circle_at_50%_20%,rgba(46,230,200,.08),rgba(10,21,32,.9))] p-5">
              <div className="mb-5 w-full">
                <MicPanel
                  compact
                  status={micStatus}
                  error={micError}
                  environment={micEnvironment}
                  devices={micDevices}
                  selected={selectedMic}
                  levelRef={levelRef}
                  quiet={micQuiet}
                  listening={phase === "recording"}
                  processing={micProcessing}
                  disabled={phase === "recording" || phase === "processing"}
                  onEnable={() => void enableMicrophone()}
                  onSelect={(deviceId) => void selectMicrophone(deviceId)}
                  onProcessing={(processing) => void changeMicProcessing(processing)}
                />
              </div>
              <div className="relative grid h-44 w-44 place-items-center">
                <span aria-hidden="true" className={`gd-halo absolute inset-0 rounded-full border ${orbTone === "recording" ? "border-[#fb7185]/30" : orbTone === "speaking" ? "border-[#9b7bff]/30" : "border-[#2ee6c8]/25"}`} />
                <svg className="absolute inset-0 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="3" />
                  <circle cx="60" cy="60" r="54" fill="none" stroke={phase === "recording" ? "#fb7185" : "#2ee6c8"} strokeWidth="3" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} className="transition-[stroke-dashoffset] duration-150" />
                </svg>
                <div className={`relative grid h-24 w-24 place-items-center rounded-full bg-gradient-to-br text-[#04211d] transition-all duration-500 ${orbClasses}`}>
                  {phase === "processing" || phase === "connecting" ? <span className="h-8 w-8 animate-spin rounded-full border-2 border-[#04211d]/30 border-t-[#04211d]" /> : phase === "speaking" ? <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" /></svg> : <MicIcon className="h-9 w-9" />}
                </div>
                <span className="absolute -bottom-1 rounded-full border border-white/10 bg-[#0a1725] px-2.5 py-1 font-mono text-[10px] tabular-nums text-white">{phase === "recording" ? formatClock(remaining) : phase === "speaking" ? "Speaking" : phase === "processing" ? "Thinking" : phase === "feedback" ? "Saved" : "Ready"}</span>
              </div>

              <div className="mt-6 flex h-16 items-center justify-center gap-1" aria-hidden="true">
                {Array.from({ length: BARS }, (_, index) => (
                  <div key={index} ref={(node) => { barRefs.current[index] = node; }} className={`h-14 w-1 origin-center rounded-full transition-colors ${phase === "recording" ? "bg-gradient-to-t from-[#fb7185] to-[#ffc7d3]" : phase === "speaking" ? "bg-gradient-to-t from-[#7c5cff] to-[#d6c4ff]" : "bg-gradient-to-t from-[#0f9f92] to-[#7bf8e7]"}`} style={{ transform: "scaleY(0.18)", opacity: 0.85 }} />
                ))}
              </div>
              <p className="mt-2 text-center text-[10px] leading-5 text-slate-500">{phase === "recording" ? (finale ? "Your final question is being recorded. Finish early with Submit question." : "Your microphone is live. Finish early with Submit answer.") : phase === "speaking" ? "Listen to the question — recording starts automatically." : phase === "processing" ? "Securely transcribing and preparing the final response." : "Stay on this tab until the interview is submitted."}</p>
            </div>
          </div>
        </div>
      </section>
      <p className="text-center text-[10px] text-slate-500">Voice interviews are processed by our AI interviewer and scored automatically. Recordings are private, confidential and retained for 24 hours after your result.</p>
    </div>
  );
}
