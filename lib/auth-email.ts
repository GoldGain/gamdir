import "server-only";

import crypto from "node:crypto";
import { adminDb } from "@/lib/db";
import { SITE_URL } from "@/lib/site";

export type AuthEmailPurpose = "email_confirmation" | "password_reset";
export type AuthEmailDelivery = "sent" | "rate_limited" | "unavailable";

export function createRawAuthToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashAuthToken(token: string) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function isValidRawAuthToken(token: string) {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function buildAuthLink(purpose: AuthEmailPurpose, token: string) {
  const path = purpose === "email_confirmation" ? "/auth/confirm" : "/auth/reset";
  return `${SITE_URL}${path}?token=${encodeURIComponent(token)}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export function renderAuthEmail(purpose: AuthEmailPurpose, link: string) {
  const confirmation = purpose === "email_confirmation";
  const subject = confirmation ? "Confirm your Gamdir email" : "Reset your Gamdir password";
  const title = confirmation ? "Confirm your email" : "Reset your password";
  const action = confirmation ? "Confirm email" : "Choose a new password";
  const expiry = confirmation ? "24 hours" : "one hour";
  const safeLink = escapeHtml(link);
  const text = confirmation
    ? `Confirm your Gamdir email address to activate your account: ${link}\n\nThis one-time link expires in ${expiry}. If you did not create a Gamdir account, you can ignore this email.`
    : `Use this link to reset your Gamdir password: ${link}\n\nThis one-time link expires in ${expiry}. If you did not request a reset, no action is needed.`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#080e17;color:#e8eef7;font-family:Arial,Helvetica,sans-serif"><div style="max-width:560px;margin:0 auto;padding:40px 20px"><div style="border:1px solid #203047;border-radius:18px;background:#101b2b;padding:32px"><p style="margin:0;color:#7eb6ff;font-size:12px;font-weight:700;letter-spacing:3px;text-transform:uppercase">GAMDIR</p><h1 style="margin:20px 0 12px;font-size:26px;line-height:1.2;color:#f5f8fc">${title}</h1><p style="margin:0;color:#b5c2d3;font-size:15px;line-height:1.7">${confirmation ? "Confirm this email address to activate your Gamdir account." : "A password reset was requested for your Gamdir account."}</p><p style="margin:28px 0"><a href="${safeLink}" style="display:inline-block;border-radius:999px;background:#26d6c2;padding:14px 22px;color:#07101a;font-size:14px;font-weight:700;text-decoration:none">${action}</a></p><p style="margin:0;color:#97a8bb;font-size:13px;line-height:1.7">This one-time link expires in ${expiry}. ${confirmation ? "If you did not create a Gamdir account, you can ignore this message." : "If you did not request a password reset, no action is needed."}</p><p style="margin:28px 0 0;color:#718299;font-size:11px;line-height:1.6">If the button does not work, copy this address into your browser:<br><span style="color:#9fc5ff;word-break:break-all">${safeLink}</span></p></div><p style="margin:18px 0 0;text-align:center;color:#718299;font-size:11px">Gamdir · Free contributor qualification</p></div></body></html>`;
  return { subject, html, text };
}

export async function sendGamdirAuthEmail(userId: string, email: string, purpose: AuthEmailPurpose): Promise<AuthEmailDelivery> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "unavailable";

  const token = createRawAuthToken();
  const tokenHash = hashAuthToken(token);
  const { data, error } = await adminDb().rpc("create_gamdir_auth_token", {
    p_user_id: userId,
    p_token_hash: tokenHash,
    p_token_type: purpose,
  });
  if (error) {
    return error.message.includes("auth_token_rate_limited") ? "rate_limited" : "unavailable";
  }
  if (!Array.isArray(data) || !data[0]?.expires_at) return "unavailable";

  const { subject, html, text } = renderAuthEmail(purpose, buildAuthLink(purpose, token));
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Gamdir <noreply@gamdir.com>",
        to: [email],
        subject,
        html,
        text,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? "sent" : "unavailable";
  } catch {
    return "unavailable";
  }
}


export async function sendGamdirAuthEmailForAddress(email: string, purpose: AuthEmailPurpose): Promise<AuthEmailDelivery> {
  try {
    const { data: account, error } = await adminDb()
      .from("gamdir_accounts")
      .select("id,email,email_verified_at")
      .eq("email", email.trim().toLowerCase())
      .maybeSingle();
    if (error || !account) return "unavailable";
    if (purpose === "email_confirmation" && account.email_verified_at) return "unavailable";
    if (purpose === "password_reset" && !account.email_verified_at) return "unavailable";
    return await sendGamdirAuthEmail(account.id, account.email, purpose);
  } catch {
    return "unavailable";
  }
}
