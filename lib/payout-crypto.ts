import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const AAD = Buffer.from("gamdir:payout-details:v1", "utf8");
const MAX_CIPHERTEXT_BYTES = 8192;

export type PayoutEnvelope = {
  v: 1;
  alg: "A256GCM";
  iv: string;
  tag: string;
  ciphertext: string;
};

function encryptionKey() {
  const encoded = process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY;
  if (!encoded) throw new Error("Payout encryption is not configured.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error("Payout encryption configuration is invalid.");
  }
  return key;
}

export function encryptPayoutDetails(details: Record<string, string>): PayoutEnvelope {
  const json = JSON.stringify(details);
  if (Buffer.byteLength(json, "utf8") > MAX_CIPHERTEXT_BYTES) {
    throw new Error("Payout details exceed the allowed size.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  return {
    v: 1,
    alg: "A256GCM",
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    ciphertext: ciphertext.toString("base64url"),
  };
}

export function decryptPayoutDetails(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Payout details are unavailable.");
  }
  const envelope = value as Partial<PayoutEnvelope>;
  if (
    envelope.v !== 1 || envelope.alg !== "A256GCM" ||
    typeof envelope.iv !== "string" || typeof envelope.tag !== "string" ||
    typeof envelope.ciphertext !== "string" || envelope.ciphertext.length > MAX_CIPHERTEXT_BYTES * 2
  ) throw new Error("Payout details are unavailable.");

  try {
    const iv = Buffer.from(envelope.iv, "base64url");
    const tag = Buffer.from(envelope.tag, "base64url");
    const ciphertext = Buffer.from(envelope.ciphertext, "base64url");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length > MAX_CIPHERTEXT_BYTES) {
      throw new Error("Invalid envelope.");
    }
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const parsed: unknown = JSON.parse(plaintext);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid payload.");
    const result: Record<string, string> = {};
    for (const [key, field] of Object.entries(parsed)) {
      if (typeof field !== "string") throw new Error("Invalid payload.");
      result[key] = field;
    }
    return result;
  } catch {
    throw new Error("Payout details are unavailable.");
  }
}
