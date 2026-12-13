export const COOKIE = "gamdir_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const DEVELOPMENT_ONLY_SECRET = "gamdir-local-development-only-change-me";

export type SessionClaims = { userId: string; sessionVersion: number };

const encoder = new TextEncoder();

export function sessionSecret() {
  const configured = process.env.GAMDIR_SESSION_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("GAMDIR_SESSION_SECRET must be configured in production.");
  }
  return DEVELOPMENT_ONLY_SECRET;
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function hmacKey(usages: KeyUsage[]) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(sessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

export async function signToken(userId: string, sessionVersion: number) {
  const now = Math.floor(Date.now() / 1000);
  const body = bytesToBase64Url(encoder.encode(JSON.stringify({ uid: userId, ver: sessionVersion, iat: now, exp: now + TOKEN_TTL_SECONDS })));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(["sign"]), encoder.encode(body));
  return `${body}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function readToken(token: string | undefined): Promise<SessionClaims | null> {
  if (!token || token.length > 2048) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(["verify"]), base64UrlToBytes(signature), encoder.encode(body));
    if (!valid) return null;
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body)));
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
