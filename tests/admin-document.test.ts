import { strict as assert } from "node:assert";
import { test } from "node:test";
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
