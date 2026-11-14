import { after, test } from "node:test";
import assert from "node:assert/strict";
import { hashRateLimitSubject } from "@/lib/auth-rate-limit";

const originalSecret = process.env.GAMDIR_SESSION_SECRET;

after(() => {
  if (originalSecret === undefined) delete process.env.GAMDIR_SESSION_SECRET;
  else process.env.GAMDIR_SESSION_SECRET = originalSecret;
});

test("rate-limit buckets are HMAC-hashed and normalize email casing", () => {
  process.env.GAMDIR_SESSION_SECRET = "test-only-rate-limit-pepper";
  const first = hashRateLimitSubject("login", "email", "  Worker@Example.test ");
  const normalized = hashRateLimitSubject("login", "email", "worker@example.test");
  const otherAction = hashRateLimitSubject("signup", "email", "worker@example.test");
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(first, normalized);
  assert.notEqual(first, otherAction);
  assert.equal(first.includes("@"), false);
  assert.equal(first.includes("Worker"), false);
});
