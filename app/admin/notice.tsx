"use client";

import { useState } from "react";

export default function AdminNotice({ message, error }: { message: string; error: boolean }) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return <div role={error ? "alert" : "status"} className={`fixed bottom-4 left-4 right-4 z-40 flex items-start gap-4 rounded-xl border p-4 text-sm shadow-2xl sm:bottom-6 sm:left-auto sm:right-6 sm:max-w-md ${error ? "border-rose-300/25 bg-[#321c2a] text-rose-100" : "border-[#26d6c2]/25 bg-[#10302e] text-[#c0f6ee]"}`}><p className="flex-1 leading-5">{message}</p><button onClick={() => setVisible(false)} type="button" aria-label="Dismiss notification" className="rounded p-1 text-lg leading-none opacity-70 hover:opacity-100">×</button></div>;
}
