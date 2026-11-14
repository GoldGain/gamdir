"use client";

import { useRef, useState } from "react";

type Box = { x: string; y: string; width: string; height: string };
type Props = { questionId: string; onChange?: () => void };

const EMPTY: Box = { x: "", y: "", width: "", height: "" };

function rounded(value: number) {
  return String(Math.round(value * 10) / 10);
}

export function BoxAnnotator({ questionId, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Box>(EMPTY);

  function point(event: React.PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return { x: 0, y: 0 };
    const local = svg.createSVGPoint();
    local.x = event.clientX;
    local.y = event.clientY;
    const transformed = local.matrixTransform(matrix.inverse());
    return {
      x: Math.max(0, Math.min(100, transformed.x)),
      y: Math.max(0, Math.min(100, transformed.y)),
    };
  }

  function setFromPoints(a: { x: number; y: number }, b: { x: number; y: number }) {
    setBox({
      x: rounded(Math.min(a.x, b.x)),
      y: rounded(Math.min(a.y, b.y)),
      width: rounded(Math.abs(a.x - b.x)),
      height: rounded(Math.abs(a.y - b.y)),
    });
    onChange?.();
  }

  function update(key: keyof Box, value: string) {
    setBox((current) => ({ ...current, [key]: value }));
    onChange?.();
  }

  const complete = Object.values(box).every((value) => value !== "");
  const x = Number(box.x || 0);
  const y = Number(box.y || 0);
  const width = Number(box.width || 0);
  const height = Number(box.height || 0);

  return (
    <div className="mt-5">
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0a1321]">
        <svg
          ref={svgRef}
          viewBox="0 0 100 100"
          role="img"
          aria-label="Illustrated traffic scene. Draw a bounding box tightly around the blue sedan."
          className="block w-full touch-none select-none"
          onPointerDown={(event) => {
            const p = point(event);
            startRef.current = p;
            event.currentTarget.setPointerCapture(event.pointerId);
            setFromPoints(p, p);
          }}
          onPointerMove={(event) => {
            if (startRef.current) setFromPoints(startRef.current, point(event));
          }}
          onPointerUp={(event) => {
            if (startRef.current) setFromPoints(startRef.current, point(event));
            startRef.current = null;
          }}
          onPointerCancel={() => { startRef.current = null; }}
        >
          <defs>
            <linearGradient id={`road-${questionId}`} x1="0" x2="1">
              <stop offset="0" stopColor="#14283d" />
              <stop offset="1" stopColor="#0e1c2d" />
            </linearGradient>
            <linearGradient id={`car-${questionId}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#74baff" />
              <stop offset="1" stopColor="#3475df" />
            </linearGradient>
          </defs>
          <rect width="100" height="100" fill="#0b1625" />
          <path d="M0 71H100M0 79H100" stroke="#20354a" strokeWidth="1" />
          <path d="M6 88H24M42 88H59M77 88H94" stroke="#38536c" strokeWidth="1.5" strokeDasharray="4 3" />
          <path d="M9 12H24M77 16H92" stroke="#1d3145" strokeWidth="1" />
          <ellipse cx="50" cy="75" rx="24" ry="3.2" fill="#02070d" opacity=".42" />
          <g transform="translate(29 41)">
            <path d="M3 17 7 12 13 11 18 5 30 5 35 11 39 12 42 17 41 24 2 24Z" fill={`url(#car-${questionId})`} />
            <path d="M15 11 19.5 6.7H29L33 11Z" fill="#badbff" opacity=".9" />
            <path d="M21 7V11M31 12H39" stroke="#d9ecff" strokeWidth=".9" opacity=".85" />
            <path d="M1 14 4 14 3.5 16 0 16Z" fill="#9bc8ff" />
            <path d="M40 14 43 14 44 16 40.5 16Z" fill="#9bc8ff" />
            <circle cx="11" cy="25" r="5" fill="#070d15" />
            <circle cx="33" cy="25" r="5" fill="#070d15" />
            <circle cx="11" cy="25" r="2.1" fill="#91a8bd" />
            <circle cx="33" cy="25" r="2.1" fill="#91a8bd" />
          </g>
          {complete && width > 0 && height > 0 && (
            <rect x={x} y={y} width={width} height={height} fill="#4f8cff" fillOpacity=".12" stroke="#64a6ff" strokeWidth=".8" strokeDasharray="2 1.2" />
          )}
          <text x="5" y="96" fill="#8da4ba" fontSize="3.1" letterSpacing=".35">ANNOTATION CANVAS · NORMALIZED 0–100</text>
        </svg>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["x", "y", "width", "height"] as const).map((key) => (
          <label key={key} className="text-[11px] text-slate-400">
            <span className="mb-1 block uppercase tracking-[.12em]">{key === "width" ? "Width" : key === "height" ? "Height" : key.toUpperCase()} (%)</span>
            <input
              name={`box_${questionId}_${key}`}
              type="number"
              min="0"
              max="100"
              step="0.1"
              inputMode="decimal"
              value={box[key]}
              onChange={(event) => update(key, event.target.value)}
              aria-label={`${key} coordinate as a percentage`}
              className="w-full rounded-lg border border-white/10 bg-[#0d1827] px-3 py-2 text-sm text-white outline-none focus:border-[#4f8cff]"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
