import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { adminDb } from "@/lib/db";
import { COOKIE, readToken, signToken } from "@/lib/session-token";

export { COOKIE };
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  try {
    const [salt, hash] = stored.split(":");
    if (!salt || !/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{128}$/.test(hash ?? "")) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(hash, "hex");
    return original.length === candidate.length && crypto.timingSafeEqual(original, candidate);
  } catch {
    return false;
  }
}

export { readToken, signToken };

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TOKEN_TTL_SECONDS,
  };
}

export async function setSession(userId: string, expectedVersion?: number) {
  const { data: account, error } = await adminDb()
    .from("gamdir_accounts")
    .select("email_verified_at,session_version,status")
    .eq("id", userId)
    .maybeSingle();
  if (error || !account || account.status !== "active" || !account.email_verified_at) throw new Error("An active verified Gamdir account is required to create a session.");
  if (expectedVersion !== undefined && account.session_version !== expectedVersion) {
    throw new Error("Account credentials changed during authentication.");
  }
  const jar = await cookies();
  jar.set(COOKIE, await signToken(userId, account.session_version), sessionCookieOptions());
}

export async function currentUserId() {
  const jar = await cookies();
  const claims = await readToken(jar.get(COOKIE)?.value);
  if (!claims) return null;
  try {
    const { data: account, error } = await adminDb()
      .from("gamdir_accounts")
      .select("email_verified_at,session_version,status")
      .eq("id", claims.userId)
      .maybeSingle();
    if (error || !account || account.status !== "active" || !account.email_verified_at || account.session_version !== claims.sessionVersion) return null;
    return claims.userId;
  } catch {
    return null;
  }
}
