import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { overallInterviewScore, recommendationFor } from "../lib/interview-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Install the actual production functions, never test-local reimplementations.
function rpcWithGrants(path: string, name: string) {
  const sql = source(path);
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.notEqual(start, -1, `Missing production function ${name}`);
  const end = sql.indexOf("$$;", start);
  assert.notEqual(end, -1, `Missing function terminator for ${name}`);
  const privileges = sql.match(new RegExp(`^(?:REVOKE|GRANT)[^\\n]*public\\.${name}\\([^\\n]*;`, "gm"));
  assert.equal(privileges?.length, 2, `Expected revoke and service-role grant for ${name}`);
  return `${sql.slice(start, end + 3)}\n${privileges!.join("\n")}`;
}

// Preserve every production statement except its outer transaction wrapper so
// fixture, backfill, functions and assertions share ONE rollback-only transaction.
function inTestTransaction(path: string) {
  const sql = source(path);
  assert.equal(sql.match(/^BEGIN;$/gm)?.length, 1, `${path}: expected one outer BEGIN`);
  assert.equal(sql.match(/^COMMIT;$/gm)?.length, 1, `${path}: expected one outer COMMIT`);
  return sql.replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, "");
}

test("interview recommendation rejects non-finite/out-of-range scores and never rounds a sub-80 average into a pass", () => {
  for (const score of [Number.NaN, Infinity, -Infinity, -1, 79.9, 79.99, 100.01]) {
    assert.equal(recommendationFor(score), "reject", `must reject ${String(score)}`);
  }
  assert.equal(recommendationFor(80), "approve");
  assert.equal(recommendationFor(100), "approve");
  assert.equal(overallInterviewScore([79.99, 79.99, 79.99, 79.99, 79.99]), 79.9);
  assert.equal(overallInterviewScore([80, 80, 80, 80, 80]), 80);
});

test("interview review queue includes unattempted workers, excludes passed accounts, and searches by name or email", () => {
  const migration = source("supabase/migrations/202612170002_interview_review_unpassed_search.sql");
  const page = source("app/admin/interview-review/page.tsx");
  const queue = source("lib/interview-review.ts");
  assert.match(migration, /LEFT JOIN latest ON latest\.user_id = a\.id/);
  assert.match(migration, /latest\.status IS DISTINCT FROM 'approved'/);
  assert.match(migration, /NOT public\.gamdir_voice_interview_is_approved\(a\.id\)/);
  assert.match(migration, /coalesce\(e\.latest_status, 'not_started'\)/);
  assert.match(migration, /coalesce\(e\.completed_at, e\.attempt_created_at, e\.account_created_at\)/);
  assert.match(migration, /coalesce\(w\.email, ''\) ILIKE v_pattern/);
  assert.match(migration, /coalesce\(w\.worker_name, ''\) ILIKE v_pattern/);
  assert.match(page, /name="q" type="search"/);
  assert.match(page, /worker\.status === "not_started"/);
  assert.match(page, /worker\.can_review && worker\.interview_id/);
  assert.match(queue, /gamdir_interview_review_queue_v2/);
  assert.match(queue, /queue_date: string/);
  assert.match(queue, /p_search: query/);
});

// Requires psql and an EMPTY DISPOSABLE PostgreSQL database. The connecting
// role must be able to CREATE ROLE (only if fixture roles are absent), SET ROLE,
// and create tables/functions. This never connects to Supabase implicitly.
// Run only this suite:
// GAMDIR_INTERVIEW_TEST_DATABASE_URL=postgresql:///gamdir_interview_test \
//   node --conditions=react-server --import tsx --test tests/interview-review.test.ts
// Or set the same variable with npm test to include it in the full suite.
const databaseUrl = process.env.GAMDIR_INTERVIEW_TEST_DATABASE_URL;
test("PostgreSQL: interview threshold, administrator review, documents, audit, queue and role isolation", {
  skip: !databaseUrl ? "set GAMDIR_INTERVIEW_TEST_DATABASE_URL to an empty disposable PostgreSQL database" : false,
  timeout: 120_000,
}, () => {
  const sql = [
    "BEGIN; SET LOCAL statement_timeout = '30s'; SET LOCAL lock_timeout = '10s';",
    "SELECT pg_advisory_xact_lock(hashtextextended(current_database() || ':gamdir-interview-regression', 0));",
    source("tests/fixtures/interview-review-schema.sql"),
    inTestTransaction("supabase/migrations/202612140001_admin_voice_interview_exemption.sql"),
    rpcWithGrants("supabase/migrations/202612130001_access_control_auto_interview_permanent_rejection.sql", "gamdir_interview_start"),
    rpcWithGrants("supabase/migrations/202612120003_interview_first_order.sql", "submit_gamdir_verification_v2"),
    inTestTransaction("supabase/migrations/202612170001_interview_80_manual_review.sql"),
    inTestTransaction("supabase/migrations/202612170002_interview_review_unpassed_search.sql"),
    source("tests/interview-review.regression.sql"),
    "ROLLBACK;",
    // This also proves the migration's COMMIT was not allowed to persist data.
    "DO $$ BEGIN IF to_regclass('public.gamdir_interview_review_events') IS NOT NULL OR to_regclass('public.gamdir_accounts') IS NOT NULL THEN RAISE EXCEPTION 'test transaction leaked tables'; END IF; END; $$;",
    "SELECT 'INTERVIEW_REVIEW_REGRESSION_OK';",
  ].join("\n\n");
  const result = spawnSync("psql", ["--no-psqlrc", "--no-password", "--set", "ON_ERROR_STOP=1", "--dbname", databaseUrl!], {
    input: sql, encoding: "utf8", timeout: 110_000, maxBuffer: 4 * 1024 * 1024,
  });
  // Do not print a database password or URL if libpq reports a connection error.
  const redact = (value: string | null | undefined) => (value ?? "").split(databaseUrl!).join("[test database]")
    .replace(/postgres(?:ql)?:\/\/[^\s]+/g, "[test database]");
  assert.ifError(result.error);
  assert.equal(result.status, 0, `psql regression failed:\n${redact(result.stdout)}\n${redact(result.stderr)}`);
  assert.match(result.stdout, /INTERVIEW_REVIEW_REGRESSION_OK/);
});
