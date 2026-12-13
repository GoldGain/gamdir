"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type PolygonPoint = { x: number; y: number };
export type PolygonAnnotation = { id: string; points: PolygonPoint[]; label: string };
export type PolygonAnnotatorProps = {
  polygons: PolygonAnnotation[];
  labels?: string[];
  onChange: (polygons: PolygonAnnotation[]) => void;
  disabled?: boolean;
  width?: number;
  height?: number;
};

const COLORS = ["#63b3ff", "#35e0b5", "#f4c96b", "#ca9cff", "#ff8fa8", "#8fe388"];
const colorFor = (label: string, labels: string[]) => COLORS[Math.max(0, labels.indexOf(label)) % COLORS.length];
const same = (a: PolygonAnnotation[], b: PolygonAnnotation[]) => JSON.stringify(a) === JSON.stringify(b);

export function PolygonAnnotator({ polygons, labels = ["Object"], onChange, disabled = false, width = 1000, height = 620 }: PolygonAnnotatorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draftRef = useRef<PolygonPoint[]>([]);
  const [draft, setDraft] = useState<PolygonPoint[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(polygons[0]?.id ?? null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [past, setPast] = useState<PolygonAnnotation[][]>([]);
  const [future, setFuture] = useState<PolygonAnnotation[][]>([]);
  const lastValue = useRef(polygons);
  const activeLabel = labels[0] ?? "Object";

  const commit = useCallback((next: PolygonAnnotation[]) => {
    if (same(next, lastValue.current)) return;
    setPast((history) => [...history.slice(-39), lastValue.current]);
    setFuture([]);
    lastValue.current = next;
    onChange(next);
  }, [onChange]);
  useEffect(() => { if (!same(polygons, lastValue.current)) { lastValue.current = polygons; setPast([]); setFuture([]); } }, [polygons]);
  const point = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: Math.max(0, Math.min(width, (event.clientX - rect.left - pan.x) / zoom)), y: Math.max(0, Math.min(height, (event.clientY - rect.top - pan.y) / zoom)) };
  };
  const finish = () => {
    if (draftRef.current.length < 3) { draftRef.current = []; setDraft([]); return; }
    const id = `polygon-${Date.now()}`;
    commit([...polygons, { id, points: draftRef.current.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })), label: activeLabel }]);
    setSelectedId(id); draftRef.current = []; setDraft([]);
  };
  const undo = () => { const previous = past.at(-1); if (!previous) return; setFuture((v) => [polygons, ...v]); setPast((v) => v.slice(0, -1)); lastValue.current = previous; onChange(previous); };
  const redo = () => { const next = future[0]; if (!next) return; setPast((v) => [...v, polygons]); setFuture((v) => v.slice(1)); lastValue.current = next; onChange(next); };
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); } if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); } if ((e.key === "Delete" || e.key === "Backspace") && selectedId) { e.preventDefault(); commit(polygons.filter((p) => p.id !== selectedId)); setSelectedId(null); } }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); });
  const selected = useMemo(() => polygons.find((p) => p.id === selectedId), [polygons, selectedId]);
  return <div className="space-y-3 text-slate-200">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[.08] bg-[#0a1624] p-2">
      <div className="flex items-center gap-1"><button type="button" onClick={undo} disabled={!past.length || disabled} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30">Undo</button><button type="button" onClick={redo} disabled={!future.length || disabled} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs disabled:opacity-30">Redo</button><span className="ml-2 text-[11px] text-slate-500">Click points to draw · Enter closes</span></div>
      <div className="flex items-center gap-1"><button type="button" aria-label="Zoom out" onClick={() => setZoom((v) => Math.max(.5, +(v - .1).toFixed(1)))} className="grid h-7 w-7 place-items-center rounded border border-white/10">−</button><span className="w-12 text-center font-mono text-[10px] text-slate-400">{Math.round(zoom * 100)}%</span><button type="button" aria-label="Zoom in" onClick={() => setZoom((v) => Math.min(3, +(v + .1).toFixed(1)))} className="grid h-7 w-7 place-items-center rounded border border-white/10">+</button><button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="rounded border border-white/10 px-2 py-1 text-[11px]">Fit</button></div>
    </div>
    <div className="overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]"><svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} role="application" aria-label="Polygon annotation canvas" className="block max-h-[620px] w-full touch-none select-none" onPointerDown={(e) => { if (disabled || e.target !== e.currentTarget) return; const p = point(e); draftRef.current = [...draftRef.current, p]; setDraft([...draftRef.current]); }} onKeyDown={(e) => { if (e.key === "Enter") finish(); }} tabIndex={0}><g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}><rect width={width} height={height} fill="#091321" /><path d={`M0 ${height * .2}H${width}M0 ${height * .5}H${width}M0 ${height * .8}H${width}`} stroke="#102338" /><path d={`M${width * .2} 0V${height}M${width * .5} 0V${height}M${width * .8} 0V${height}`} stroke="#102338" />{polygons.map((poly) => <g key={poly.id} onPointerDown={(e) => { e.stopPropagation(); setSelectedId(poly.id); }}><polygon points={poly.points.map((p) => `${p.x},${p.y}`).join(" ")} fill={`${colorFor(poly.label, labels)}22`} stroke={colorFor(poly.label, labels)} strokeWidth={selectedId === poly.id ? 3 : 1.8} /><text x={poly.points[0]?.x ?? 0} y={Math.max(14, (poly.points[0]?.y ?? 0) - 6)} fill="#fff" fontSize="13">{poly.label}</text></g>)}{draft.length > 0 && <><polyline points={draft.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="6 4" />{draft.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="5" fill="#35e0b5" />)}</>}</g></svg></div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500"><span>{selected ? `Selected: ${selected.label}` : "No polygon selected"} · Press Delete to remove</span><span className="font-mono">{polygons.length} polygon{polygons.length === 1 ? "" : "s"}</span></div>
  </div>;
}

export default PolygonAnnotator;
