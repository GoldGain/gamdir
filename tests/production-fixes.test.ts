import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { instructionBlocks, instructionSteps, normalizeInstructionText } from "@/lib/task-work";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("legacy literal newline sequences render as paragraphs and numbered steps", () => {
  const stored = "1. Read the brief.\\n2. Apply labels.\\n3. Submit evidence.";
  assert.equal(normalizeInstructionText(stored), "1. Read the brief.\n2. Apply labels.\n3. Submit evidence.");
  assert.deepEqual(instructionBlocks(stored).map((block) => block.type), ["numbered", "numbered", "numbered"]);
  assert.deepEqual(instructionSteps(stored).map((step) => step.body), ["Read the brief.", "Apply labels.", "Submit evidence."]);
  assert.deepEqual(instructionBlocks("- Check the edge\\n- Check the centre").map((block) => block.type), ["bullet", "bullet"]);
  assert.equal(normalizeInstructionText("Line one\\r\\nLine two\\tend"), "Line one\nLine two end");
});

test("signup keeps the optional referral field after email and password", () => {
  const page = source("app/signup/page.tsx");
  const email = page.indexOf('name="email"');
  const password = page.indexOf('name="password"');
  const confirm = page.indexOf('name="confirmPassword"');
  const referral = page.indexOf('name="referral_code"');
  assert.ok(email >= 0 && password > email && confirm > password && referral > confirm, "referral code is the last identity field");
  assert.match(page, /Referral code \(optional\)/);
  assert.doesNotMatch(page, /referral_code[^>]*required/);
});

test("polygon annotator supports touch, pointer, pinch, pan, zoom and fit controls", () => {
  const canvas = source("components/worker/polygon-annotator.tsx");
  assert.match(canvas, /onTouchStart=\{handleTouchStart\}/);
  assert.match(canvas, /onTouchMove=\{handleTouchMove\}/);
  assert.match(canvas, /onTouchEnd=\{handleTouchEnd\}/);
  assert.match(canvas, /onPointerDown=\{handlePointerDown\}/);
  assert.match(canvas, /onPointerMove=\{handlePointerMove\}/);
  assert.match(canvas, /onPointerUp=\{handlePointerUp\}/);
  assert.match(canvas, /touchAction: "none"/);
  assert.match(canvas, /PinchState/);
  assert.match(canvas, />Pan</);
  assert.match(canvas, />Fit</);
  assert.match(canvas, /aria-label="Zoom in"/);
  assert.match(canvas, /pointerEvents="none"/);
});

test("media migration seeds 70 unique videos and 30 unique audio recordings without deleting data", () => {
  const sql = source("supabase/migrations/202612140001_distinct_task_media.sql");
  const videos = new Set(sql.match(/https:\/\/assets\.mixkit\.co\/videos\/\d+\/\d+-720\.mp4/g) ?? []);
  const audio = new Set(sql.match(/https:\/\/archive\.org\/download\/[^']+\.mp3/g) ?? []);
  assert.equal(videos.size, 70);
  assert.equal(audio.size, 30);
  assert.match(sql, /work_type = 'video'/);
  assert.match(sql, /generate_series\(1, 3\)/);
  assert.match(sql, /'AUDX-' \|\| lpad/);
  assert.match(sql, /ON CONFLICT \(project_code\) DO UPDATE/);
  assert.match(sql, /position\(chr\(92\) \|\| 'n' in instructions\)/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test("admin search includes approved and verified workers with up to 500 results", () => {
  const sql = source("supabase/migrations/202612140002_fix_admin_worker_search.sql");
  assert.match(sql, /profile\.role IN \('worker', 'contributor'\)/);
  assert.match(sql, /profile\.identity_status IN \('approved', 'verified'\)/);
  assert.match(sql, /verification\.status IN \('approved', 'verified'\)/);
  assert.match(sql, /gamdir_voice_interview_is_approved\(p_user_id\)/);
  assert.match(sql, /p_limit > 500/);
  assert.match(sql, /qualified boolean/);
  assert.match(sql, /identity_status text/);
  assert.match(sql, /public\.gamdir_worker_is_assignable\(p_user_id\)/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);

  const page = source("app/admin/tasks/page.tsx");
  assert.match(page, /p_limit: 500/);
  assert.match(page, /approved \/ verified workers/);

  const dialog = source("components/admin/task-actions.tsx");
  assert.match(dialog, /qualified: boolean/);
  assert.match(dialog, /Fully qualified/);
  assert.match(dialog, /Approved ·/);
});
