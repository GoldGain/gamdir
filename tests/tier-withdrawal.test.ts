import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = source("supabase/migrations/202612150005_tier_withdrawal_and_task_filters.sql");
const previous = source("supabase/migrations/202612030001_task_workspace_review_payout.sql");
function rpc(sql: string, name: string) {
  const match = sql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]+?\\n(?:\\$\\$|\\$function\\$);`));
  assert.ok(match, `Missing function ${name}`);
  return match[0];
}

test("admin task v3 preserves the v2 return contract and restores bounded inputs", () => {
  const original = previous.match(/CREATE FUNCTION public\.list_gamdir_admin_task_library_v2[\s\S]+?RETURNS TABLE\(([^\n]+)\)/)?.[1];
  const current = rpc(migration, "list_gamdir_admin_task_library_v3");
  const returns = current.match(/RETURNS TABLE\(([\s\S]+?)\)\nLANGUAGE/)?.[1].replace(/\s+/g, " ");
  assert.equal(returns, original);
  assert.match(current, /f\.completed_count,count\(\*\) OVER\(\)::bigint AS total_count,\s+f\.work_type/);
  assert.doesNotMatch(current, /^\s*SELECT f\.\*,/m);
  assert.match(current, /t\.tier_requirement::integer AS tier_requirement/);
  assert.match(current, /AS assigned_count/);
  assert.match(current, /AS active_count/);
  assert.match(current, /AS completed_count/);
  assert.match(current, /p_offset IS NULL[\s\S]+p_limit IS NULL/);
  assert.match(current, /length\(v_query\) > 120/);
  assert.match(current, /a\.status = 'active'/);
  assert.match(current, /coalesce\(t\.instructions,''\) ILIKE v_pattern ESCAPE '!'/);
  assert.match(current, /p_tier NOT BETWEEN 1 AND 3/);
});

test("promotion validates nulls, serializes the worker row, and keeps immutable audit history", () => {
  const promote = rpc(migration, "admin_promote_gamdir_worker");
  assert.match(promote, /p_target_tier IS NULL/);
  assert.match(promote, /p_target_tier NOT BETWEEN 1 AND 3/);
  assert.match(promote, /p_target_tier <> v_current \+ 1/);
  assert.match(promote, /p\.role IN \('worker', 'contributor'\) FOR UPDATE/);
  assert.match(promote, /worker_inactive/);
  assert.match(promote, /v_status IS DISTINCT FROM 'active'/);
  assert.match(migration, /length\(trim\(note\)\) BETWEEN 12 AND 600/);
  assert.match(migration, /gamdir_tier_events_immutable BEFORE UPDATE OR DELETE/);
  assert.match(migration, /tier_level BETWEEN 0 AND 3/);
  assert.match(migration, /tier_requirement BETWEEN 1 AND 3/);
  assert.match(migration, /UPDATE public\.gamdir_tasks SET tier_requirement = 3 WHERE tier_requirement > 3/);
  assert.match(migration, /'document_rejected', 'tier_promoted'/);
  assert.doesNotMatch(migration, /\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE/i);
});

test("payout quota is race-safe and uses the latest Nairobi timezone without erasing legacy requests", () => {
  const payout = rpc(migration, "create_gamdir_payout_request");
  assert.match(rpc(previous, "create_gamdir_payout_request"), /Africa\/Nairobi/);
  assert.match(payout, /Africa\/Nairobi/);
  assert.ok(payout.indexOf("v_now := clock_timestamp()") > payout.indexOf("FOR SHARE"), "capture date after lock waits");
  assert.match(payout, /payout_one_per_wednesday/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS gamdir_payouts_worker_request_day_key[\s\S]+WHERE request_origin = 'worker_request'/);
  assert.match(migration, /payout_request_identity_immutable/);
  assert.match(migration, /'Binance Pay \(USDT\)'/);
  assert.match(payout, /p_amount = 'NaN'::numeric/);
  assert.match(payout, /p_amount = 'Infinity'::numeric/);
});

test("paid-task tier gates cover all detail read models and active assignment transitions", () => {
  for (const name of ["get_gamdir_worker_task_details", "get_gamdir_worker_task_board", "worker_get_gamdir_task_workspace"]) {
    assert.match(rpc(migration, name), /public\.gamdir_worker_meets_task_tier\(p_user_id, task\.id\)/);
  }
  assert.match(rpc(migration, "gamdir_worker_meets_task_tier"), /t\.is_sample OR coalesce\(p\.tier_level, 0\) >= t\.tier_requirement/);
  assert.match(migration, /gamdir_guard_task_assignment_tier BEFORE INSERT OR UPDATE/);
  assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.gamdir_guard_task_assignment\(/);
  assert.doesNotMatch(migration, /DROP TRIGGER.*gamdir_task_rejections_immutable/);
});

// No application dependencies are changed. To execute the real PostgreSQL tests:
// npm install --prefix /tmp/gamdir-tier-sql-tests @electric-sql/pglite
// GAMDIR_PGLITE_MODULE=/tmp/gamdir-tier-sql-tests/node_modules/@electric-sql/pglite/dist/index.js npm test
const pgliteModule = process.env.GAMDIR_PGLITE_MODULE;
test("PostgreSQL: filters, promotions, permanent rejection, payout dates and RPCs", { skip: !pgliteModule }, async () => {
  const { PGlite } = await import(pgliteModule!);
  const db = new PGlite();
  try {
    await db.exec(source("tests/fixtures/admin-task-controls-schema.sql"));
    await db.exec(source("tests/fixtures/tier-withdrawal-schema.sql"));
    await db.exec(source("supabase/migrations/202611180001_admin_management_and_payouts.sql"));
    await db.exec(source("supabase/migrations/202612150001_admin_task_rejection_and_release.sql"));
    for (const name of ["worker_start_gamdir_assignment", "worker_submit_gamdir_assignment"]) await db.exec(rpc(previous, name));
    await db.exec(source("supabase/migrations/202612150003_task_revision_and_quality_gate.sql"));
    await db.exec(source("supabase/migrations/202612150004_lock_submission_history_privileges.sql"));
    await db.exec("INSERT INTO public.gamdir_tasks(title,instructions,tier_requirement,pay_rate_usd,project_code) VALUES('Legacy high-tier paid task','Preserved instructions',5,17.25,'LEGACY-FIVE')");
    await db.exec(migration);
    const legacy = await db.query("SELECT tier_requirement::int AS tier,pay_rate_usd::text AS rate,instructions FROM public.gamdir_tasks WHERE project_code='LEGACY-FIVE'");
    assert.deepEqual(legacy.rows, [{ tier: 3, rate: '17.25', instructions: 'Preserved instructions' }]);
    await db.exec(source("tests/tier-withdrawal.regression.sql"));
    // Existing terminal-rejection, recovery, paid-work and history cases must
    // still pass with the additional tier trigger installed.
    await db.exec(source("tests/admin-task-controls.regression.sql"));
    // Repeat application is additive and must not alter history or fail grants.
    await db.exec(migration);
    const baseline = await db.query("SELECT (SELECT count(*) FROM public.gamdir_tasks)::int AS tasks, (SELECT count(*) FROM public.gamdir_payouts)::int AS payouts, (SELECT count(*) FROM public.gamdir_tier_events)::int AS promotions");
    assert.deepEqual(baseline.rows, [{ tasks: 1, payouts: 0, promotions: 0 }]);

    // Freeze only clock_timestamp() in a LOCAL test-only clone of the actual
    // RPC body. No production function, system clock, or production data changes.
    const frozen = rpc(migration, "create_gamdir_payout_request")
      .replace("public.create_gamdir_payout_request(", "public.test_create_gamdir_payout_request(")
      .replaceAll("clock_timestamp()", "current_setting('gamdir_test.now')::timestamptz");
    await db.exec("BEGIN;");
    await db.exec(frozen);
    const w = "007d6dd1-b551-423a-981a-52cb5f5afb97";
    const other = "b87f833e-efd8-4a61-b664-48e0cf719f90";
    const expectError = async (sql: string, expected: string) => {
      await db.exec("SAVEPOINT expected_error");
      try {
        await assert.rejects(db.exec(sql), (error: unknown) => error instanceof Error && error.message.includes(expected));
      } finally {
        await db.exec("ROLLBACK TO SAVEPOINT expected_error; RELEASE SAVEPOINT expected_error;");
      }
    };
    await db.exec(`UPDATE public.gamdir_profiles SET wallet_balance_usd=100 WHERE id IN ('${w}','${other}');
      INSERT INTO public.gamdir_payout_methods(user_id,method_type,details) VALUES
      ('${w}','Binance Pay (USDT)','{"alg":"A256GCM","v":1,"ciphertext":"encrypted-one"}'),
      ('${other}','Wise','{"alg":"A256GCM","v":1,"ciphertext":"encrypted-two"}');
      SET LOCAL TIME ZONE 'America/Los_Angeles'; SET LOCAL gamdir_test.now='2026-12-15 20:59:59+00';`);
    await expectError(`SELECT public.test_create_gamdir_payout_request('${w}',10)`, "payout_wednesday_only");
    await db.exec("SET LOCAL gamdir_test.now='2026-12-15 21:00:00+00'");
    await db.exec(`SELECT public.test_create_gamdir_payout_request('${w}',10)`);
    const snapshot = await db.query("SELECT p.amount_usd::text AS amount,p.payout_method_type_snapshot AS method,p.payout_method_details_snapshot->>'ciphertext' AS ciphertext,e.event_type AS event FROM public.gamdir_payouts p JOIN public.gamdir_payout_events e ON e.payout_id=p.id");
    assert.deepEqual(snapshot.rows, [{ amount: "10.00", method: "Binance Pay (USDT)", ciphertext: "encrypted-one", event: "requested" }]);
    await expectError(`SELECT public.test_create_gamdir_payout_request('${w}',10)`, "payout_one_per_wednesday");
    await db.exec(`UPDATE public.gamdir_payouts SET status='rejected' WHERE user_id='${w}'`);
    await expectError(`SELECT public.test_create_gamdir_payout_request('${w}',10)`, "payout_one_per_wednesday");
    await db.exec("SET LOCAL gamdir_test.now='2026-12-16 21:00:00+00'");
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}',10)`, "payout_wednesday_only");
    await db.exec("SET LOCAL gamdir_test.now='2026-12-22 21:00:00+00'");
    await db.exec(`SELECT public.test_create_gamdir_payout_request('${w}',10)`);
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}',101)`, "payout_insufficient_available_balance");
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}',NULL)`, "payout_amount_invalid");
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}','NaN'::numeric)`, "payout_amount_invalid");
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}','Infinity'::numeric)`, "payout_amount_invalid");
    await db.exec(`UPDATE public.gamdir_payout_methods SET details='{"ciphertext":"not-encrypted"}' WHERE user_id='${other}'`);
    await expectError(`SELECT public.test_create_gamdir_payout_request('${other}',10)`, "payout_method_envelope_invalid");
    await db.exec("ROLLBACK;");
  } catch (error) {
    const sqlError = error as Error & { detail?: string; where?: string };
    console.error(sqlError.detail, sqlError.where);
    throw error;
  } finally {
    await db.close();
  }
});
