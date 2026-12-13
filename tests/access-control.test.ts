import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCESS_DENIED,
  accessDecision,
  isAdminBypass,
  isSignInRecoveryPath,
  normalizeCountry,
  normalizeIp,
} from "@/lib/access-control";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the block page copy matches the required wording exactly", () => {
  assert.equal(ACCESS_DENIED.title, "Access Denied");
  assert.equal(ACCESS_DENIED.hello, "Hello,");
  assert.equal(ACCESS_DENIED.body, "Thank you for your interest in joining Gamdir.");
  assert.equal(
    ACCESS_DENIED.detail,
    "However, we regret to inform you that at the moment, we are not able to provide service in your location or network. We apologize for any inconvenience this may have caused.",
  );
  assert.equal(ACCESS_DENIED.regards, "Best regards,");
  assert.equal(ACCESS_DENIED.signature, "The Gamdir Team");
  const page = source("app/access-denied/page.tsx");
  assert.match(page, /background: "#ffffff"/);
  assert.match(page, /color: "#111111"/);
  assert.match(page, /ACCESS_DENIED\.title/);
});

test("client IPs are normalised from forwarded headers and validated", () => {
  assert.equal(normalizeIp("203.0.113.7"), "203.0.113.7");
  assert.equal(normalizeIp("203.0.113.7, 10.0.0.1"), "203.0.113.7");
  assert.equal(normalizeIp(" 198.51.100.9 "), "198.51.100.9");
  assert.equal(normalizeIp("[2001:DB8::1]:443"), "2001:db8::1");
  assert.equal(normalizeIp("2001:db8::1"), "2001:db8::1");
  assert.equal(normalizeIp("999.1.1.1"), null);
  assert.equal(normalizeIp("not-an-ip"), null);
  assert.equal(normalizeIp(""), null);
  assert.equal(normalizeIp(null), null);
});

test("country codes are uppercased and limited to ISO alpha-2", () => {
  assert.equal(normalizeCountry("ke"), "KE");
  assert.equal(normalizeCountry(" KE "), "KE");
  assert.equal(normalizeCountry("KEN"), null);
  assert.equal(normalizeCountry("1K"), null);
  assert.equal(normalizeCountry(undefined), null);
});

test("administrators always bypass IP and country bans", () => {
  const ban = { blocked: true, scope: "country" as const, reason: "Kenya is blocked." };
  assert.equal(isAdminBypass("martinmakau123@gmail.com", "admin"), true);
  assert.equal(isAdminBypass("MARTINMAKAU123@gmail.com", "worker"), true);
  assert.equal(isAdminBypass("worker@example.com", "admin"), true);
  assert.equal(isAdminBypass("worker@example.com", "worker"), false);
  assert.deepEqual(accessDecision({ isAdmin: true, ban }), { blocked: false, scope: null, reason: null });
  assert.deepEqual(accessDecision({ isAdmin: false, ban }), ban);
  assert.deepEqual(accessDecision({ isAdmin: false, ban: { blocked: false, scope: null, reason: null } }), { blocked: false, scope: null, reason: null });
});

test("sign-in and recovery paths stay reachable under a country ban", () => {
  assert.equal(isSignInRecoveryPath("/login"), true);
  assert.equal(isSignInRecoveryPath("/forgot-password"), true);
  assert.equal(isSignInRecoveryPath("/auth/callback"), true);
  assert.equal(isSignInRecoveryPath("/access-denied"), true);
  assert.equal(isSignInRecoveryPath("/dashboard"), false);
  assert.equal(isSignInRecoveryPath("/admin/settings"), false);
});

test("the proxy enforces bans with real edge headers and exempts sign-in only", () => {
  const proxy = source("proxy.ts");
  assert.match(proxy, /x-vercel-ip-country/);
  assert.match(proxy, /x-forwarded-for/);
  assert.match(proxy, /gamdir_access_ban_check/);
  assert.match(proxy, /isAdminBypass/);
  assert.match(proxy, /status: 403/);
  assert.match(proxy, /pathname = "\/access-denied"/);
  assert.match(proxy, /isSignInRecoveryPath/);
  assert.match(proxy, /last_ip/);
  assert.match(proxy, /last_country/);
});

test("login re-checks the ban so only administrators bypass it", () => {
  const actions = source("app/login/actions.ts");
  assert.match(actions, /isRequestBlockedFor/);
  const server = source("lib/access-control-server.ts");
  assert.match(server, /isAdminBypass/);
  assert.match(server, /gamdir_access_ban_check/);
});

test("access-control migration creates both ban tables and the ban RPC", () => {
  const migration = source("supabase/migrations/202612130001_access_control_auto_interview_permanent_rejection.sql");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.ip_bans/);
  assert.match(migration, /ip_address inet NOT NULL UNIQUE/);
  assert.match(migration, /banned_until timestamptz/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.country_bans/);
  assert.match(migration, /country_code text PRIMARY KEY/);
  assert.match(migration, /is_active boolean NOT NULL DEFAULT true/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.gamdir_access_ban_check/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.gamdir_access_ban_check\(inet, text\) TO service_role/);
});
