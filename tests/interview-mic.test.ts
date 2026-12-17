import test from "node:test";
import assert from "node:assert/strict";
import {
  audioConstraints,
  micEnvironmentStatus,
  micErrorMessage,
  microphoneLabel,
  micLevelLabel,
  normalizeMicLevel,
  pickRecorderMime,
  recordingLooksSilent,
  sanitizeDiagnostics,
  speechGate,
  INSECURE_CONTEXT_MESSAGE,
  NO_SPEECH_CLIENT_MESSAGE,
  isMicDiagnosticEvent,
} from "../lib/interview-mic";

test("HTTPS is required before the microphone can start", () => {
  const insecure = micEnvironmentStatus({ secure: false, mediaDevices: true, recorder: true });
  assert.equal(insecure.ok, false);
  assert.equal(insecure.code, "insecure_context");
  assert.match(insecure.message, /https:\/\/gamdir\.com/);
  assert.equal(INSECURE_CONTEXT_MESSAGE, insecure.message);

  const missingDevices = micEnvironmentStatus({ secure: true, mediaDevices: false, recorder: true });
  assert.equal(missingDevices.ok, false);
  assert.equal(missingDevices.code, "no_media_devices");
  assert.match(missingDevices.message, /Open in browser/);

  const noRecorder = micEnvironmentStatus({ secure: true, mediaDevices: true, recorder: false });
  assert.equal(noRecorder.ok, false);
  assert.equal(noRecorder.code, "no_recorder");

  assert.deepEqual(micEnvironmentStatus({ secure: true, mediaDevices: true, recorder: true }), { ok: true, code: "ok", message: "" });
});

test("microphone failures map to actionable messages", () => {
  const denied = micErrorMessage({ name: "NotAllowedError" });
  assert.equal(denied.kind, "denied");
  assert.match(denied.message, /Enable microphone/);
  assert.equal(micErrorMessage({ name: "PermissionDeniedError" }).kind, "denied");
  assert.equal(micErrorMessage({ name: "SecurityError" }).kind, "denied");

  const missing = micErrorMessage({ name: "NotFoundError" });
  assert.equal(missing.kind, "missing");
  assert.match(missing.message, /No microphone was found/);

  const busy = micErrorMessage({ name: "NotReadableError" });
  assert.equal(busy.kind, "busy");
  assert.match(busy.message, /in use by another app/);

  const constraint = micErrorMessage({ name: "OverconstrainedError" });
  assert.equal(constraint.kind, "constraint");

  const insecureTypeError = micErrorMessage({ name: "TypeError", message: "Requires a secure connection" });
  assert.equal(insecureTypeError.kind, "insecure");
  assert.match(insecureTypeError.message, /HTTPS/);

  const unknown = micErrorMessage(undefined);
  assert.equal(unknown.kind, "unknown");
  assert.ok(unknown.message.length > 20);
});

test("audio constraints request one processed channel and optionally pin a device", () => {
  const standard = audioConstraints() as { audio: MediaTrackConstraints; video: boolean };
  assert.equal(standard.video, false);
  assert.equal(standard.audio.deviceId, undefined);
  assert.equal(standard.audio.channelCount, 1);
  assert.equal(standard.audio.noiseSuppression, true);
  assert.equal(standard.audio.autoGainControl, true);

  const pinned = audioConstraints("mic-123") as { audio: MediaTrackConstraints };
  assert.deepEqual(pinned.audio.deviceId, { exact: "mic-123" });

  const reduced = audioConstraints("mic-123", "reduced") as { audio: MediaTrackConstraints };
  assert.equal(reduced.audio.noiseSuppression, false);
  assert.equal(reduced.audio.echoCancellation, false);
  assert.deepEqual(reduced.audio.deviceId, { exact: "mic-123" });
});

test("recorder mime types prefer opus webm and fall back to mp4 for Safari", () => {
  assert.equal(pickRecorderMime((type) => type === "audio/webm;codecs=opus"), "audio/webm;codecs=opus");
  assert.equal(pickRecorderMime((type) => type === "audio/mp4"), "audio/mp4");
  assert.equal(pickRecorderMime(() => false), "");
  assert.equal(pickRecorderMime(() => { throw new TypeError("unsupported"); }), "");
});

test("a quiet level meter never throws a recording away; only empty blobs are blocked", () => {
  // Silent analyser + healthy context: still uploaded, only hinted.
  assert.deepEqual(speechGate({ blobBytes: 20_000, peakLevel: 0, analyserHealthy: true }), { upload: true, silentHint: true });
  // Suspended AudioContext (mobile) + silence: no false alarm, still uploaded.
  assert.deepEqual(speechGate({ blobBytes: 20_000, peakLevel: 0, analyserHealthy: false }), { upload: true, silentHint: false });
  // Real speech.
  assert.deepEqual(speechGate({ blobBytes: 40_000, peakLevel: 0.08, analyserHealthy: true }), { upload: true, silentHint: false });
  // Nothing reached the recorder at all.
  assert.equal(speechGate({ blobBytes: 300, peakLevel: 0, analyserHealthy: true }).upload, false);
  assert.equal(recordingLooksSilent(0), true);
  assert.equal(recordingLooksSilent(0.05), false);
});

test("meter levels are normalized and labelled", () => {
  assert.equal(normalizeMicLevel(0), 0);
  assert.equal(normalizeMicLevel(-1), 0);
  assert.equal(normalizeMicLevel(1), 1);
  assert.ok(Math.abs(normalizeMicLevel(0.05) - 0.46) < 1e-9);
  assert.equal(micLevelLabel(0), "Silent");
  assert.equal(micLevelLabel(0.1), "Quiet");
  assert.equal(micLevelLabel(0.5), "Good");
  assert.equal(micLevelLabel(0.95), "Loud");
  assert.equal(microphoneLabel("  Blue Yeti  ", 0), "Blue Yeti");
  assert.equal(microphoneLabel("", 2), "Microphone 3");
});

test("the client no-speech message points at the microphone list", () => {
  assert.match(NO_SPEECH_CLIENT_MESSAGE, /Microphone/);
  assert.match(NO_SPEECH_CLIENT_MESSAGE, /Start answer/);
});

test("diagnostics are whitelisted and bounded", () => {
  assert.equal(isMicDiagnosticEvent("no_speech"), true);
  assert.equal(isMicDiagnosticEvent("evil_event"), false);
  const cleaned = sanitizeDiagnostics({ trackLabel: "AirPods\u0000 Pro\n", bytes: 12.3456789, ok: true, nested: { a: 1 }, bad: [1, 2], weird_key: "x", "bad key": "x" });
  assert.equal(cleaned.trackLabel, "AirPods Pro");
  assert.equal(cleaned.bytes, 12.346);
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.nested, "[object Object]");
  assert.equal(cleaned.bad, "1,2");
  assert.equal(cleaned["bad key"], undefined);
  const long = sanitizeDiagnostics({ ua: "x".repeat(5000) });
  assert.equal((long.ua as string).length, 240);
  assert.deepEqual(sanitizeDiagnostics(null), {});
});
