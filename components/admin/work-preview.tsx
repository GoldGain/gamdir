"use client";

import { useMemo, useState } from "react";
import { WORK_TYPE_META, type BoxAnnotation, type EvidenceFile, type KeypointAnnotation, type MediaSegment, type PolygonAnnotation, type SubmissionPayload, type TextSpan, type WorkType } from "@/lib/task-work";

const LABEL_COLORS = ["#64a6ff", "#2ee6c8", "#f0c36b", "#c4a7ff", "#ff9db5", "#8ee08a", "#ffb86b", "#7ee0e8"];

function colorFor(label: string, labels: string[]) {
  const index = labels.indexOf(label);
  return LABEL_COLORS[(index < 0 ? labels.length : index) % LABEL_COLORS.length];
}

export type PreviewEvidence = EvidenceFile & { url: string | null };

type Props = {
  workType: WorkType;
  mediaUrl: string | null;
  sourceText: string | null;
  labels: string[];
  payload: SubmissionPayload | null;
  evidence: PreviewEvidence[];
};

function EmptyTool({ children }: { children: string }) {
  return <div className="grid h-44 place-items-center rounded-xl border border-dashed border-white/10 bg-white/[.015] px-6 text-center text-xs text-slate-500">{children}</div>;
}

function LabelChip({ label, labels }: { label: string; labels: string[] }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[.04] px-2 py-0.5 font-mono text-[9px] uppercase tracking-[.06em] text-slate-200">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-sm" style={{ background: colorFor(label, labels) }} />
      {label}
    </span>
  );
}

