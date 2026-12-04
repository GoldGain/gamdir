"use client";

import { useEffect, useState } from "react";

export function CopyButton({ value, label = "Copy", copiedLabel = "Copied" }: { value: string; label?: string; copiedLabel?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const input = document.createElement("textarea");
      input.value = value;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.focus();
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    setCopied(true);
  }

  return (
    <button type="button" onClick={copy} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[.04] px-4 py-3 text-sm font-semibold text-white transition hover:border-[#2ee6c8]/50 hover:bg-[#2ee6c8]/[.08] focus:outline-none focus:ring-2 focus:ring-[#2ee6c8]/40">
      <span aria-hidden="true">{copied ? "✓" : "⧉"}</span>
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}
