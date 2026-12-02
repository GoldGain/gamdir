"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Room, RoomEvent, Track } from "livekit-client";

export function VoiceRoom({ sessionId, isHost, canStart }: { sessionId: string; isHost: boolean; canStart: boolean }) {
  const roomRef = useRef<Room | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("accepted");
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [connected, setConnected] = useState(false);
  const remoteAudio = useRef<Set<HTMLMediaElement>>(new Set());

  const connect = useCallback(async (start: boolean) => {
    if (busy || roomRef.current) return;
    setBusy(true);
    setMessage("");
    try {
      if (start) {
        const response = await fetch(`/api/voice/sessions/${sessionId}/start`, { method: "POST" });
        if (!response.ok) { const body = await response.json(); throw new Error(body.error || "Could not start session."); }
      }
      const response = await fetch(`/api/voice/sessions/${sessionId}/token`, { method: "POST", cache: "no-store" });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error || "Session token unavailable."); }
      const { token, url } = await response.json();
      const room = new Room({ adaptiveStream: false, dynacast: false });
      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind !== Track.Kind.Audio) return;
        const audio = track.attach();
        audio.autoplay = true;
        document.body.appendChild(audio);
        remoteAudio.current.add(audio);
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => { remoteAudio.current.delete(element); element.remove(); });
      });
      room.on(RoomEvent.Disconnected, () => setConnected(false));
      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      roomRef.current = room;
      setConnected(true);
      setMessage("Microphone connected. Keep this page open until the server timer ends the call.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not connect to the voice room.");
    } finally { setBusy(false); }
  }, [busy, sessionId]);

  useEffect(() => {
    const poll = async () => {
      try {
        const response = await fetch(`/api/voice/sessions/${sessionId}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        setStatus(data.status);
        setDeadline(data.deadline_at ? Date.parse(data.deadline_at) : null);
        if (["pending_review", "incomplete", "expired", "rejected", "approved"].includes(data.status)) {
          setMessage(data.status === "pending_review" ? "Session ended and recording is awaiting admin review. Credits are pending until approval." : `Session status: ${data.status.replaceAll("_", " ")}.`);
          if (roomRef.current) { await roomRef.current.disconnect(); roomRef.current = null; setConnected(false); }
        }
      } catch { /* transient browser polling only; server cleanup remains authoritative */ }
    };
    void poll();
    const timer = window.setInterval(() => { setNow(Date.now()); void poll(); }, 2000);
    return () => window.clearInterval(timer);
  }, [sessionId]);

  useEffect(() => {
    if (!deadline || status !== "active" || !connected || now < deadline || busy) return;
    setBusy(true);
    void fetch(`/api/voice/sessions/${sessionId}/end`, { method: "POST" })
      .then(async (response) => { if (!response.ok) { const data = await response.json(); setMessage(data.error || "Room closure is delayed; cleanup will retry."); } })
      .catch(() => setMessage("Room closure is delayed; cleanup will retry."))
      .finally(() => setBusy(false));
  }, [busy, connected, deadline, now, sessionId, status]);

  useEffect(() => () => {
    for (const audio of remoteAudio.current) audio.remove();
    remoteAudio.current.clear();
    if (roomRef.current) void roomRef.current.disconnect();
  }, []);

  const seconds = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
  const displayTime = seconds === null ? "Waiting for both people" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const canJoin = status === "active" && !connected;
  return <div className="mt-3 rounded-xl border border-[#5be0cd]/20 bg-[#0d2226] p-4">
    {status === "active" && <p aria-live="polite" className="font-mono text-2xl font-semibold tabular-nums text-[#8de7d9]">{displayTime}</p>}
    {status === "active" && <p className="mt-1 text-xs text-slate-400">Server deadline controls the session; this countdown is display-only.</p>}
    {!connected && canStart && <button type="button" onClick={() => void connect(true)} disabled={busy} className="mt-3 rounded-lg bg-[#5be0cd] px-4 py-2.5 text-sm font-semibold text-[#09211e] disabled:opacity-50">{busy ? "Starting…" : "Start Session"}</button>}
    {!connected && canJoin && <button type="button" onClick={() => void connect(false)} disabled={busy} className="mt-3 rounded-lg bg-[#5be0cd] px-4 py-2.5 text-sm font-semibold text-[#09211e] disabled:opacity-50">{busy ? "Connecting…" : "Join Session"}</button>}
    {connected && <p role="status" className="mt-3 text-sm text-[#a4ece3]">Connected. Audio only. Both participants are being recorded with consent.</p>}
    {message && <p role="status" className="mt-3 text-xs leading-5 text-slate-300">{message}</p>}
    {!isHost && canStart && <p className="mt-2 text-xs text-slate-400">The host starts the room after both participants consent.</p>}
  </div>;
}
