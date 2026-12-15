"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isTaskMediaEditingTarget } from "@/lib/task-media";
import { useTaskImage } from "@/lib/task-media-client";
import { TaskMediaStatus } from "@/components/worker/task-media-status";

export type LidarPoint = { x: number; y: number; z: number; intensity?: number };
export type LidarBox = { id: string; x: number; y: number; z: number; width: number; depth: number; height: number; rotation?: number; label: string };
export type LidarViewerProps = { mediaUrl?: string | null; assignmentId?: string; points: LidarPoint[]; boxes: LidarBox[]; labels?: string[]; onChange: (boxes: LidarBox[]) => void; disabled?: boolean };
const same = (a: LidarBox[], b: LidarBox[]) => JSON.stringify(a) === JSON.stringify(b);
const color = (index: number) => ["#63b3ff", "#35e0b5", "#f4c96b", "#ca9cff"][index % 4];
const FIELDS = ["x", "y", "z", "width", "depth", "height", "rotation"] as const;

export function LidarViewer({ mediaUrl = null, assignmentId, points, boxes, labels = ["Object"], onChange, disabled = false }: LidarViewerProps) {
  const media = useTaskImage(mediaUrl, assignmentId);
  const locked = disabled || media.status !== "ready";
  const last = useRef(boxes);
  const [yaw, setYaw] = useState(-.55);
  const [pitch, setPitch] = useState(.55);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<string | null>(boxes[0]?.id ?? null);
  const [activeLabel, setActiveLabel] = useState(labels[0] ?? "Object");
  const [past, setPast] = useState<LidarBox[][]>([]);
  const [future, setFuture] = useState<LidarBox[][]>([]);
  const dragging = useRef<number | null>(null);
  const previous = useRef({ x: 0, y: 0 });
  const commit = useCallback((next: LidarBox[]) => {
    if (locked || same(next, last.current)) return;
    const snapshot = last.current;
    setPast((value) => [...value.slice(-39), snapshot]); setFuture([]); last.current = next; onChange(next);
  }, [locked, onChange]);
  useEffect(() => { if (!same(boxes, last.current)) { last.current = boxes; setPast([]); setFuture([]); } }, [boxes]);
  useEffect(() => { if (!labels.includes(activeLabel)) setActiveLabel(labels[0] ?? "Object"); }, [activeLabel, labels]);
  const undo = () => {
    if (locked) return;
    const previous = past.at(-1); if (!previous) return;
    setFuture((value) => [boxes, ...value]); setPast((value) => value.slice(0, -1)); last.current = previous; onChange(previous);
  };
  const redo = () => {
    if (locked) return;
    const next = future[0]; if (!next) return;
    setPast((value) => [...value, boxes]); setFuture((value) => value.slice(1)); last.current = next; onChange(next);
  };
  const remove = (id: string) => { if (locked) return; commit(boxes.filter((box) => box.id !== id)); if (selected === id) setSelected(null); };
  const addBox = () => {
    if (locked) return;
    const id = `lidar-${crypto.randomUUID()}`;
    commit([...boxes, { id, x: 0, y: 0, z: 0, width: 4, depth: 2, height: 2, rotation: 0, label: activeLabel }]); setSelected(id);
  };
  const update = (id: string, field: typeof FIELDS[number], raw: string) => {
    if (locked || !raw.trim()) return;
    const value = Number(raw);
    if (!Number.isFinite(value) || Math.abs(value) > 10000 || (["width", "depth", "height"].includes(field) && value <= 0)) return;
    commit(boxes.map((box) => box.id === id ? { ...box, [field]: value } : box));
  };
  const project = (x: number, y: number, z: number) => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const rx = x * cy - y * sy, ry = x * sy + y * cy;
    return { x: 420 + rx * zoom * 13, y: 290 + (z * cp - ry * sp) * zoom * 13 };
  };
  const boxLines = (box: LidarBox) => {
    const r = box.rotation ?? 0, c = Math.cos(r), s = Math.sin(r);
    const corners = [[-box.width / 2, -box.depth / 2, 0], [box.width / 2, -box.depth / 2, 0], [box.width / 2, box.depth / 2, 0], [-box.width / 2, box.depth / 2, 0], [-box.width / 2, -box.depth / 2, box.height], [box.width / 2, -box.depth / 2, box.height], [box.width / 2, box.depth / 2, box.height], [-box.width / 2, box.depth / 2, box.height]].map(([dx, dy, dz]) => project(box.x + dx * c - dy * s, box.y + dx * s + dy * c, box.z + dz));
    return { corners, edges: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]] };
  };
  const control = "min-h-9 rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30";

  return <div className="space-y-3 text-slate-200" onKeyDown={(event) => {
    if (locked || isTaskMediaEditingTarget(event.target)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); }
    else if (["Delete", "Backspace"].includes(event.key) && selected) { event.preventDefault(); remove(selected); }
  }}>
    <section aria-label="LiDAR source image reference" className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
      <div className="border-b border-white/[.07] px-4 py-3"><p className="text-xs font-semibold text-slate-200">Source image reference</p><p className="mt-1 text-[11px] text-slate-500">Inspect the task image alongside the point-cloud view. The reference image is not a 3D reconstruction.</p></div>
      <TaskMediaStatus kind="image" {...media} />
      {media.status === "ready" && media.image && <img src={media.image.src} crossOrigin="anonymous" alt="Task source reference for LiDAR annotation" onError={media.renderFailed} className="mx-auto block max-h-72 w-full object-contain" />}
    </section>
    <div className="flex flex-wrap justify-between gap-2 rounded-xl border border-white/[.08] bg-[#0a1624] p-2">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={undo} disabled={!past.length || locked} className={control}>Undo</button>
        <button type="button" onClick={redo} disabled={!future.length || locked} className={control}>Redo</button>
        <select aria-label="New 3D box label" value={activeLabel} disabled={locked} onChange={(event) => setActiveLabel(event.target.value)} className="min-h-9 rounded-lg border border-white/10 bg-[#081320] px-2 text-xs">{labels.map((label) => <option key={label} value={label}>{label}</option>)}</select>
        <button type="button" onClick={addBox} disabled={locked || boxes.length >= 200} className={`${control} border-[#35e0b5]/40 bg-[#35e0b5]/10 text-[#8bf1e2]`}>Add 3D box</button>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(.5, +(value - .1).toFixed(1)))} className={control}>−</button>
        <span className="w-12 text-center font-mono text-[10px] text-slate-400">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(3, +(value + .1).toFixed(1)))} className={control}>+</button>
        <button type="button" onClick={() => { setYaw(-.55); setPitch(.55); setZoom(1); }} className={control}>Reset</button>
      </div>
    </div>
    <div className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
      <svg viewBox="0 0 840 580" role="application" aria-label="LiDAR point cloud and 3D box viewer" tabIndex={0} className="block w-full touch-none select-none" onWheel={(event) => { setZoom((value) => Math.max(.5, Math.min(3, +(value - event.deltaY * .001).toFixed(2)))); }} onPointerDown={(event) => { if (!event.isPrimary) return; event.currentTarget.focus({ preventScroll: true }); dragging.current = event.pointerId; previous.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { if (dragging.current !== event.pointerId) return; setYaw((value) => value + (event.clientX - previous.current.x) * .008); setPitch((value) => Math.max(-1.1, Math.min(1.1, value + (event.clientY - previous.current.y) * .006))); previous.current = { x: event.clientX, y: event.clientY }; }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }} onLostPointerCapture={() => { dragging.current = null; }}>
        <rect width="840" height="580" fill="#091321" />
        {[...Array(7)].map((_, index) => <ellipse key={index} cx="420" cy="290" rx={80 + index * 55} ry={(35 + index * 20) * Math.cos(pitch)} fill="none" stroke="#102338" />)}
        {points.map((point, index) => { const p = project(point.x, point.y, point.z); return <circle key={index} cx={p.x} cy={p.y} r={Math.max(1.5, 2.2 * zoom)} fill={point.intensity && point.intensity > .7 ? "#fff" : "#63b3ff"} opacity=".72" />; })}
        {boxes.map((box, index) => { const shape = boxLines(box); return <g key={box.id} role="button" tabIndex={0} aria-label={`Select 3D box ${box.label}`} onPointerDown={(event) => { event.stopPropagation(); setSelected(box.id); event.currentTarget.focus(); }} onKeyDown={(event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); setSelected(box.id); } }} stroke={color(index)} strokeWidth={selected === box.id ? 3 : 1.7} fill="none">{shape.edges.map(([a, b], edge) => <line key={edge} x1={shape.corners[a].x} y1={shape.corners[a].y} x2={shape.corners[b].x} y2={shape.corners[b].y} />)}<text x={shape.corners[4].x} y={shape.corners[4].y - 7} fill="#fff" stroke="none" fontSize="13">{box.label}</text></g>; })}
        <text x="18" y="30" fill="#7d93a9" fontSize="11" letterSpacing="2">LIDAR / TOP-DOWN + ELEVATION</text>
      </svg>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500"><span>{points.length.toLocaleString()} points · {boxes.length} boxes · drag to orbit</span><span className="font-mono">Yaw {Math.round(yaw * 57.3)}° · Pitch {Math.round(pitch * 57.3)}°</span></div>
    {!boxes.length && <p className="rounded-lg border border-white/10 p-3 text-xs text-slate-400">{disabled ? "No 3D boxes in this submission." : "Choose a label and add a 3D box. Adjust its center, dimensions and rotation below to fit the object."}</p>}
    <div className="grid gap-3 sm:grid-cols-2">{boxes.map((box) => <div key={box.id} className={`rounded-xl border p-3 ${selected === box.id ? "border-[#35e0b5]/40 bg-[#35e0b5]/[.04]" : "border-white/[.08] bg-[#0a1624]"}`}>
      <div className="flex items-center justify-between gap-2"><button type="button" onClick={() => setSelected(box.id)} className="text-xs text-white">{box.label}</button><button type="button" onClick={() => remove(box.id)} disabled={locked} className="min-h-9 px-2 text-[11px] text-slate-500 hover:text-rose-300 disabled:opacity-30">Remove</button></div>
      <label className="mt-2 block text-[11px] text-slate-400">Box label<select value={box.label} disabled={locked} onChange={(event) => commit(boxes.map((value) => value.id === box.id ? { ...value, label: event.target.value } : value))} className="mt-1 min-h-9 w-full rounded border border-white/10 bg-[#081320] px-2 text-xs">{[...new Set([...labels, box.label])].map((label) => <option key={label} value={label}>{label}</option>)}</select></label>
      <div className="mt-3 grid grid-cols-2 gap-2">{FIELDS.map((field) => <label key={field} className="text-[11px] capitalize text-slate-400">{field === "rotation" ? "Rotation (radians)" : field}<input type="number" step="0.1" min={["width", "depth", "height"].includes(field) ? .1 : undefined} value={box[field] ?? 0} disabled={locked} onChange={(event) => update(box.id, field, event.target.value)} aria-label={`${field} for 3D box ${box.label}`} className="mt-1 min-h-9 w-full min-w-0 rounded border border-white/10 bg-[#081320] px-2 font-mono text-xs text-white disabled:opacity-60" /></label>)}</div>
    </div>)}</div>
    <p className="text-[11px] text-slate-600">{disabled ? "Read-only preview. Orbit and zoom are available for inspection." : "Select a box and press Delete to remove it. All center coordinates, dimensions and rotation are saved with your submission."}</p>
  </div>;
}
export default LidarViewer;
