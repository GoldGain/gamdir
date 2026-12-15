"use client";

import { useRef, useState } from "react";
import type { EvidenceFile } from "@/lib/task-work";

function prettySize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

async function uploadFile(file: File, kind: "submission" | "task-asset", onProgress: (percent: number) => void): Promise<{ path: string; publicUrl: string | null }> {
  const signResponse = await fetch("/api/uploads/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, filename: file.name, contentType: file.type || "application/octet-stream", size: file.size }),
  });
  const signed = await signResponse.json();
  if (!signResponse.ok) throw new Error(signed.error ?? "The upload could not be prepared.");

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signed.signedUrl);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("The upload connection failed."));
    xhr.send(file);
  });
  return { path: signed.path as string, publicUrl: (signed.publicUrl as string | null) ?? null };
}

export function EvidenceUploader({ files, onChange, disabled = false, hint }: {
  files: EvidenceFile[];
  onChange: (files: EvidenceFile[]) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  async function handle(list: FileList | null) {
    if (!list?.length || disabledRef.current) return;
    setError(null);
    const accepted: EvidenceFile[] = [];
    for (const file of Array.from(list).slice(0, 6)) {
      if (disabledRef.current) break;
      if (files.length + accepted.length >= 8) { setError("Up to 8 supporting files can be attached."); break; }
      if (file.size > 100 * 1024 * 1024) { setError(`${file.name} is larger than 100 MB.`); continue; }
      try {
        setProgress({ name: file.name, percent: 0 });
        const uploaded = await uploadFile(file, "submission", (percent) => setProgress({ name: file.name, percent }));
        accepted.push({ path: uploaded.path, name: file.name, size: file.size, type: file.type || "application/octet-stream" });
      } catch (uploadError) {
        setError(uploadError instanceof Error ? uploadError.message : "The upload failed.");
      }
    }
    setProgress(null);
    if (accepted.length && !disabledRef.current) onChange([...files, ...accepted]);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div>
      <div
        onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void handle(event.dataTransfer.files); }}
        className={`rounded-xl border border-dashed p-5 text-center transition ${dragging ? "border-[#2ee6c8]/60 bg-[#2ee6c8]/[.06]" : "border-white/15 bg-white/[.015]"} ${disabled ? "opacity-60" : ""}`}
      >
        <input ref={inputRef} type="file" multiple accept="image/*,audio/*,video/*,application/pdf,text/plain,application/json" onChange={(event) => void handle(event.target.files)} disabled={disabled} className="sr-only" id="evidence-files" />
        <span aria-hidden="true" className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-white/10 text-slate-400">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 16V4m0 0L7 9m5-5 5 5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
        </span>
        <p className="mt-3 text-sm font-medium text-slate-200">Drop files here, or <label htmlFor="evidence-files" className="cursor-pointer text-[#8bf1e2] underline underline-offset-4">browse</label></p>
        <p className="mx-auto mt-1.5 max-w-md text-[11px] leading-5 text-slate-500">{hint ?? "Upload supporting screenshots, recordings, transcripts or a corrected output file. Up to 8 files, 100 MB each."}</p>
      </div>

      {progress && (
        <div className="mt-3 rounded-lg border border-white/[.08] bg-[#081320] px-3 py-2.5">
          <div className="flex items-center justify-between gap-3 text-[11px]"><span className="truncate text-slate-300">Uploading {progress.name}</span><span className="font-mono text-slate-400">{progress.percent}%</span></div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[.06]"><div className="h-full bg-[#2ee6c8] transition-all" style={{ width: `${progress.percent}%` }} /></div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-xs text-rose-200">{error}</p>}

      {files.length > 0 && (
        <ul className="mt-3 divide-y divide-white/[.06] overflow-hidden rounded-xl border border-white/[.08]">
          {files.map((file) => (
            <li key={file.path} className="flex items-center justify-between gap-3 bg-[#0a1624] px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs text-slate-200">{file.name}</p>
                <p className="mt-0.5 font-mono text-[10px] text-slate-500">{prettySize(file.size)} · uploaded</p>
              </div>
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="text-[10px] font-semibold text-[#8bf1e2]">✓</span>
                <button type="button" onClick={() => { if (!disabledRef.current) onChange(files.filter((item) => item.path !== file.path)); }} disabled={disabled} className="text-[11px] text-slate-500 hover:text-rose-300 disabled:opacity-30">Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { uploadFile };
