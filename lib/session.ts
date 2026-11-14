import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";

export const COOKIE = "gamdir_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const DEVELOPMENT_ONLY_SECRET = "gamdir-local-development-only-change-me";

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
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(hash, "hex");
  return original.length === candidate.length && crypto.timingSafeEqual(original, candidate);
}

export function signToken(userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ uid: userId, iat: now, exp: now + TOKEN_TTL_SECONDS })).toString("base64url");
  const sig = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readToken(token: string | undefined): string | null {
  if (!token) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra) return null;
  const expected = crypto.createHmac("sha256", sessionSecret()).update(body).digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString());
    const now = Math.floor(Date.now() / 1000);
    if (typeof parsed.uid !== "string" || typeof parsed.exp !== "number" || parsed.exp <= now || parsed.iat > now + 60) return null;
    return parsed.uid;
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

export async function currentUserId() {
  const jar = await cookies();
  return readToken(jar.get(COOKIE)?.value);
}
