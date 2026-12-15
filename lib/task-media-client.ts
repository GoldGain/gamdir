"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { loadTaskImage, TaskImageError, type TaskMediaFailure, type TaskMediaKind } from "@/lib/task-media";

/** Convert CSS-pixel handle sizes to the source image's coordinate system, including SVG letterboxing. */
export function useTaskSvgPixelScale(ref: RefObject<SVGSVGElement | null>, width: number, height: number, ready: boolean) {
  const [unitsPerPixel, setUnitsPerPixel] = useState(1);
  useEffect(() => {
    const svg = ref.current;
    if (!svg || !ready) return;
    const update = () => {
      const matrix = svg.getScreenCTM();
      const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 0;
      if (scale > 0) setUnitsPerPixel(1 / scale);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [ref, width, height, ready]);
  return unitsPerPixel;
}

type MediaState = { status: "loading" | "ready" | "error"; failure: TaskMediaFailure | null; attempt: number };
const initial: MediaState = { status: "loading", failure: null, attempt: 0 };

function useMediaReport(assignmentId: string | undefined, kind: TaskMediaKind, failure: TaskMediaFailure | null, source: string | null) {
  const [reportStatus, setReportStatus] = useState<"pending" | "sent" | "failed" | "unavailable">("unavailable");
  useEffect(() => {
    if (!failure || !assignmentId) { setReportStatus("unavailable"); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    let active = true;
    setReportStatus("pending");
    void fetch("/api/task-media-errors", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId, mediaKind: kind, errorCode: failure.code, attempts: failure.attempts }),
      signal: controller.signal,
    }).then((response) => { if (active) setReportStatus(response.ok ? "sent" : "failed"); })
      .catch(() => { if (active) setReportStatus("failed"); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [assignmentId, kind, failure, source]);
  return reportStatus;
}

export function useTaskImage(url: string | null, assignmentId?: string) {
  const [state, setState] = useState<MediaState & { image: HTMLImageElement | null; source: string | null }>({ ...initial, image: null, source: url });
  const [generation, setGeneration] = useState(0);
  const retry = useCallback(() => setGeneration((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ ...initial, image: null, source: url });
    void loadTaskImage(url, { signal: controller.signal, onAttempt: (attempt) => {
      if (!controller.signal.aborted) setState((value) => ({ ...value, attempt }));
    } }).then((image) => {
      if (!controller.signal.aborted) setState({ status: "ready", image, failure: null, attempt: 0, source: url });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ status: "error", image: null, source: url,
        failure: error instanceof TaskImageError ? { code: error.code, attempts: error.attempts } : { code: "load_failed", attempts: 3 }, attempt: 0 });
    });
    return () => controller.abort();
  }, [url, generation]);
  const current = state.source === url ? state : { ...initial, image: null, source: url };
  const reportStatus = useMediaReport(assignmentId, "image", current.failure, url);
  const renderFailed = useCallback(() => setState({ status: "error", image: null, source: url, failure: { code: "load_failed", attempts: 3 }, attempt: 0 }), [url]);
  return { ...current, retry, renderFailed, reportStatus };
}

/** Native media loading also gets a deadline, bounded retries, and cleanup when the source changes. */
export function useTaskPlayback(ref: RefObject<HTMLAudioElement | HTMLVideoElement | null>, url: string | null, kind: "audio" | "video", assignmentId?: string) {
  const [state, setState] = useState<MediaState & { source: string | null }>({ ...initial, source: url });
  const [generation, setGeneration] = useState(0);
  const failRef = useRef<(() => void) | null>(null);
  const retry = useCallback(() => setGeneration((value) => value + 1), []);
  useEffect(() => {
    const media = ref.current;
    let active = true;
    let attempt = 0;
    let ready = false;
    let waiting = false;
    let timer: ReturnType<typeof setTimeout>;
    setState({ ...initial, source: url });
    if (!url || !media) {
      setState({ status: "error", failure: { code: "missing_source", attempts: 0 }, attempt: 0, source: url });
      return;
    }
    const failed = (code: TaskMediaFailure["code"]) => {
      if (!active || waiting) return;
      clearTimeout(timer);
      ready = false;
      waiting = true;
      media.pause();
      if (attempt < 3) {
        setState({ status: "loading", failure: null, attempt, source: url });
        timer = setTimeout(load, attempt === 1 ? 500 : 1500);
      } else setState({ status: "error", failure: { code, attempts: attempt }, attempt, source: url });
    };
    const loaded = () => {
      if (!active || waiting) return;
      ready = true;
      clearTimeout(timer);
      setState({ status: "ready", failure: null, attempt, source: url });
    };
    function load() {
      if (!active || !media) return;
      waiting = false;
      ready = false;
      attempt++;
      setState({ status: "loading", failure: null, attempt, source: url });
      timer = setTimeout(() => failed("load_timeout"), 12_000);
      try { media.crossOrigin = "anonymous"; media.src = url!; media.load(); } catch { failed("load_failed"); }
    }
    const onError = () => failed(ready ? "playback_failed" : "load_failed");
    media.addEventListener("loadedmetadata", loaded);
    media.addEventListener("canplay", loaded);
    media.addEventListener("error", onError);
    failRef.current = () => failed("playback_failed");
    load();
    return () => {
      active = false;
      clearTimeout(timer);
      failRef.current = null;
      media.removeEventListener("loadedmetadata", loaded);
      media.removeEventListener("canplay", loaded);
      media.removeEventListener("error", onError);
      media.pause();
      // Release network/decoder resources; the next owned attempt restores src.
      media.removeAttribute("src");
      media.load();
    };
  }, [ref, url, kind, generation]);
  const current = state.source === url ? state : { ...initial, source: url };
  const reportStatus = useMediaReport(assignmentId, kind, current.failure, url);
  const playbackFailed = useCallback((error: unknown) => {
    // Browser autoplay restrictions and interrupted playback are not broken assets.
    if (error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name)) return;
    failRef.current?.();
  }, []);
  return { ...current, retry, reportStatus, playbackFailed };
}
