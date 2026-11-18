import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const oldMigration = readFileSync("supabase/migrations/202611180001_admin_management_and_payouts.sql", "utf8");
const newMigration = readFileSync("supabase/migrations/202611189902_strict_payout_qualification.sql", "utf8");
const start = "CREATE OR REPLACE FUNCTION public.create_gamdir_payout_request(";
const end = "GRANT EXECUTE ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) TO service_role;";
const extract = (source: string) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, "payout function and grant must exist");
  return source.slice(from, to + end.length);
};

test("strict payout migration changes only the original qualification guard", () => {
  const oldGuard = "IF coalesce(v_tier, 0) < 1 THEN RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501'; END IF;";
  const newGuard = `IF coalesce(v_tier, 0) < 1 OR public.gamdir_qualification_is_complete(p_user_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501';
  END IF;`;
  const original = extract(oldMigration);
  assert.ok(original.includes(oldGuard));
  assert.equal(extract(newMigration), original.replace(oldGuard, newGuard));
});
