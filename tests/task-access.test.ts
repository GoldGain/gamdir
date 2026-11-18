import assert from "node:assert/strict";
import { test } from "node:test";
import { taskDetailsResponse } from "../app/dashboard/tasks/[taskId]/access";

function fixture() {
  const state = {
    userId: "user" as string | null,
    tier: 1 as number | null,
    qualified: true,
    unavailable: false,
    task: { instructions: "Private notes", pay_rate_usd: 42, tier_requirement: 3, is_sample: true, status: "open" },
    calls: [] as string[],
  };
  return {
    state,
    deps: {
      async currentUserId() { state.calls.push("session"); return state.userId; },
      async getTier(userId: string) { state.calls.push(`tier:${userId}`); return state.tier; },
      async getQualification(userId: string, tier: number) { state.calls.push(`qualification:${userId}:${tier}`); return { qualified: state.qualified, unavailable: state.unavailable }; },
      async getTask(taskId: string) { state.calls.push(`task:${taskId}`); return state.task; },
    },
  };
}

async function read(response: Response) {
  assert.match(response.headers.get("cache-control") ?? "", /(?:^|,)\s*no-store/);
  assert.equal(response.headers.get("vary"), "Cookie");
  return response.json();
}

test("sample briefs ignore legacy tier but never return synthetic pay", async () => {
  const { state, deps } = fixture();
  const response = await taskDetailsResponse("sample", deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await read(response), { instructions: "Private notes", isSample: true, pay: null });
  assert.deepEqual(state.calls, ["session", "tier:user", "qualification:user:1", "task:sample"]);
});

test("sample legacy tier values are not a gate; invalid live requirements fail closed", async () => {
  const { state, deps } = fixture();
  state.task.tier_requirement = NaN;
  assert.equal((await taskDetailsResponse("sample", deps)).status, 200);
  state.task.is_sample = false;
  const response = await taskDetailsResponse("live", deps);
  assert.equal(response.status, 503);
  assert.deepEqual(await read(response), { code: "UNAVAILABLE" });
});

test("every request rechecks the session, qualification and current tier", async () => {
  const { state, deps } = fixture();
  assert.equal((await taskDetailsResponse("sample", deps)).status, 200);
  state.qualified = false;
  const revoked = await taskDetailsResponse("sample", deps);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await read(revoked), { code: "QUALIFICATION_REQUIRED" });
  state.qualified = true;
  state.userId = null; // e.g. banned, expired or session-version invalidated
  const banned = await taskDetailsResponse("sample", deps);
  assert.equal(banned.status, 401);
  assert.deepEqual(await read(banned), { code: "AUTH_REQUIRED" });
  assert.equal(state.calls.filter((call) => call === "session").length, 3);
  assert.equal(state.calls.filter((call) => call.startsWith("task:")).length, 1);
});

test("live listings require the current tier even when otherwise qualified", async () => {
  const { state, deps } = fixture();
  state.task.is_sample = false;
  let response = await taskDetailsResponse("live", deps);
  assert.equal(response.status, 403);
  assert.deepEqual(await read(response), { code: "TIER_REQUIRED" });
  state.tier = 3;
  response = await taskDetailsResponse("live", deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await read(response), { instructions: "Private notes", isSample: false, pay: "$42.00" });
  state.tier = 2;
  response = await taskDetailsResponse("live", deps);
  assert.equal(response.status, 403);
  assert.deepEqual(await read(response), { code: "TIER_REQUIRED" });
});

test("missing, unavailable or unapproved qualification fails closed before task access", async () => {
  const { state, deps } = fixture();
  state.tier = null;
  assert.equal((await taskDetailsResponse("task", deps)).status, 503);
  state.tier = 1;
  state.unavailable = true;
  let response = await taskDetailsResponse("task", deps);
  assert.equal(response.status, 503);
  assert.deepEqual(await read(response), { code: "UNAVAILABLE" });
  state.unavailable = false;
  state.qualified = false; // Includes pending/revoked documents, assessments, and missing storage objects.
  response = await taskDetailsResponse("task", deps);
  assert.equal(response.status, 403);
  assert.deepEqual(await read(response), { code: "QUALIFICATION_REQUIRED" });
  assert.equal(state.calls.some((call) => call.startsWith("task:")), false);
});

test("closed, missing and invalid tasks do not return any details", async () => {
  const { state, deps } = fixture();
  state.task.status = "closed";
  let response = await taskDetailsResponse("task", deps);
  assert.equal(response.status, 404);
  assert.deepEqual(await read(response), { code: "NOT_FOUND" });
  response = await taskDetailsResponse("task", { ...deps, async getTask() { return null; } });
  assert.equal(response.status, 404);
  assert.deepEqual(await read(response), { code: "NOT_FOUND" });
  response = await taskDetailsResponse("task", { ...deps, async getTask() { throw new Error("database down"); } });
  assert.equal(response.status, 503);
  assert.deepEqual(await read(response), { code: "UNAVAILABLE" });
  response = await taskDetailsResponse("bad\nidentifier", deps);
  assert.equal(response.status, 404);
  assert.deepEqual(await read(response), { code: "NOT_FOUND" });
});
