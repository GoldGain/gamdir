import { strict as assert } from "node:assert";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { documentResponseInfo, isDocumentId } from "../app/admin/document-policy";

const user = "58be4146-e9ef-4bc6-89b9-d07e1a73d4d5";
const upload = "8437b5c1-0f86-45f7-9a86-d66d8e02746e";

test("private document policy accepts only the expected owner and file types", () => {
  assert.equal(isDocumentId(user), true);
  assert.equal(isDocumentId("../../other"), false);
  assert.deepEqual(documentResponseInfo(`${user}/${upload}/certificate.jpg`, user, "certificate"), { contentType: "image/jpeg", filename: "certificate.jpg" });
  assert.deepEqual(documentResponseInfo(`${user}/${upload}/certificate.pdf`, user, "certificate"), { contentType: "application/pdf", filename: "certificate.pdf" });
  assert.deepEqual(documentResponseInfo(`${user}/${upload}/resume.pdf`, user, "resume"), { contentType: "application/pdf", filename: "resume.pdf" });
});

test("private document policy rejects traversal, swapped owners, unexpected types, and extra path components", () => {
  assert.equal(documentResponseInfo(`${user}/${upload}/resume.jpg`, user, "resume"), null);
  assert.equal(documentResponseInfo(`${user}/${upload}/certificate.svg`, user, "certificate"), null);
  assert.equal(documentResponseInfo(`${user}/${upload}/certificate.pdf`, upload, "certificate"), null);
  assert.equal(documentResponseInfo(`${user}/${upload}/../certificate.pdf`, user, "certificate"), null);
  assert.equal(documentResponseInfo(`${user}/../certificate.pdf`, user, "certificate"), null);
  assert.equal(documentResponseInfo(`${user}/${upload}/certificate.pdf`, user, "resume"), null);
  assert.equal(documentResponseInfo(null, user, "certificate"), null);
});

test("admin document approval needs no typed identity-source note or holder-match checkbox", () => {
  const action = readFileSync(new URL("../app/admin/actions.ts", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../components/admin/document-review-dialog.tsx", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../supabase/migrations/202612020002_one_click_document_approval.sql", import.meta.url), "utf8");
  assert.doesNotMatch(action, /identity source:|holder_confirmed|holderConfirmed/iu);
  assert.doesNotMatch(dialog, /identity source|holder_confirmed|holder match/iu);
  assert.match(action, /p_note: decision === "approved" \? null : note/u);
  assert.match(migration, /Approved manually by Admin on /u);
  assert.doesNotMatch(migration, /identity source:|p_holder_confirmed/iu);
  assert.match(dialog, /name="decision" value="approved"/u);
  assert.match(dialog, /Both the certificate and resume must be present/u);
});

test("approval advertises that it unlocks assessment only and accepts either certificate provider", () => {
  const queue = readFileSync(new URL("../app/admin/verification/page.tsx", import.meta.url), "utf8");
  const messages = readFileSync(new URL("../lib/admin-messages.ts", import.meta.url), "utf8");
  assert.match(queue, /Certalyx results are optional issuer evidence/u);
  assert.match(messages, /applicant can now take the assessment/u);
  assert.doesNotMatch(messages, /identity-source note/u);
});
