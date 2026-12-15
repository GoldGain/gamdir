import "server-only";

import { adminDb } from "@/lib/db";
import { SITE_URL } from "@/lib/site";

export type GamdirEmailKind = "task_assigned" | "task_reminder" | "account_banned" | "document_approved" | "document_rejected" | "tier_promoted" | "task_rejected" | "withdrawal_approved" | "custom_message";
export type GamdirEmailDelivery = "sent" | "failed" | "skipped";

const FROM = "Gamdir <noreply@gamdir.com>";
const DASHBOARD_URL = `${SITE_URL}/dashboard`;
const TASKS_URL = `${SITE_URL}/dashboard/tasks`;

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function shell(title: string, body: string, cta?: { href: string; label: string }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#081320;color:#e8eef7;font-family:Arial,Helvetica,sans-serif"><div style="max-width:560px;margin:0 auto;padding:40px 20px"><div style="border:1px solid #1d3049;border-radius:18px;background:#0f1d2e;padding:32px"><p style="margin:0;color:#2ee6c8;font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase">GAMDIR</p><h1 style="margin:20px 0 12px;font-size:25px;line-height:1.25;color:#f5f8fc">${title}</h1><div style="color:#b5c2d3;font-size:15px;line-height:1.7">${body}</div>${cta ? `<p style="margin:28px 0 0"><a href="${escapeHtml(cta.href)}" style="display:inline-block;border-radius:10px;background:#2ee6c8;padding:13px 22px;color:#06211d;font-size:14px;font-weight:700;text-decoration:none">${escapeHtml(cta.label)}</a></p>` : ""}</div><p style="margin:18px 0 0;text-align:center;color:#6d8299;font-size:11px">Gamdir · Qualification-first annotation work</p></div></body></html>`;
}

function paragraph(value: string) {
  return `<p style="margin:0 0 12px">${escapeHtml(value)}</p>`;
}

export type RenderedEmail = { subject: string; html: string; text: string };

export function renderEditableEmail(subject: string, text: string): RenderedEmail {
  const safeSubject = subject.trim().slice(0, 200);
  const safeText = text.trim().slice(0, 20_000);
  return {
    subject: safeSubject,
    text: safeText,
    html: shell(safeSubject, safeText.split(/\n{2,}/).map(paragraph).join("")),
  };
}

export function renderTaskAssignedEmail(input: { workerName: string | null; taskTitle: string; dueDate?: string | null }): RenderedEmail {
  const greeting = input.workerName ? `Hello ${input.workerName},` : "Hello,";
  const due = input.dueDate ? `Due ${input.dueDate}. ` : "";
  const subject = "New Task Assigned";
  const text = `${greeting}\n\nNew Task Assigned. Log in to review the instructions.\n\nTask: ${input.taskTitle}\n${due}\nOpen your assigned tasks: ${TASKS_URL}\n\nGamdir`;
  const html = shell(
    "New Task Assigned",
    paragraph(greeting) + paragraph("A task has been assigned directly to your Gamdir account. Log in to review the instructions.") +
      `<p style="margin:0 0 12px;padding:14px 16px;border:1px solid #1d3049;border-radius:10px;background:#0a1624;color:#e8eef7;font-size:14px">${escapeHtml(input.taskTitle)}</p>` +
      paragraph(`${due}Only tasks assigned to you appear under My Assigned Tasks.`),
    { href: TASKS_URL, label: "Review the instructions" },
  );
  return { subject, html, text };
}

export function renderReminderEmail(input: { workerName: string | null }): RenderedEmail {
  const greeting = input.workerName ? `Hello ${input.workerName},` : "Hello,";
  const subject = "Action Required: You have pending tasks on Gamdir";
  const text = `${greeting}\n\nAction Required: You have pending tasks on Gamdir. Sign in to review them and continue where you left off.\n\n${DASHBOARD_URL}\n\nGamdir`;
  const html = shell(
    "Action Required: You have pending tasks on Gamdir",
    paragraph(greeting) + paragraph("This is a reminder from the Gamdir operations team. You have pending tasks waiting in your workspace. Sign in to review them and continue where you left off.") +
      paragraph("If you have already completed your work, you can ignore this message."),
    { href: DASHBOARD_URL, label: "Open my dashboard" },
  );
  return { subject, html, text };
}

