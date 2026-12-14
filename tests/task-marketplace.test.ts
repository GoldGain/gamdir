import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const migration = source("supabase/migrations/202612010004_task_marketplace_visibility.sql");
const seed = source("supabase/migrations/202612010005_seed_1024_practice_templates.sql");

test("visibility and task kind are additive, independently defaulted, and voices remain public", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS marketplace_visible boolean NOT NULL DEFAULT false/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS task_kind text NOT NULL DEFAULT 'standard'/);
  assert.match(migration, /WHERE status = 'open' AND is_sample = false/);
  assert.match(migration, /task_kind <> 'voice_conversation' OR marketplace_visible = true/);
  assert.match(migration, /task\.status = 'open'[\s\S]*task\.marketplace_visible = true[\s\S]*task\.task_kind = 'standard'/);
  assert.match(migration, /voice_task_private_assignment_forbidden/);
  assert.match(migration, /voice_task_must_be_public/);
});

test("new privileged RPCs use fixed search paths and are service-role-only", () => {
  const matches = [...migration.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(([^)]*)\)([\s\S]*?)\$\$;/g)];
  assert.ok(matches.length >= 4);
  for (const [, name, , body] of matches) {
    assert.match(body, /SECURITY DEFINER/, `${name} must be SECURITY DEFINER`);
    assert.match(body, /SET search_path = pg_catalog, public, pg_temp/, `${name} must pin search_path`);
    assert.ok(migration.includes(`REVOKE ALL ON FUNCTION ${name}(`), `${name} must revoke PUBLIC, anon, authenticated`);
    assert.ok(migration.includes(`TO service_role;`), `${name} must grant only service_role`);
    assert.doesNotMatch(body, /EXECUTE\s+(?:format|')/i, `${name} must not use dynamic SQL`);
  }
  assert.match(migration, /ALTER TABLE public\.gamdir_tasks ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(migration, /CREATE POLICY/i);
});

test("the seed creates 1,024 title-distinct unpaid archived hidden practice templates", () => {
  const archetypeBlock = seed.match(/archetypes \(ordinal, label, guidance\) AS \(([\s\S]*?)\n\), scenarios/);
  const scenarioBlock = seed.match(/scenarios \(ordinal, label, category_name\) AS \(([\s\S]*?)\n\), seed AS/);
  assert.ok(archetypeBlock);
  assert.ok(scenarioBlock);
  const archetypes = [...archetypeBlock[1].matchAll(/^\s*\((\d+),/gm)].map((match) => Number(match[1]));
  const scenarios = [...scenarioBlock[1].matchAll(/^\s*\((\d+),/gm)].map((match) => Number(match[1]));
  assert.equal(archetypes.length * scenarios.length, 1024);
  assert.deepEqual(archetypes, Array.from({ length: 32 }, (_, index) => index + 1));
  assert.deepEqual(scenarios, Array.from({ length: 32 }, (_, index) => index + 1));
  assert.match(seed, /CROSS JOIN scenarios/);
  assert.match(seed, /row_number\(\) OVER/);
  for (const category of ["Audio & Voice Annotation", "Code Evaluation", "Data Annotation", "Image Annotation", "Prompt Engineering", "RLHF", "Text Annotation & NLP"]) {
    assert.ok(seed.includes(`'${category}'`), `missing category ${category}`);
  }
  assert.match(seed, /0, true, 'archived', false, 'standard'/);
  assert.match(seed, /No source asset or paid work is attached/);
  assert.match(seed, /WHERE NOT EXISTS \([\s\S]*existing\.title = 'Practice Template '/);
  assert.doesNotMatch(seed, /INSERT INTO public\.gamdir_categories|\bcategory_id\s*=\s*'[^']+/i);
});

test("worker catalog sends bound search and category values with page offsets beyond row 1,000", () => {
  const dashboard = source("app/dashboard/page.tsx");
const taskCard = source("components/task-card.tsx");

test("dashboard keeps passed-interview workers on the dashboard while documents are pending", () => {
  assert.match(dashboard, /const interviewPassed = latestInterview\.record\?\.status === "approved"/);
  assert.doesNotMatch(dashboard, /if \(qualification\.document\?\.status !== "approved"\) redirect\("\/dashboard\/verify"\)/);
  assert.match(taskCard, /🔒 Locked · Verify to open/);
  assert.match(source("app/dashboard/interview/page.tsx"), /withTimeout/);
  assert.match(source("app/dashboard/interview/page.tsx"), /status could not be confirmed/);
});
  assert.match(dashboard, /rpc\("list_gamdir_public_tasks", \{[\s\S]*p_query: query \|\| null,[\s\S]*p_category: category \|\| null,[\s\S]*p_offset: page \* CATALOG_PAGE_SIZE/);
  assert.match(dashboard, /CATALOG_PAGE_SIZE = 24/);
  assert.doesNotMatch(dashboard, /\.limit\(1000\)/);
  assert.doesNotMatch(dashboard, /rows\.filter\(/);
  assert.match(migration, /LIMIT p_limit OFFSET p_offset/);
  assert.match(migration, /task\.marketplace_visible = true/);
  assert.match(migration, /category\.name = v_category/);
});

test("the worker detail route uses a bound owner-aware detail RPC", () => {
  const route = source("app/dashboard/tasks/[taskId]/route.ts");
  assert.match(route, /rpc\("get_gamdir_worker_task_details"/);
  assert.match(route, /p_user_id: ownerId/);
  assert.match(route, /p_task_id: id/);
  assert.doesNotMatch(route, /from\("gamdir_tasks"\)/);
});


test("public catalog search escapes literal percent signs consistently", () => {
  const correction = source("supabase/migrations/202612010007_task_catalog_search_escape_fix.sql");
  assert.equal((correction.match(/'% ',/g) ?? []).length, 0);
  assert.equal((correction.match(/'!%'/g) ?? []).length, 3);
  assert.match(correction, /REVOKE ALL ON FUNCTION public\.list_gamdir_public_tasks/);
  assert.match(correction, /GRANT EXECUTE ON FUNCTION public\.list_gamdir_public_tasks[^\n]* TO service_role/);
});
