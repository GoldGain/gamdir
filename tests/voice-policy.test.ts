import assert from "node:assert/strict";
import test from "node:test";
import { canApplyCredit, canInvite, cleanupIsHealthy, cleanupRetryDelayMs, dualConsentSatisfied, mayEndSession, shouldCredit, VOICE_DURATION_SECONDS, VOICE_REWARD_USD } from "../lib/voice-policy";

test("voice reward and server deadline are fixed", () => {
  assert.equal(VOICE_DURATION_SECONDS, 600);
  assert.equal(VOICE_REWARD_USD, 0.25);
});

test("invitations require distinct independently qualified accounts", () => {
  assert.equal(canInvite("a", "a", true, true), false);
  assert.equal(canInvite("a", "b", true, false), false);
  assert.equal(canInvite("a", "b", false, true), false);
  assert.equal(canInvite("a", "b", true, true), true);
});

test("recording cannot proceed on one participant's consent", () => {
  assert.equal(dualConsentSatisfied("2026-01-01T00:00:00Z", null), false);
  assert.equal(dualConsentSatisfied(null, "2026-01-01T00:00:00Z"), false);
  assert.equal(dualConsentSatisfied("host", "guest"), true);
});

test("client cannot end or complete an active session before its server deadline", () => {
  const deadline = 2_000_000;
  assert.equal(mayEndSession("active", deadline, deadline - 1), false);
  assert.equal(mayEndSession("active", deadline, deadline), true);
  assert.equal(mayEndSession("pending_review", deadline, deadline + 1), false);
});

test("cleanup gate fails closed on stale heartbeat, errors, failures, or overdue recordings", () => {
  const now = 1_000_000;
  assert.equal(cleanupIsHealthy(now - 20_000, 0, null, 0, now), true);
  assert.equal(cleanupIsHealthy(now - 200_000, 0, null, 0, now), false);
  assert.equal(cleanupIsHealthy(now, 1, null, 0, now), false);
  assert.equal(cleanupIsHealthy(now, 0, "storage down", 0, now), false);
  assert.equal(cleanupIsHealthy(now, 0, null, 1, now), false);
});

test("deletion failures use bounded exponential backoff", () => {
  assert.equal(cleanupRetryDelayMs(1), 60_000);
  assert.equal(cleanupRetryDelayMs(3), 240_000);
  assert.equal(cleanupRetryDelayMs(99), 1_920_000);
});

test("approval requires two pending credits before expiry and ledger transition is one-way", () => {
  assert.equal(shouldCredit("approved", false, 2), true);
  assert.equal(shouldCredit("approved", true, 2), false);
  assert.equal(shouldCredit("rejected", false, 2), false);
  assert.equal(shouldCredit("approved", false, 1), false);
  assert.equal(canApplyCredit("pending", "approved"), true);
  assert.equal(canApplyCredit("credited", "approved"), false);
  assert.equal(canApplyCredit("pending", "rejected"), false);
});
