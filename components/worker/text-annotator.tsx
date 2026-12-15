"use client";

import { useMemo, useRef, useState } from "react";
import type { TextSpan } from "@/lib/task-work";

type Token = { text: string; start: number; end: number };

const COLORS = ["#2ee6c8", "#64a6ff", "#f0c36b", "#c4a7ff", "#ff9db5", "#8ee08a", "#ffb86b", "#7ee0e8"];

function colorFor(label: string, labels: string[]) {
  return COLORS[Math.max(0, labels.indexOf(label)) % COLORS.length];
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\S+/g;
  let match = pattern.exec(text);
  while (match) {
    tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
    match = pattern.exec(text);
  }
  return tokens;
}

export default function TextAnnotator({ text, labels, spans, onChange, disabled = false }: {
  text: string;
  labels: string[];
  spans: TextSpan[];
  onChange: (spans: TextSpan[]) => void;
  disabled?: boolean;
}) {
  const tokens = useMemo(() => tokenize(text), [text]);
  const [activeLabel, setActiveLabel] = useState(labels[0] ?? "Entity");
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const dragging = useRef(false);

  function spanAt(token: Token) {
    return spans.find((span) => token.start >= span.start && token.end <= span.end);
  }

  function commit(startIndex: number, endIndex: number) {
    if (disabled) return;
    const first = tokens[Math.min(startIndex, endIndex)];
    const last = tokens[Math.max(startIndex, endIndex)];
    if (!first || !last) return;
    const start = first.start;
    const end = last.end;
    const quote = text.slice(start, end);
    const overlapping = spans.filter((span) => span.start < end && span.end > start);
    const next: TextSpan = { id: `span-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, start, end, label: activeLabel, text: quote };
    onChange([...spans.filter((span) => !overlapping.includes(span)), next]);
  }

  function pointerUp() {
    if (!dragging.current || anchor === null || focus === null) return;
    dragging.current = false;
    commit(anchor, focus);
    setAnchor(null);
    setFocus(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Active entity label">
          {labels.map((label) => (
            <button key={label} type="button" role="radio" aria-checked={activeLabel === label} onClick={() => setActiveLabel(label)} disabled={disabled} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-40 ${activeLabel === label ? "border-white/25 bg-white/[.08] text-white" : "border-white/10 text-slate-400 hover:text-white"}`}>
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: colorFor(label, labels) }} />
              {label}
            </button>
          ))}
        </div>
        <p className="font-mono text-[11px] text-slate-500">{spans.length} span{spans.length === 1 ? "" : "s"}</p>
      </div>

      <div
        className="max-h-[520px] select-none overflow-y-auto rounded-xl border border-white/[.09] bg-[#081320] p-5 sm:p-6"
        onPointerUp={pointerUp}
        onPointerLeave={() => { if (dragging.current) pointerUp(); }}
      >
        <p className="whitespace-pre-wrap text-[14px] leading-[2.05] text-slate-200" aria-label="Task source text">
          {tokens.map((token, index) => {
            const span = spanAt(token);
            const isFirst = span && token.start === span.start;
            const isLast = span && token.end === span.end;
            return (
              <span key={`${token.start}-${token.end}`}>
                <span
                  role="button"
                  tabIndex={disabled ? -1 : 0}
                  aria-label={`${token.text}${span ? `, labelled ${span.label}` : ""}`}
                  onPointerDown={(event) => {
                    if (disabled) return;
                    event.preventDefault();
                    dragging.current = true;
                    setAnchor(index);
                    setFocus(index);
                  }}
                  onPointerEnter={() => { if (dragging.current) setFocus(index); }}
                  onKeyDown={(event) => {
                    if (disabled) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      if (anchor === null) { setAnchor(index); setFocus(index); }
                      else { commit(anchor, index); setAnchor(null); setFocus(null); }
                    }
                  }}
                  className={`cursor-crosshair rounded-[3px] px-[1px] transition-colors ${span ? "text-white" : anchor !== null && focus !== null && index >= Math.min(anchor, focus) && index <= Math.max(anchor, focus) ? "bg-white/15" : "hover:bg-white/[.07]"}`}
                  style={span ? { background: `${colorFor(span.label, labels)}33`, boxShadow: isFirst ? `inset 2px 0 0 ${colorFor(span.label, labels)}` : undefined, borderTopLeftRadius: isFirst ? 3 : 0, borderBottomLeftRadius: isFirst ? 3 : 0, borderTopRightRadius: isLast ? 3 : 0, borderBottomRightRadius: isLast ? 3 : 0 } : undefined}
                  title={span ? `${span.label} (${span.start}–${span.end})` : undefined}
                >
                  {token.text}
                </span>
                {index < tokens.length - 1 ? " " : ""}
              </span>
            );
          })}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <p>Select a label, then drag across words to highlight an entity. Click a single word for a one-word span.</p>
        <p className="font-mono">{text.length} characters</p>
      </div>

      {spans.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-white/[.08]">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Highlighted entities</caption>
            <thead className="bg-white/[.03] font-mono text-[9px] uppercase tracking-[.12em] text-slate-500">
              <tr><th scope="col" className="px-3 py-2.5 font-medium">Entity</th><th scope="col" className="px-3 py-2.5 font-medium">Label</th><th scope="col" className="hidden px-3 py-2.5 font-medium sm:table-cell">Offsets</th><th scope="col" className="px-3 py-2.5 font-medium"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {spans.slice().sort((a, b) => a.start - b.start).map((span) => (
                <tr key={span.id} className="border-t border-white/[.06]">
                  <td className="max-w-[280px] px-3 py-2.5"><span className="block truncate text-slate-200" title={span.text}>“{span.text}”</span></td>
                  <td className="px-3 py-2.5">
                    <select value={span.label} onChange={(event) => { if (!disabled) onChange(spans.map((item) => item.id === span.id ? { ...item, label: event.target.value } : item)); }} disabled={disabled} className="rounded-md border border-white/10 bg-[#081320] px-2 py-1 text-[11px] text-white outline-none">
                      {labels.map((label) => <option key={label} value={label}>{label}</option>)}
                    </select>
                  </td>
                  <td className="hidden px-3 py-2.5 font-mono text-[10px] text-slate-500 sm:table-cell">{span.start}–{span.end}</td>
                  <td className="px-3 py-2.5 text-right"><button type="button" onClick={() => { if (!disabled) onChange(spans.filter((item) => item.id !== span.id)); }} disabled={disabled} className="text-[11px] text-slate-500 hover:text-rose-300 disabled:opacity-30">Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
