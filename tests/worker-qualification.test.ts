import assert from "node:assert/strict";
import { test } from "node:test";
import { latestRecordsPermitAccess, type WorkerDocumentRecord, type WorkerAttemptRecord } from "../components/worker-qualification-rules";

const document: WorkerDocumentRecord = { status: "approved", reviewed_by: "reviewer", reviewed_at: "2026-11-18T12:00:00Z", certificate_file_path: "private/cert", resume_file_path: "private/resume" };
const attempt: WorkerAttemptRecord = { assessment_version: "2026-11-v3", score: 8, passed: true, review_status: "approved", reviewed_at: "2026-11-18T13:00:01Z", submitted_at: "2026-11-18T13:00:00Z" };

test("legacy tier or assessment does not grant task access", () => {
  assert.equal(latestRecordsPermitAccess(null, attempt, 1), false);
  assert.equal(latestRecordsPermitAccess(document, { ...attempt, assessment_version: "legacy" }, 1), false);
  assert.equal(latestRecordsPermitAccess(document, { ...attempt, submitted_at: "2026-11-18T11:00:00Z" }, 1), false);
});
test("documents require admin approval while a system-approved v3 assessment needs no human reviewer", () => {
  assert.equal(latestRecordsPermitAccess({ ...document, status: "pending" }, attempt, 1), false);
  assert.equal(latestRecordsPermitAccess(document, { ...attempt, review_status: "pending_admin_review" }, 1), false);
  assert.equal(latestRecordsPermitAccess(document, { ...attempt, score: 7 }, 1), false);
  assert.equal(latestRecordsPermitAccess(document, { ...attempt, reviewed_at: null }, 1), false);
  assert.equal(latestRecordsPermitAccess(document, attempt, 1), true);
});
