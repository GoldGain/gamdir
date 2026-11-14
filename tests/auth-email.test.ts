import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAuthLink,
  createRawAuthToken,
  hashAuthToken,
  isValidRawAuthToken,
  renderAuthEmail,
} from "@/lib/auth-email";

test("auth links use the exact canonical Gamdir confirmation and reset paths", () => {
  const token = "a".repeat(43);
  assert.equal(buildAuthLink("email_confirmation", token), `https://gamdir.com/auth/confirm?token=${token}`);
  assert.equal(buildAuthLink("password_reset", token), `https://gamdir.com/auth/reset?token=${token}`);
});

test("raw tokens have high-entropy URL-safe shape and are stored as one-way hashes", () => {
  const first = createRawAuthToken();
  const second = createRawAuthToken();
  assert.equal(isValidRawAuthToken(first), true);
  assert.equal(isValidRawAuthToken(second), true);
  assert.notEqual(first, second);
  const digest = hashAuthToken(first);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.notEqual(digest, first);
  assert.equal(isValidRawAuthToken("short"), false);
});

test("email templates are Gamdir-branded and use the correct expiry language", () => {
  const confirmation = renderAuthEmail("email_confirmation", "https://gamdir.com/auth/confirm?token=sample");
  const reset = renderAuthEmail("password_reset", "https://gamdir.com/auth/reset?token=sample");
  assert.match(confirmation.subject, /Gamdir/);
  assert.match(confirmation.text, /24 hours/);
  assert.match(confirmation.html, /#26d6c2/i);
  assert.match(reset.subject, /Gamdir/);
  assert.match(reset.text, /one hour/);
  assert.match(reset.html, /Gamdir/);
  for (const content of [confirmation.subject, confirmation.text, confirmation.html, reset.subject, reset.text, reset.html]) {
    assert.doesNotMatch(content, /certalyx/i);
  }
});
