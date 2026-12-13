import "server-only";

import { headers } from "next/headers";
import { adminDb } from "@/lib/db";
import { isAdminBypass, normalizeCountry, normalizeIp } from "@/lib/access-control";

export async function requestNetwork() {
  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")
    ?? requestHeaders.get("x-vercel-forwarded-for")
    ?? requestHeaders.get("x-real-ip");
  return {
    ip: normalizeIp(forwarded),
    country: normalizeCountry(
      requestHeaders.get("x-vercel-ip-country")
        ?? requestHeaders.get("cf-ipcountry")
        ?? (process.env.NODE_ENV !== "production" ? requestHeaders.get("x-test-country") : null),
    ),
  };
}

/**
 * The proxy intentionally lets /login through so an administrator can recover
 * from a banned country. This check runs after the password is verified and
 * admits only administrator accounts.
 */
export async function isRequestBlockedFor(email: string | null | undefined, role: string | null | undefined) {
  if (isAdminBypass(email, role)) return false;
  const { ip, country } = await requestNetwork();
  if (!ip && !country) return false;
  try {
    const { data, error } = await adminDb().rpc("gamdir_access_ban_check", { p_ip: ip, p_country: country });
    if (error) return false;
    const row = Array.isArray(data) ? data[0] : data;
    return row?.blocked === true;
  } catch {
    return false;
  }
}
