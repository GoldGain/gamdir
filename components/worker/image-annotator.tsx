"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from "react-konva";
import type Konva from "konva";
import type { BoxAnnotation } from "@/lib/task-work";

type Props = {
  imageUrl: string | null;
  labels: string[];
  boxes: BoxAnnotation[];
  onChange: (boxes: BoxAnnotation[]) => void;
  disabled?: boolean;
};

const LABEL_COLORS = ["#64a6ff", "#2ee6c8", "#f0c36b", "#c4a7ff", "#ff9db5", "#8ee08a", "#ffb86b", "#7ee0e8"];

function colorFor(label: string, labels: string[]) {
  const index = Math.max(0, labels.indexOf(label));
  return LABEL_COLORS[index % LABEL_COLORS.length];
}

function useHtmlImage(url: string | null) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    setImage(null);
    if (!url) { setStatus("error"); return; }
    setStatus("loading");
    const element = new window.Image();
    let active = true;
    element.onload = () => { if (active) { setImage(element); setStatus("ready"); } };
    element.onerror = () => { if (active) setStatus("error"); };
    element.src = url;
    return () => { active = false; element.onload = null; element.onerror = null; };
  }, [url]);
  return { image, status };
}

export default function ImageAnnotator({ imageUrl, labels, boxes, onChange, disabled = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const rectRefs = useRef(new Map<string, Konva.Rect>());
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [containerWidth, setContainerWidth] = useState(760);
  const [zoom, setZoom] = useState(1);
  const [activeLabel, setActiveLabel] = useState(labels[0] ?? "Object");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const { image, status } = useHtmlImage(imageUrl);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setContainerWidth(Math.max(280, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (labels.length && !labels.includes(activeLabel)) setActiveLabel(labels[0]);
  }, [labels, activeLabel]);

  const fitScale = useMemo(() => {
    if (!image) return 1;
    const maxHeight = 560;
    return Math.min(containerWidth / image.naturalWidth, maxHeight / image.naturalHeight, 1.4);
  }, [containerWidth, image]);
  const scale = fitScale * zoom;
  const stageWidth = image ? image.naturalWidth * scale : containerWidth;
  const stageHeight = image ? image.naturalHeight * scale : 380;

  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const node = selectedId ? rectRefs.current.get(selectedId) : null;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, boxes, scale]);

  const pointer = useCallback(() => {
    const stage = stageRef.current;
    const position = stage?.getPointerPosition();
    if (!stage || !position || !image) return null;
    return {
      x: Math.max(0, Math.min(image.naturalWidth, position.x / scale)),
      y: Math.max(0, Math.min(image.naturalHeight, position.y / scale)),
    };
  }, [image, scale]);

  function begin() {
    if (disabled || !image) return;
    const point = pointer();
    if (!point) return;
    startRef.current = point;
    setSelectedId(null);
    setDraft({ x: point.x, y: point.y, width: 0, height: 0 });
  }

  function move() {
    if (!startRef.current) return;
    const point = pointer();
    if (!point) return;
    const start = startRef.current;
    setDraft({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y),
    });
  }

  function end() {
    const start = startRef.current;
    const point = pointer();
    startRef.current = null;
    setDraft(null);
    if (!start || !point) return;
    const width = Math.abs(point.x - start.x);
    const height = Math.abs(point.y - start.y);
    if (width < 6 || height < 6) return;
    const id = `box-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    onChange([...boxes, {
      id,
      x: Math.round(Math.min(start.x, point.x)),
      y: Math.round(Math.min(start.y, point.y)),
      width: Math.round(width),
      height: Math.round(height),
      label: activeLabel,
      note: "",
    }]);
    setSelectedId(id);
  }

  function updateBox(id: string, patch: Partial<BoxAnnotation>) {
    onChange(boxes.map((box) => (box.id === id ? { ...box, ...patch } : box)));
  }

  function removeBox(id: string) {
    onChange(boxes.filter((box) => box.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        const target = event.target as HTMLElement | null;
        if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
        event.preventDefault();
        onChange(boxes.filter((box) => box.id !== selectedId));
        setSelectedId(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boxes, onChange, selectedId]);

  const selected = boxes.find((box) => box.id === selectedId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Active label">
          {labels.length === 0 && <span className="text-xs text-slate-500">No labels configured</span>}
          {labels.map((label) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={activeLabel === label}
              onClick={() => setActiveLabel(label)}
              disabled={disabled}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${activeLabel === label ? "border-white/25 bg-white/[.08] text-white" : "border-white/10 text-slate-400 hover:text-white"}`}
            >
              <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ background: colorFor(label, labels) }} />
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setZoom((value) => Math.max(0.6, Number((value - 0.2).toFixed(1))))} disabled={disabled || zoom <= 0.6} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:text-white disabled:opacity-30" aria-label="Zoom out">−</button>
          <span className="w-12 text-center font-mono text-[11px] text-slate-400">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((value) => Math.min(3, Number((value + 0.2).toFixed(1))))} disabled={disabled || zoom >= 3} className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:text-white disabled:opacity-30" aria-label="Zoom in">+</button>
          <button type="button" onClick={() => setZoom(1)} disabled={disabled} className="ml-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-400 hover:text-white disabled:opacity-30">Fit</button>
        </div>
      </div>

      <div ref={containerRef} className="overflow-auto rounded-xl border border-white/[.09] bg-[#060d16]">
        {status === "loading" && <div className="grid h-[380px] place-items-center text-xs text-slate-500">Loading task image…</div>}
        {status === "error" && (
          <div className="grid h-[320px] place-items-center px-6 text-center">
            <div>
              <p className="text-sm font-medium text-slate-200">The task image could not be loaded</p>
              <p className="mt-1.5 text-xs text-slate-500">Check the task media URL with an administrator before submitting.</p>
            </div>
          </div>
        )}
        {status === "ready" && image && (
          <Stage
            ref={stageRef}
            width={stageWidth}
            height={stageHeight}
            onMouseDown={begin}
            onMouseMove={move}
            onMouseUp={end}
            onTouchStart={begin}
            onTouchMove={move}
            onTouchEnd={end}
            className="block touch-none"
          >
            <Layer>
              <KonvaImage image={image} width={stageWidth} height={stageHeight} listening={false} />
              {boxes.map((box) => (
                <Rect
                  key={box.id}
                  ref={(node) => { if (node) rectRefs.current.set(box.id, node); else rectRefs.current.delete(box.id); }}
                  x={box.x * scale}
                  y={box.y * scale}
                  width={box.width * scale}
                  height={box.height * scale}
                  stroke={colorFor(box.label, labels)}
                  strokeWidth={selectedId === box.id ? 2.5 : 1.8}
                  fill={`${colorFor(box.label, labels)}1f`}
                  draggable={!disabled}
                  onMouseDown={(event) => { event.cancelBubble = true; setSelectedId(box.id); }}
                  onTouchStart={(event) => { event.cancelBubble = true; setSelectedId(box.id); }}
                  onDragEnd={(event) => {
                    updateBox(box.id, {
                      x: Math.max(0, Math.round(event.target.x() / scale)),
                      y: Math.max(0, Math.round(event.target.y() / scale)),
                    });
                  }}
                  onTransformEnd={(event) => {
                    const node = event.target as Konva.Rect;
                    const scaleX = node.scaleX();
                    const scaleY = node.scaleY();
                    node.scaleX(1);
                    node.scaleY(1);
                    updateBox(box.id, {
                      x: Math.round(node.x() / scale),
                      y: Math.round(node.y() / scale),
                      width: Math.max(4, Math.round((node.width() * scaleX) / scale)),
                      height: Math.max(4, Math.round((node.height() * scaleY) / scale)),
                    });
                  }}
                />
              ))}
              {boxes.map((box) => (
                <Text
                  key={`label-${box.id}`}
                  x={box.x * scale + 2}
                  y={Math.max(0, box.y * scale - 16)}
                  text={box.label}
                  fontSize={11}
                  fontStyle="bold"
                  fill="#ffffff"
                  padding={3}
                  listening={false}
                />
              ))}
              {draft && <Rect x={draft.x * scale} y={draft.y * scale} width={draft.width * scale} height={draft.height * scale} stroke="#ffffff" strokeWidth={1.2} dash={[4, 3]} fill="#ffffff12" listening={false} />}
              <Transformer
                ref={transformerRef}
                rotateEnabled={false}
                flipEnabled={false}
                borderStroke="#ffffff"
                borderStrokeWidth={1}
                anchorStroke="#2ee6c8"
                anchorFill="#06211d"
                anchorSize={8}
                boundBoxFunc={(oldBox, newBox) => (newBox.width < 6 || newBox.height < 6 ? oldBox : newBox)}
              />
            </Layer>
          </Stage>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <p>Drag on the image to draw a box. Select a box to move or resize it. Press Delete to remove it.</p>
        <p className="font-mono">{boxes.length} box{boxes.length === 1 ? "" : "es"}</p>
      </div>

      {boxes.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[.08]">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Bounding boxes</caption>
            <thead className="bg-white/[.03] font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">
              <tr><th scope="col" className="px-3 py-2.5 font-medium">Label</th><th scope="col" className="px-3 py-2.5 font-medium">Position</th><th scope="col" className="px-3 py-2.5 font-medium">Size</th><th scope="col" className="px-3 py-2.5 font-medium"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {boxes.map((box, index) => (
                <tr key={box.id} className={`border-t border-white/[.06] ${selectedId === box.id ? "bg-[#2ee6c8]/[.05]" : ""}`}>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => setSelectedId(box.id)} className="inline-flex items-center gap-2 text-slate-200 hover:text-white">
                      <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ background: colorFor(box.label, labels) }} />
                      {box.label} <span className="font-mono text-[9px] text-slate-600">#{index + 1}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10px] text-slate-400">{Math.round(box.x)}, {Math.round(box.y)}</td>
                  <td className="px-3 py-2.5 font-mono text-[10px] text-slate-400">{Math.round(box.width)} × {Math.round(box.height)}</td>
                  <td className="px-3 py-2.5 text-right"><button type="button" onClick={() => removeBox(box.id)} disabled={disabled} className="text-[11px] text-slate-500 hover:text-rose-300 disabled:opacity-30">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="rounded-xl border border-white/[.08] bg-[#0a1624] p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr]">
            <label className="text-[11px] text-slate-400">
              Label for selected box
              <select value={selected.label} onChange={(event) => updateBox(selected.id, { label: event.target.value })} disabled={disabled} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2 text-xs text-white outline-none focus:border-[#2ee6c8]/60">
                {labels.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </label>
            <label className="text-[11px] text-slate-400">
              Reviewer note for this box (optional)
              <input value={selected.note ?? ""} onChange={(event) => updateBox(selected.id, { note: event.target.value.slice(0, 240) })} disabled={disabled} placeholder="e.g. partially occluded by the delivery van" className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2 text-xs text-white outline-none placeholder:text-slate-600 focus:border-[#2ee6c8]/60" />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
