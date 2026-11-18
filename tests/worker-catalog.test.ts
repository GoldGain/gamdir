import assert from "node:assert/strict";
import { test } from "node:test";
import { taskCardView, type WorkerTaskRow } from "../components/worker-catalog";

const row: WorkerTaskRow & { instructions: string; pay_rate_usd: number } = {
  id: "example", title: "Practice", description: "A summary", instructions: "Restricted details",
  pay_rate_usd: 42, tier_requirement: 3, category_id: null, status: "open", is_sample: true,
};

test("catalog views contain only summaries for both qualified and unqualified viewers", () => {
  for (const verified of [false, true]) {
    const view = taskCardView(row, "General", verified);
    assert.deepEqual(view, {
      id: "example", title: "Practice", category: "General", description: "A summary",
      tier: 3, verified, isSample: true,
    });
    assert.equal("instructions" in view, false);
    assert.equal("pay" in view, false);
    assert.equal("pay_rate_usd" in view, false);
  }
});

test("live cards also omit instructions and rates", () => {
  const view = taskCardView({ ...row, is_sample: false }, "General", true);
  assert.equal(view.isSample, false);
  assert.equal("instructions" in view, false);
  assert.equal("pay" in view, false);
});
