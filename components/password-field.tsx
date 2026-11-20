"use client";

import { useState } from "react";

type PasswordFieldProps = {
  label: string;
  name: string;
  autoComplete: string;
  hint?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
};

export function PasswordField({ label, name, autoComplete, hint, required, minLength, maxLength }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  return <label className="block">
    <span className="flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-[.13em] text-slate-300"><span>{label}</span>{required && <span className="font-normal normal-case tracking-normal text-slate-600">Required</span>}</span>
    <span className="relative mt-2 block">
      <input name={name} type={visible ? "text" : "password"} required={required} autoComplete={autoComplete} minLength={minLength} maxLength={maxLength} className="w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3.5 pr-20 text-sm text-white shadow-inner shadow-black/10 outline-none transition placeholder:text-slate-600 hover:border-white/20 focus:border-[#6eabff] focus:bg-[#122039] focus:ring-4 focus:ring-[#4f8cff]/10" />
      <button type="button" onClick={() => setVisible((current) => !current)} aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} aria-pressed={visible} className="absolute inset-y-1 right-1 rounded-lg px-3 text-[11px] font-medium text-[#9cc2ff] transition hover:bg-white/[.07] hover:text-white">{visible ? "Hide" : "Show"}</button>
    </span>
    {hint && <span className="mt-2 block text-[11px] leading-5 text-slate-500">{hint}</span>}
  </label>;
}
