"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { useTaskImage, useTaskSvgPixelScale } from "@/lib/task-media-client";
import { isTaskMediaEditingTarget, taskMediaPoint } from "@/lib/task-media";
import { TaskMediaStatus } from "@/components/worker/task-media-status";

export type KeypointAnnotation = { id: string; x: number; y: number; label: string; visibility: "visible" | "occluded" | "not_visible" };
export type KeypointAnnotatorProps = { mediaUrl: string | null; assignmentId?: string; keypoints: KeypointAnnotation[]; onChange: (keypoints: KeypointAnnotation[]) => void; disabled?: boolean; width?: number; height?: number };
type Point = { x: number; y: number };
type View = { zoom: number; pan: Point };
const same = (a: KeypointAnnotation[], b: KeypointAnnotation[]) => JSON.stringify(a) === JSON.stringify(b);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function KeypointAnnotator({ mediaUrl, assignmentId, keypoints, onChange, disabled = false, width: configuredWidth, height: configuredHeight }: KeypointAnnotatorProps) {
  const media = useTaskImage(mediaUrl, assignmentId);
  const locked = disabled || media.status !== "ready";
  // Retain the legacy domain unless an explicit, versioned coordinate size is provided.
  const width = configuredWidth ?? 1000;
  const height = configuredHeight ?? 620;
  const svgRef = useRef<SVGSVGElement>(null);
  const unitsPerPixel = useTaskSvgPixelScale(svgRef, width, height, media.status === "ready");
  const last = useRef(keypoints);
  const [selected, setSelected] = useState<string | null>(keypoints[0]?.id ?? null);
  const [view, setView] = useState<View>({ zoom: 1, pan: { x: 0, y: 0 } });
  const viewRef = useRef(view);
  const [mode, setMode] = useState<"draw" | "pan">("draw");
  const [past, setPast] = useState<KeypointAnnotation[][]>([]);
  const [future, setFuture] = useState<KeypointAnnotation[][]>([]);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ id: number; start: Point; svgStart: Point; view: View; pointId: string | null; moved: boolean } | null>(null);
  const pinch = useRef<{ distance: number; center: Point; view: View } | null>(null);
  const pinched = useRef(false);
  const [preview, setPreview] = useState<(Point & { id: string }) | null>(null);

  const setViewTo = (next: View) => { viewRef.current = next; setView(next); };
  const screenToSvg = (clientX: number, clientY: number): Point => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return { x: 0, y: 0 };
    const point = svg.createSVGPoint();
    point.x = clientX; point.y = clientY;
    const transformed = point.matrixTransform(matrix.inverse());
    return { x: transformed.x, y: transformed.y };
  };
  const contentPoint = (clientX: number, clientY: number) => {
    const point = taskMediaPoint(screenToSvg(clientX, clientY), viewRef.current, width, height);
    return { x: Math.round(point.x), y: Math.round(point.y) };
  };
  const zoomAt = (zoom: number, focus: Point) => {
    const current = viewRef.current;
    const z = clamp(zoom, .5, 4);
    setViewTo({ zoom: z, pan: { x: focus.x - (focus.x - current.pan.x) / current.zoom * z, y: focus.y - (focus.y - current.pan.y) / current.zoom * z } });
  };
  const commit = useCallback((next: KeypointAnnotation[]) => {
    if (locked || same(next, last.current)) return;
    const previous = last.current;
    setPast((value) => [...value.slice(-39), previous]);
    setFuture([]); last.current = next; onChange(next);
  }, [locked, onChange]);
  useEffect(() => {
    if (!same(keypoints, last.current)) { last.current = keypoints; setPast([]); setFuture([]); }
  }, [keypoints]);
  useEffect(() => {
    pointers.current.clear(); gesture.current = null; pinch.current = null; pinched.current = false; setPreview(null);
  }, [locked, mediaUrl]);
  useEffect(() => { viewRef.current = { zoom: 1, pan: { x: 0, y: 0 } }; setView(viewRef.current); }, [mediaUrl]);
  const update = (id: string, patch: Partial<KeypointAnnotation>) => commit(keypoints.map((point) => point.id === id ? { ...point, ...patch } : point));
  const remove = (id: string) => { if (locked) return; commit(keypoints.filter((point) => point.id !== id)); if (selected === id) setSelected(null); };
  const undo = () => {
    if (locked) return;
    const previous = past.at(-1); if (!previous) return;
    setFuture((value) => [keypoints, ...value]); setPast((value) => value.slice(0, -1)); last.current = previous; onChange(previous);
  };
  const redo = () => {
    if (locked) return;
    const next = future[0]; if (!next) return;
    setPast((value) => [...value, keypoints]); setFuture((value) => value.slice(1)); last.current = next; onChange(next);
  };
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (locked || isTaskMediaEditingTarget(event.target)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if (!selected) return;
    if (["Delete", "Backspace"].includes(event.key)) { event.preventDefault(); remove(selected); return; }
    const delta = event.shiftKey ? 10 : 1;
    const moves: Record<string, Point> = { ArrowUp: { x: 0, y: -delta }, ArrowDown: { x: 0, y: delta }, ArrowLeft: { x: -delta, y: 0 }, ArrowRight: { x: delta, y: 0 } };
    const point = keypoints.find((value) => value.id === selected);
    if (point && moves[event.key]) { event.preventDefault(); update(selected, { x: clamp(point.x + moves[event.key].x, 0, width), y: clamp(point.y + moves[event.key].y, 0, height) }); }
  }
  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), center: screenToSvg((a.x + b.x) / 2, (a.y + b.y) / 2), view: viewRef.current };
      pinched.current = true; gesture.current = null; setPreview(null); return;
    }
    if (pinched.current) return;
    const pointId = (event.target as Element).closest("[data-keypoint-id]")?.getAttribute("data-keypoint-id") ?? null;
    if (pointId) setSelected(pointId);
    gesture.current = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, svgStart: screenToSvg(event.clientX, event.clientY), view: viewRef.current, pointId: mode === "pan" || event.button === 1 ? null : pointId, moved: false };
  }
  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pair = pinch.current;
    if (pair && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const center = screenToSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      const zoom = clamp(pair.view.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pair.distance, .5, 4);
      setViewTo({ zoom, pan: { x: center.x - (pair.center.x - pair.view.pan.x) / pair.view.zoom * zoom, y: center.y - (pair.center.y - pair.view.pan.y) / pair.view.zoom * zoom } }); return;
    }
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId || pinched.current) return;
    if (Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) > 6) drag.moved = true;
    if (mode === "pan" || event.buttons === 4) {
      const point = screenToSvg(event.clientX, event.clientY);
      setViewTo({ zoom: drag.view.zoom, pan: { x: drag.view.pan.x + point.x - drag.svgStart.x, y: drag.view.pan.y + point.y - drag.svgStart.y } });
    } else if (!locked && drag.pointId && drag.moved) setPreview({ id: drag.pointId, ...contentPoint(event.clientX, event.clientY) });
  }
  function handlePointerUp(event: PointerEvent<SVGSVGElement>) {
    const drag = gesture.current;
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (pinched.current) {
      if (pointers.current.size < 2) pinch.current = null;
      if (pointers.current.size === 0) pinched.current = false;
      gesture.current = null; setPreview(null); return;
    }
    gesture.current = null; setPreview(null);
    if (locked || !drag || drag.id !== event.pointerId || mode === "pan" || event.button === 1) return;
    const point = contentPoint(event.clientX, event.clientY);
    if (drag.pointId) { if (drag.moved) update(drag.pointId, point); return; }
    if (drag.moved) return;
    const id = `keypoint-${crypto.randomUUID()}`;
    commit([...keypoints, { id, ...point, label: "landmark", visibility: "visible" }]); setSelected(id);
  }
  const cancelPointer = () => { pointers.current.clear(); pinch.current = null; pinched.current = false; gesture.current = null; setPreview(null); };
  const control = "min-h-9 rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30";
  const markerScale = unitsPerPixel / view.zoom;

  return <div className="space-y-3 text-slate-200" onKeyDown={handleKeyDown}>
    <div className="flex flex-wrap justify-between gap-2 rounded-xl border border-white/[.08] bg-[#0a1624] p-2">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={undo} disabled={!past.length || locked} className={control}>Undo</button>
        <button type="button" onClick={redo} disabled={!future.length || locked} className={control}>Redo</button>
        <span className="ml-2 text-[11px] text-slate-500">{disabled ? "Read-only preview" : "Tap to add · drag a point to move · arrow keys nudge"}</span>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setMode(mode === "pan" ? "draw" : "pan")} aria-pressed={mode === "pan"} className={control}>Pan</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomAt(view.zoom - .1, { x: width / 2, y: height / 2 })} className={control}>−</button>
        <span className="w-12 text-center font-mono text-[10px] text-slate-400">{Math.round(view.zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => zoomAt(view.zoom + .1, { x: width / 2, y: height / 2 })} className={control}>+</button>
        <button type="button" aria-label="Fit image to canvas" onClick={() => setViewTo({ zoom: 1, pan: { x: 0, y: 0 } })} className={control}>Fit</button>
      </div>
    </div>
    <div className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
      <TaskMediaStatus kind="image" {...media} />
      {media.status === "ready" && media.image && <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} role="application" aria-label="Keypoint annotation canvas" tabIndex={0} className={`block max-h-[620px] w-full touch-none select-none ${mode === "pan" ? "cursor-grab" : "cursor-crosshair"}`} style={{ touchAction: "none" }} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={cancelPointer} onLostPointerCapture={() => { if (!pointers.current.size) cancelPointer(); }}>
        <g transform={`translate(${view.pan.x} ${view.pan.y}) scale(${view.zoom})`}>
          <image href={media.image.src} width={width} height={height} preserveAspectRatio="xMidYMid meet" crossOrigin="anonymous" pointerEvents="none" onError={media.renderFailed} />
          {keypoints.map((point) => {
            const p = preview?.id === point.id ? { ...point, ...preview } : point;
            return <g key={p.id} data-keypoint-id={p.id} role="button" tabIndex={0} aria-label={`Select keypoint ${p.label}`} onKeyDown={(event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); setSelected(p.id); } }}>
              <circle cx={p.x} cy={p.y} r={(selected === p.id ? 10 : 7) * markerScale} fill={p.visibility === "not_visible" ? "#475569" : p.visibility === "occluded" ? "#f4c96b" : "#35e0b5"} stroke={selected === p.id ? "#fff" : "#07111d"} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              <circle cx={p.x} cy={p.y} r={22 * markerScale} fill="transparent" />
              <text x={p.x + 12 * markerScale} y={p.y + 4 * markerScale} fill="#fff" stroke="#07111d" strokeWidth={.5 * markerScale} fontSize={13 * markerScale}>{p.label}</text>
            </g>;
          })}
        </g>
      </svg>}
    </div>
    <div className="grid gap-2 sm:grid-cols-2">{keypoints.map((point) => <div key={point.id} className={`rounded-xl border p-3 ${selected === point.id ? "border-[#35e0b5]/50 bg-[#35e0b5]/[.05]" : "border-white/[.08] bg-[#0a1624]"}`}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setSelected(point.id)} className="text-xs font-medium text-white">{point.label}</button>
        <select aria-label={`Visibility for ${point.label}`} value={point.visibility} onChange={(event) => update(point.id, { visibility: event.target.value as KeypointAnnotation["visibility"] })} disabled={locked} className="rounded border border-white/10 bg-[#081320] px-2 py-1 text-[11px]"><option value="visible">Visible</option><option value="occluded">Occluded</option><option value="not_visible">Not visible</option></select>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <input value={point.label} disabled={locked} onChange={(event) => update(point.id, { label: event.target.value.slice(0, 60) })} aria-label="Keypoint label" className="min-w-0 rounded border border-white/10 bg-[#081320] px-2 py-1 text-xs" />
        <span className="rounded border border-white/10 px-2 py-1 font-mono text-[10px] text-slate-400">{point.x}, {point.y}</span>
        <button type="button" onClick={() => remove(point.id)} disabled={locked} className="rounded border border-white/10 text-[11px] text-slate-400 hover:text-rose-300 disabled:opacity-30">Remove</button>
      </div>
    </div>)}</div>
  </div>;
}
export default KeypointAnnotator;