function ImagePreview({ url, boxes, polygons, keypoints, labels }: { url: string | null; boxes: BoxAnnotation[]; polygons: PolygonAnnotation[]; keypoints: KeypointAnnotation[]; labels: string[] }) {
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  if (!url) return <EmptyTool>The task image URL is missing, so boxes cannot be rendered.</EmptyTool>;
  return (
    <div className="space-y-3">
      <div className="relative inline-block max-w-full overflow-hidden rounded-xl border border-white/[.09] bg-[#060d16]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Submitted annotation preview" className="block max-h-[560px] w-auto max-w-full" onLoad={(event) => setDims({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
        {dims && boxes.map((box, index) => (
          <span
            key={box.id}
            className="pointer-events-none absolute border-2"
            style={{
              left: `${(box.x / dims.width) * 100}%`,
              top: `${(box.y / dims.height) * 100}%`,
              width: `${(box.width / dims.width) * 100}%`,
              height: `${(box.height / dims.height) * 100}%`,
              borderColor: colorFor(box.label, labels),
              background: `${colorFor(box.label, labels)}1a`,
            }}
          >
            <span className="absolute -top-5 left-0 whitespace-nowrap rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#04121a]" style={{ background: colorFor(box.label, labels) }}>{index + 1} · {box.label}</span>
          </span>
        ))}
        {dims && polygons.length > 0 && <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${dims.width} ${dims.height}`} preserveAspectRatio="none" aria-label="Submitted polygon overlays">
          {polygons.map((polygon) => <polygon key={polygon.id} points={polygon.points.map((point) => `${point.x},${point.y}`).join(" ")} fill={`${colorFor(polygon.label, labels)}2a`} stroke={colorFor(polygon.label, labels)} strokeWidth={Math.max(2, dims.width / 500)} />)}
        </svg>}
        {dims && keypoints.length > 0 && <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${dims.width} ${dims.height}`} preserveAspectRatio="none" aria-label="Submitted keypoint overlays">
          {keypoints.map((point) => <g key={point.id}><circle cx={point.x} cy={point.y} r={Math.max(4, dims.width / 140)} fill={point.visibility === "occluded" ? "#f0c36b" : "#2ee6c8"} stroke="#08111c" strokeWidth={2} /><text x={point.x + 8} y={point.y - 8} fill="#fff" fontSize={Math.max(10, dims.width / 100)}>{point.label}</text></g>)}
        </svg>}
      </div>
      <BoxTable boxes={boxes} labels={labels} />
    </div>
  );
}

function BoxTable({ boxes, labels }: { boxes: BoxAnnotation[]; labels: string[] }) {
  if (boxes.length === 0) return <p className="text-xs text-slate-500">No bounding boxes were submitted.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[.08]">
      <table className="w-full min-w-[420px] text-left text-xs">
        <caption className="sr-only">Submitted bounding boxes</caption>
        <thead className="bg-white/[.03] font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">
          <tr><th scope="col" className="px-3 py-2.5 font-medium">#</th><th scope="col" className="px-3 py-2.5 font-medium">Label</th><th scope="col" className="px-3 py-2.5 font-medium">x, y</th><th scope="col" className="px-3 py-2.5 font-medium">w × h</th><th scope="col" className="px-3 py-2.5 font-medium">Worker note</th></tr>
        </thead>
        <tbody>
          {boxes.map((box, index) => (
            <tr key={box.id} className="border-t border-white/[.06]">
              <td className="px-3 py-2 font-mono text-[10px] text-slate-500">{index + 1}</td>
              <td className="px-3 py-2"><LabelChip label={box.label} labels={labels} /></td>
              <td className="px-3 py-2 font-mono text-[10px] text-slate-400">{Math.round(box.x)}, {Math.round(box.y)}</td>
              <td className="px-3 py-2 font-mono text-[10px] text-slate-400">{Math.round(box.width)} × {Math.round(box.height)}</td>
              <td className="px-3 py-2 text-[11px] text-slate-400">{box.note || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TextPreview({ text, spans, labels }: { text: string | null; spans: TextSpan[]; labels: string[] }) {
  const parts = useMemo(() => {
    if (!text) return [];
    const sorted = [...spans].filter((span) => span.start >= 0 && span.end > span.start && span.end <= text.length).sort((a, b) => a.start - b.start);
    const output: { text: string; label: string | null; id: string }[] = [];
    let cursor = 0;
    for (const span of sorted) {
      if (span.start < cursor) continue;
      if (span.start > cursor) output.push({ text: text.slice(cursor, span.start), label: null, id: `plain-${cursor}` });
      output.push({ text: text.slice(span.start, span.end), label: span.label, id: span.id });
      cursor = span.end;
    }
    if (cursor < text.length) output.push({ text: text.slice(cursor), label: null, id: `tail-${cursor}` });
    return output;
  }, [text, spans]);

  if (!text) return <EmptyTool>The task source text is missing, so highlights cannot be rendered.</EmptyTool>;
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/[.09] bg-[#060d16] p-4">
        <p className="whitespace-pre-wrap break-words text-[13px] leading-8 text-slate-200">
          {parts.map((part) => part.label ? (
            <mark key={part.id} className="rounded px-0.5 py-0.5 font-medium text-[#04121a]" style={{ background: colorFor(part.label, labels) }} title={part.label}>{part.text}</mark>
          ) : <span key={part.id}>{part.text}</span>)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from(new Set(spans.map((span) => span.label))).map((label) => <LabelChip key={label} label={label} labels={labels} />)}
      </div>
      {spans.length === 0 && <p className="text-xs text-slate-500">No highlighted entities were submitted.</p>}
      {spans.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-white/[.08]">
          <table className="w-full min-w-[420px] text-left text-xs">
            <caption className="sr-only">Submitted entity highlights</caption>
            <thead className="bg-white/[.03] font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">
              <tr><th scope="col" className="px-3 py-2.5 font-medium">Label</th><th scope="col" className="px-3 py-2.5 font-medium">Span</th><th scope="col" className="px-3 py-2.5 font-medium">Offsets</th></tr>
            </thead>
            <tbody>
              {spans.map((span) => (
                <tr key={span.id} className="border-t border-white/[.06]">
                  <td className="px-3 py-2"><LabelChip label={span.label} labels={labels} /></td>
                  <td className="max-w-80 truncate px-3 py-2 text-[11px] text-slate-300">{span.text || "—"}</td>
                  <td className="px-3 py-2 font-mono text-[10px] text-slate-500">{span.start}–{span.end}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MediaPreview({ url, kind, segments, labels, transcript }: { url: string | null; kind: "audio" | "video"; segments: MediaSegment[]; labels: string[]; transcript: string }) {
  const duration = segments.reduce((max, segment) => Math.max(max, segment.end), 0);
  return (
    <div className="space-y-3">
      {url ? (
        kind === "video"
          ? <video src={url} controls className="max-h-[420px] w-full rounded-xl border border-white/[.09] bg-black" />
          : <audio src={url} controls className="w-full rounded-xl border border-white/[.09] bg-[#060d16] p-3" />
      ) : <EmptyTool>The media URL is missing, so playback is unavailable.</EmptyTool>}
      {segments.length > 0 && (
        <div className="rounded-xl border border-white/[.08] bg-[#0a1624] p-4">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Submitted segments</p>
          <div className="relative mt-3 h-6 overflow-hidden rounded-md bg-white/[.05]">
            {segments.map((segment) => (
              <span
                key={segment.id}
                title={`${segment.label} · ${segment.start.toFixed(1)}s–${segment.end.toFixed(1)}s`}
                className="absolute inset-y-0 opacity-80"
                style={{ left: `${duration ? (segment.start / duration) * 100 : 0}%`, width: `${duration ? Math.max(0.8, ((segment.end - segment.start) / duration) * 100) : 100}%`, background: colorFor(segment.label, labels) }}
              />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {segments.map((segment) => (
              <li key={segment.id} className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                <LabelChip label={segment.label} labels={labels} />
                <span className="font-mono text-[10px] text-slate-500">{segment.start.toFixed(1)}s – {segment.end.toFixed(1)}s</span>
                {segment.text && <span className="text-slate-400">“{segment.text}”</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {segments.length === 0 && <p className="text-xs text-slate-500">No timeline segments were submitted.</p>}
      {transcript && (
        <div className="rounded-xl border border-white/[.08] bg-[#060d16] p-4">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Transcript</p>
          <p className="mt-2 whitespace-pre-wrap text-[12px] leading-6 text-slate-300">{transcript}</p>
        </div>
      )}
    </div>
  );
}

function EvidenceList({ evidence }: { evidence: PreviewEvidence[] }) {
  if (evidence.length === 0) return <p className="text-xs text-slate-500">No supporting files were attached.</p>;
  return (
    <ul className="space-y-2">
      {evidence.map((file) => (
        <li key={file.path}>
          {file.url ? (
            <a href={file.url} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-3 rounded-lg border border-white/[.08] bg-[#081320] px-3 py-2.5 text-xs text-slate-200 transition hover:border-[#2ee6c8]/40 hover:text-white">
              <span className="min-w-0"><span className="block truncate">{file.name}</span><span className="mt-0.5 block font-mono text-[10px] text-slate-500">{file.type || "file"} · {(file.size / 1024).toFixed(0)} KB</span></span>
              <span aria-hidden="true" className="shrink-0 text-[#8bf1e2]">Open ↗</span>
            </a>
          ) : <span className="block rounded-lg border border-white/[.08] px-3 py-2.5 text-xs text-slate-400">{file.name} (link unavailable)</span>}
        </li>
      ))}
    </ul>
  );
}

export default function WorkPreview({ workType, mediaUrl, sourceText, labels, payload, evidence }: Props) {
  const meta = WORK_TYPE_META[workType];
  const boxes = payload?.boxes ?? [];
  const polygons = payload?.polygons ?? [];
  const keypoints = payload?.keypoints ?? [];
  const lidarBoxes = payload?.lidarBoxes ?? [];
  const spans = payload?.spans ?? [];
  const segments = payload?.segments ?? [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-white">{meta.tool}</p>
        <span className="font-mono text-[10px] uppercase tracking-[.12em] text-slate-500">Read-only submission</span>
      </div>
      {workType === "image" && <ImagePreview url={mediaUrl} boxes={polygons.length || keypoints.length ? [] : boxes} polygons={polygons} keypoints={keypoints} labels={labels} />}
      {workType === "image" && lidarBoxes.length > 0 && <div className="rounded-xl border border-white/[.08] bg-[#060d16] p-4"><p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">3D LiDAR JSON / precision review</p><p className="mt-2 text-xs text-slate-400">{lidarBoxes.length} cuboid{lidarBoxes.length === 1 ? "" : "s"} submitted. Verify center coordinates, dimensions, yaw and class against the point cloud.</p><pre className="mt-3 max-h-72 overflow-auto rounded-lg bg-black/20 p-3 text-[10px] leading-5 text-slate-300">{JSON.stringify(lidarBoxes, null, 2)}</pre></div>}
      {(workType === "text" || workType === "response") && <TextPreview text={sourceText} spans={spans} labels={labels} />}
      {(workType === "audio" || workType === "video") && <MediaPreview url={mediaUrl} kind={workType} segments={segments} labels={labels} transcript={payload?.transcript ?? ""} />}
      {workType === "response" && payload?.rubric && (
        <div className="rounded-xl border border-white/[.08] bg-[#0a1624] p-4">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Rubric & verdict</p>
          <p className="mt-2 whitespace-pre-wrap text-[12px] leading-6 text-slate-300">{payload.rubric}</p>
        </div>
      )}
      <div>
        <p className="mb-2 font-mono text-[9px] uppercase tracking-[.14em] text-slate-500">Supporting files</p>
        <EvidenceList evidence={evidence} />
      </div>
    </div>
  );
}
