import "server-only";

import crypto from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { adminDb } from "@/lib/db";

export type AuthRateAction = "signup" | "login" | "password_reset_request" | "confirmation_resend" | "password_reset_submit";
export type AuthRateSubject = {
  kind: "ip" | "email" | "token";
  value: string;
  limit: number;
  windowSeconds: number;
  blockSeconds: number;
};
export type AuthRateResult = "allowed" | "limited" | "unavailable";

const LOCAL_PEPPER = "gamdir-local-rate-limit-only-change-me";

function rateLimitPepper() {
  const configured = process.env.GAMDIR_SESSION_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") return null;
  return LOCAL_PEPPER;
}

export function hashRateLimitSubject(action: AuthRateAction, kind: AuthRateSubject["kind"], value: string) {
  const pepper = rateLimitPepper();
  if (!pepper) throw new Error("Gamdir auth rate-limit secret is not configured.");
  const normalized = kind === "email" ? value.trim().toLowerCase() : value.trim();
  return crypto.createHmac("sha256", pepper).update(`${action}\u0000${kind}\u0000${normalized}`).digest("hex");
}

export async function requestIpBucketValue(): Promise<string | null> {
  const requestHeaders = await headers();
  // Vercel documents X-Forwarded-For as the public client IP and says it overwrites the header to prevent spoofing.
  // Accept only one syntactically valid address; never choose from an untrusted multi-proxy chain.
  const forwardedIp = requestHeaders.get("x-forwarded-for")?.trim();
  if (forwardedIp && isIP(forwardedIp)) return forwardedIp.toLowerCase();
  if (process.env.NODE_ENV !== "production") return "127.0.0.1";
  return null;
}

export async function enforceAuthRateLimit(action: AuthRateAction, subjects: AuthRateSubject[]): Promise<AuthRateResult> {
  if (!subjects.length) return "unavailable";
  try {
    const db = adminDb();
    const results = await Promise.all(subjects.map((subject) => db.rpc("take_gamdir_auth_rate_limit", {
      p_action: action,
      p_subject_hash: hashRateLimitSubject(action, subject.kind, subject.value),
      p_limit: subject.limit,
      p_window_seconds: subject.windowSeconds,
      p_block_seconds: subject.blockSeconds,
    })));
    let limited = false;
    for (const result of results) {
      if (result.error || !Array.isArray(result.data) || typeof result.data[0]?.allowed !== "boolean") return "unavailable";
      if (!result.data[0].allowed) limited = true;
    }
    return limited ? "limited" : "allowed";
  } catch {
    return "unavailable";
  }
}


/** Remove only the successful login's hashed IP and email buckets. */
export async function clearSuccessfulLoginRateLimits(ip: string, email: string): Promise<void> {
  try {
    const hashes = [
      hashRateLimitSubject("login", "ip", ip),
      hashRateLimitSubject("login", "email", email),
    ];
    await adminDb().rpc("clear_gamdir_login_rate_limits", { p_subject_hashes: hashes });
  } catch {
    // Successful authentication must not be turned into a failed login if cleanup is unavailable.
  }
}
