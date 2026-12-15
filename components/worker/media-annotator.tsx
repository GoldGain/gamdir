"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDuration, type MediaSegment } from "@/lib/task-work";
import { useTaskPlayback } from "@/lib/task-media-client";
import { TaskMediaStatus } from "@/components/worker/task-media-status";

const COLORS = ["#f0c36b", "#64a6ff", "#2ee6c8", "#c4a7ff", "#ff9db5", "#8ee08a"];

function colorFor(label: string, labels: string[]) {
  return COLORS[Math.max(0, labels.indexOf(label)) % COLORS.length];
}

export default function MediaAnnotator({ mediaUrl, assignmentId, kind, labels, segments, onChange, transcript, onTranscriptChange, disabled = false }: {
  mediaUrl: string | null;
  assignmentId?: string;
  kind: "audio" | "video";
  labels: string[];
  segments: MediaSegment[];
  onChange: (segments: MediaSegment[]) => void;
  transcript: string;
  onTranscriptChange: (value: string) => void;
  disabled?: boolean;
}) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const playback = useTaskPlayback(mediaRef, mediaUrl, kind, assignmentId);
  const locked = disabled || playback.status !== "ready";
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [label, setLabel] = useState(labels[0] ?? "Segment");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setDuration(0); setCurrent(0); setStart(0); setEnd(0); }, [mediaUrl]);
  const ordered = useMemo(() => segments.slice().sort((a, b) => a.start - b.start), [segments]);

  function togglePlayback() {
    const media = mediaRef.current;
    if (!media || playback.status !== "ready") return;
    if (media.paused) void media.play().catch(playback.playbackFailed);
    else media.pause();
  }

  function captureStart() {
    if (locked) return;
    const time = mediaRef.current?.currentTime ?? 0;
    setStart(Number(time.toFixed(2)));
    if (end <= time) setEnd(Number(Math.min(duration || time + 5, time + 5).toFixed(2)));
  }
  function captureEnd() {
    if (locked) return;
    const time = mediaRef.current?.currentTime ?? 0;
    setEnd(Number(time.toFixed(2)));
  }
  function seek(time: number) {
    if (!mediaRef.current || playback.status !== "ready") return;
    mediaRef.current.currentTime = Math.max(0, Math.min(duration || time, time));
    void mediaRef.current.play().catch(playback.playbackFailed);
  }

  function seekFromTimeline(event: React.PointerEvent<HTMLDivElement>) {
    if (!duration) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    seek(ratio * duration);
  }
  function addSegment() {
    if (locked) return;
    setError(null);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || (duration > 0 && end > duration)) { setError("Choose a valid segment within the recording, with its end after its start."); return; }
    const id = `seg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    onChange([...segments, { id, start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), label, text: note.trim() }]);
    setNote("");
    setStart(end);
  }
  function update(id: string, patch: Partial<MediaSegment>) {
    if (locked) return;
    onChange(segments.map((segment) => segment.id === id ? { ...segment, ...patch } : segment));
  }

  // Keyboard shortcuts make frame-accurate marking practical on long recordings.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (!target || !workspaceRef.current?.contains(target) || target.closest("input,textarea,select,button,[contenteditable]")) return;
      if (locked) return;
      if (event.key === " ") { event.preventDefault(); togglePlayback(); }
      if (event.key === "[") { event.preventDefault(); captureStart(); }
      if (event.key === "]") { event.preventDefault(); captureEnd(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const progress = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div ref={workspaceRef} tabIndex={0} className="space-y-4 outline-none">
      <div className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
        <TaskMediaStatus kind={kind} {...playback} />
        {!mediaUrl ? (
          null
        ) : kind === "video" ? (
          <video
            ref={mediaRef as React.RefObject<HTMLVideoElement>}
            src={mediaUrl}
            crossOrigin="anonymous"
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
            className={`mx-auto max-h-[420px] w-full bg-black ${playback.status === "ready" ? "block" : "hidden"}`}
          />
        ) : (
          <div className={`p-5 ${playback.status === "ready" ? "" : "hidden"}`}>
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-lg bg-[#f0c36b]/10 text-[#f0c36b]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" /></svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-200">Audio evidence</p>
                <p className="truncate text-[10px] text-slate-500">{mediaUrl.split("/").pop()}</p>
              </div>
              <span className="font-mono text-[10px] text-slate-400">{formatDuration(duration)}</span>
            </div>
            <audio
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              src={mediaUrl}
              crossOrigin="anonymous"
              controls
              preload="metadata"
              onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
              onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
              className="mt-4 w-full"
            >
              <track kind="captions" />
            </audio>
          </div>
        )}
      </div>

      {mediaUrl && (
        <div className="rounded-xl border border-white/[.08] bg-[#0a1624] p-3">
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={togglePlayback} disabled={playback.status !== "ready" || !duration} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 hover:border-[#2ee6c8]/40 hover:text-white disabled:opacity-40">Play / pause</button>
            <p className="font-mono text-[10px] text-slate-500">{formatDuration(current)} / {formatDuration(duration)}</p>
          </div>
          <div
            role="slider"
            aria-label="Media timeline"
            aria-valuemin={0}
            aria-valuemax={duration || 0}
            aria-valuenow={current}
            tabIndex={duration && playback.status === "ready" ? 0 : -1}
            onPointerDown={seekFromTimeline}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") { event.preventDefault(); seek(Math.max(0, current - 1)); }
              if (event.key === "ArrowRight") { event.preventDefault(); seek(Math.min(duration, current + 1)); }
            }}
            className="relative mt-3 h-4 cursor-pointer overflow-hidden rounded-full bg-white/[.06] outline-none focus:ring-2 focus:ring-[#2ee6c8]/40"
          >
            {ordered.map((segment) => (
              <span key={segment.id} className="absolute inset-y-0 opacity-80" style={{ left: `${duration ? (segment.start / duration) * 100 : 0}%`, width: `${duration ? Math.max(0.6, ((segment.end - segment.start) / duration) * 100) : 0}%`, background: colorFor(segment.label, labels) }} />
            ))}
            <span className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_8px_rgba(255,255,255,.7)]" style={{ left: `${progress}%` }} />
          </div>
          <p className="mt-2 text-[10px] text-slate-600">Click to seek · ←/→ move one second · Space play/pause · [ / ] mark start/end</p>
        </div>
      )}

      <div className="rounded-xl border border-white/[.08] bg-[#0a1624] p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-[11px] text-slate-400">
            Segment start (s)
            <input type="number" min="0" step="0.01" value={start} onChange={(event) => setStart(Number(event.target.value))} disabled={disabled} className="mt-1.5 w-24 rounded-lg border border-white/10 bg-[#081320] px-2.5 py-2 font-mono text-xs text-white outline-none focus:border-[#2ee6c8]/60" />
          </label>
          <button type="button" onClick={captureStart} disabled={disabled} className="mb-0.5 rounded-lg border border-white/10 px-2.5 py-2 text-[11px] text-slate-300 hover:text-white disabled:opacity-40">Use current</button>
          <label className="text-[11px] text-slate-400">
            Segment end (s)
            <input type="number" min="0" step="0.01" value={end} onChange={(event) => setEnd(Number(event.target.value))} disabled={disabled} className="mt-1.5 w-24 rounded-lg border border-white/10 bg-[#081320] px-2.5 py-2 font-mono text-xs text-white outline-none focus:border-[#2ee6c8]/60" />
          </label>
          <button type="button" onClick={captureEnd} disabled={disabled} className="mb-0.5 rounded-lg border border-white/10 px-2.5 py-2 text-[11px] text-slate-300 hover:text-white disabled:opacity-40">Use current</button>
          <label className="min-w-[140px] flex-1 text-[11px] text-slate-400">
            Label
            <select value={label} onChange={(event) => setLabel(event.target.value)} disabled={disabled} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#081320] px-2.5 py-2 text-xs text-white outline-none">
              {labels.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="min-w-[200px] flex-1 text-[11px] text-slate-400">
            Transcript or observation (optional)
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} placeholder="What is said or shown in this segment?" disabled={disabled} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2 text-xs text-white outline-none placeholder:text-slate-600 focus:border-[#2ee6c8]/60" />
          </label>
          <button type="button" onClick={addSegment} disabled={disabled} className="rounded-lg bg-[#2ee6c8] px-4 py-2.5 text-xs font-semibold text-[#06211d] hover:bg-[#7bf3e3] disabled:opacity-40">+ Add segment</button>
        </div>
        {error && <p role="alert" className="mt-3 text-xs text-rose-200">{error}</p>}
      </div>

      {ordered.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[.08]">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Labelled media segments</caption>
            <thead className="bg-white/[.03] font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">
              <tr><th scope="col" className="px-3 py-2.5 font-medium">Time</th><th scope="col" className="px-3 py-2.5 font-medium">Label</th><th scope="col" className="px-3 py-2.5 font-medium">Observation</th><th scope="col" className="px-3 py-2.5 font-medium"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {ordered.map((segment) => (
                <tr key={segment.id} className="border-t border-white/[.06]">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <button type="button" onClick={() => seek(segment.start)} className="font-mono text-[10px] text-[#8bf1e2] hover:underline">{formatDuration(segment.start)}–{formatDuration(segment.end)}</button>
                  </td>
                  <td className="px-3 py-2.5">
                    <select value={segment.label} onChange={(event) => update(segment.id, { label: event.target.value })} disabled={disabled} className="rounded-md border border-white/10 bg-[#081320] px-2 py-1 text-[11px] text-white outline-none">
                      {labels.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </td>
                  <td className="max-w-[260px] px-3 py-2.5"><input value={segment.text ?? ""} onChange={(event) => update(segment.id, { text: event.target.value })} disabled={disabled} className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-[11px] text-slate-300 outline-none hover:border-white/10 focus:border-[#2ee6c8]/50" /></td>
                  <td className="px-3 py-2.5 text-right"><button type="button" onClick={() => { if (!locked) onChange(segments.filter((item) => item.id !== segment.id)); }} disabled={locked} className="text-[11px] text-slate-500 hover:text-rose-300 disabled:opacity-30">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <label className="block text-[11px] text-slate-400">
        Full transcript or summary (optional)
        <textarea value={transcript} onChange={(event) => { if (!disabled) onTranscriptChange(event.target.value.slice(0, 8000)); }} rows={4} disabled={disabled} placeholder="Paste a transcript, or summarise the content for the reviewer." className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-xs leading-6 text-white outline-none placeholder:text-slate-600 focus:border-[#2ee6c8]/60" />
      </label>
    </div>
  );
}