export function renderAccountBannedEmail(): RenderedEmail {
  const subject = "Account Suspended";
  const text = "Account Suspended. Your Gamdir account has been suspended due to a violation of our platform terms.\n\nIf you believe this was a mistake, reply to this message and an administrator will review the decision.\n\nGamdir";
  const html = shell(
    "Account Suspended",
    paragraph("Your Gamdir account has been suspended due to a violation of our platform terms.") +
      paragraph("Sign-in, task access and payouts are blocked while the suspension is in place. If you believe this was a mistake, reply to this message and an administrator will review the decision."),
  );
  return { subject, html, text };
}

export function renderDocumentApprovedEmail(input: { workerName: string | null }): RenderedEmail {
  const greeting = input.workerName ? `Hi ${input.workerName},` : "Hi,";
  const subject = "Congratulations! Your Gamdir Documents are Approved.";
  const text = `${greeting} your documents have been successfully approved. You can now log in to your Gamdir dashboard to access eligible paid research tasks.`;
  const html = shell("Your documents are approved", paragraph(`${greeting} your documents have been successfully approved. You can now log in to your Gamdir dashboard to access eligible paid research tasks.`), { href: DASHBOARD_URL, label: "Open my dashboard" });
  return { subject, html, text };
}

export function renderDocumentRejectedEmail(input: { reason: string }): RenderedEmail {
  const subject = "Action Required: Update on your Gamdir Application";
  const text = `Your Gamdir application was reviewed. Status: Rejected. Reason: ${input.reason} You can log in to your dashboard to re-upload corrected documents.`;
  const html = shell("Action required: update your application", paragraph("Your Gamdir application was reviewed. Status: Rejected.") + `<div style="margin:16px 0;padding:16px;border-left:3px solid #fb7185;border-radius:8px;background:#1c1822;color:#f8d7df;white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(input.reason)}</div>` + paragraph("You can log in to your dashboard to re-upload corrected documents."), { href: DASHBOARD_URL, label: "Open my dashboard" });
  return { subject, html, text };
}

export function renderTierPromotionEmail(input: { workerName: string | null; tier: number }): RenderedEmail {
  const greeting = input.workerName?.trim() ? `Dear ${input.workerName.trim().split(/\s+/)[0]},` : "Dear Contributor,";
  const subject = `Congratulations - You have been promoted to Tier ${input.tier}`;
  const encouragement = input.tier < 3 ? `Keep working hard to reach Tier ${input.tier + 1}.` : "Keep up the excellent work.";
  const lines = [
    greeting,
    `Congratulations! You have been promoted to Tier ${input.tier} on Gamdir. You now have access to higher-paying tasks each day. ${encouragement}`,
    "Note: Task reviews take up to 72 hours. Withdrawals are processed every Wednesday and take up to 72 hours.",
    "Regards,",
    "Gamdir Operations Team.",
  ];
  const text = lines.join("\n");
  const html = shell(subject, lines.map(paragraph).join(""));
  return { subject, html, text };
}

export function renderFraudCertificateBanEmail(input: { holderName: string; certificateId: string }): RenderedEmail {
  const subject = "URGENT: Account Suspended - Fraudulent Certificate Detected";
  const text = `Dear ${input.holderName},

We are writing to inform you that your Gamdir account has been permanently suspended.

During our verification process, we checked your submitted Certificate ID (${input.certificateId}) against the official registry. It returned as INVALID.

Gamdir has a zero-tolerance policy for fraud. Submitting forged or fake credentials is a serious violation of our terms. You are permanently banned from the Gamdir platform.

Gamdir is an independent, elite AI network that only employs qualified, verified professionals. If you wish to work with us in the future, you must obtain a legitimate, publicly verifiable certificate from a recognized institution. We accept credentials from providers such as:

AI Annotation Specific: Certalyx, DeeLab Academy, Annotation Academy, Softechub Academy, Trainingcred.

Cloud & Tech Giants: AWS Training, Microsoft Learn, Google Cloud Skills, IBM Skills, NVIDIA, Oracle.

General Tech & Data: Coursera, DataCamp, SAS, CompTIA, edX, Udacity.

Universities & Professional: Stanford Online, MIT, Harvard, PMI.

We hope you choose to pursue legitimate qualifications and apply again in the future.

Sincerely,
The Gamdir Operations Team`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#081320;color:#e8eef7;font-family:Arial,Helvetica,sans-serif"><main style="max-width:640px;margin:0 auto;padding:32px 20px"><pre style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.7 Arial,Helvetica,sans-serif;color:#e8eef7">${escapeHtml(text)}</pre></main></body></html>`;
  return { subject, html, text };
}

