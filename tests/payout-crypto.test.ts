import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { decryptPayoutDetails, encryptPayoutDetails } from "../lib/payout-crypto";

const previousKey = process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY;
const testKey = Buffer.alloc(32, 0x47).toString("base64");

afterEach(() => {
  if (previousKey === undefined) delete process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY;
  else process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY = previousKey;
});

test("payout destination encrypts and decrypts with a fresh nonce", () => {
  process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY = testKey;
  const clear = { wise_email: "worker@example.test", full_name: "Practice Worker" };
  const first = encryptPayoutDetails(clear);
  const second = encryptPayoutDetails(clear);
  assert.deepEqual(decryptPayoutDetails(first), clear);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, JSON.stringify(clear));
});

test("payout destination authentication fails on tampering", () => {
  process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY = testKey;
  const envelope = encryptPayoutDetails({ airtm_email: "worker@example.test" });
  const first = envelope.ciphertext[0] === "A" ? "B" : "A";
  const tampered = { ...envelope, ciphertext: `${first}${envelope.ciphertext.slice(1)}` };
  assert.throws(() => decryptPayoutDetails(tampered), /unavailable/);
});

test("payout destination refuses to operate without the dedicated key", () => {
  delete process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY;
  assert.throws(() => encryptPayoutDetails({ airtm_email: "worker@example.test" }), /not configured/);
});
