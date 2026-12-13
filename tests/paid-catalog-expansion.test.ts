import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/202612130004_expand_paid_expert_catalog.sql", "utf8");

test("paid expert expansion creates 120 additional tasks across four families", () => {
  assert.equal((migration.match(/generate_series\(1,30\)/g) ?? []).length, 1);
  assert.equal((migration.match(/'SEGX'|'LIDX'|'VATX'|'LOGX'/g) ?? []).length, 4);
  assert.match(migration, /is_sample, status, marketplace_visible/);
  assert.match(migration, /false, 'open', true/);
});

test("paid catalog rates and desktop routing stay within requested bands", () => {
  assert.match(migration, /'SEGX'.*35\.00/s);
  assert.match(migration, /'LIDX'.*20\.00/s);
  assert.match(migration, /'VATX'.*10\.00/s);
  assert.match(migration, /'LOGX'.*12\.00/s);
  assert.match(migration, /annotation_tool, 'desktop'/);
});

test("workspace exposes the keyboard submit shortcut and paid-only copy", () => {
  const workspace = readFileSync("components/worker/task-workspace.tsx", "utf8");
  assert.match(workspace, /ctrlKey \|\| event\.metaKey/);
  assert.match(workspace, /Press Ctrl\/Cmd \+ Enter to submit/);
  assert.doesNotMatch(workspace, /Practice ticket/);
});
