export const ADMIN_BYPASS_EMAILS = ["martinmakau123@gmail.com"] as const;

export type BanScope = "ip" | "country";
export type BanCheck = { blocked: boolean; scope: BanScope | null; reason: string | null };

export const ACCESS_DENIED = {
  title: "Access Denied",
  hello: "Hello,",
  body: "Thank you for your interest in joining Gamdir.",
  detail: "However, we regret to inform you that at the moment, we are not able to provide service in your location or network. We apologize for any inconvenience this may have caused.",
  regards: "Best regards,",
  signature: "The Gamdir Team",
} as const;

/** Vercel overwrites X-Forwarded-For with the public client address, but a proxy chain may still arrive. */
export function normalizeIp(raw: string | null | undefined): string | null {
  let value = (raw ?? "").trim();
  if (!value) return null;
  if (value.includes(",")) value = value.split(",")[0]?.trim() ?? "";
  if (!value) return null;
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end > 1) value = value.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.slice(0, value.lastIndexOf(":"));
  }
  value = value.split("%")[0];

  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    const octets = value.split(".").map(Number);
    return octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) ? value : null;
  }
  if (value.includes(":") && value.length <= 45 && /^[0-9a-f:.]+$/i.test(value)) {
    return value.toLowerCase();
  }
  return null;
}

export function normalizeCountry(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(value) ? value : null;
}

export function isAdminBypass(email: string | null | undefined, role: string | null | undefined) {
  if (role === "admin") return true;
  return ADMIN_BYPASS_EMAILS.includes((email ?? "").trim().toLowerCase() as (typeof ADMIN_BYPASS_EMAILS)[number]);
}

export function accessDecision(input: { isAdmin: boolean; ban: BanCheck | null | undefined }): { blocked: boolean; scope: BanScope | null; reason: string | null } {
  if (input.isAdmin) return { blocked: false, scope: null, reason: null };
  if (!input.ban?.blocked) return { blocked: false, scope: null, reason: null };
  return { blocked: true, scope: input.ban.scope, reason: input.ban.reason };
}

/** Sign-in and password recovery must stay reachable so an administrator can bypass a country ban. */
export function isSignInRecoveryPath(pathname: string) {
  return pathname === "/login" || pathname === "/forgot-password" || pathname === "/access-denied" || pathname.startsWith("/auth/");
}

export function banReasonCopy(scope: BanScope | null) {
  if (scope === "country") return "This country is not currently served by Gamdir.";
  if (scope === "ip") return "This network is not permitted to access Gamdir.";
  return "This location or network is not permitted to access Gamdir.";
}