export function renderEmailForKind(kind: GamdirEmailKind, input: { workerName?: string | null; taskTitle?: string; dueDate?: string | null; reason?: string; tier?: number }): RenderedEmail {
  if (kind === "task_assigned") return renderTaskAssignedEmail({ workerName: input.workerName ?? null, taskTitle: input.taskTitle ?? "Assigned task", dueDate: input.dueDate ?? null });
  if (kind === "task_reminder") return renderReminderEmail({ workerName: input.workerName ?? null });
  if (kind === "document_approved") return renderDocumentApprovedEmail({ workerName: input.workerName ?? null });
  if (kind === "document_rejected") return renderDocumentRejectedEmail({ reason: input.reason ?? "Your submitted documents require correction." });
  if (kind === "tier_promoted") return renderTierPromotionEmail({ workerName: input.workerName ?? null, tier: input.tier ?? 2 });
  if (kind === "task_rejected") return renderEditableEmail("Task Rejected Permanently", `Dear ${input.workerName ?? "Contributor"},\n\nYour task was rejected permanently. You cannot retry this task or submit it again.\n\nGamdir Operations Team.`);
  if (kind === "withdrawal_approved") return renderEditableEmail("Withdrawal Approved", `Dear ${input.workerName ?? "Contributor"},\n\nYour withdrawal request has been approved and is being processed. Processing can take up to 72 hours.\n\nGamdir Operations Team.`);
  if (kind === "custom_message") return renderEditableEmail("Message from Gamdir", `Dear ${input.workerName ?? "Contributor"},\n\n`);
  return renderAccountBannedEmail();
}

async function recordDelivery(input: {
  userId: string | null;
  recipient: string;
  kind: GamdirEmailKind;
  subject: string;
  status: GamdirEmailDelivery;
  detail: string | null;
  relatedId: string | null;
}) {
  try {
    await adminDb().from("gamdir_email_events").insert({
      user_id: input.userId,
      recipient: input.recipient,
      kind: input.kind,
      subject: input.subject,
      status: input.status,
      detail: input.detail,
      related_id: input.relatedId,
    });
  } catch {
    // Notification auditing must never break the administrative operation.
  }
}

export async function sendGamdirEmail(input: {
  to: string;
  userId?: string | null;
  kind: GamdirEmailKind;
  relatedId?: string | null;
  rendered?: RenderedEmail;
  data?: { workerName?: string | null; taskTitle?: string; dueDate?: string | null; tier?: number };
}): Promise<GamdirEmailDelivery> {
  const rendered = input.rendered ?? renderEmailForKind(input.kind, input.data ?? {});
  const recipient = input.to.trim();
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    await recordDelivery({ userId: input.userId ?? null, recipient, kind: input.kind, subject: rendered.subject, status: "skipped", detail: "RESEND_API_KEY is not configured.", relatedId: input.relatedId ?? null });
    return "skipped";
  }

  let status: GamdirEmailDelivery = "failed";
  let detail: string | null = null;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [recipient], subject: rendered.subject, html: rendered.html, text: rendered.text }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    status = response.ok ? "sent" : "failed";
    if (!response.ok) detail = `Resend responded with HTTP ${response.status}.`;
  } catch {
    status = "failed";
    detail = "The Resend request timed out or could not be reached.";
  }

  await recordDelivery({ userId: input.userId ?? null, recipient, kind: input.kind, subject: rendered.subject, status, detail, relatedId: input.relatedId ?? null });
  return status;
}
