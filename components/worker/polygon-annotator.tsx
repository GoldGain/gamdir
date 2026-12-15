"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from "react";
import { useTaskImage, useTaskSvgPixelScale } from "@/lib/task-media-client";
import { TaskMediaStatus } from "@/components/worker/task-media-status";

export type PolygonPoint = { x: number; y: number };
export type PolygonAnnotation = { id: string; points: PolygonPoint[]; label: string };
export type PolygonAnnotatorProps = {
  mediaUrl: string | null;
  assignmentId?: string;
  polygons: PolygonAnnotation[];
  labels?: string[];
  onChange: (polygons: PolygonAnnotation[]) => void;
  disabled?: boolean;
  width?: number;
  height?: number;
};

type View = { zoom: number; pan: PolygonPoint };
type DragState = { pointerId: number; start: PolygonPoint; origin: View };
type TapState = { pointerId: number; start: PolygonPoint; moved: boolean };
type PinchState = { distance: number; center: PolygonPoint; view: View };

const COLORS = ["#63b3ff", "#35e0b5", "#f4c96b", "#ca9cff", "#ff8fa8", "#8fe388"];
const colorFor = (label: string, labels: string[]) => COLORS[Math.max(0, labels.indexOf(label)) % COLORS.length];
const same = (a: PolygonAnnotation[], b: PolygonAnnotation[]) => JSON.stringify(a) === JSON.stringify(b);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const distance = (a: PolygonPoint, b: PolygonPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function PolygonAnnotator({ mediaUrl, assignmentId, polygons, labels = ["Object"], onChange, disabled = false, width: configuredWidth, height: configuredHeight }: PolygonAnnotatorProps) {
  const media = useTaskImage(mediaUrl, assignmentId);
  // Existing payloads use this coordinate domain; loading an image must never reinterpret their points.
  const width = configuredWidth ?? 1000;
  const height = configuredHeight ?? 620;
  const locked = disabled || media.status !== "ready";
  const svgRef = useRef<SVGSVGElement>(null);
  const unitsPerPixel = useTaskSvgPixelScale(svgRef, width, height, media.status === "ready");
  const draftRef = useRef<PolygonPoint[]>([]);
  const zoomRef = useRef(1);
  const panRef = useRef<PolygonPoint>({ x: 0, y: 0 });
  const dragRef = useRef<DragState | null>(null);
  const tapRef = useRef<TapState | null>(null);
  const pinchRef = useRef<PinchState | null>(null);

  const [draft, setDraft] = useState<PolygonPoint[]>([]);
  const [hover, setHover] = useState<PolygonPoint | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(polygons[0]?.id ?? null);
  const [activeLabel, setActiveLabel] = useState(labels[0] ?? "Object");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PolygonPoint>({ x: 0, y: 0 });
  const [mode, setMode] = useState<"draw" | "pan">("draw");
  const [panning, setPanning] = useState(false);
  const [past, setPast] = useState<PolygonAnnotation[][]>([]);
  const [future, setFuture] = useState<PolygonAnnotation[][]>([]);
  const lastValue = useRef(polygons);

  useEffect(() => {
    draftRef.current = [];
    tapRef.current = null;
    dragRef.current = null;
    pinchRef.current = null;
    setDraft([]);
    setHover(null);
    setPanning(false);
  }, [locked, mediaUrl]);

  useEffect(() => {
    if (!labels.includes(activeLabel)) setActiveLabel(labels[0] ?? "Object");
  }, [activeLabel, labels]);

  const setView = useCallback((nextZoom: number, nextPan: PolygonPoint) => {
    const z = clamp(Number(nextZoom.toFixed(3)), 0.5, 4);
    const p = { x: Number(nextPan.x.toFixed(2)), y: Number(nextPan.y.toFixed(2)) };
    zoomRef.current = z;
    panRef.current = p;
    setZoom(z);
    setPan(p);
  }, []);

  useEffect(() => { setView(1, { x: 0, y: 0 }); }, [mediaUrl, setView]);

  const commit = useCallback((next: PolygonAnnotation[]) => {
    if (locked) return;
    if (same(next, lastValue.current)) return;
    const previous = lastValue.current;
    setPast((history) => [...history.slice(-39), previous]);
    setFuture([]);
    lastValue.current = next;
    onChange(next);
  }, [locked, onChange]);

  useEffect(() => {
    if (!same(polygons, lastValue.current)) {
      lastValue.current = polygons;
      setPast([]);
      setFuture([]);
    }
  }, [polygons]);

  /** Converts a screen coordinate into the SVG viewBox, including responsive scaling. */
  const screenToSvg = useCallback((clientX: number, clientY: number): PolygonPoint => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return { x: 0, y: 0 };
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const transformed = point.matrixTransform(matrix.inverse());
    return { x: transformed.x, y: transformed.y };
  }, []);

  /** Converts a screen coordinate into image content coordinates, undoing pan and zoom. */
  const screenToContent = useCallback((clientX: number, clientY: number): PolygonPoint => {
    const point = screenToSvg(clientX, clientY);
    const view = { zoom: zoomRef.current, pan: panRef.current };
    return {
      x: clamp((point.x - view.pan.x) / view.zoom, 0, width),
      y: clamp((point.y - view.pan.y) / view.zoom, 0, height),
    };
  }, [height, screenToSvg, width]);

  const zoomAt = useCallback((nextZoom: number, focus: PolygonPoint) => {
    const currentZoom = zoomRef.current;
    const currentPan = panRef.current;
    const contentX = (focus.x - currentPan.x) / currentZoom;
    const contentY = (focus.y - currentPan.y) / currentZoom;
    const z = clamp(nextZoom, 0.5, 4);
    setView(z, { x: focus.x - contentX * z, y: focus.y - contentY * z });
  }, [setView]);

  const zoomBy = (delta: number) => zoomAt(zoomRef.current + delta, { x: width / 2, y: height / 2 });
  const fit = () => setView(1, { x: 0, y: 0 });

  const finish = useCallback(() => {
    if (locked) return;
    if (draftRef.current.length < 3) {
      draftRef.current = [];
      setDraft([]);
      return;
    }
    const id = `polygon-${Date.now()}`;
    commit([...polygons, { id, points: draftRef.current.map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) })), label: activeLabel }]);
    setSelectedId(id);
    draftRef.current = [];
    setDraft([]);
    setHover(null);
  }, [activeLabel, commit, locked, polygons]);

  const cancelDraft = () => {
    draftRef.current = [];
    setDraft([]);
    setHover(null);
  };

  const undo = () => {
    if (locked) return;
    const previous = past.at(-1);
    if (!previous) return;
    setFuture((value) => [polygons, ...value]);
    setPast((value) => value.slice(0, -1));
    lastValue.current = previous;
    onChange(previous);
  };

  const redo = () => {
    if (locked) return;
    const next = future[0];
    if (!next) return;
    setPast((value) => [...value, polygons]);
    setFuture((value) => value.slice(1));
    lastValue.current = next;
    onChange(next);
  };

  const addPoint = (point: PolygonPoint) => {
    if (locked) return;
    if (draftRef.current.length >= 3) {
      const first = draftRef.current[0];
      if (distance(point, first) <= 18 * unitsPerPixel / zoomRef.current) {
        finish();
        return;
      }
    }
    draftRef.current = [...draftRef.current, { x: Math.round(point.x), y: Math.round(point.y) }];
    setDraft([...draftRef.current]);
  };

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (pinchRef.current) return;
    if (event.pointerType === "touch" && !event.isPrimary) return;
    const wantsPan = mode === "pan" || event.button === 1 || event.shiftKey || event.altKey;
    if (wantsPan) {
      event.preventDefault();
      const start = screenToSvg(event.clientX, event.clientY);
      dragRef.current = { pointerId: event.pointerId, start, origin: { zoom: zoomRef.current, pan: panRef.current } };
      tapRef.current = null;
      setPanning(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return;
    }
    if (event.button !== 0) return;
    tapRef.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (pinchRef.current) return;
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      const current = screenToSvg(event.clientX, event.clientY);
      setView(drag.origin.zoom, {
        x: drag.origin.pan.x + (current.x - drag.start.x),
        y: drag.origin.pan.y + (current.y - drag.start.y),
      });
      return;
    }
    if (tapRef.current && distance(tapRef.current.start, { x: event.clientX, y: event.clientY }) > 8) tapRef.current.moved = true;
    if (!disabled) setHover(screenToContent(event.clientX, event.clientY));
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current && dragRef.current.pointerId === event.pointerId) {
      dragRef.current = null;
      setPanning(false);
      return;
    }
    const tap = tapRef.current;
    tapRef.current = null;
    if (!tap || tap.pointerId !== event.pointerId || tap.moved || pinchRef.current) return;
    addPoint(screenToContent(event.clientX, event.clientY));
  }

  function clearPointer(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setPanning(false);
    }
    if (tapRef.current?.pointerId === event.pointerId) tapRef.current = null;
    setHover(null);
  }

  function handleTouchStart(event: ReactTouchEvent<SVGSVGElement>) {
    if (event.touches.length !== 2) return;
    const [first, second] = [event.touches[0], event.touches[1]];
    const center = screenToSvg((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2);
    pinchRef.current = {
      distance: Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)),
      center,
      view: { zoom: zoomRef.current, pan: panRef.current },
    };
    dragRef.current = null;
    tapRef.current = null;
    setPanning(false);
  }

  function handleTouchMove(event: ReactTouchEvent<SVGSVGElement>) {
    const pinch = pinchRef.current;
    if (!pinch || event.touches.length !== 2) return;
    const [first, second] = [event.touches[0], event.touches[1]];
    const center = screenToSvg((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2);
    const spread = Math.max(1, Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY));
    const nextZoom = clamp(pinch.view.zoom * (spread / pinch.distance), 0.5, 4);
    const contentX = (pinch.center.x - pinch.view.pan.x) / pinch.view.zoom;
    const contentY = (pinch.center.y - pinch.view.pan.y) / pinch.view.zoom;
    setView(nextZoom, { x: center.x - contentX * nextZoom, y: center.y - contentY * nextZoom });
  }

  function handleTouchEnd(event: ReactTouchEvent<SVGSVGElement>) {
    if (pinchRef.current) tapRef.current = null;
    if (event.touches.length === 0) pinchRef.current = null;
  }

  function handleKeyDown(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (locked) return;
    if (event.key === "Enter") {
      event.preventDefault();
      finish();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancelDraft();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
      event.preventDefault();
      commit(polygons.filter((polygon) => polygon.id !== selectedId));
      setSelectedId(null);
    }
  }

  const selected = useMemo(() => polygons.find((polygon) => polygon.id === selectedId), [polygons, selectedId]);
  const strokeScale = unitsPerPixel / zoom;
  const canFinish = draft.length >= 3 && !locked;
  const panClass = mode === "pan"
    ? "border-[#2ee6c8]/60 bg-[#2ee6c8]/[.14] text-[#8bf1e2]"
    : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white";

  return (
    <div className="space-y-3 text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[.08] bg-[#0a1624] p-2">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={undo} disabled={!past.length || disabled} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30">Undo</button>
          <button type="button" onClick={redo} disabled={!future.length || disabled} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30">Redo</button>
          <button type="button" onClick={finish} disabled={!canFinish} className="rounded-lg border border-[#2ee6c8]/40 bg-[#2ee6c8]/[.1] px-3 py-1.5 text-xs font-medium text-[#8bf1e2] disabled:opacity-30">Finish polygon</button>
          <button type="button" onClick={cancelDraft} disabled={!draft.length || disabled} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-400 disabled:opacity-30">Cancel</button>
          {labels.length > 1 && (
            <label className="ml-1 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className="sr-only">Active label</span>
              <select value={activeLabel} onChange={(event) => setActiveLabel(event.target.value)} disabled={disabled} className="rounded-lg border border-white/10 bg-[#081320] px-2 py-1.5 text-xs text-white outline-none focus:border-[#2ee6c8]/60">
                {labels.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={() => setMode(mode === "pan" ? "draw" : "pan")} aria-pressed={mode === "pan"} aria-label="Pan tool" className={`rounded-lg border px-3 py-1.5 text-xs transition ${panClass}`}>Pan</button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(-0.1)} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-sm hover:border-white/30">−</button>
          <span className="w-12 text-center font-mono text-[10px] text-slate-400">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(0.1)} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-sm hover:border-white/30">+</button>
          <button type="button" onClick={fit} aria-label="Fit image to canvas" className="rounded-lg border border-white/10 px-3 py-1.5 text-xs hover:border-white/30">Fit</button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
        <TaskMediaStatus kind="image" {...media} />
        {media.status === "ready" && media.image && (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          role="application"
          aria-label="Polygon annotation canvas"
          className={`block max-h-[620px] w-full touch-none select-none ${panning ? "cursor-grabbing" : mode === "pan" ? "cursor-grab" : "cursor-crosshair"}`}
          style={{ touchAction: "none" }}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={clearPointer}
          onPointerLeave={clearPointer}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onKeyDown={handleKeyDown}
        >
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            <image href={media.image.src} width={width} height={height} preserveAspectRatio="xMidYMid meet" crossOrigin="anonymous" pointerEvents="none" onError={media.renderFailed} />

            {polygons.map((polygon) => (
              <g key={polygon.id} onPointerDown={(event) => { if (mode === "pan" || event.shiftKey || event.altKey || event.button === 1) return; event.stopPropagation(); setSelectedId(polygon.id); }}>
                <polygon
                  points={polygon.points.map((point) => `${point.x},${point.y}`).join(" ")}
                  fill={`${colorFor(polygon.label, labels)}22`}
                  stroke={colorFor(polygon.label, labels)}
                  strokeWidth={selectedId === polygon.id ? 3 : 1.8}
                  vectorEffect="non-scaling-stroke"
                />
                {polygon.points.map((point, pointIndex) => (
                  <circle key={`${polygon.id}-${pointIndex}`} cx={point.x} cy={point.y} r={5 * strokeScale} fill={colorFor(polygon.label, labels)} pointerEvents="none" />
                ))}
                <text x={polygon.points[0]?.x ?? 0} y={Math.max(14 * strokeScale, (polygon.points[0]?.y ?? 0) - 6 * strokeScale)} fill="#fff" fontSize={13 * strokeScale} pointerEvents="none">{polygon.label}</text>
              </g>
            ))}

            {draft.length > 0 && (
              <>
                {draft.length > 1 && <polyline points={draft.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray={`${6 * strokeScale} ${4 * strokeScale}`} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                {hover && <line x1={draft.at(-1)?.x ?? 0} y1={draft.at(-1)?.y ?? 0} x2={hover.x} y2={hover.y} stroke="#8bf1e2" strokeWidth={1.5} strokeDasharray={`${4 * strokeScale} ${4 * strokeScale}`} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                {draft.map((point, index) => (
                  <circle key={`draft-${index}`} cx={point.x} cy={point.y} r={(index === 0 ? 8 : 6) * strokeScale} fill={index === 0 ? "#f0c36b" : "#35e0b5"} stroke="#08111c" strokeWidth={1.5 * strokeScale} pointerEvents="none" />
                ))}
              </>
            )}
          </g>
        </svg>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{mode === "pan" ? "Pan mode: drag the canvas, pinch to zoom, then switch back to Draw." : "Tap or click to add points · tap the first point or press Enter to close · two-finger pinch to zoom."}</span>
        <span className="font-mono">{polygons.length} polygon{polygons.length === 1 ? "" : "s"}{draft.length ? ` · ${draft.length} point${draft.length === 1 ? "" : "s"} in progress` : ""}</span>
      </div>
      <p className="text-[11px] text-slate-600">{selected ? `Selected: ${selected.label}` : "No polygon selected"} · {disabled ? "Read-only preview: pan and zoom to inspect." : "Press Delete to remove the selected polygon."}</p>
    </div>
  );
}

export default PolygonAnnotator;
