import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { adminDb } from "@/lib/db";

export const COOKIE = "gamdir_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const DEVELOPMENT_ONLY_SECRET = "gamdir-local-development-only-change-me";

type SessionClaims = { userId: string; sessionVersion: number };

function sessionSecret() {
  const configured = process.env.GAMDIR_SESSION_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("GAMDIR_SESSION_SECRET must be configured in production.");
  }
  return DEVELOPMENT_ONLY_SECRET;
}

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

export function signToken(userId: string, sessionVersion: number) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ uid: userId, ver: sessionVersion, iat: now, exp: now + TOKEN_TTL_SECONDS })).toString("base64url");
  const sig = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readToken(token: string | undefined): SessionClaims | null {
  if (!token || token.length > 2048) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra) return null;
  try {
    const expected = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString());
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.uid !== "string" ||
      !Number.isInteger(parsed.ver) || parsed.ver < 0 ||
      typeof parsed.exp !== "number" || parsed.exp <= now ||
      typeof parsed.iat !== "number" || parsed.iat > now + 60
    ) return null;
    return { userId: parsed.uid, sessionVersion: parsed.ver };
  } catch {
    return null;
  }
}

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
  jar.set(COOKIE, signToken(userId, account.session_version), sessionCookieOptions());
}

export async function currentUserId() {
  const jar = await cookies();
  const claims = readToken(jar.get(COOKIE)?.value);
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
