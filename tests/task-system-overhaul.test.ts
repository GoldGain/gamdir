import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

function source(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const landing = source("app/page.tsx");
const dashboard = source("app/dashboard/page.tsx");
const workspace = source("components/worker/task-workspace.tsx");
const review = source("app/admin/review/[submissionId]/page.tsx");
const reviewQueue = source("app/admin/review/page.tsx");
const migration = source("supabase/migrations/202612130001_access_control_auto_interview_permanent_rejection.sql");


test("public landing page uses the premium task-access statement without task counts", () => {
  assert.match(landing, /Access enterprise-grade AI annotation tools\. Complete tasks assigned by our research team and get paid for quality data\./);
  assert.doesNotMatch(landing, /task count|tasks available|available tasks|\b\d+\s+tasks\b/i);
});

test("general worker dashboard does not mount a voice recorder", () => {
  assert.doesNotMatch(dashboard, /MediaRecorder|startRecording|microphone|recording/i);
  assert.match(dashboard, /Open work tickets/);
});

test("assigned work opens a dedicated workspace with the requested tools and submit action", () => {
  assert.match(workspace, /ImageAnnotator/);
  assert.match(workspace, /TextAnnotator/);
  assert.match(workspace, /MediaAnnotator/);
  assert.match(workspace, /EvidenceUploader/);
  assert.match(workspace, /submitTaskWork/);
  assert.match(workspace, /Submit work/);
  assert.match(workspace, /Step-by-step instructions/);
});

test("admin task review exposes permanent rejection and approve-and-pay language", () => {
  assert.match(reviewQueue, /Task review queue/);
  assert.match(reviewQueue, /Rejected permanently/);
  assert.doesNotMatch(reviewQueue, /Revisions requested|>Revision</);
  assert.match(review, /Approve & pay/);
  assert.match(review, /Reject permanently/);
  assert.match(review, /cannot reopen or resubmit/);
});

test("task approval is atomic and rejection is terminal in the database contract", () => {
  const reviewStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.admin_review_gamdir_task_submission");
  const assignmentStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.admin_assign_gamdir_task");
  const reviewSql = migration.slice(reviewStart, assignmentStart);
  assert.match(reviewSql, /UPDATE public\.gamdir_profiles[\s\S]*wallet_balance_usd/);
  assert.match(reviewSql, /INSERT INTO public\.gamdir_wallet_ledger/);
  assert.match(reviewSql, /SET status = 'approved'/);
  assert.match(reviewSql, /SET status = 'rejected'/);
  assert.match(reviewSql, /SET status = 'cancelled'/);
  assert.match(migration, /task_rejected_permanent/);
});
