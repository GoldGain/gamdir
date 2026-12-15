"use client";

import { useMemo, useState } from "react";
import { sendEmailCenterMessage } from "@/app/admin/actions";
import { fieldClass } from "@/components/admin/ui";

export type EmailWorker = { id: string; email: string; name: string | null; tier: number };
type TemplateKey = "tier_2" | "tier_3" | "task_rejected" | "withdrawal_approved" | "account_banned" | "custom";

const labels: Record<TemplateKey, string> = {
  tier_2: "Tier 2 Promotion", tier_3: "Tier 3 Promotion", task_rejected: "Task Rejected",
  withdrawal_approved: "Withdrawal Approved", account_banned: "Account Banned", custom: "Custom Message",
};

function firstName(worker: EmailWorker | undefined) {
  return worker?.name?.trim().split(/\s+/)[0] || "Contributor";
}

function templateFor(key: TemplateKey, worker: EmailWorker | undefined) {
  const name = firstName(worker);
  if (key === "tier_2" || key === "tier_3") {
    const tier = key === "tier_2" ? 2 : 3;
    return {
      subject: `Congratulations - You have been promoted to Tier ${tier}`,
      body: `Dear ${name},\n\nCongratulations! You have been promoted to Tier ${tier} on Gamdir. You now have access to higher-paying tasks.\n\nTask reviews take up to 72 hours. Withdrawals are processed every Wednesday and take up to 72 hours.\n\nRegards,\nGamdir Operations Team.`,
    };
  }
  if (key === "task_rejected") return { subject: "Task Rejected Permanently", body: `Dear ${name},\n\nYour task was rejected permanently. You cannot retry this task or submit it again.\n\nIf you need clarification, contact Gamdir Operations Team.` };
  if (key === "withdrawal_approved") return { subject: "Withdrawal Approved", body: `Dear ${name},\n\nYour withdrawal request has been approved and is being processed. Processing can take up to 72 hours.\n\nGamdir Operations Team.` };
  if (key === "account_banned") return { subject: "Account Suspended", body: `Dear ${name},\n\nYour Gamdir account has been suspended due to a violation of our platform terms. Task access and payouts are blocked while the suspension is in place.\n\nGamdir Operations Team.` };
  return { subject: "Message from Gamdir", body: `Dear ${name},\n\n` };
}

export default function EmailComposer({ workers, resendConfigured }: { workers: EmailWorker[]; resendConfigured: boolean }) {
  const [query, setQuery] = useState("");
  const [userId, setUserId] = useState("");
  const [template, setTemplate] = useState<TemplateKey>("tier_2");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const worker = workers.find((row) => row.id === userId);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? workers.filter((row) => `${row.name ?? ""} ${row.email}`.toLowerCase().includes(term)).slice(0, 100) : workers.slice(0, 100);
  }, [query, workers]);

  function chooseWorker(value: string) {
    setUserId(value);
    const next = templateFor(template, workers.find((row) => row.id === value));
    setSubject(next.subject); setBody(next.body); setNotice("");
  }
  function chooseTemplate(value: TemplateKey) {
    setTemplate(value);
    const next = templateFor(value, worker);
    setSubject(next.subject); setBody(next.body); setNotice("");
  }
  async function copyEmail() {
    if (!subject || !body) return setNotice("Choose a worker and template first.");
    await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
    setNotice("Email copied. Paste it into your mail client.");
  }
  function openMailApp() {
    if (!worker) return setNotice("Choose a worker first.");
    window.location.href = `mailto:${encodeURIComponent(worker.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return (
    <section id="composer" className="grid gap-5 xl:grid-cols-[.72fr_1.28fr]">
      <div className="rounded-2xl border border-white/[.08] bg-[#0a1725] p-5 sm:p-6">
        <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#5fd9c9]">Compose</p>
        <h2 className="mt-2 text-xl font-semibold text-white">Choose a recipient and template</h2>
        <p className="mt-2 text-xs leading-5 text-slate-400">Only active workers are listed. Search by worker name or email.</p>
        <div className="mt-6 space-y-4">
          <label className="block text-xs text-slate-300">Search workers<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Samuel or worker@example.com" className={fieldClass} /></label>
          <label className="block text-xs text-slate-300">Select user<select value={userId} onChange={(event) => chooseWorker(event.target.value)} className={fieldClass}><option value="">Choose a worker…</option>{filtered.map((row) => <option key={row.id} value={row.id}>{row.name || "Name not provided"} · {row.email} · Tier {row.tier}</option>)}</select></label>
          <label className="block text-xs text-slate-300">Select template<select value={template} onChange={(event) => chooseTemplate(event.target.value as TemplateKey)} className={fieldClass}>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {worker && <div className="rounded-xl border border-[#2ee6c8]/15 bg-[#2ee6c8]/[.04] p-3 text-xs text-slate-300"><p className="font-medium text-white">{worker.name || "Name not provided"}</p><p className="mt-1 text-slate-400">{worker.email} · current Tier {worker.tier}</p></div>}
        </div>
      </div>
      <form action={sendEmailCenterMessage} className="rounded-2xl border border-white/[.08] bg-[#0a1725] p-5 sm:p-6">
        <input type="hidden" name="user_id" value={userId} /><input type="hidden" name="template" value={template} />
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#5fd9c9]">Message</p><h2 className="mt-2 text-xl font-semibold text-white">Edit before you send</h2></div><span className="rounded-full border border-amber-300/20 bg-amber-300/[.06] px-3 py-1.5 text-[10px] text-amber-100">Manual fallback included</span></div>
        <div className="mt-6 space-y-4">
          <label className="block text-xs text-slate-300">Subject<input name="subject" value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={200} required className={fieldClass} /></label>
          <label className="block text-xs text-slate-300">Body<textarea name="body" value={body} onChange={(event) => setBody(event.target.value)} maxLength={20000} required rows={14} className={`${fieldClass} resize-y leading-6`} /></label>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={copyEmail} className="rounded-lg bg-[#2ee6c8] px-4 py-2.5 text-xs font-semibold text-[#06211d] hover:bg-[#7bf3e3]">Copy Email</button><button type="button" onClick={openMailApp} className="rounded-lg border border-white/15 px-4 py-2.5 text-xs text-slate-200 hover:border-white/30 hover:text-white">Open Mail App</button><button type="submit" className="rounded-lg border border-[#2ee6c8]/30 px-4 py-2.5 text-xs font-medium text-[#a4ece3] hover:bg-[#2ee6c8]/10">Send via Resend</button></div>
          <p aria-live="polite" className="min-h-5 text-xs text-slate-400">{notice || (resendConfigured ? "Resend is configured. Send via Resend uses the same production delivery path as ban notifications." : "Resend not configured. Use Copy Email and send manually.")}</p>
        </div>
      </form>
    </section>
  );
}
