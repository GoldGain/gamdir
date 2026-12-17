"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  audioConstraints,
  micEnvironmentStatus,
  micErrorMessage,
  microphoneLabel,
  normalizeMicLevel,
  pickRecorderMime,
  speechGate,
} from "@/lib/interview-mic";

type Device = { deviceId: string; label: string };

/** Decode the recorded blob and measure its energy — proves audio, not silence, was recorded. */
async function decodedRms(blob: Blob): Promise<{ rms: number; seconds: number; sampleRate: number }> {
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    let sum = 0;
    let count = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) { sum += data[i] * data[i]; count += 1; }
    }
    return { rms: Math.sqrt(sum / Math.max(1, count)), seconds: buffer.duration, sampleRate: buffer.sampleRate };
  } finally {
    void context.close();
  }
}

export function MicCheck() {
  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const peakRef = useRef(0);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState(0);
  const [report, setReport] = useState<Record<string, unknown> | null>(null);

  const environment = typeof window === "undefined" ? null : micEnvironmentStatus({
    secure: window.isSecureContext === true,
    mediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    recorder: typeof MediaRecorder !== "undefined",
  });

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const analyser = analyserRef.current;
      if (analyser) {
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) { const v = (data[i] - 128) / 128; sum += v * v; }
        setLevel(normalizeMicLevel(Math.sqrt(sum / data.length)));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const enable = useCallback(async (deviceId: string | null) => {
    setStatus("requesting");
    setMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia(audioConstraints(deviceId));
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      let context = contextRef.current;
      if (!context || context.state === "closed") {
        context = new AudioContext();
        contextRef.current = context;
      }
      if (context.state !== "running") await context.resume();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      const sink = context.createGain();
      sink.gain.value = 0;
      context.createMediaStreamSource(stream).connect(analyser);
      analyser.connect(sink);
      sink.connect(context.destination);
      analyserRef.current = analyser;
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all.filter((d) => d.kind === "audioinput").map((d, i) => ({ deviceId: d.deviceId, label: microphoneLabel(d.label, i) }));
      setDevices(inputs);
      const settings = stream.getAudioTracks()[0]?.getSettings() ?? {};
      setSelected(settings.deviceId ?? deviceId ?? "");
      setStatus("ready");
      setReport({
        isSecureContext: window.isSecureContext,
        audioContextState: context.state,
        trackLabel: stream.getAudioTracks()[0]?.label,
        sampleRate: settings.sampleRate,
        echoCancellation: settings.echoCancellation,
        noiseSuppression: settings.noiseSuppression,
        autoGainControl: settings.autoGainControl,
        devices: inputs,
      });
    } catch (error) {
      const failure = micErrorMessage(error);
      setStatus("error");
      setMessage(failure.message);
    }
  }, []);

  const record = useCallback((seconds: number) => {
    if (!streamRef.current) return;
    const mimeType = pickRecorderMime((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(streamRef.current, mimeType ? { mimeType, audioBitsPerSecond: 64_000 } : undefined);
    const chunks: Blob[] = [];
    peakRef.current = 0;
    const context = contextRef.current;
    const started = performance.now();
    const peakTimer = window.setInterval(() => {
      const analyser = analyserRef.current;
      if (!analyser) return;
      const data = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) { const v = (data[i] - 128) / 128; sum += v * v; }
      peakRef.current = Math.max(peakRef.current, Math.sqrt(sum / data.length));
    }, 100);
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      window.clearInterval(peakTimer);
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      const decoded = await decodedRms(blob);
      const gate = speechGate({ blobBytes: blob.size, peakLevel: peakRef.current, analyserHealthy: context?.state === "running" });
      setReport((previous) => ({ ...previous, recording: {
        mimeType: recorder.mimeType || "default",
        bytes: blob.size,
        durationMs: Math.round(performance.now() - started),
        analyserPeak: Math.round(peakRef.current * 1000) / 1000,
        decodedRms: Math.round(decoded.rms * 1000) / 1000,
        decodedSeconds: Math.round(decoded.seconds * 100) / 100,
        decodedSampleRate: decoded.sampleRate,
        audioContextStateDuringRecording: context?.state,
        gate,
      } }));
      setStatus("ready");
      (window as unknown as { __micResult: unknown }).__micResult = {
        mimeType: recorder.mimeType || "default",
        bytes: blob.size,
        analyserPeak: Math.round(peakRef.current * 1000) / 1000,
        decodedRms: Math.round(decoded.rms * 1000) / 1000,
        decodedSeconds: Math.round(decoded.seconds * 100) / 100,
        gate,
      };
    };
    recorder.start(500);
    setStatus("recording");
    window.setTimeout(() => recorder.stop(), seconds * 1000);
  }, []);

  return (
    <main className="mx-auto max-w-xl space-y-4 p-8 text-white">
      <h1 className="text-2xl font-semibold">Microphone check</h1>
      <p className="text-sm text-slate-400">Environment: {environment?.ok ? "ok" : environment?.code}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void enable(selected || null)} className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-slate-900">Enable microphone</button>
        <button type="button" onClick={() => record(6)} disabled={status !== "ready"} className="rounded-full bg-rose-400 px-4 py-2 text-sm font-semibold text-slate-900 disabled:opacity-40">Record 6s</button>
      </div>
      <p role="status">status: {status}</p>
      {message && <p role="alert" className="text-rose-300">{message}</p>}
      <div className="h-3 rounded bg-slate-800"><div className="h-3 rounded bg-emerald-400" style={{ width: `${Math.round(level * 100)}%` }} /></div>
      {devices.length > 0 && (
        <label className="block text-sm">
          Select microphone
          <select aria-label="Select microphone" className="mt-1 w-full rounded border border-white/20 bg-slate-900 p-2" value={selected} onChange={(event) => { setSelected(event.target.value); void enable(event.target.value || null); }}>
            <option value="">System default microphone</option>
            {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
          </select>
        </label>
      )}
      {report && <pre data-testid="report" className="overflow-auto rounded bg-slate-900 p-3 text-[10px]">{JSON.stringify(report, null, 2)}</pre>}
    </main>
  );
}
