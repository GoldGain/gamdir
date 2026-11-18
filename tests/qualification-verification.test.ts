import { test } from "node:test";
import assert from "node:assert/strict";
import { documentType, LEGAL_DISCLAIMER, MAX_DOCUMENT_BYTES, MAX_REQUEST_BYTES, OTHER_PROVIDER, PROVIDERS } from "@/app/dashboard/verify/qualification";
import { checkCertalyx } from "@/app/dashboard/verify/certalyx";

test("document signatures and size limits fail closed", () => {
  assert.equal(documentType(new TextEncoder().encode("%PDF-1.7"), true)?.mime, "application/pdf");
  assert.equal(documentType(Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), false)?.mime, "image/png");
  assert.equal(documentType(Uint8Array.from([0xff,0xd8,0xff,0]), false)?.mime, "image/jpeg");
  assert.equal(documentType(Uint8Array.from([0xff,0xd8,0xff,0]), true), null);
  assert.equal(documentType(new TextEncoder().encode("<script>"), false), null);
  assert.equal(MAX_DOCUMENT_BYTES, 2 * 1024 * 1024);
  assert.ok(MAX_REQUEST_BYTES < 4.5 * 1000 * 1000);
  assert.ok(PROVIDERS.length >= 30 && PROVIDERS.includes("Certalyx"));
});
test("the required academies and disclaimer are present", () => {
  const required = ["Certalyx", "DeeLab Academy", "Annotation Academy", "Softechub Academy", "Trainingcred", "Data Annotation Jobs", "AWS Training", "Microsoft Learn", "Google Cloud Skills", "IBM Skills", "NVIDIA Deep Learning Institute", "Oracle University", "Salesforce Trailhead", "Databricks Academy", "DataCamp", "SAS Training", "CompTIA", "ISACA", "Coursera", "DeepLearning.AI", "edX", "Udacity", "Dataquest", "Stanford Online", "MIT Professional Education", "Harvard Online", "PMI", "ARTiBA", "Stackron Academy", "Google AI Professional Certificate", OTHER_PROVIDER];
  assert.deepEqual([...PROVIDERS], required);
  assert.equal(OTHER_PROVIDER, "Other (Publicly Verifiable Academy)");
  assert.equal(LEGAL_DISCLAIMER, "Gamdir is an independent task network. We do not guarantee employment. Recognition of a certificate is subject to internal quality assessment and client demand. Certificates must be independently verifiable.");
});
test("Certalyx sends the required payload and valid status is separate from document approval", async () => {
  let seen = false;
  const mock: typeof fetch = async (input, init) => {
    seen = true; assert.equal(input, "https://certalyx.com/api/verify-certificate");
    assert.equal(init?.method, "POST"); assert.deepEqual(JSON.parse(String(init?.body)), { certificate_id: "CERT-1" });
    return Response.json({ status: "valid" });
  };
  const response = await checkCertalyx("CERT-1", mock);
  assert.equal(seen, true); assert.equal(response.outcome, "valid"); assert.match(response.note, /Manual document/);
});
test("Certalyx 404, invalid JSON, ambiguous payload, and network failure remain reviewable", async () => {
  const inputs: Array<typeof fetch> = [
    async () => new Response("", { status: 404 }),
    async () => new Response("broken", { status: 200 }),
    async () => Response.json({ valid: true }),
    async () => Response.json({ status: "valid", valid: false }),
    async () => { throw new Error("timeout"); },
  ];
  for (const input of inputs) assert.equal((await checkCertalyx("id", input)).outcome, "unavailable");
  assert.equal((await checkCertalyx("id", async () => Response.json({ status: "invalid" }))).outcome, "invalid");
  assert.equal((await checkCertalyx("id", async () => Response.json({ status: "not_found", valid: false }, { status: 404 }))).outcome, "invalid");
  assert.equal((await checkCertalyx("id", async () => Response.json({ status: "not_found" }))).outcome, "invalid");
  assert.equal((await checkCertalyx("id", async () => Response.json({ status: "revoked", valid: false }))).outcome, "invalid");
  assert.equal((await checkCertalyx("id", async () => Response.json({ status: "invalid_signature", valid: false }, { status: 409 }))).outcome, "invalid");
});
