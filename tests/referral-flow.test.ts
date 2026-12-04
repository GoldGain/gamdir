import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const signup = readFileSync("app/signup/page.tsx", "utf8");
const referrals = readFileSync("app/dashboard/referrals/page.tsx", "utf8");
const migration = readFileSync("supabase/migrations/202612040002_harden_referral_signup.sql", "utf8");


test("signup keeps referral attribution optional and pre-fills shared codes", () => {
  assert.match(signup, /name="referral_code"/);
  assert.match(signup, /Optional/);
  assert.match(signup, /defaultValue=\{ref\?\.slice\(0, 40\) \?\? ""\}/);
});

test("referral dashboard exposes copy actions for both code and link", () => {
  assert.match(referrals, /CopyButton value=\{code\} label="Copy code"/);
  assert.match(referrals, /CopyButton value=\{referralUrl\} label="Copy link"/);
});

test("referral attribution normalizes codes and requires an active worker referrer", () => {
  assert.match(migration, /v_code text := upper\(trim\(coalesce\(p_code, ''\)\)\)/);
  assert.match(migration, /a\.status = 'active' AND p\.role = 'worker'/);
  assert.match(migration, /ON CONFLICT \(referred_user_id\) DO NOTHING/);
});
