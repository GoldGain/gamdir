import { NextResponse, type NextRequest } from "next/server";
import { accessDecision, isAdminBypass, isSignInRecoveryPath, normalizeCountry, normalizeIp, type BanCheck } from "@/lib/access-control";
import { COOKIE, readToken } from "@/lib/session-token";

/**
 * Vercel overwrites X-Forwarded-For with the public client address and adds
 * X-Vercel-IP-Country. Both are evaluated on every request before any page or
 * API route runs. The service-role key never reaches the browser.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|map|txt|xml|woff|woff2|ttf)$).*)"],
};

type IdentityRow = { email: string | null; status: string | null; session_version: number | null; role: string | null };
type BanRow = { blocked: boolean | null; scope: string | null; reason: string | null };

const BAN_CACHE_MS = 15_000;
const banCache = new Map<string, { expires: number; result: BanCheck }>();
const tracked = new Map<string, number>();

function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T | null> {
  const config = supabaseConfig();
  if (!config) return null;
  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    // Availability first: a database hiccup must not lock every visitor out.
    return null;
  }
}

function firstRow<T>(value: T[] | T | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function identityFor(userId: string) {
  const data = await rpc<IdentityRow[]>("gamdir_access_identity", { p_user_id: userId });
  return firstRow<IdentityRow>(data);
}

async function banFor(ip: string | null, country: string | null): Promise<BanCheck | null> {
  if (!ip && !country) return null;
  const key = `${ip ?? "-"}|${country ?? "-"}`;
  const cached = banCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;

  const data = await rpc<BanRow[]>("gamdir_access_ban_check", { p_ip: ip, p_country: country });
  const row = firstRow<BanRow>(data);
  if (!row) return null;
  const scope = row.scope === "ip" || row.scope === "country" ? row.scope : null;
  const result: BanCheck = { blocked: row.blocked === true, scope, reason: typeof row.reason === "string" ? row.reason : null };
  banCache.set(key, { expires: Date.now() + BAN_CACHE_MS, result });
  if (banCache.size > 500) {
    for (const [entry, value] of banCache) if (value.expires <= Date.now()) banCache.delete(entry);
  }
  return result;
}

async function recordNetwork(userId: string, ip: string | null, country: string | null) {
  if (process.env.VERCEL !== "1" && process.env.GAMDIR_TRACK_NETWORK !== "1") return;
  if (!ip && !country) return;
  const config = supabaseConfig();
  if (!config) return;

  const key = `${userId}|${ip ?? "-"}|${country ?? "-"}`;
  const last = tracked.get(key);
  if (last && Date.now() - last < 15 * 60_000) return;
  tracked.set(key, Date.now());
  if (tracked.size > 2_000) tracked.clear();

  const patch: Record<string, string> = { last_seen_at: new Date().toISOString() };
  if (ip) patch.last_ip = ip;
  if (country) patch.last_country = country;
  try {
    await fetch(`${config.url}/rest/v1/gamdir_profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        Prefer: "return=minimal",
      },
      body: JSON.stringify(patch),
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
  } catch {
    // Network telemetry is best effort and must never delay a page.
  }
}

export default async function proxy(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-real-ip");
  const ip = normalizeIp(forwarded);
  const country = normalizeCountry(
    request.headers.get("x-vercel-ip-country")
      ?? request.headers.get("cf-ipcountry")
      ?? (process.env.NODE_ENV !== "production" ? request.headers.get("x-test-country") : null),
  );

  let isAdmin = false;
  let userId: string | null = null;
  const claims = await readToken(request.cookies.get(COOKIE)?.value);
  if (claims) {
    const identity = await identityFor(claims.userId);
    if (identity && identity.status === "active" && Number(identity.session_version) === claims.sessionVersion) {
      userId = claims.userId;
      isAdmin = isAdminBypass(identity.email, identity.role);
    }
  }

  if (userId) await recordNetwork(userId, ip, country);

  const ban = await banFor(ip, country);
  const decision = accessDecision({ isAdmin, ban });

  if (!decision.blocked) return NextResponse.next();

  // An administrator must be able to reach the sign-in form from a banned
  // country. The login action re-checks the ban and admits only admins.
  if (isSignInRecoveryPath(request.nextUrl.pathname)) return NextResponse.next();

  const denied = request.nextUrl.clone();
  denied.pathname = "/access-denied";
  denied.search = "";
  return NextResponse.rewrite(denied, {
    status: 403,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
