import assert from "node:assert/strict";
import { test } from "node:test";
import { getWorkerQualification } from "../components/worker-qualification";
import { taskDetailsResponse } from "../app/dashboard/tasks/[taskId]/access";

test("each task request uses live document, v3 assessment and storage-backed qualification", async () => {
  const oldFetch = globalThis.fetch;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  let documentStatus = "approved";
  let assessmentStatus = "approved";
  let assessmentVersion = "2026-11-v3";
  let storageComplete = true;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    requests.push(url.pathname);
    let body: unknown;
    if (url.pathname.endsWith("/gamdir_verifications")) {
      assert.match(url.searchParams.get("order") ?? "", /submitted_at\.desc/);
      assert.equal(url.searchParams.get("limit"), "1");
      body = { id: "doc", status: documentStatus, reviewed_by: "admin", reviewed_at: "2026-11-18T12:00:00Z", certificate_file_path: "private/cert", resume_file_path: "private/resume" };
    } else if (url.pathname.endsWith("/gamdir_assessment_attempts")) {
      assert.match(url.searchParams.get("order") ?? "", /submitted_at\.desc/);
      assert.equal(url.searchParams.get("limit"), "1");
      body = { challenge_id: "challenge", assessment_version: assessmentVersion, score: 8, passed: true, review_status: assessmentStatus, reviewed_by: null, reviewed_at: "2026-11-18T13:00:01Z", submitted_at: "2026-11-18T13:00:00Z" };
    } else if (url.pathname.endsWith("/gamdir_assessment_challenges")) {
      body = { verification_id: "doc", assessment_version: "2026-11-v3", created_at: "2026-11-18T12:30:00Z" };
    } else if (url.pathname.endsWith("/rpc/gamdir_written_assessment_is_approved")) {
      body = storageComplete;
    } else if (url.pathname.endsWith("/rpc/gamdir_qualification_is_complete")) {
      body = storageComplete;
    } else {
      throw new Error(`Unexpected database request: ${url}`);
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    let taskReads = 0;
    const deps = {
      async currentUserId() { return "active-user"; },
      async getTier() { return 1; },
      getQualification: getWorkerQualification,
      async getTask() { taskReads++; return { instructions: "secret", pay_rate_usd: 99, tier_requirement: 3, is_sample: true, status: "open", marketplace_visible: true, task_kind: "standard", assignment_owned: false }; },
    };
    let response = await taskDetailsResponse("sample", deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { instructions: "secret", isSample: true, pay: null });
    assert.ok(requests.some((url) => url.endsWith("/rpc/gamdir_qualification_is_complete")));

    documentStatus = "pending";
    response = await taskDetailsResponse("sample", deps);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { code: "QUALIFICATION_REQUIRED" });
    documentStatus = "approved";
    assessmentStatus = "pending_admin_review";
    assert.equal((await taskDetailsResponse("sample", deps)).status, 403);
    assessmentStatus = "approved";
    assessmentVersion = "legacy";
    assert.equal((await taskDetailsResponse("sample", deps)).status, 403);
    assessmentVersion = "2026-11-v3";
    storageComplete = false;
    assert.equal((await taskDetailsResponse("sample", deps)).status, 403);
    assert.equal(taskReads, 1, "denied requests must not load task details");
  } finally {
    globalThis.fetch = oldFetch;
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey;
  }
});
